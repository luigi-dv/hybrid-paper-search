#!/bin/bash
# An ECS service must answer through a load balancer, write logs, and replace a killed task.
# This runs a small stand-in server, NOT our API: the emulator runs `node` with its own JavaScript engine
# (no request headers, for example) and cannot start our image. It still reports such a task as healthy, so never trust that state alone.
set -euo pipefail
source "$(dirname "$0")/../env.sh"
id=check-$RANDOM; tmp=$(mktemp -d)
cleanup() {
    rm -rf "$tmp"
    aws ecs update-service --cluster $id --service api --desired-count 0 >/dev/null 2>&1 || true # free the memory
}
trap cleanup EXIT

server='const http = require("http"); http.createServer((req, res) => { console.log(req.url); res.end("ok"); }).listen(3000);'

vpc=$(aws ec2 describe-vpcs --filters Name=is-default,Values=true --query 'Vpcs[0].VpcId' --output text)
subnets=$(aws ec2 describe-subnets --filters "Name=vpc-id,Values=$vpc" --query 'Subnets[:3].SubnetId' --output text)
group=$(aws ec2 create-security-group --group-name $id --description $id --vpc-id "$vpc" --query GroupId --output text)
for port in 80 3000; do
    aws ec2 authorize-security-group-ingress --group-id "$group" --protocol tcp --port $port --cidr 0.0.0.0/0 >/dev/null
done

# shellcheck disable=SC2086
lb=$(aws elbv2 create-load-balancer --name $id --subnets $subnets --security-groups "$group" --query 'LoadBalancers[0].LoadBalancerArn' --output text)
target=$(aws elbv2 create-target-group --name $id --protocol HTTP --port 3000 --vpc-id "$vpc" --target-type ip \
    --health-check-path / --health-check-interval-seconds 5 --health-check-timeout-seconds 2 --healthy-threshold-count 2 \
    --query 'TargetGroups[0].TargetGroupArn' --output text)
aws elbv2 create-listener --load-balancer-arn "$lb" --protocol HTTP --port 80 --default-actions "Type=forward,TargetGroupArn=$target" >/dev/null

role=$(aws iam create-role --role-name $id --query Role.Arn --output text --assume-role-policy-document \
    '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ecs-tasks.amazonaws.com"},"Action":"sts:AssumeRole"}]}')
aws iam attach-role-policy --role-name $id --policy-arn arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy
aws logs create-log-group --log-group-name /hps/$id
containers=$(node -e 'const [id, server] = process.argv.slice(1); console.log(JSON.stringify([{
    name: "api", image: "public.ecr.aws/docker/library/node:24-slim", entryPoint: ["node"], command: ["-e", server],
    portMappings: [{ containerPort: 3000 }],
    logConfiguration: { logDriver: "awslogs", options: {
        "awslogs-group": `/hps/${id}`, "awslogs-region": process.env.AWS_REGION, "awslogs-stream-prefix": "api" } },
}]))' $id "$server")
aws ecs register-task-definition --family $id --requires-compatibilities FARGATE --network-mode awsvpc --cpu 256 --memory 512 \
    --execution-role-arn "$role" --container-definitions "$containers" >/dev/null
aws ecs create-cluster --cluster-name $id >/dev/null
aws ecs create-service --cluster $id --service-name api --task-definition $id --desired-count 2 --launch-type FARGATE \
    --network-configuration "awsvpcConfiguration={subnets=[$(echo $subnets | tr ' ' ,)],securityGroups=[$group],assignPublicIp=ENABLED}" \
    --load-balancers "targetGroupArn=$target,containerName=api,containerPort=3000" >/dev/null

healthy() { aws elbv2 describe-target-health --target-group-arn "$target" --query "length(TargetHealthDescriptions[?TargetHealth.State=='healthy'])" --output text; }
wait_healthy() { for _ in $(seq 20); do [ "$(healthy)" = 2 ] && return; sleep 2; done; return 1; }
report() {
    echo "tasks: $(aws ecs describe-services --cluster $id --services api --query 'services[0].[runningCount,desiredCount]' --output text | xargs) (running, wanted), healthy targets: $(healthy)"
    aws ecs describe-services --cluster $id --services api --query 'services[0].events[:4].message' --output text
    aws logs filter-log-events --log-group-name /hps/$id --query 'events[:4].message' --output text
    aws elbv2 describe-target-health --target-group-arn "$target" --query 'TargetHealthDescriptions[].TargetHealth' --output text
}
if ! wait_healthy; then echo "the service never became healthy"; report; exit 1; fi

dns=$(aws elbv2 describe-load-balancers --load-balancer-arns "$lb" --query 'LoadBalancers[0].DNSName' --output text)
echo "2 tasks healthy behind the load balancer"

# One request must be found in the logs.
curl -s -o /dev/null "http://$dns/$id"
line=
for _ in $(seq 10); do
    line=$(aws logs filter-log-events --log-group-name /hps/$id --query 'events[].message' --output text | tr '\t' '\n' | grep -m1 "$id" || true)
    [ -n "$line" ] && break
    sleep 1
done
echo "log line: ${line:-none}"

# Stop one task while requests keep coming.
task=$(aws ecs list-tasks --cluster $id --query 'taskArns[0]' --output text)
(
    ok=0; failed=0
    while [ ! -f "$tmp/done" ]; do
        if curl -sf -m 2 -o /dev/null "http://$dns/"; then ok=$((ok + 1)); else failed=$((failed + 1)); fi
        sleep 0.05
    done
    echo "$ok ok, $failed failed" >"$tmp/traffic"
) &
sleep 1
aws ecs stop-task --cluster $id --task "$task" >/dev/null
start=$SECONDS
replaced() { [ "$(healthy)" = 2 ] && [ "$(aws ecs list-tasks --cluster $id --query "length(taskArns[?@!='$task'])" --output text)" = 2 ]; }
for _ in $(seq 20); do replaced && break; sleep 1; done
replaced && recovered=yes || recovered=no
touch "$tmp/done"; wait
echo "one task killed: replaced: $recovered, after $((SECONDS - start)) s. Requests meanwhile: $(cat "$tmp/traffic")"
[ -n "$line" ] && [ $recovered = yes ] && ! grep -q "^0 ok" "$tmp/traffic"
