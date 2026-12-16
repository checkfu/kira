// The rehearsal of KIR-539's rewind, run by whoever deployed a throwaway stage:
// `bun apps/server/tools/rehearse-rewind.ts --help`. It deploys and destroys nothing.
import process from "node:process"
import { parseArgs } from "node:util"
import { cfBucket, rewindWorld } from "./CfWorld.ts"
import { doorCall } from "./DoorCall.ts"
import { refusalFor, rehearse, upgradeNoted } from "./RehearseRewind.ts"
import type { RehearsalWorld } from "./RehearseRewind.ts"

const { values } = parseArgs({
	options: {
		stage: { type: "string" },
		bucket: { type: "string" },
		door: { type: "string" },
		bot: { type: "boolean", default: false },
		"upgrade-only": { type: "boolean", default: false },
		cf: { type: "string", default: "cf" },
		help: { type: "boolean", default: false },
	},
})
const USAGE = `Rehearses a rewind on a throwaway stage: seeds a few issues and a doc, changes and
deletes some, rewinds to before the changes, checks they are back, then goes forward again
with the undo bookmark and checks the changes are there. Prints PASS or FAIL for each step.

  --stage <name>    the stage, rewind539 or rehearsal_rewind539: anything else is refused
  --bucket <name>   its files bucket; its name must carry the stage's
  --door <url>      its door address; its host must carry the stage's
  --bot             call /bot/mcp with a bot's key, not /mcp with a sign-in's token
  --upgrade-only    only check a bookmark was noted before a table step (a deploy that had one)
  --cf <path>       the cf command, if it is not on the path

The caller's token (or the bot's key) is read from KIRA_REHEARSAL_TOKEN and never printed.`
if (
	values.help ||
	values.stage === undefined ||
	values.bucket === undefined ||
	values.door === undefined
) {
	process.stdout.write(`${USAGE}\n`)
	process.exit(values.help ? 0 : 2)
}
const door = values.door.replace(/\/+$/, "")
const refused = refusalFor({ stage: values.stage, door, bucket: values.bucket })
if (refused !== undefined) {
	process.stderr.write(`${refused}\n`)
	process.exit(2)
}
const token = process.env["KIRA_REHEARSAL_TOKEN"] ?? ""
if (token === "" && !values["upgrade-only"]) {
	process.stderr.write("Set KIRA_REHEARSAL_TOKEN to the caller's token.\n")
	process.exit(2)
}

const call = doorCall(`${door}${values.bot ? "/bot/mcp" : "/mcp"}`, token)

const bucket = cfBucket(values.cf, values.bucket)
const world: RehearsalWorld = {
	...rewindWorld(bucket, door),
	call,
	read: bucket.read,
	keys: bucket.keys,
	now: () => Date.now(),
}
process.exit((await (values["upgrade-only"] ? upgradeNoted(world) : rehearse(world))) ? 0 : 1)
