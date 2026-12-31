import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

// The browser calls the API on its own address, so the API needs no CORS rules.
const target = process.env.API_URL ?? "http://localhost:3000";
const proxy = { "/search": target, "/suggest": target, "/chat": target, "/papers": target, "/health": target };

export default defineConfig({
    // Plain files, so no second server has to run.
    plugins: [sveltekit({ adapter: adapter() })],
    server: { proxy },
    preview: { proxy },
});
