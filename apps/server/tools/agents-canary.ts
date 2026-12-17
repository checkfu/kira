// The agents' service, driven the way kira uses it, against a stage: `bun apps/server/tools/agents-canary.ts --help`.
// It deploys and destroys nothing.
import process from "node:process"
import { parseArgs } from "node:util"
import { canary, exitOf } from "./AgentsCanary.ts"
import type { CanaryStage, Reply } from "./AgentsCanary.ts"
import { doorCall } from "./DoorCall.ts"

const { values } = parseArgs({
	options: {
		app: { type: "string" },
		door: { type: "string" },
		channel: { type: "string" },
		bot: { type: "string" },
		help: { type: "boolean", default: false },
	},
})
const USAGE = `Drives the agents' service as kira uses it, on a stage that runs the release kira is
moved to: a bot answers in a channel, a hosted session writes a file and Files lists it, the files
are put back, and a session is forked. Prints PASS, FAIL or SKIP for each flow.

  --app <url>       the stage's app address (its pages and /api routes)
  --door <url>      the stage's door address
  --channel <name>  a channel on that stage the bot may be asked in
  --bot <name>      a bot on that stage, as it is mentioned

KIRA_CANARY_TOKEN   the caller's door token (read here, never printed)
KIRA_CANARY_COOKIE  a signed-in person's cookie for the app, as name=value (read here, never
                    printed); without it files, put back and fork are SKIP

Exits 0 when every flow passed, 1 when one failed, 3 when none failed but one was skipped.`
const { app, door, channel, bot } = values
if (
	values.help ||
	app === undefined ||
	door === undefined ||
	channel === undefined ||
	bot === undefined
) {
	process.stdout.write(`${USAGE}\n`)
	process.exit(values.help ? 0 : 2)
}
const token = process.env["KIRA_CANARY_TOKEN"] ?? ""
const cookie = process.env["KIRA_CANARY_COOKIE"] ?? ""
if (token === "") {
	process.stderr.write("Set KIRA_CANARY_TOKEN to the caller's door token.\n")
	process.exit(2)
}
const appAt = app.replace(/\/+$/u, "")

const api: NonNullable<CanaryStage["api"]> = async (method, path, body) => {
	const response = await fetch(`${appAt}${path}`, {
		method,
		headers: {
			cookie,
			...(body === undefined ? {} : { "content-type": "application/json" }),
		},
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
	})
	const text = await response.text()
	let parsed: Reply["body"]
	try {
		parsed = JSON.parse(text)
	} catch {
		parsed = undefined
	}
	return { status: response.status, body: parsed }
}

/** A session's feed: server-sent events, read until a turn has ended or the time is up. */
const events: NonNullable<CanaryStage["events"]> = async (session, within) => {
	const abort = new AbortController()
	const timer = setTimeout(() => abort.abort(), within)
	const seen: Array<Record<string, never>> = []
	try {
		const response = await fetch(`${appAt}/api/code/sessions/${session}/feed?after=0`, {
			headers: { cookie, accept: "text/event-stream" },
			signal: abort.signal,
		})
		const reader = response.body?.getReader()
		const decoder = new TextDecoder()
		let rest = ""
		while (reader !== undefined) {
			const chunk = await reader.read()
			if (chunk.done) {
				break
			}
			rest += decoder.decode(chunk.value, { stream: true })
			const lines = rest.split("\n")
			rest = lines.pop() ?? ""
			for (const line of lines.filter((each) => each.startsWith("data:"))) {
				try {
					const item = JSON.parse(line.slice(5).trim())
					if (item?._tag === "Event") {
						seen.push(item.event)
						if (
							item.event.type === "session.status_idle" &&
							item.event.text !== "requires_action"
						) {
							abort.abort()
						}
					}
				} catch {
					// a line that is not an item says nothing
				}
			}
		}
	} catch {
		// the feed was ended by the time, or by its turn having ended: what was seen is what there is
	} finally {
		clearTimeout(timer)
	}
	return seen
}

const stage: CanaryStage = {
	door: doorCall(`${door.replace(/\/+$/u, "")}/mcp`, token),
	api: cookie === "" ? null : api,
	events: cookie === "" ? null : events,
	sleep: (ms) =>
		new Promise((resolve) => {
			setTimeout(resolve, ms)
		}),
	now: () => Date.now(),
	say: (line) => process.stdout.write(`${line}\n`),
}
process.exit(exitOf(await canary(stage, { channel, bot })))
