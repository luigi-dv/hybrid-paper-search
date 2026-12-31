#!/bin/bash
# A metric over its limit must raise an alarm, and the alarm must send a notification.
set -euo pipefail
source "$(dirname "$0")/../env.sh"
id=check-$RANDOM

topic=$(aws sns create-topic --name $id --query TopicArn --output text)
queue=$(aws sqs create-queue --queue-name $id --query QueueUrl --output text)
qarn=$(aws sqs get-queue-attributes --queue-url "$queue" --attribute-names QueueArn --query Attributes.QueueArn --output text)
aws sqs set-queue-attributes --queue-url "$queue" --attributes "$(node -e '
const [q, t] = process.argv.slice(1);
console.log(JSON.stringify({ Policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow",
    Principal: { Service: "sns.amazonaws.com" }, Action: "sqs:SendMessage", Resource: q, Condition: { ArnEquals: { "aws:SourceArn": t } } }] }) }));' "$qarn" "$topic")"
aws sns subscribe --topic-arn "$topic" --protocol sqs --notification-endpoint "$qarn" >/dev/null

aws cloudwatch put-metric-alarm --alarm-name $id --namespace hps --metric-name FailedSearches --dimensions Name=Check,Value=$id \
    --statistic Sum --period 10 --evaluation-periods 1 --threshold 0 --comparison-operator GreaterThanThreshold \
    --treat-missing-data notBreaching --alarm-actions "$topic"
for _ in $(seq 8); do
    aws cloudwatch put-metric-data --namespace hps --metric-data \
        "MetricName=FailedSearches,Value=1,StorageResolution=1,Dimensions=[{Name=Check,Value=$id}]"
    body=$(aws sqs receive-message --queue-url "$queue" --wait-time-seconds 5 --query 'Messages[0].Body' --output text)
    [ "$body" != None ] && break
done
state=$(aws cloudwatch describe-alarms --alarm-names $id --query 'MetricAlarms[0].StateValue' --output text)
echo "alarm: $state"
echo "notification: $(node -e 'try { const m = JSON.parse(JSON.parse(process.argv[1]).Message); console.log(m.OldStateValue, "->", m.NewStateValue) } catch { console.log("none") }' "$body")"
[ "$state" = ALARM ] && [ "$body" != None ]
