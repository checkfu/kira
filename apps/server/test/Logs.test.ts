import { assert, describe, it } from "@effect/vitest"
import { buildEventTelemetry } from "alchemy/Telemetry"
import * as Console from "effect/Console"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as UrlParams from "effect/http/UrlParams"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { jsonLogs } from "../src/Logs.ts"
import { recovering } from "../src/Recover.ts"

const Line = Schema.decodeUnknownSync(
	Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)),
)

/** What `work` wrote to the console, level first, with its logs set up as the runtime does for an event. */
const written = (work: Effect.Effect<unknown>) =>
	Effect.gen(function* () {
		const lines: Array<readonly [string, string]> = []
		const to = (level: string) => (line: string) => void lines.push([level, line])
		const spied = { ...globalThis.console, error: to("error"), warn: to("warn"), info: to("info") }
		const scope = yield* Effect.scope
		const event = yield* buildEventTelemetry(Context.empty(), scope, jsonLogs, Layer.empty)
		yield* work.pipe(Effect.provideContext(event), Effect.provideService(Console.Console, spied))
		return lines
	}).pipe(Effect.scoped)

describe("the server's logs", () => {
	it.effect("are a line of JSON each, at their own level, with every field by its name", () =>
		Effect.gen(function* () {
			const lines = yield* written(
				Effect.gen(function* () {
					yield* Effect.logWarning("code: a feed broke", { session: "code_1", status: 404 })
					yield* Effect.die(new Error("the store is\nfull")).pipe(
						recovering("code: the plan could not be answered", false),
						Effect.annotateLogs({ session: "code_2" }),
					)
				}),
			)
			assert.deepStrictEqual(
				lines.map(([level]) => level),
				["warn", "error"],
			)
			assert.isTrue(lines.every(([, line]) => !line.includes("\n")))
			const [first, second] = lines.map(([, line]) => Line(line))
			assert.include(first, {
				message: "code: a feed broke",
				session: "code_1",
				status: 404,
				level: "WARN",
			})
			assert.include(second, {
				message: "code: the plan could not be answered",
				session: "code_2",
				level: "ERROR",
			})
			assert.include(String(second?.["cause"]), "the store is")
		}),
	)

	it.effect("are written where a query is never said: a sign-in's code comes back in one", () =>
		Effect.gen(function* () {
			const event = yield* buildEventTelemetry(
				Context.empty(),
				yield* Effect.scope,
				jsonLogs,
				Layer.empty,
			)
			const names = Context.get(event, UrlParams.CurrentRedactedNames)
			assert.strictEqual(
				UrlParams.redactUrl("https://kira.test/api/done?code=c0de&state=5tate", names),
				"https://kira.test/api/done?code=REDACTED&state=REDACTED",
			)
		}).pipe(Effect.scoped),
	)

	it.effect("say an error given beside the words, and keep the words", () =>
		Effect.gen(function* () {
			const [[, line] = ["", "{}"]] = yield* written(
				Effect.logError(
					"code: Checkfu did not start a run",
					{ session: "code_1" },
					new TypeError("no"),
				),
			)
			assert.include(Line(line), {
				message: "code: Checkfu did not start a run",
				session: "code_1",
				error: "TypeError: no",
			})
		}),
	)
})
