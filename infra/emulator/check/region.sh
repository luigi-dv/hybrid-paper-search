#!/bin/bash
# With the stacks deployed (infra/cdk/deploy-emulator.sh): both regions answer, and when Ireland is stopped
# its health check fails while Frankfurt keeps answering.
# Runs stand-in servers, NOT our API. The two emulators cannot reach each other, so Ireland's Route 53 sees Frankfurt
# as down: this proves that a failure is noticed, not that users are moved. routing.sh tests the move.
set -euo pipefail
cd "$(dirname "$0")"

status() { curl -s -m 3 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$1/health/ready" || true; }
lb() { # The load balancer's port, from the stack
    (source ../env.sh "$1" "$2"; aws cloudformation describe-stacks --stack-name "Hps-$2" \
        --query "Stacks[0].Outputs[?OutputKey=='LoadBalancerDns'].OutputValue" --output text | sed 's/.*://')
}
ireland=$(lb 9297 eu-west-1); frankfurt=$(lb 9397 eu-central-1)
before="$(status "$ireland") $(status "$frankfurt")"
echo "both up: Ireland and Frankfurt answer $before"

source ../env.sh 9297 eu-west-1
service=$(aws cloudformation describe-stack-resources --stack-name Hps-eu-west-1 \
    --query "StackResources[?ResourceType=='AWS::ECS::Service' && starts_with(LogicalResourceId, 'Api')].PhysicalResourceId" --output text)
cluster=$(echo "$service" | cut -d/ -f2)
health=$(aws cloudformation describe-stack-resources --stack-name Hps-global \
    --query "StackResources[?LogicalResourceId=='EuWest1Health'].PhysicalResourceId" --output text)
scale() { aws ecs update-service --cluster "$cluster" --service "$service" --desired-count "$1" >/dev/null; }
route53() { aws route53 get-health-check-status --health-check-id "$health" --query 'HealthCheckObservations[0].StatusReport.Status' --output text; }
wait_for() { # seconds, wanted, command
    local end=$((SECONDS + $1)) want=$2; shift 2
    until [[ "$("$@")" == $want ]]; do [ $SECONDS -lt $end ] || return 1; sleep 1; done
}
trap 'scale 3' EXIT

wait_for 20 'Success*' route53 || echo "Route 53 did not see Ireland as healthy"
start=$SECONDS; scale 0; ok=0; failed=0; noticed=no
while [ $((SECONDS - start)) -lt 45 ]; do
    if [ "$(status "$frankfurt")" = 200 ]; then ok=$((ok + 1)); else failed=$((failed + 1)); fi
    if [ "$(status "$ireland")" != 200 ] && [[ "$(route53)" == Failure* ]]; then noticed=yes; break; fi
done
echo "Ireland stopped: noticed: $noticed, after $((SECONDS - start)) s. Frankfurt meanwhile: $ok ok, $failed failed"

start=$SECONDS; scale 3
wait_for 30 200 status "$ireland" && back=yes || back=no
echo "Ireland started again: answers: $back, after $((SECONDS - start)) s"
[ "$before" = "200 200" ] && [ $noticed = yes ] && [ $failed = 0 ] && [ $ok -gt 0 ] && [ $back = yes ]
