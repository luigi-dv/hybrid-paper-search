import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

// The browser calls /chat on its own address, so the API needs no CORS rules.
const proxy = { "/chat": process.env.API_URL ?? "http://localhost:3000" };

export default defineConfig({
    // Plain files, so no second server has to run.
    plugins: [sveltekit({ adapter: adapter() })],
    server: { proxy },
    preview: { proxy },
});
