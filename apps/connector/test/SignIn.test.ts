import { NodeServices } from "@effect/platform-node"
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { doorOf, fresh, Kept, onDoor, signIn } from "../src/SignIn.ts"

describe("the door an address names", () => {
	it("is the origin of an https address", () => {
		expect(doorOf("https://kira-door-x.example.workers.dev/mcp")).toBe(
			"https://kira-door-x.example.workers.dev",
		)
	})

	it("is nothing over plain http, where a token would be sent unhidden", () => {
		for (const address of [
			"http://kira-door-x.example.workers.dev",
			"http://192.168.1.20:8787",
			"http://localhost.example.com:8787",
			"http://127.0.0.1.example.com",
		]) {
			expect(doorOf(address), address).toBeUndefined()
		}
	})

	it("is this machine itself over http, for local development", () => {
		expect(doorOf("http://localhost:8787")).toBe("http://localhost:8787")
		expect(doorOf("http://127.0.0.1:8787/x")).toBe("http://127.0.0.1:8787")
		expect(doorOf("http://[::1]:8787/mcp")).toBe("http://[::1]:8787")
	})

	it("is nothing for another kind of address, or for words that are not one", () => {
		expect(doorOf("ftp://example.com")).toBeUndefined()
		expect(doorOf("ws://localhost:8787")).toBeUndefined()
		expect(doorOf("not an address")).toBeUndefined()
	})
})

describe("an address the door's metadata names", () => {
	it("is the door's own when it is on the door's origin", () => {
		expect(onDoor("https://door.example", "https://door.example/token")).toBe(true)
		expect(onDoor("http://localhost:8787", "http://localhost:8787/token")).toBe(true)
	})

	it("is not the door's on another host", () => {
		expect(onDoor("https://door.example", "https://evil.example/token")).toBe(false)
	})

	it("is not the door's over another scheme or port", () => {
		expect(onDoor("https://door.example", "http://door.example/token")).toBe(false)
		expect(onDoor("http://localhost:8787", "http://localhost:9999/token")).toBe(false)
	})

	it("is not the door's when it is not a full address", () => {
		expect(onDoor("https://door.example", "/token")).toBe(false)
	})
})

const DOOR = "https://kira-door-test.example.workers.dev"
const NOW = 1_000_000

/** What the browser does: opens an address. */
const visit = (address: URL) => fetch(address)

/** A door that signs a machine in and renews it, as the real one answers, and what it was sent. */
const doorSaying = (metadata: Record<string, string> = {}) => {
	const asked: Array<string> = []
	const trades: Array<URLSearchParams> = []
	const answer = async (request: Request) => {
		asked.push(request.url)
		switch (new URL(request.url).pathname) {
			case "/.well-known/oauth-authorization-server":
				return Response.json({
					authorization_endpoint: `${DOOR}/authorize`,
					token_endpoint: `${DOOR}/oauth/token`,
					registration_endpoint: `${DOOR}/register`,
					...metadata,
				})
			case "/register":
				return Response.json({ client_id: "client-1" }, { status: 201 })
			case "/oauth/token":
				trades.push(new URLSearchParams(await request.text()))
				return Response.json({
					access_token: `access-${trades.length}`,
					refresh_token: `refresh-${trades.length}`,
					expires_in: 3600,
				})
			default:
				return new Response(null, { status: 404 })
		}
	}
	const layer = Layer.merge(
		NodeServices.layer,
		Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request) =>
				HttpClientRequest.toWeb(request).pipe(
					Effect.orDie,
					Effect.flatMap((sent) => Effect.promise(() => answer(sent))),
					Effect.map((response) => HttpClientResponse.fromWeb(request, response)),
				),
			),
		),
	)
	return { asked, trades, layer }
}

