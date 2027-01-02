# Infrastructure

AWS infrastructure in CDK, deployed to [AWS Emulator](https://github.com/aws/aws-emulator) on a laptop. No AWS account is used.

![Two regions behind Route 53. Each has a load balancer, API tasks in three zones, queues and alarms.](../docs/infrastructure.svg)

Interactive version: open `docs/infrastructure.html` in a browser.

- `cdk/lib/RegionStack.ts`: everything one region needs. Ireland and Frankfurt get the same stack.
  A firewall (WAF) limits each address to 60 requests per minute, 10 of them with reranking. Suggestions (300)
  and the sentences marked in results (60) are counted apart.
  Suggestions while typing are counted apart, up to 300.
- `cdk/lib/GlobalStack.ts`: Route 53. Sends users to the fastest healthy region.
- `emulator/`: one emulator per region, and checks that break things on purpose.

```sh
docker compose -f infra/emulator/compose.yml --profile second-region up -d --build
(cd infra/cdk && npm ci)
infra/cdk/deploy-emulator.sh          # both regions and the routing, about 40 s
infra/emulator/check/region.sh        # stops a whole region
infra/emulator/check/all.sh           # queue, alarm, routing, killed task
docker compose -f infra/emulator/compose.yml --profile second-region down
```

To deploy a change to the API tasks, delete the stacks first: an update runs old and new tasks side by side, which is more
than the 8 programs the emulator allows.

The emulator cannot run our API image, so the deployment uses a small stand-in server. It proves that the
definitions work together, not that our API runs on AWS. The search index is not defined yet, so a real
region would not become ready.

## Load papers through the queues

With the stacks deployed, the database and the ML service running, and `.env` set:

```sh
source infra/emulator/env.sh
id() { aws cloudformation describe-stack-resources --stack-name Hps-eu-west-1 --output text \
  --query "StackResources[?ResourceType=='$1' && starts_with(LogicalResourceId,'$2')].PhysicalResourceId|[0]"; }
export PAPERS_QUEUE_URL=$(id AWS::SQS::Queue Papers) LOOKUPS_QUEUE_URL=$(id AWS::SQS::Queue Lookups)
export NEW_PAPERS_TOPIC_ARN=$(id AWS::SNS::Topic NewPapers)

npm run queue    # 300 new papers from arXiv into the queue
npm run worker   # embeds and saves them, Ctrl+C to stop
npm run lookup   # checks the papers that users add with POST /papers
npm run dev      # the API, in a terminal with the same variables
```
