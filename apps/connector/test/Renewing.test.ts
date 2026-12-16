import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest"
import { NodeServices } from "@effect/platform-node"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Layer from "effect/Layer"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { kiraOf } from "../src/Line.ts"
import { readKept, signedInAs } from "../src/SignIn.ts"

// A line may stay up for longer than its token holds: every call gets one that works at that time.

const DOOR = "http://door.test"
const HOUR = 3_600_000

let folder = ""
const before = process.env["KIRA_CONFIG_DIR"]
beforeAll(() => {
	folder = mkdtempSync(join(tmpdir(), "kira-renewing-"))
	process.env["KIRA_CONFIG_DIR"] = folder
})
afterAll(() => {
	if (before === undefined) {
		delete process.env["KIRA_CONFIG_DIR"]
	} else {
		process.env["KIRA_CONFIG_DIR"] = before
	}
	rmSync(folder, { recursive: true, force: true })
})

/** A door that gives each renewal a new pair and takes each refresh token once. */
const setUp = (renewal: Promise<void> = Promise.resolve()) => {
	const state = { at: 0, renewed: 0, access: "access-0", refresh: "refresh-0", over: false }
	const asked: Array<string> = []
	const door: typeof globalThis.fetch = async (input, init) => {
		const request = new Request(input, init)
		const { pathname } = new URL(request.url)
		if (pathname === "/.well-known/oauth-authorization-server") {
			return Response.json({
				authorization_endpoint: `${DOOR}/authorize`,
				token_endpoint: `${DOOR}/token`,
				registration_endpoint: `${DOOR}/register`,
			})
		}
		if (pathname === "/token") {
			const form = new URLSearchParams(await request.text())
			await renewal
			if (state.over || form.get("refresh_token") !== state.refresh) {
				return Response.json({ error: "invalid_grant" }, { status: 400 })
			}
			state.renewed += 1
			state.access = `access-${state.renewed}`
			state.refresh = `refresh-${state.renewed}`
			return Response.json({
				access_token: state.access,
				refresh_token: state.refresh,
				expires_in: 3600,
			})
		}
		const token = request.headers.get("authorization") ?? ""
		asked.push(token)
		return token === `Bearer ${state.access}`
			? Response.json({ sessions: [] })
			: new Response("invalid_token", { status: 401 })
	}
	const kept = {
		door: DOOR,
		client: "c",
		access: state.access,
		refresh: state.refresh,
		expires: HOUR,
	}
	return {
		state,
		asked,
		http: Layer.provide(FetchHttpClient.layer, Layer.succeed(FetchHttpClient.Fetch, door)),
		signedIn: signedInAs(
			kept,
			Effect.sync(() => state.at),
		),
	}
}

describe("a token that runs out while the line is up", () => {
	it.live("is renewed once for all the calls that find it so, and kept", () =>
		Effect.gen(function* () {
			const { state, asked, http, signedIn } = setUp()
			const kira = kiraOf(yield* signedIn, http)
			yield* kira.sessions
			state.at = 2 * HOUR
			yield* Effect.all([kira.sessions, kira.sessions, kira.sessions], {
				concurrency: "unbounded",
			})
			assert.deepStrictEqual(asked, [
				"Bearer access-0",
				"Bearer access-1",
				"Bearer access-1",
				"Bearer access-1",
			])
			assert.strictEqual(state.renewed, 1)
			const kept = yield* readKept
			assert.strictEqual(kept._tag === "Some" ? kept.value.refresh : null, "refresh-1")
		}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.live("says the sign-in is over when the door will not renew it", () =>
		Effect.gen(function* () {
			const { state, http, signedIn } = setUp()
			const kira = kiraOf(yield* signedIn, http)
			yield* kira.sessions
			state.at = 2 * HOUR
			state.over = true
			assert.strictEqual((yield* Effect.flip(kira.sessions)).status, 401)
			// what ends the line, so the next try says it and stops
			assert.strictEqual((yield* Effect.flip(kira.refused)).status, 401)
		}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.live("goes on with a renewal whose caller was stopped, as its refresh token is spent", () =>
		Effect.gen(function* () {
			const held = Promise.withResolvers<void>()
			const { state, http, signedIn } = setUp(held.promise)
			const kira = kiraOf(yield* signedIn, http)
			state.at = 2 * HOUR
			const started = yield* Deferred.make<void>()
			const call = yield* Effect.forkChild(
				Effect.andThen(Deferred.succeed(started, undefined), kira.sessions),
			)
			yield* Deferred.await(started)
			yield* Effect.sleep("50 millis")
			yield* Fiber.interrupt(call)
			held.resolve()
			yield* kira.sessions
			assert.strictEqual(state.renewed, 1)
		}).pipe(Effect.provide(NodeServices.layer)),
	)
})
