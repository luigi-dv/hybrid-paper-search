import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import { AdjustmentType } from "aws-cdk-lib/aws-applicationautoscaling";
import { Alarm, ComparisonOperator, type IMetric, TreatMissingData } from "aws-cdk-lib/aws-cloudwatch";
import { SnsAction } from "aws-cdk-lib/aws-cloudwatch-actions";
import { GatewayVpcEndpointAwsService, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import { Cluster, FargateService, FargateTaskDefinition, LogDrivers, Protocol } from "aws-cdk-lib/aws-ecs";
import {
    ApplicationLoadBalancer, ApplicationProtocol, HttpCodeElb, HttpCodeTarget, ListenerCertificate,
} from "aws-cdk-lib/aws-elasticloadbalancingv2";
import { PolicyStatement, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import { Schedule, ScheduleExpression } from "aws-cdk-lib/aws-scheduler";
import { EcsRunFargateTask } from "aws-cdk-lib/aws-scheduler-targets";
import { CfnSubscription, Topic } from "aws-cdk-lib/aws-sns";
import { Queue, QueueEncryption } from "aws-cdk-lib/aws-sqs";
import { CfnWebACL, CfnWebACLAssociation } from "aws-cdk-lib/aws-wafv2";
import type { Construct } from "constructs";
import { NEW_PAPERS_TOPIC, PAPERS_QUEUE, REGIONS, REQUESTS_PER_MINUTE, RERANKS_PER_MINUTE, SENTENCES_PER_MINUTE, SUGGESTIONS_PER_MINUTE, ZONES } from "./config";
import type { AppContainer, AppImages } from "./images";

const API_PORT = 3000;
const ML_PORT = 8001;
const ML_URL = `http://localhost:${ML_PORT}`; // containers of one task share localhost
const TASK_SIZE = { cpu: 1024, memoryLimitMiB: 3072 }; // the model needs about 0.8 GB

interface RegionStackProps extends StackProps {
    images: AppImages;
    // The emulator treats its own deliveries from SNS to SQS as unencrypted, and a queue that only accepts
    // encrypted connections refuses them. On AWS they are encrypted, so there the rule stays on.
    emulator?: boolean;
    // Without a certificate the load balancer only speaks HTTP. Good enough for the emulator, not for users.
    certificateArn?: string;
}

// Without this the first tasks start before their subnets have a way out. They cannot download the image,
// and the circuit breaker undoes the whole deployment.
const waitForNetwork = (service: FargateService, { vpc }: Cluster): void => {
    for (const subnet of vpc.privateSubnets) service.node.addDependency(subnet.internetConnectivityEstablished);
};

// Everything one region needs. It never calls another region, so either one can fail alone.
// Not here yet: the search index. The scale test decides between PostgreSQL and OpenSearch.
export class RegionStack extends Stack {
    private readonly emulator: boolean;
    private readonly alarms: Topic;
    private readonly logs: LogGroup;

    constructor(scope: Construct, id: string, props: RegionStackProps) {
        super(scope, id, props);
        this.emulator = props.emulator ?? false;
        this.alarms = new Topic(this, "Alarms");
        this.logs = new LogGroup(this, "Logs", {
            retention: RetentionDays.ONE_MONTH,
            removalPolicy: RemovalPolicy.DESTROY,
        });

        // A NAT gateway per zone, or losing one zone would cut the others off.
        const vpc = new Vpc(this, "Network", {
            maxAzs: ZONES,
            natGateways: ZONES,
            subnetConfiguration: [
                { name: "public", subnetType: SubnetType.PUBLIC, cidrMask: 24 },
                { name: "app", subnetType: SubnetType.PRIVATE_WITH_EGRESS, cidrMask: 22 },
            ],
        });
        vpc.addGatewayEndpoint("S3", { service: GatewayVpcEndpointAwsService.S3 });

        const cluster = new Cluster(this, "Cluster", { vpc });
        const lookups = this.queue("Lookups");
        this.loadBalancer(vpc, this.apiService(cluster, props.images, lookups), props.certificateArn);
        this.ingestion(cluster, props.images);
        this.lookup(cluster, props.images, lookups);
    }

    // Fixed names, so that writing the template never has to ask AWS for the list of zones.
    override get availabilityZones(): string[] {
        return ["a", "b", "c"].map((zone) => `${this.region}${zone}`);
    }

    private container(name: string, app: AppContainer) {
        return {
            ...app,
            logging: LogDrivers.awsLogs({ logGroup: this.logs, streamPrefix: name }),
            stopTimeout: Duration.seconds(30),
        };
    }

    // Beside the program that uses it: no network hop and no extra service to fail. It is not essential,
    // so when it stops the API keeps answering with keyword results while ECS restarts it.
    private addMl(task: FargateTaskDefinition, images: AppImages): void {
        task.addContainer("ml", {
            ...this.container("ml", images.ml),
            portMappings: [{ containerPort: ML_PORT, protocol: Protocol.TCP }],
            essential: false,
            enableRestartPolicy: true,
        });
    }

    private apiService(cluster: Cluster, images: AppImages, lookups: Queue): FargateService {
        const task = new FargateTaskDefinition(this, "Task", TASK_SIZE);

        task.addContainer("api", {
            ...this.container("api", images.api),
            portMappings: [{ containerPort: API_PORT, protocol: Protocol.TCP }],
            environment: { API_HOST: "0.0.0.0", ML_URL, PROXY_HOPS: "1", LOOKUPS_QUEUE_URL: lookups.queueUrl },
        });
        lookups.grantSendMessages(task.taskRole);
        this.addMl(task, images);

        const service = new FargateService(this, "Api", {
            cluster,
            taskDefinition: task,
            desiredCount: ZONES,
            // Start the new tasks before stopping the old ones, and go back by itself when they fail.
            minHealthyPercent: 100,
            maxHealthyPercent: 200,
            circuitBreaker: { rollback: true },
            healthCheckGracePeriod: Duration.seconds(60),
        });
        waitForNetwork(service, cluster);

        service.autoScaleTaskCount({ minCapacity: ZONES, maxCapacity: ZONES * 4 })
            .scaleOnCpuUtilization("Cpu", { targetUtilizationPercent: 60 });
        return service;
    }

    private loadBalancer(vpc: Vpc, service: FargateService, certificateArn?: string): void {
        const balancer = new ApplicationLoadBalancer(this, "LoadBalancer", { vpc, internetFacing: true });
        const listener = certificateArn
            ? balancer.addListener("Https", { port: 443, certificates: [ListenerCertificate.fromArn(certificateArn)] })
            : balancer.addListener("Http", { port: 80 });
        if (certificateArn) balancer.addRedirect(); // HTTP to HTTPS
        this.firewall(balancer);

        const targets = listener.addTargets("Api", {
            port: API_PORT,
            protocol: ApplicationProtocol.HTTP,
            targets: [service.loadBalancerTarget({ containerName: "api", containerPort: API_PORT })],
            // "live", not "ready": during a database outage, replacing every task would not help.
            healthCheck: {
                path: "/health/live",
                interval: Duration.seconds(10),
                timeout: Duration.seconds(5),
                healthyThresholdCount: 2,
                unhealthyThresholdCount: 2,
            },
            deregistrationDelay: Duration.seconds(30),
        });

        const minute = { period: Duration.minutes(1) };
        this.alarm("ApiErrors", "The API answers with errors",
            targets.metrics.httpCodeTarget(HttpCodeTarget.TARGET_5XX_COUNT, { ...minute, statistic: "Sum" }), 5);
        this.alarm("NoAnswer", "The load balancer has no task that answers",
            balancer.metrics.httpCodeElb(HttpCodeElb.ELB_5XX_COUNT, { ...minute, statistic: "Sum" }), 5);
        this.alarm("SlowSearch", "1 in 100 requests takes over a second",
            targets.metrics.targetResponseTime({ ...minute, statistic: "p99" }), 1);
        this.alarm("UnhealthyTasks", "A task has failed its health check for 3 minutes",
            targets.metrics.unhealthyHostCount({ ...minute, statistic: "Maximum" }), 0);

        new CfnOutput(this, "LoadBalancerDns", { value: balancer.loadBalancerDnsName });
        new CfnOutput(this, "LoadBalancerZone", { value: balancer.loadBalancerCanonicalHostedZoneId });
    }

    // Stops one address from using up the service for everyone. It cannot stop thousands of addresses, and
    // people behind one shared address share its limit.
    private firewall(balancer: ApplicationLoadBalancer): void {
        const visibility = (metricName: string): CfnWebACL.VisibilityConfigProperty =>
            ({ metricName, cloudWatchMetricsEnabled: true, sampledRequestsEnabled: false }); // samples show search texts
        const limit = (
            name: string, priority: number, perMinute: number, scopeDownStatement?: CfnWebACL.StatementProperty,
        ): CfnWebACL.RuleProperty => ({
            name,
            priority,
            statement: {
                rateBasedStatement: {
                    limit: perMinute, evaluationWindowSec: 60, aggregateKeyType: "IP", scopeDownStatement,
                },
            },
            action: { block: { customResponse: { responseCode: 429 } } },
            visibilityConfig: visibility(name),
        });

        // The path as it was sent. Written in another way, such as /%73uggest/, it falls under the general limit.
        const path = (positionalConstraint: "STARTS_WITH" | "EXACTLY", searchString: string): CfnWebACL.StatementProperty => ({
            byteMatchStatement: {
                fieldToMatch: { uriPath: {} }, positionalConstraint, searchString, textTransformations: [{ priority: 0, type: "NONE" }],
            },
        });
        const suggestions = path("STARTS_WITH", "/suggest/");
        const sentences = path("EXACTLY", "/search/sentences");

        const firewall = new CfnWebACL(this, "Firewall", {
            scope: "REGIONAL",
            defaultAction: { allow: {} },
            rules: [
                limit("Reranks", 0, RERANKS_PER_MINUTE, {
                    byteMatchStatement: {
                        fieldToMatch: { singleQueryArgument: { Name: "rerank" } },
                        positionalConstraint: "EXACTLY",
                        searchString: "true",
                        textTransformations: [{ priority: 0, type: "URL_DECODE" }],
                    },
                }),
                // Counted apart: the page sends these by itself, and they must not use up the searches.
                limit("Requests", 1, REQUESTS_PER_MINUTE, { notStatement: { statement: { orStatement: { statements: [suggestions, sentences] } } } }),
                limit("Suggestions", 2, SUGGESTIONS_PER_MINUTE, suggestions),
                limit("Sentences", 3, SENTENCES_PER_MINUTE, sentences),
            ],
            visibilityConfig: visibility("Firewall"),
        });
        new CfnWebACLAssociation(this, "FirewallOnLoadBalancer", {
            resourceArn: balancer.loadBalancerArn, webAclArn: firewall.attrArn,
        });
        // When the firewall itself has an outage, searches go on without it.
        balancer.setAttribute("waf.fail_open.enabled", "true");
    }

    // arXiv -> publisher, once a day -> queue -> worker -> index. Each region does this for itself, so a
    // failed region cannot stop the other one from getting new papers. Search never waits for any of it.
    private ingestion(cluster: Cluster, images: AppImages): void {
        const papers = this.queue("Papers", PAPERS_QUEUE);
        // From the lookup worker of any region. The other region subscribes in the global stack.
        papers.addToResourcePolicy(new PolicyStatement({
            principals: [new ServicePrincipal("sns.amazonaws.com")],
            actions: ["sqs:SendMessage"],
            resources: [papers.queueArn],
            conditions: { ArnLike: { "aws:SourceArn": `arn:aws:sns:*:${this.account}:${NEW_PAPERS_TOPIC}` } },
        }));

        const environment = { PAPERS_QUEUE_URL: papers.queueUrl };
        const workerTask = new FargateTaskDefinition(this, "WorkerTask", TASK_SIZE);
        workerTask.addContainer("worker", {
            ...this.container("worker", images.worker),
            environment: { ...environment, SERVICE_NAME: "hps-worker", ML_URL },
        });
        this.addMl(workerTask, images);
        papers.grantConsumeMessages(workerTask.taskRole);
        // One worker is enough: when it dies, the papers wait in the queue until ECS starts another.
        const worker = new FargateService(this, "Worker", {
            cluster,
            taskDefinition: workerTask,
            desiredCount: 1,
            minHealthyPercent: 0,
            circuitBreaker: { rollback: true },
        });
        waitForNetwork(worker, cluster);
        const waiting = papers.metricApproximateNumberOfMessagesVisible({ period: Duration.minutes(1) });
        worker.autoScaleTaskCount({ minCapacity: 1, maxCapacity: 4 }).scaleOnMetric("Waiting", {
            metric: waiting,
            scalingSteps: [{ upper: 100, change: 1 }, { lower: 1000, change: 2 }, { lower: 10_000, change: 4 }],
            adjustmentType: AdjustmentType.EXACT_CAPACITY,
        });

        const publisherTask = new FargateTaskDefinition(this, "PublisherTask", { cpu: 256, memoryLimitMiB: 512 });
        publisherTask.addContainer("publisher", {
            ...this.container("publisher", images.publisher),
            environment: { ...environment, SERVICE_NAME: "hps-publisher" },
        });
        papers.grantSendMessages(publisherTask.taskRole);
        new Schedule(this, "Daily", {
            schedule: ScheduleExpression.cron({ minute: "0", hour: "6" }), // UTC
            target: new EcsRunFargateTask(cluster, { taskDefinition: publisherTask }),
        });

        new CfnOutput(this, "PapersQueueUrl", { value: papers.queueUrl });
    }

    // A user adds a paper -> API -> queue -> does arXiv have it? -> the workers of every region.
    private lookup(cluster: Cluster, images: AppImages, lookups: Queue): void {
        const found = new Topic(this, "NewPapers", { topicName: NEW_PAPERS_TOPIC });
        new CfnSubscription(this, "OwnPapers", {
            topicArn: found.topicArn,
            protocol: "sqs",
            endpoint: this.formatArn({ service: "sqs", resource: PAPERS_QUEUE }),
            rawMessageDelivery: true,
        });

        // A message that SNS cannot deliver is gone, and no queue would show it.
        this.alarm("PapersNotDelivered", "Papers that users added did not reach a queue",
            found.metricNumberOfNotificationsFailed({ period: Duration.minutes(1), statistic: "Sum" }), 0, 1);

        const task = new FargateTaskDefinition(this, "LookupTask", { cpu: 256, memoryLimitMiB: 512 });
        task.addContainer("lookup", {
            ...this.container("lookup", images.lookup),
            environment: {
                SERVICE_NAME: "hps-lookup",
                LOOKUPS_QUEUE_URL: lookups.queueUrl,
                NEW_PAPERS_TOPIC_ARN: found.topicArn,
                // arXiv allows us one request every 3 seconds, all regions together.
                ARXIV_DELAY_MS: String(3000 * REGIONS.length),
            },
        });
        lookups.grantConsumeMessages(task.taskRole);
        found.grantPublish(task.taskRole);
        const service = new FargateService(this, "Lookup", {
            cluster,
            taskDefinition: task,
            // Never two at once, also not during a deployment, because of arXiv's limit.
            desiredCount: 1,
            minHealthyPercent: 0,
            maxHealthyPercent: 100,
            circuitBreaker: { rollback: true },
        });
        waitForNetwork(service, cluster);
    }

    // With a second queue for messages that fail 5 times, and alarms for both.
    private queue(id: string, queueName?: string): Queue {
        const safe = { encryption: QueueEncryption.SQS_MANAGED, enforceSSL: !this.emulator };
        const failed = new Queue(this, `Failed${id}`, { ...safe, retentionPeriod: Duration.days(14) });
        const queue = new Queue(this, id, {
            ...safe,
            queueName,
            visibilityTimeout: Duration.minutes(5), // see EMBED_BATCH_TIMEOUT_MS in the app
            deadLetterQueue: { queue: failed, maxReceiveCount: 5 },
        });
        const minute = { period: Duration.minutes(1), statistic: "Maximum" };
        this.alarm(`${id}Failed`, `${id}: a message failed 5 times`,
            failed.metricApproximateNumberOfMessagesVisible(minute), 0, 1);
        this.alarm(`${id}Late`, `${id}: the oldest message has waited an hour. Is the worker running?`,
            queue.metricApproximateAgeOfOldestMessage(minute), 3600);
        return queue;
    }

    private alarm(id: string, alarmDescription: string, metric: IMetric, threshold: number, minutes = 3): void {
        new Alarm(this, id, {
            alarmDescription, metric, threshold,
            evaluationPeriods: minutes,
            comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
            treatMissingData: TreatMissingData.NOT_BREACHING, // no traffic is not an outage
        }).addAlarmAction(new SnsAction(this.alarms));
    }
}
