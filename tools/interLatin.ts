// The app's own letters for a design drawn on the server, where no page has loaded them:
// `bun tools/interLatin.ts`. It writes apps/server/src/InterLatin.ts from the package the app's pages
// take the same file from, and is run again only when that package moves.
import { readFileSync, writeFileSync } from "node:fs"

const PACKAGE = new URL("../apps/app/node_modules/@fontsource-variable/inter/", import.meta.url)
const bytes = readFileSync(new URL("files/inter-latin-wght-normal.woff2", PACKAGE))
const license = readFileSync(new URL("LICENSE", PACKAGE), "utf8").trim()

writeFileSync(
	new URL("../apps/server/src/InterLatin.ts", import.meta.url),
	`/*
Inter, https://rsms.me/inter. Written by tools/interLatin.ts: change that, not this.

${license}
*/

/** Inter's Latin letters, every weight from 100 to 900: a WOFF2 in base64. */
export const INTER_LATIN =
	"${bytes.toString("base64")}"
`,
)
process.stdout.write(`${bytes.length} bytes of Inter\n`)
