import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

// The browser calls the API on its own address, so the API needs no CORS rules.
const target = process.env.API_URL ?? "http://localhost:3000";
const proxy = { "/search": target, "/suggest": target, "/chat": target, "/papers": target, "/health": target };

// Draws the formulas. Chosen when the page is built, so that readers download only this one.
const RENDERERS = ["temml", "katex"];
const renderer = process.env.MATH_RENDERER || "temml";
if (!RENDERERS.includes(renderer)) throw new Error(`MATH_RENDERER is "${renderer}". Use ${RENDERERS.join(" or ")}.`);

export default defineConfig({
    // Plain files, so no second server has to run.
    plugins: [sveltekit({ adapter: adapter() })],
    define: { __MATH_RENDERER__: JSON.stringify(renderer) },
    server: { proxy },
    preview: { proxy },
});
