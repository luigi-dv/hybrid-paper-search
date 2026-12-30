import { ContainerImage } from "aws-cdk-lib/aws-ecs";
import { Platform } from "aws-cdk-lib/aws-ecr-assets";
import { fileURLToPath } from "node:url";

export interface AppContainer {
    image: ContainerImage;
    entryPoint?: string[];
    command?: string[];
}

export interface AppImages {
    api: AppContainer;
    worker: AppContainer;
    publisher: AppContainer;
    lookup: AppContainer;
    ml: AppContainer;
}

const root = fileURLToPath(new URL("../../..", import.meta.url));

// The API, the worker and the publisher are one image with different commands.
const run = (image: ContainerImage, file: string): AppContainer => ({ image, command: ["npx", "tsx", file] });
const app = ContainerImage.fromAsset(root, { platform: Platform.LINUX_AMD64 });

export const realImages = (): AppImages => ({
    api: run(app, "src/server.ts"),
    worker: run(app, "src/worker.ts"),
    publisher: run(app, "src/publish.ts"),
    lookup: run(app, "src/lookup.ts"),
    ml: { image: ContainerImage.fromAsset(`${root}/ml`, { platform: Platform.LINUX_AMD64 }) },
});

// The emulator cannot run our images (see infra/emulator/check/service.sh), so the API becomes a tiny
// server that only says "ok". This tests the infrastructure, NOT our code.
const image = ContainerImage.fromRegistry("public.ecr.aws/docker/library/node:24-slim");
const answering: AppContainer = {
    image,
    entryPoint: ["node"],
    command: ["-e", 'require("http").createServer((req, res) => { console.log(req.url); res.end("ok"); }).listen(3000);'],
};
// The emulator runs at most 8 programs and reports the others as healthy without starting them.
// Nothing calls these containers there, so they do not take a place.
const idle: AppContainer = { image, entryPoint: ["sleep"], command: ["infinity"] };

export const standInImages = (): AppImages => ({ api: answering, worker: idle, publisher: idle, lookup: idle, ml: idle });
