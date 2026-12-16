// The command line for RewindStep.ts: `bun apps/server/tools/rewind.ts --help`.
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import process from "node:process"
import { parseArgs } from "node:util"
import { requestOf, rewind } from "./RewindStep.ts"

const { values } = parseArgs({
	options: {
		bucket: { type: "string" },
		door: { type: "string" },
		bookmark: { type: "string" },
		at: { type: "string" },
		cf: { type: "string", default: "cf" },
		help: { type: "boolean", default: false },
	},
})
const USAGE = `Takes a workspace's database back to a bookmark, or to a moment in the last thirty days.
Everything written since is gone, except files. The bookmark that undoes it is left in the bucket.

  --bucket <name>     the deployment's files bucket
  --door <url>        the deployment's door address
  --bookmark <text>   a bookmark noted under bookmarks/ in the bucket
  --at <time>         ms since 1970, or a date
  --cf <path>         the cf command, if it is not on the path`
if (values.help || values.bucket === undefined || values.door === undefined) {
	process.stdout.write(`${USAGE}\n`)
	process.exit(values.help ? 0 : 2)
}
const request = requestOf({ bookmark: values.bookmark, at: values.at })
if ("problem" in request) {
	process.stderr.write(`${request.problem}\n`)
	process.exit(2)
}
const door = values.door.replace(/\/+$/, "")
const bucket = values.bucket
const cf = values.cf
const done = await rewind(request.ask, {
	put: async (key, text) => {
		const folder = mkdtempSync(join(tmpdir(), "rewind-"))
		try {
			const file = join(folder, "ask.json")
			writeFileSync(file, text)
			execFileSync(cf, ["r2", "objects", "put", key, "--bucket-name", bucket, "--file", file], {
				stdio: ["ignore", "ignore", "inherit"],
			})
		} finally {
			rmSync(folder, { recursive: true, force: true })
		}
	},
	ask: async () => {
		const response = await fetch(`${door}/rewind`, { method: "POST" })
		return { status: response.status, text: await response.text() }
	},
	pause: (ms) =>
		new Promise((resolve) => {
			setTimeout(resolve, ms)
		}),
	say: (line) => void process.stdout.write(`${line}\n`),
})
process.exit(done ? 0 : 1)
