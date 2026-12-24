// Saves a real conversation with a bot as a script the tests play: `bun run bots:save --help`.
import { readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { NodeRuntime } from "@effect/platform-node"
import { Config, Console, Effect, Schema } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { TestClock } from "effect/testing"
import { StoredEvent } from "../src/CheckfuEvents.ts"
import { BotScript, played } from "../test/BotScript.ts"
import { scriptOf } from "./ScriptOf.ts"

const USAGE = `Saves a conversation with a bot as apps/server/test/stories/<name>.json, which the tests play.

  bun run bots:save <session> <name>             read from the agent service: CHECKFU_URL, CHECKFU_API_KEY
  bun run bots:save --from <file> <name>         or from a file of its events, a JSON list, oldest first
  --expect <n>=<done or a refusal>               what the nth call should have come to: the story
                                                 fails until it does. May be given more than once

Issues are numbered anew, ids are taken out and the words are scrubbed of keys, addresses and query
strings. Names and what was said stay: read the file before you commit it.`

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		from: { type: "string" },
		expect: { type: "string", multiple: true, default: [] },
		help: { type: "boolean", default: false },
	},
})
const Events = Schema.Array(StoredEvent)
const Page = Schema.Struct({ data: Events, next_page: Schema.NullOr(Schema.String) })

/** Every event of a session, oldest first, from the agent service. */
const read = (session: string) =>
	Effect.gen(function* () {
		const url = yield* Config.String("CHECKFU_URL")
		const key = yield* Config.String("CHECKFU_API_KEY")
		const client = HttpClient.filterStatusOk(yield* HttpClient.HttpClient)
		const events: Array<typeof StoredEvent.Type> = []
		let page: string | null = null
		do {
			const got: typeof Page.Type = yield* HttpClientRequest.get(
				`${url}/v1/sessions/${encodeURIComponent(session)}/events`,
			).pipe(
				HttpClientRequest.bearerToken(key),
				HttpClientRequest.setUrlParams({
					order: "asc",
					limit: "100",
					...(page === null ? {} : { page }),
				}),
				client.execute,
				Effect.flatMap(HttpClientResponse.schemaBodyJson(Page)),
			)
			events.push(...got.data)
			page = got.next_page
		} while (page !== null)
		return events
	})

const main = Effect.gen(function* () {
	const name = positionals.at(-1)
	const from = values.from
	if (
		values.help ||
		name === undefined ||
		!/^[a-z0-9-]+$/u.test(name) ||
		positionals.length !== (from === undefined ? 2 : 1)
	) {
		return yield* Console.log(USAGE)
	}
	const events =
		from === undefined
			? yield* read(positionals[0] ?? "")
			: yield* Schema.decodeEffect(Schema.fromJsonString(Events))(readFileSync(from, "utf8"))
	const { script, leftOut } = scriptOf(events)
	// played once: what each call comes to here is what the story holds it to, and where that
	// differs from what happened there is said
	const { calls } = yield* played(script).pipe(Effect.provide(TestClock.layer()), Effect.scoped)
	const wanted = new Map(
		values.expect.map((each) => {
			const [at = "", went = ""] = each.split("=")
			return [Number(at), went] as const
		}),
	)
	let at = 0
	const held: BotScript = {
		...script,
		turns: script.turns.map((turn) => ({
			...turn,
			calls: turn.calls.map((call) => {
				at += 1
				return { ...call, went: wanted.get(at) ?? calls[at - 1]?.went ?? call.went }
			}),
		})),
	}
	const path = fileURLToPath(new URL(`../test/stories/${name}.json`, import.meta.url))
	writeFileSync(
		path,
		`${JSON.stringify(yield* Schema.encodeEffect(BotScript)(held), null, "\t")}\n`,
	)
	yield* Console.log(`Saved ${path}: ${calls.length} calls kept, ${leftOut} left out.`)
	for (const [index, call] of calls.entries()) {
		const line = `  ${index + 1}. ${call.tool}: ${call.went}`
		yield* Console.log(
			call.went === call.expected ? line : `${line}, there ${call.expected}. ${call.answer}`,
		)
	}
	yield* Console.log("Read it before you commit it: names and what was said are in it.")
})

NodeRuntime.runMain(main.pipe(Effect.provide(FetchHttpClient.layer)))
