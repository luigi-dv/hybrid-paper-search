#!/bin/bash
# Deploys both regions and the routing to the local emulators, never to AWS. Takes under a minute.
# Needs both emulators: docker compose -f infra/emulator/compose.yml --profile second-region up -d --build
set -euo pipefail
cd "$(dirname "$0")"
export CDK_DEFAULT_ACCOUNT=000000000000
out=cdk.out/emulator; mkdir -p $out
cdk() { npx cdk "$@" -c standIn=true; }

region() { # port, region
    # env.sh stops here if this is not the emulator
    source ../emulator/env.sh "$1" "$2"
    cdk bootstrap "aws://$CDK_DEFAULT_ACCOUNT/$2" -o "$out/$2"
    cdk deploy "Hps-$2" -o "$out/$2" --require-approval never --outputs-file "$out/$2.json"
}
region 9297 eu-west-1 >$out/eu-west-1.log 2>&1 & west=$!
region 9397 eu-central-1 >$out/eu-central-1.log 2>&1 & central=$!
for job in "$west eu-west-1" "$central eu-central-1"; do
    read -r pid name <<<"$job"
    if wait "$pid"; then echo "$name: deployed"; else echo "$name: FAILED"; tail -30 "$out/$name.log"; exit 1; fi
done

# One emulator cannot see the other, so the routing gets the outputs of both, as it would on AWS.
output() { node -p 'Object.values(JSON.parse(require("fs").readFileSync(process.argv[1])))[0][process.argv[2]]' "$out/$1.json" "$2"; }
source ../emulator/env.sh 9297 eu-west-1
if cdk deploy Hps-global -o $out/global --require-approval never \
    --parameters "EuWest1Dns=$(output eu-west-1 LoadBalancerDns)" \
    --parameters "EuWest1Zone=$(output eu-west-1 LoadBalancerZone)" \
    --parameters "EuCentral1Dns=$(output eu-central-1 LoadBalancerDns)" \
    --parameters "EuCentral1Zone=$(output eu-central-1 LoadBalancerZone)" >$out/global.log 2>&1
then echo "global: deployed"; else echo "global: FAILED"; tail -30 $out/global.log; exit 1; fi
