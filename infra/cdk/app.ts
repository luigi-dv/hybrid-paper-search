import { App, Tags } from "aws-cdk-lib";
import { REGIONS } from "./lib/config";
import { GlobalStack } from "./lib/GlobalStack";
import { realImages, standInImages } from "./lib/images";
import { RegionStack } from "./lib/RegionStack";

const app = new App();
const account = process.env.CDK_DEFAULT_ACCOUNT;
// -c standIn=true: for the emulator, which cannot run our images.
const emulator = app.node.tryGetContext("standIn") === "true";
const images = emulator ? standInImages() : realImages();
// -c certificates='{"eu-west-1":"arn:...","eu-central-1":"arn:..."}': turns on HTTPS.
const certificates: Record<string, string> = JSON.parse(app.node.tryGetContext("certificates") ?? "{}");
const https = REGIONS.every((region) => certificates[region]);

for (const region of REGIONS) {
    new RegionStack(app, `Hps-${region}`, {
        env: { account, region },
        images,
        emulator,
        certificateArn: https ? certificates[region] : undefined,
    });
}

new GlobalStack(app, "Hps-global", {
    env: { account, region: REGIONS[0] },
    regions: REGIONS,
    domain: app.node.tryGetContext("domain"),
    https,
    shareNewPapers: !emulator,
});

Tags.of(app).add("project", "hybrid-paper-search");
