import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import assert from "node:assert/strict";
import { test } from "node:test";
import { REGIONS } from "../lib/config";
import { GlobalStack } from "../lib/GlobalStack";
import { standInImages } from "../lib/images";
import { RegionStack } from "../lib/RegionStack";

const regionTemplate = (region: string, certificateArn?: string) =>
    Template.fromStack(new RegionStack(new App(), "Region", {
        env: { account: "000000000000", region }, images: standInImages(), certificateArn,
    }));

const template = regionTemplate("eu-west-1");

test("every region gets the same stack", () => {
    const [first, ...others] = REGIONS.map((region) =>
        JSON.stringify(regionTemplate(region).toJSON()).replaceAll(region, "REGION"));
    assert.ok(others.length > 0);
    for (const other of others) assert.ok(other === first, "the regions differ");
});

test("the network survives the loss of one zone", () => {
    const zones = Object.values(template.findResources("AWS::EC2::Subnet"))
        .map((subnet) => subnet.Properties.AvailabilityZone);
    assert.equal(new Set(zones).size, 3);
    template.resourceCountIs("AWS::EC2::NatGateway", 3);
});

test("a bad deployment is rolled back, and capacity never drops during one", () => {
    template.hasResourceProperties("AWS::ECS::Service", {
        DesiredCount: 3,
        DeploymentConfiguration: {
            DeploymentCircuitBreaker: { Enable: true, Rollback: true },
            MinimumHealthyPercent: 100,
        },
    });
    template.hasResourceProperties("AWS::ApplicationAutoScaling::ScalableTarget", { MinCapacity: 3 });
});

test("tasks start only after every private subnet has a route out", () => {
    const services = Object.values(template.findResources("AWS::ECS::Service"));
    assert.equal(services.length, 3);
    const routes = Object.keys(template.findResources("AWS::EC2::Route", {
        Properties: { NatGatewayId: Match.anyValue() },
    }));
    assert.equal(routes.length, 3);
    for (const service of services) {
        for (const route of routes) assert.ok(service.DependsOn.includes(route), route);
    }
});

test("the API keeps running when the ML container stops", () => {
    template.hasResourceProperties("AWS::ECS::TaskDefinition", {
        ContainerDefinitions: Match.arrayWith([
            Match.objectLike({ Name: "api", Essential: true }),
            Match.objectLike({ Name: "ml", Essential: false, RestartPolicy: Match.objectLike({ Enabled: true }) }),
        ]),
    });
});

test("only the load balancer is open to the internet", () => {
    const open = Object.values(template.findResources("AWS::EC2::SecurityGroup"))
        .flatMap((group) => group.Properties.SecurityGroupIngress ?? [])
        .filter((rule) => rule.CidrIp === "0.0.0.0/0");
    assert.deepEqual(open.map((rule) => rule.FromPort), [80]);
    template.hasResourceProperties("AWS::ECS::Service", {
        NetworkConfiguration: { AwsvpcConfiguration: { AssignPublicIp: "DISABLED" } },
    });
});

test("one address cannot send too many requests, and even fewer reranks", () => {
    const [firewall] = Object.values(template.findResources("AWS::WAFv2::WebACL"));
    const rules = firewall!.Properties.Rules.map((rule: any) => [
        rule.Statement.RateBasedStatement.Limit,
        rule.Statement.RateBasedStatement.EvaluationWindowSec,
        rule.Action.Block.CustomResponse.ResponseCode,
        rule.Statement.RateBasedStatement.ScopeDownStatement.ByteMatchStatement?.SearchString,
        rule.Statement.RateBasedStatement.ScopeDownStatement.NotStatement?.Statement.OrStatement.Statements.map((s: any) => s.ByteMatchStatement.SearchString),
    ]);
    assert.deepEqual(rules, [
        [10, 60, 429, "true", undefined], [60, 60, 429, undefined, ["/suggest/", "/search/sentences"]],
        [300, 60, 429, "/suggest/", undefined], [60, 60, 429, "/search/sentences", undefined],
    ]);
    template.resourceCountIs("AWS::WAFv2::WebACLAssociation", 1);
});

