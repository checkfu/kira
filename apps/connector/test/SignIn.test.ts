import { NodeServices } from "@effect/platform-node"
import { assert, describe, expect, it } from "@effect/vitest"
import { Digest, SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import type * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Option from "effect/Option"
import { createHash } from "node:crypto"
import { mkdtempSync, statSync } from "node:fs"
import { get } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { vi } from "vitest"
import { doorOf, fresh, keptPath, onDoor, readKept, signIn } from "../src/SignIn.ts"

const DOOR = "https://door.example"

const formOf = ({ body }: HttpClientRequest.HttpClientRequest) =>
	new URLSearchParams(body._tag === "Uint8Array" ? new TextDecoder().decode(body.body) : "")

/** Kira's door, as far as a sign-in asks it. `traded` is each thing traded for a token. */
const door = () => {
	const traded: Array<URLSearchParams> = []
	const answers = (request: HttpClientRequest.HttpClientRequest) => {
		switch (new URL(request.url).pathname) {
			case "/.well-known/oauth-authorization-server": {
				return {
					authorization_endpoint: `${DOOR}/authorize`,
					token_endpoint: `${DOOR}/token`,
					registration_endpoint: `${DOOR}/register`,
				}
			}
			case "/register": {
				return { client_id: "client_1" }
			}
			default: {
				traded.push(formOf(request))
				return { access_token: `access_${traded.length}`, refresh_token: "r1", expires_in: 60 }
			}
		}
	}
	const client = HttpClient.make((request) =>
		Effect.succeed(HttpClientResponse.fromWeb(request, Response.json(answers(request)))),
	)
	return { traded, client }
}

/** The browser, sent back to this machine with what the door gave it. */
const comesBack = (to: URL, state: string) =>
	Effect.callback<void>((resume) => {
		const back = new URL(to.searchParams.get("redirect_uri") ?? "")
		back.search = new URLSearchParams({ code: "code_1", state }).toString()
		get(back, (answer) => {
			answer.resume()
			resume(Effect.void)
		})
	})

const signsIn = (door: HttpClient.HttpClient, stateOf: (state: string) => string) =>
	Effect.gen(function* () {
		vi.stubEnv("KIRA_CONFIG_DIR", join(mkdtempSync(join(tmpdir(), "kira-sign-in-")), "config"))
		const sent: Array<URL> = []
		const kept = yield* signIn(`${DOOR}/mcp`, {
			now: Effect.succeed(1000),
			name: "Studio",
			say: (line) => {
				const [address] = /https:\S+/u.exec(line) ?? []
				if (address === undefined) {
					return Effect.void
				}
				const to = new URL(address)
				sent.push(to)
				return comesBack(to, stateOf(to.searchParams.get("state") ?? ""))
			},
		})
		return { kept, to: sent[0] }
	}).pipe(
		Effect.provideService(HttpClient.HttpClient, door),
		Effect.provide([NodeServices.layer, SecureRandom.layerWebCrypto, Digest.layerWebCrypto]),
	)

describe("signing this machine in", () => {
	it.live(
		"trades the code with the secret its address was made from, and keeps it for its owner",
		() =>
			Effect.gen(function* () {
				const { traded, client } = door()
				const { kept, to } = yield* signsIn(client, (state) => state)
				const verifier = traded[0]?.get("code_verifier") ?? ""
				assert.strictEqual(traded[0]?.get("code"), "code_1")
				assert.match(verifier, /^[\w-]{43}$/u)
				assert.strictEqual(
					to?.searchParams.get("code_challenge"),
					createHash("sha256").update(verifier).digest("base64url"),
				)
				const stored = yield* Effect.provide(readKept, NodeServices.layer)
				assert.deepStrictEqual(Option.getOrUndefined(stored), kept)
				assert.strictEqual(statSync(keptPath()).mode & 0o777, 0o600)

				// its token is nearly over: the next is traded for, and kept in its place
				const next = yield* fresh(kept, Effect.succeed(kept.expires)).pipe(
					Effect.provideService(HttpClient.HttpClient, client),
					Effect.provide(NodeServices.layer),
				)
				assert.strictEqual(traded[1]?.get("refresh_token"), "r1")
				assert.deepStrictEqual(
					Option.getOrUndefined(yield* Effect.provide(readKept, NodeServices.layer)),
					next,
				)
				vi.unstubAllEnvs()
			}),
	)

	it.live("takes no answer to another sign-in, and keeps nothing of it", () =>
		Effect.gen(function* () {
			const { traded, client } = door()
			const refused = yield* Effect.flip(signsIn(client, () => "another"))
			assert.match(refused.message, /for another sign-in/u)
			assert.deepStrictEqual(traded, [])
			assert.isTrue(Option.isNone(yield* Effect.provide(readKept, NodeServices.layer)))
			vi.unstubAllEnvs()
		}),
	)
})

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
