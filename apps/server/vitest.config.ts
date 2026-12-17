import { configDefaults, defineConfig } from "vitest/config"
import { RERUN_ON_ROOT } from "../../tools/rerun.ts"

export default defineConfig({
	test: {
		include: ["test/**/*.test.ts"],
		testTimeout: 60_000,
		globalSetup: "../../packages/board/test/nodeVersion.ts",
		forceRerunTriggers: [
			...configDefaults.forceRerunTriggers,
			...RERUN_ON_ROOT,
			new URL("tsconfig.json", import.meta.url).pathname,
		],
	},
})
