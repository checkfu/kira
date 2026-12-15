import { resolve } from "node:path"
import { defineConfig } from "vitest/config"

export default defineConfig({
	resolve: {
		alias: {
			// the runtime's own module does not exist outside it
			"cloudflare:workers": resolve(import.meta.dirname, "test/cloudflare-workers.ts"),
		},
	},
	test: {
		include: ["test/**/*.test.ts"],
		globalSetup: "../../packages/board/test/nodeVersion.ts",
		// the sign-in library is inlined so its import of the runtime's module meets the alias
		server: { deps: { inline: ["@cloudflare/workers-oauth-provider"] } },
	},
})
