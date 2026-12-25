// The agents' service, driven the way kira uses it, against a stage: `bun apps/server/tools/agents-canary.ts --help`.
// It deploys and destroys nothing.
import process from "node:process"
import { parseArgs } from "node:util"
import { BotChats, ChannelThread, Channels, CodeList, CodeGet } from "@kira/board/Api"
import { namedChatId } from "@kira/board/BotTasks"
import { Effect, Layer } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { RpcClient, RpcGroup, RpcSerialization } from "effect/rpc"
import { canary, completed, exitOf } from "./AgentsCanary.ts"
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
moved to: a bot answers in a channel, a hosted session writes two files, the second turn
is put back, and the first is forked. Prints PASS, FAIL or SKIP for each flow.

  --app <url>       the stage's app address (its pages and /api routes)
  --door <url>      the stage's door address
  --channel <name>  a channel on that stage the bot may be asked in
  --bot <id>        bot identity, agent_ followed by 32 hex digits

KIRA_CANARY_TOKEN   the caller's door token (read here, never printed)
KIRA_CANARY_COOKIE  a signed-in person's cookie for the app, as name=value (read here, never
                    printed); without it all flows are SKIP before any paid work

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
const origin = new URL(appAt).origin
const reads = RpcGroup.make(Channels, ChannelThread, BotChats, CodeList, CodeGet)
const protocol = RpcClient.layerProtocolHttp({
	url: appAt + "/api/rpc",
	transformClient: (client) =>
		HttpClient.mapRequest(client, (request) =>
			request.pipe(
				HttpClientRequest.setUrl(appAt + "/api/rpc"),
				HttpClientRequest.setHeaders({ cookie, origin }),
			),
		),
}).pipe(Layer.provide([RpcSerialization.layerNdjson, FetchHttpClient.layer]))
const owner = Effect.gen(function* () {
	const client = yield* RpcClient.make(reads)
	const run = Effect.runPromiseWith(yield* Effect.context<never>())
	return {
		channel: (name) =>
			run(
				Effect.map(
					client.Channels({}),
					(rows) => rows.find((row) => row.title === name && !row.direct)?.id,
				),
			),
		thread: (id, message) => run(client.ChannelThread({ id, message })),
		started: (bot, at) =>
			run(
				Effect.map(client.BotChats({ bot }), (rows) =>
					// an app wrote it, so the bot is woken as by anyone but its person
					rows.some((row) => row.id === namedChatId(bot, at, false) && row.run !== null),
				),
			),
		approved: (title, prompt) =>
			run(
				Effect.gen(function* () {
					const page = yield* client.CodeList({ filter: {}, take: 100 })
					const matches = page.entries.filter((row) => row.title === title && row.machine === null)
					if (matches.length !== 1 || !matches[0]) {
						return undefined
					}
					const { session } = yield* client.CodeGet({ id: matches[0].id })
					return session.prompt === prompt ? session.id : undefined
				}),
			),
	} satisfies NonNullable<CanaryStage["owner"]>
})

const api: NonNullable<CanaryStage["api"]> = async (method, path, body) => {
	const response = await fetch(`${appAt}${path}`, {
		method,
		redirect: "error",
		signal: AbortSignal.timeout(30_000),
		headers: {
			cookie,
			origin,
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
const events: NonNullable<CanaryStage["events"]> = async (session, within, after, prompt) => {
	const abort = new AbortController()
	const timer = setTimeout(() => abort.abort(), within)
	const seen: Array<Record<string, never>> = []
	try {
		const response = await fetch(`${appAt}/api/code/sessions/${session}/feed?after=${after}`, {
			redirect: "error",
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
						if (completed(seen, after, prompt)) {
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

const result = await Effect.runPromise(
	Effect.gen(function* () {
		const stage: CanaryStage = {
			owner: cookie === "" ? null : yield* owner,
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
		return yield* Effect.promise(() => canary(stage, { channel, bot }))
	}).pipe(Effect.scoped, Effect.provide(protocol)),
)
process.exit(exitOf(result))
