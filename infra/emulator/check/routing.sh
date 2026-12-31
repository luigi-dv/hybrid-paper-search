#!/bin/bash
# Route 53 must send a user to the nearest region (us-east-1), and to the other one when that region fails.
set -euo pipefail
source "$(dirname "$0")/../env.sh"
id=check-$RANDOM; name=search.$id.example

zone=$(aws route53 create-hosted-zone --name $id.example --caller-reference $id --query HostedZone.Id --output text)
# Inverted and pointed at a name that does not exist: healthy now, and unhealthy when the inversion is removed.
health=$(aws route53 create-health-check --caller-reference $id --query HealthCheck.Id --output text --health-check-config \
    '{"FullyQualifiedDomainName":"nothing.invalid","Port":80,"Type":"HTTP","ResourcePath":"/","RequestInterval":10,"FailureThreshold":1,"Inverted":true}')
record() { echo "{\"Action\":\"CREATE\",\"ResourceRecordSet\":{\"Name\":\"$name\",\"Type\":\"A\",\"TTL\":60,\"SetIdentifier\":\"$1\",\"Region\":\"$1\",\"ResourceRecords\":[{\"Value\":\"$2\"}]${3:-}}}"; }
aws route53 change-resource-record-sets --hosted-zone-id "$zone" --change-batch \
    "{\"Changes\":[$(record us-east-1 192.0.2.1 ",\"HealthCheckId\":\"$health\""),$(record eu-west-1 192.0.2.2)]}" >/dev/null

# The emulator answers as if the user were in us-east-1. It accepts a user's address (--resolver-ip) but
# does not look up where it is, so a user in Europe cannot be tested here.
ask() { aws route53 test-dns-answer --hosted-zone-id "$zone" --record-name $name --record-type A --query 'RecordData[0]' --output text; }
near=$(ask)
echo "both regions up: user near us-east-1 -> $near"

aws route53 update-health-check --health-check-id "$health" --no-inverted >/dev/null
start=$SECONDS
for _ in $(seq 20); do after=$(ask); [ "$after" = 192.0.2.2 ] && break; sleep 2; done
echo "us-east-1 down: the same user -> $after after $((SECONDS - start)) s (the emulator's time, not AWS's)"
[ "$near $after" = "192.0.2.1 192.0.2.2" ]
