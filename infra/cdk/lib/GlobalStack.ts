import { CfnOutput, CfnParameter, Stack, type StackProps } from "aws-cdk-lib";
import { CfnHealthCheck, CfnRecordSetGroup, PublicHostedZone } from "aws-cdk-lib/aws-route53";
import { CfnSubscription } from "aws-cdk-lib/aws-sns";
import type { Construct } from "constructs";
import { NEW_PAPERS_TOPIC, PAPERS_QUEUE } from "./config";

interface GlobalStackProps extends StackProps {
    regions: string[];
    domain: string;
    https: boolean;
    // False on the emulator: each region is a separate one there, and they cannot reach each other.
    shareNewPapers: boolean;
}

// "eu-west-1" -> "EuWest1", because parameter names allow only letters and numbers.
export const regionId = (region: string): string =>
    region.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");

// Everything that connects the regions. Deployed after them.
// Sends each user to the region with the lowest latency, and away from one that is not ready.
// The load balancers are parameters, so this stack does not need the regions to be up to change.
export class GlobalStack extends Stack {
    constructor(scope: Construct, id: string, { regions, domain, https, shareNewPapers, ...props }: GlobalStackProps) {
        super(scope, id, props);
        const zone = new PublicHostedZone(this, "Zone", { zoneName: domain });

        const recordSets = regions.map((region): CfnRecordSetGroup.RecordSetProperty => {
            const name = regionId(region);
            const dns = new CfnParameter(this, `${name}Dns`, { description: `Load balancer in ${region}` });
            const dnsZone = new CfnParameter(this, `${name}Zone`, { description: `Its hosted zone in ${region}` });

            const health = new CfnHealthCheck(this, `${name}Health`, {
                healthCheckConfig: {
                    type: https ? "HTTPS" : "HTTP",
                    port: https ? 443 : 80,
                    fullyQualifiedDomainName: dns.valueAsString,
                    // "ready", not "live": a region without its database must not receive users.
                    resourcePath: "/health/ready",
                    requestInterval: 10,
                    failureThreshold: 3,
                },
            });
            return {
                name: `search.${domain}`,
                type: "A",
                region,
                setIdentifier: region,
                healthCheckId: health.attrHealthCheckId,
                aliasTarget: {
                    dnsName: dns.valueAsString,
                    hostedZoneId: dnsZone.valueAsString,
                    evaluateTargetHealth: true,
                },
            };
        });
        new CfnRecordSetGroup(this, "Records", { hostedZoneId: zone.hostedZoneId, recordSets });
        // A paper found in one region also goes to the queue of every other region.
        for (const from of shareNewPapers ? regions : []) {
            for (const to of regions.filter((region) => region !== from)) {
                new CfnSubscription(this, `${regionId(from)}To${regionId(to)}`, {
                    topicArn: this.formatArn({ service: "sns", region: from, resource: NEW_PAPERS_TOPIC }),
                    region: from,
                    protocol: "sqs",
                    endpoint: this.formatArn({ service: "sqs", region: to, resource: PAPERS_QUEUE }),
                    rawMessageDelivery: true,
                });
            }
        }
        new CfnOutput(this, "ZoneId", { value: zone.hostedZoneId });
    }
}
