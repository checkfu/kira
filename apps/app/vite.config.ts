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

export default defineConfig({ plugins: [styleCompiler] })
