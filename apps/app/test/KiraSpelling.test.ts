import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// kira is spelled lower case wherever it is a word: a screen's words, a refusal, a comment, a doc,
// the site, a test's name. What the language's convention spells with a capital stays (a file
// name, a type, a function: `Kira.ts`, `KiraServer`), and the test reads words, so those need no
// entry here. What is listed is a place that still says the capital, and why.

const ROOT = new URL("../../../", import.meta.url).pathname

/** The name as a word: not part of an identifier, a file name or a path. */
const WORD = /(?:(?<![\w./-])|(?<=\\[nrt]))Kira(?!\w|\.(?:ts|tsx|js|json|md)\b)/u

/** Files that keep the capital as a whole, with the reason. */
const WHOLE: ReadonlyMap<string, string> = new Map([
	["apps/app/test/KiraSpelling.test.ts", "this test names the old spelling"],
	[
		"packages/board/src/Tables.ts",
		"migrations are frozen by digest (Migrations.test.ts): their text cannot change once merged",
	],
	[
		"packages/board/test/HostedDefault.test.ts",
		"the migration's test starts from a board as it was before the rename",
	],
])

/** Lines, anywhere, that keep the capital: what is stored or already sent under that spelling. */
const KEPT_EVERYWHERE: ReadonlyArray<RegExp> = [
	// markers read back from stored messages and sessions: a message from before keeps its mark
	/\[From Kira/u,
	/Kira run: /u,
	// names the agents' host holds for what was made there, and finds by name
	/Kira door|Kira bot: |Kira chat app: |Kira project: |Kira · |Kira Code \(/u,
]

/** Lines of one file that keep the capital. */
const KEPT_IN: ReadonlyMap<string, ReadonlyArray<RegExp>> = new Map([
	// the stack's and the sign-in application's names are deployed resources
	// the bridge's type is named Kira, as the language spells a type: the test names it
	[
		"apps/connector/test/AcpBridge.test.ts",
		[/import type \{ Bridge, BridgeOptions, Kira, KiraError/u, /Partial<Kira>/u],
	],
	["alchemy.run.ts", [/^\t"Kira",$/u, /name: "Kira",$/u, /"Kira-SignIn-/u]],
	// the connector's line to the server is a type called Kira
	["apps/connector/src/Bridge.ts", [/export interface Kira \{/u, /kira: Kira,/u]],
	["apps/connector/src/Line.ts", [/import type \{ Kira,/u, /\): Kira &/u]],
	// the Mac app is named Kira where macOS and Swift name it: its bundle, disk image, icons and product
	[".github/workflows/desktop.yml", [/--product Kira$/u]],
	[
		"tools/desktop-build.ts",
		[/Kira\.(?:app|dmg|iconset)/u, /"--product", "Kira"\]$/u, /"--show-bin-path"\), "Kira"\),$/u],
	],
	// a test that an address is matched whatever its case
	["apps/server/test/AutomationKnows.test.ts", [/Kira\+/u]],
])

const TEXT = /\.(?:ts|tsx|md|yml|yaml|astro|html|css|tla|json)$/u

const tracked = execFileSync("git", ["-C", ROOT, "ls-files", "-z"], { encoding: "utf8" })
	.split("\0")
	.filter((path) => TEXT.test(path))

describe("the name", () => {
	it("is looked for in the repository's files", () => {
		assert.isAbove(tracked.length, 1000)
	})

	it("is spelled kira wherever it is a word, but where a listed reason keeps the capital", () => {
		const found: Array<string> = []
		for (const path of tracked) {
			if (WHOLE.has(path)) {
				continue
			}
			const kept = [...KEPT_EVERYWHERE, ...(KEPT_IN.get(path) ?? [])]
			readFileSync(`${ROOT}${path}`, "utf8")
				.split("\n")
				.forEach((line, index) => {
					if (WORD.test(line) && !kept.some((each) => each.test(line))) {
						found.push(`${path}:${index + 1}: ${line.trim().slice(0, 100)}`)
					}
				})
		}
		assert.deepStrictEqual(found, [])
	})

	it("is caught by the test: a word in a string, a comment and a regular expression", () => {
		for (const line of [
			'"Outside Kira"',
			"// kira runs it; Kira's own",
			"/in Kira/u",
			String.raw`a\nKira here`,
		]) {
			assert.isTrue(WORD.test(line), line)
		}
		for (const line of ['import x from "./Kira.ts"', "KiraServer"]) {
			assert.isFalse(WORD.test(line), line)
		}
	})
})
