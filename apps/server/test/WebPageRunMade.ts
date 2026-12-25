import { fileURLToPath } from "node:url"
import { rolldown } from "rolldown"

/** apps/server/src/WebPageRun.ts as it should be: board's WebPageScript.ts as one small script. */
export const webPageRun = async (): Promise<string> => {
	const bundle = await rolldown({
		input: fileURLToPath(new URL("../../../packages/board/src/WebPageScript.ts", import.meta.url)),
		platform: "browser",
	})
	const { output } = await bundle.generate({ format: "es", minify: true })
	const [{ code }] = output
	// in the quotes the formatter would choose, which are those the script has fewer of
	const text = code
		.trim()
		.replaceAll("\\", String.raw`\\`)
		.replaceAll("'", String.raw`\'`)
		.replaceAll("\n", String.raw`\n`)
	return `/* Written by tools/webPageScript.ts from packages/board/src/WebPageScript.ts: change that, not this. */

/** What lays a page of another site out, as a module's text. */
export const WEB_PAGE_RUN =
	'${text}'
`
}