describe("a machine's sign-in", () => {
	let root = ""
	const file = () => join(root, "config", "machine.json")
	const inFile = () => Schema.decodeSync(Schema.fromJsonString(Kept))(readFileSync(file(), "utf8"))
	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "kira-sign-in-"))
		vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
	})
	afterEach(() => {
		vi.unstubAllEnvs()
		rmSync(root, { recursive: true, force: true })
	})

	/** Signs in, its browser sent back with a code and the state `stateOf` makes of the one it was given. */
	const signInWith = (door: ReturnType<typeof doorSaying>, stateOf = (state: string) => state) => {
		const opened: Array<URL> = []
		const signing = signIn(DOOR, {
			now: Effect.succeed(NOW),
			name: "Mini",
			say: (line) =>
				Effect.promise(async () => {
					const address = /https:\S+/u.exec(line)?.[0]
					if (address === undefined) {
						return
					}
					const to = new URL(address)
					opened.push(to)
					const back = new URL(to.searchParams.get("redirect_uri") ?? "")
					back.searchParams.set("code", "code-1")
					back.searchParams.set("state", stateOf(to.searchParams.get("state") ?? ""))
					await visit(back)
				}),
		}).pipe(Effect.provide(door.layer))
		return { opened, signing }
	}

	it.effect(
		"trades the code it is sent back with, and keeps the tokens where only this account reads",
		() =>
			Effect.gen(function* () {
				const door = doorSaying()
				const { opened, signing } = signInWith(door)
				const kept = yield* signing
				assert.deepStrictEqual(kept, {
					door: DOOR,
					client: "client-1",
					access: "access-1",
					refresh: "refresh-1",
					expires: NOW + 3_600_000,
				})
				assert.deepStrictEqual(inFile(), kept)
				assert.strictEqual(statSync(file()).mode & 0o777, 0o600)
				assert.strictEqual(statSync(join(root, "config")).mode & 0o777, 0o700)
				// it asks for a machine's way in and no other, and proves the code is its own
				const [asked] = opened
				const [trade] = door.trades
				assert.strictEqual(asked?.searchParams.get("scope"), "machine offline_access")
				assert.strictEqual(asked?.searchParams.get("resource"), `${DOOR}/machine`)
				assert.strictEqual(trade?.get("code"), "code-1")
				assert.strictEqual(
					asked?.searchParams.get("code_challenge"),
					createHash("sha256")
						.update(trade?.get("code_verifier") ?? "")
						.digest("base64url"),
				)
			}),
	)

	it.effect("trades nothing for an answer that carries another sign-in's state", () =>
		Effect.gen(function* () {
			const door = doorSaying()
			const { signing } = signInWith(door, () => "another")
			const error = yield* Effect.flip(signing)
			assert.include(error.message, "another sign-in")
			assert.strictEqual(door.trades.length, 0)
			assert.isFalse(existsSync(file()))
		}),
	)

	it.effect("goes no further with a door that names an address off its own", () =>
		Effect.gen(function* () {
			for (const endpoint of [
				"authorization_endpoint",
				"token_endpoint",
				"registration_endpoint",
			]) {
				const door = doorSaying({ [endpoint]: "https://evil.example/x" })
				const { opened, signing } = signInWith(door)
				const error = yield* Effect.flip(signing)
				assert.include(error.message, "not kira's")
				assert.strictEqual(door.asked.length, 1, endpoint)
				assert.strictEqual(opened.length, 0, endpoint)
			}
		}),
	)

	const KEPT: Kept = {
		door: DOOR,
		client: "client-1",
		access: "old-access",
		refresh: "old-refresh",
		expires: NOW,
	}

	it.effect(
		"is renewed when it runs out, and keeps the new refresh token in the old one's place",
		() =>
			Effect.gen(function* () {
				const door = doorSaying()
				const renewed = yield* fresh(KEPT, Effect.succeed(NOW)).pipe(Effect.provide(door.layer))
				assert.strictEqual(renewed.access, "access-1")
				assert.strictEqual(renewed.refresh, "refresh-1")
				assert.deepStrictEqual(inFile(), renewed)
				assert.strictEqual(statSync(file()).mode & 0o777, 0o600)
				assert.strictEqual(door.trades[0]?.get("refresh_token"), "old-refresh")
				// the next renewal trades the new one: the old one works no more
				yield* fresh(renewed, Effect.succeed(renewed.expires)).pipe(Effect.provide(door.layer))
				assert.strictEqual(door.trades[1]?.get("refresh_token"), "refresh-1")
				// one that still works is not traded at all
				const good = { ...KEPT, expires: NOW + 120_000 }
				assert.strictEqual(
					yield* fresh(good, Effect.succeed(NOW)).pipe(Effect.provide(door.layer)),
					good,
				)
				assert.strictEqual(door.trades.length, 2)
			}),
	)

	it.effect("renews with what another run of it kept last, though that has run out as well", () =>
		Effect.gen(function* () {
			const door = doorSaying()
			// two agents began on one sign-in; the other renewed it, and then the computer slept
			const other = yield* fresh(KEPT, Effect.succeed(NOW)).pipe(Effect.provide(door.layer))
			const awake = Effect.succeed(other.expires + 3_600_000)
			const renewed = yield* fresh(KEPT, awake).pipe(Effect.provide(door.layer))
			assert.strictEqual(door.trades[1]?.get("refresh_token"), "refresh-1")
			// a file that could not be written since is behind what is held, and is not gone back to
			writeFileSync(file(), JSON.stringify(KEPT))
			yield* fresh(renewed, Effect.succeed(renewed.expires)).pipe(Effect.provide(door.layer))
			assert.strictEqual(door.trades[2]?.get("refresh_token"), "refresh-2")
		}),
	)

	it.effect("sends its refresh token to no address but its own door's", () =>
		Effect.gen(function* () {
			const door = doorSaying({ token_endpoint: "https://evil.example/oauth/token" })
			const error = yield* fresh(KEPT, Effect.succeed(NOW)).pipe(
				Effect.provide(door.layer),
				Effect.flip,
			)
			assert.include(error.message, "not kira's")
			// the sign-in itself is not over: the door may answer rightly next time
			assert.isFalse(error.ended)
			assert.strictEqual(door.trades.length, 0)
			assert.isFalse(existsSync(file()))
		}),
	)
})
