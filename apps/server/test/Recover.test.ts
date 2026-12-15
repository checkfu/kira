import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Logger from "effect/Logger"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { DatabaseSync } from "node:sqlite"
import { makeCodeRoutes } from "../src/CodeRoutes.ts"
import { answeringFault } from "../src/Recover.ts"

const ADA = "ada@example.com"
const INSIDE = "SELECT token FROM secrets WHERE owner = 'ada'"

const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => work(),
	}
}

/** Runs `work`, answering what it sent (status and body) and what it logged, causes included. */
const sentAndLogged = <E, R>(work: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>) =>
	Effect.gen(function* () {
		const logged: Array<string> = []
		const response = yield* work.pipe(
			Effect.provide(
				Logger.layer([
					Logger.make(
						({ message, cause }) =>
							void logged.push(`${JSON.stringify(message)} ${Cause.pretty(cause)}`),
					),
				]),
			),
		)
		const body = yield* Effect.promise(() => HttpServerResponse.toWeb(response).text())
		return { status: response.status, body, logged: logged.join("\n") }
	})

describe("a route's last resort", () => {
	it.effect("answers a fault with its words only, and logs what went wrong", () =>
		Effect.gen(function* () {
			const { status, body, logged } = yield* sentAndLogged(
				Effect.die(new TypeError(INSIDE)).pipe(
					answeringFault("code: GET /api/code/models failed", "Code couldn't do that."),
				),
			)
			assert.strictEqual(status, 500)
			// the browser is told the words and nothing of the inside
			assert.deepStrictEqual(JSON.parse(body), { error: "Code couldn't do that." })
			// the operator can find it, with the call it was
			assert.isTrue(logged.includes("GET /api/code/models"), logged)
			assert.isTrue(logged.includes(INSIDE), logged)
		}),
	)

	it.effect("is what a code route does when the host's answer breaks it", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join(ADA, "Ada", person(ADA, 1))
			const routes = makeCodeRoutes(board, {
				models: () => Effect.die(new TypeError(INSIDE)),
				environments: () => Effect.succeed([]),
				vaults: () => Effect.succeed([]),
				follow: () => Stream.empty,
				message: () => Effect.succeed("asked"),
				interrupt: () => Effect.void,
				end: () => Effect.void,
				asks: () => Effect.succeed([]),
				confirm: () => Effect.void,
				unanswered: () => Effect.succeed([]),
				hasRoute: () => Effect.succeed(true),
				runs: () => Effect.succeed([]),
				runDiff: () =>
					Effect.succeed({ files: [], file_count: 0, patch: "", patch_truncated: false }),
				workspaceFile: () => Effect.succeedNone,
				workspaceFolder: () => Effect.succeedNone,
				workspaceSearch: () => Effect.succeed({ matches: [], truncated: false }),
				turnCosts: () => Effect.succeed([]),
				answerPlans: () => Effect.succeed({ answered: 0, plan: null }),
				answerQuestion: () => Effect.void,
				restoreTools: () => Effect.void,
				limitTools: () => Effect.void,
				liveView: () => Effect.die("no browser is watched here"),
				cloudEnvironment: () => Effect.die("no environment is made here"),
				attach: () => Effect.die("no file is sent here"),
				dropFile: () => Effect.void,
			})
			const answer = Option.getOrThrow(routes("/api/code/models", "GET"))
			const { status, body, logged } = yield* sentAndLogged(
				Effect.provideService(
					answer,
					HttpServerRequest.HttpServerRequest,
					HttpServerRequest.fromWeb(
						new Request("http://kira/api/code/models?harness=pi", {
							headers: { [ACTOR_HEADER]: ADA },
						}),
					),
				),
			)
			assert.strictEqual(status, 500)
			assert.isFalse(body.includes("secrets"), body)
			assert.deepStrictEqual(Object.keys(JSON.parse(body)), ["error"])
			assert.isTrue(logged.includes(INSIDE), logged)
		}),
	)
})
