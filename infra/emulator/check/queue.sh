#!/bin/bash
# A message that keeps failing in Lambda must end in the dead-letter queue, and a good one must not.
set -euo pipefail
source "$(dirname "$0")/../env.sh"
id=check-$RANDOM; tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

cat > "$tmp/index.mjs" <<'JS'
export const handler = async (event) => {
    for (const { body } of event.Records) {
        console.log(`got ${body}`);
        if (body === "bad") throw new Error("cannot process this message");
    }
};
JS
(cd "$tmp" && zip -q fn.zip index.mjs)

arn() { aws sqs get-queue-attributes --queue-url "$1" --attribute-names QueueArn --query Attributes.QueueArn --output text; }
dlq=$(aws sqs create-queue --queue-name $id-dlq --query QueueUrl --output text)
main=$(aws sqs create-queue --queue-name $id --query QueueUrl --output text --attributes \
    "{\"VisibilityTimeout\":\"3\",\"RedrivePolicy\":\"{\\\"deadLetterTargetArn\\\":\\\"$(arn "$dlq")\\\",\\\"maxReceiveCount\\\":\\\"2\\\"}\"}")

role=$(aws iam create-role --role-name $id --query Role.Arn --output text --assume-role-policy-document \
    '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}')
aws iam attach-role-policy --role-name $id --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaSQSQueueExecutionRole
aws lambda create-function --function-name $id --runtime nodejs22.x --handler index.handler --timeout 3 \
    --role "$role" --zip-file "fileb://$tmp/fn.zip" >/dev/null
aws lambda wait function-active-v2 --function-name $id
aws lambda create-event-source-mapping --function-name $id --event-source-arn "$(arn "$main")" --batch-size 1 >/dev/null

aws sqs send-message --queue-url "$main" --message-body good >/dev/null
aws sqs send-message --queue-url "$main" --message-body bad >/dev/null

for _ in $(seq 8); do
    dead=$(aws sqs receive-message --queue-url "$dlq" --wait-time-seconds 5 --query 'Messages[].Body' --output text)
    [ "$dead" != None ] && [ -n "$dead" ] && break
done
echo "dead-letter queue: $dead"
runs=$(aws logs filter-log-events --log-group-name /aws/lambda/$id --query 'events[].message' --output text | grep -oE 'got (good|bad)' | sort | uniq -c | xargs)
echo "Lambda runs: $runs"
[ "$dead" = bad ] && [ "$runs" = "2 got bad 1 got good" ]