test("an outage of the firewall does not stop searches", () => {
    template.hasResourceProperties("AWS::ElasticLoadBalancingV2::LoadBalancer", {
        LoadBalancerAttributes: Match.arrayWith([{ Key: "waf.fail_open.enabled", Value: "true" }]),
    });
});

test("papers that keep failing are set aside", () => {
    template.hasResourceProperties("AWS::SQS::Queue", { RedrivePolicy: Match.objectLike({ maxReceiveCount: 5 }) });
});

test("the worker can read the queue but not add to it, and the publisher the other way round", () => {
    const actions = (task: string) => Object.entries(template.findResources("AWS::IAM::Policy"))
        .filter(([id]) => id.startsWith(`${task}TaskRole`))
        .flatMap(([, policy]) => policy.Properties.PolicyDocument.Statement.flatMap((s: { Action: string }) => s.Action));
    assert.ok(actions("WorkerTask").includes("sqs:DeleteMessage"));
    assert.ok(!actions("WorkerTask").includes("sqs:SendMessage"));
    assert.ok(actions("PublisherTask").includes("sqs:SendMessage"));
    assert.ok(!actions("PublisherTask").includes("sqs:DeleteMessage"));
});

test("there is never a second lookup worker, because of arXiv's limit", () => {
    template.hasResourceProperties("AWS::ECS::Service", {
        DesiredCount: 1, DeploymentConfiguration: Match.objectLike({ MaximumPercent: 100, MinimumHealthyPercent: 0 }),
    });
});

test("no queue accepts an unencrypted connection", () => {
    const queues = Object.keys(template.findResources("AWS::SQS::Queue"));
    const refused = Object.values(template.findResources("AWS::SQS::QueuePolicy"))
        .flatMap((policy) => policy.Properties.PolicyDocument.Statement)
        .filter((s) => s.Effect === "Deny" && s.Condition.Bool["aws:SecureTransport"] === "false")
        .map((s) => s.Resource["Fn::GetAtt"][0]);
    assert.deepEqual(refused.sort(), queues.sort());
});

test("a paper found in one region reaches every other region", () => {
    const global = Template.fromStack(new GlobalStack(new App(), "Global", {
        regions: REGIONS, domain: "hps.example", https: false, shareNewPapers: true,
    }));
    const pairs = Object.values(global.findResources("AWS::SNS::Subscription")).map(({ Properties: p }) =>
        `${p.Region} ${JSON.stringify(p.Endpoint).match(/sqs:([\w-]+):/)?.[1]}`);
    assert.deepEqual(pairs.sort(), ["eu-central-1 eu-west-1", "eu-west-1 eu-central-1"]);
});

test("every alarm notifies someone, except the two that scale the worker", () => {
    const topic = Object.keys(template.findResources("AWS::SNS::Topic")).find((id) => id.startsWith("Alarms"));
    const alarms = Object.values(template.findResources("AWS::CloudWatch::Alarm"));
    const silent = alarms.filter((alarm) => !alarm.Properties.AlarmActions.some((a: { Ref: string }) => a.Ref === topic));
    assert.equal(alarms.length, 11);
    assert.deepEqual(silent.map((alarm) => /scaling alarm/i.test(alarm.Properties.AlarmDescription)), [true, true]);
});

test("with a certificate, HTTP only redirects to HTTPS", () => {
    const secure = regionTemplate("eu-west-1", "arn:aws:acm:eu-west-1:000000000000:certificate/x");
    secure.hasResourceProperties("AWS::ElasticLoadBalancingV2::Listener", { Port: 443, Protocol: "HTTPS" });
    secure.hasResourceProperties("AWS::ElasticLoadBalancingV2::Listener", {
        Port: 80, DefaultActions: [Match.objectLike({ Type: "redirect" })],
    });
});

test("each region has a latency record that depends on its own health", () => {
    const global = Template.fromStack(new GlobalStack(new App(), "Global", {
        regions: REGIONS, domain: "hps.example", https: false, shareNewPapers: true,
    }));
    global.resourceCountIs("AWS::Route53::HealthCheck", REGIONS.length);
    for (const region of REGIONS) {
        global.hasResourceProperties("AWS::Route53::RecordSetGroup", {
            RecordSets: Match.arrayWith([
                Match.objectLike({ Region: region, SetIdentifier: region, HealthCheckId: Match.anyValue() }),
            ]),
        });
    }
});
