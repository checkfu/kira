import { defineConfig, mergeConfig } from "vitest/config"
import app from "./vite.config.ts"

// Tests compile styles as the app does: a screen under test is the screen that ships.
export default mergeConfig(
	app,
	defineConfig({
		test: {
			include: ["test/**/*.test.ts"],
			globalSetup: "../../packages/board/test/nodeVersion.ts",
		},
	}),
)
