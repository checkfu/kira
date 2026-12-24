// The icons a design offers, written from the package they come in: `bun tools/icons.ts <version>`.
// It writes packages/board/src/IconSet.ts, one line an icon, and never runs again by itself: the set
// is as pinned as the file is.
import { Schema } from "effect"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

/** The most search words kept for an icon, after its name: past these they are guesses. */
const WORDS = 10

const version = process.argv[2]
if (version === undefined || !/^\d+\.\d+\.\d+$/u.test(version)) {
	throw new Error("Say which version of lucide-static: bun tools/icons.ts 1.96.0")
}
const at = mkdtempSync(join(tmpdir(), "kira-icons-"))
execFileSync("npm", ["pack", `lucide-static@${version}`, "--silent"], { cwd: at })
execFileSync("tar", ["-xzf", `lucide-static-${version}.tgz`], { cwd: at })
const read = (name: string) => readFileSync(join(at, "package", name), "utf8")
const shapes = Schema.decodeUnknownSync(
	Schema.fromJsonString(
		Schema.Record(
			Schema.String,
			Schema.Array(Schema.Tuple([Schema.String, Schema.Record(Schema.String, Schema.String)])),
		),
	),
)(read("icon-nodes.json"))
const tags = Schema.decodeUnknownSync(
	Schema.fromJsonString(Schema.Record(Schema.String, Schema.Array(Schema.String))),
)(read("tags.json"))

const lines = Object.entries(shapes)
	.toSorted(([one], [other]) => (one < other ? -1 : 1))
	.map(([name, parts]) => {
		const words = (tags[name] ?? []).filter((word) => /^[\w &'-]+$/u.test(word)).slice(0, WORDS)
		const body = parts
			.map(([tag, attributes]) => {
				const kept = Object.entries(attributes).filter(([key]) => {
					// a dot no wider than its own line, filled again: the line alone draws it, and takes a color
					if (key === "fill" && Number(attributes["r"] ?? 9) > 1) {
						throw new Error(`${name} has a filled shape, which its line's color would not reach`)
					}
					return key !== "fill"
				})
				return `<${tag} ${kept.map(([key, value]) => `${key}="${value}"`).join(" ")}/>`
			})
			.join("")
		if (/[`\\|\n]|\$\{/u.test(`${name}${body}`)) {
			throw new Error(`${name} can't be written in a line`)
		}
		return `${name}|${words.join(",")}|${body}`
	})

writeFileSync(
	new URL("../packages/board/src/IconSet.ts", import.meta.url),
	`/*
Lucide ${version}, https://lucide.dev. Written by tools/icons.ts: change that, not this.

${read("LICENSE").trim()}
*/

/** Each icon on a line: its name, words it is found by, and its shapes on a 24 by 24 box. */
export const ICON_SET = \`${lines.join("\n")}\`
`,
)
process.stdout.write(`${lines.length} icons of Lucide ${version}\n`)
