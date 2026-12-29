// The command line for RewindStep.ts: `bun apps/server/tools/rewind.ts --help`.
import process from "node:process"
import { parseArgs } from "node:util"
import { cfBucket, orStopped, rewindWorld } from "./CfWorld.ts"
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
  --at <time>         ms since 1970, YYYY-MM-DD (UTC), or an ISO time with Z or an offset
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
const done = await orStopped(() =>
	rewind(request.ask, rewindWorld(cfBucket(values.cf, values.bucket), door)),
)
if (done) {
	process.stdout.write(
		"Next: open kira and look over what changed last. To take this back, run this again with the bookmark noted under bookmarks/ as <time>-before-rewind.txt. A version of kira newer than this bookmark upgrades the database again when it is deployed.\n",
	)
}
process.exit(done ? 0 : 1)
