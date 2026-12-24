import stylex from "@stylexjs/unplugin"
import type { Plugin } from "vite"
import { defineConfig } from "vite"

const compiler: unknown = stylex.vite({
	devMode: "full",
	useCSSLayers: true,
	lightningcssOptions: { targets: {} },
})
if (
	typeof compiler !== "object" ||
	compiler === null ||
	!("name" in compiler) ||
	typeof compiler.name !== "string"
) {
	throw new Error("StyleX did not return a Vite plugin.")
}
const styleCompiler: Plugin = { ...compiler, name: compiler.name }

export default defineConfig({
	plugins: [styleCompiler],
	// SEEN: a page asked for while a stage with no cache starts could wait for ever. The style compiler
	// loads what a module imports before it answers for the module, and by default Vite holds the
	// packages it bundles until every module has been answered for: each waits for the other
	optimizeDeps: { holdUntilCrawlEnd: false },
})
