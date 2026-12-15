import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as References from "effect/References"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import { DatabaseSync } from "node:sqlite"
import { makeCheckfu } from "../src/Checkfu.ts"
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
						({ message, cause, fiber }) =>
							void logged.push(
								[
									JSON.stringify(message),
									JSON.stringify(fiber.getRef(References.CurrentLogAnnotations)),
									Cause.pretty(cause),
								].join(" "),
							),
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
					answeringFault("code: a request failed", "Code couldn't do that.", {
						method: "GET",
						path: "/api/code/models",
					}),
				),
			)
			assert.strictEqual(status, 500)
			// the browser is told the words and nothing of the inside
			assert.deepStrictEqual(JSON.parse(body), { error: "Code couldn't do that." })
			// the operator can find it, with the call it was
			assert.isTrue(logged.includes('{"method":"GET","path":"/api/code/models"}'), logged)
			assert.isTrue(logged.includes(INSIDE), logged)
		}),
	)

	it.effect("is what a code route does when the host's answer breaks it", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join(ADA, "Ada", person(ADA, 1))
			// the host's own client, whose one answer read here breaks; nothing else of it is called
			const checkfu = yield* makeCheckfu(
				{ url: "http://host.test", key: Redacted.make("k") },
				Layer.succeed(
					HttpClient.HttpClient,
					HttpClient.make(() => Effect.die("nothing is asked of the host here")),
				),
			)
			const routes = makeCodeRoutes(board, {
				...checkfu,
				models: () => Effect.die(new TypeError(INSIDE)),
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
