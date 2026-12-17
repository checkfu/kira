import { configDefaults, defineConfig, mergeConfig } from "vitest/config"
import { RERUN_ON_ROOT } from "../../tools/rerun.ts"
import app from "./vite.config.ts"

// Tests compile styles as the app does: a screen under test is the screen that ships.
//
// Each file runs in a worker of its own (`isolate`), so loading the app and its styles again is a
// third of the suite's time. Tried and left: `isolate: false` saved 39% of the slowest of four
// shards (238s to 146s) but let a file see what an earlier one left in the worker: WhiteboardFontsArrive
// failed on the plain run, and TurnDraws on the shuffled one and the late-render one, each passing
// alone. `pool: "threads"` saved nothing (225s for the slowest). Both ran on the same sha, 2026-12-16.
export default mergeConfig(
	app,
	defineConfig({
		test: {
			include: ["test/**/*.test.ts"],
			globalSetup: "../../packages/board/test/nodeVersion.ts",
			forceRerunTriggers: [
				...configDefaults.forceRerunTriggers,
				...RERUN_ON_ROOT,
				new URL("tsconfig.json", import.meta.url).pathname,
			],
		},
	}),
)
