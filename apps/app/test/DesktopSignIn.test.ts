import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { DESKTOP_PATH, handleDesktopSignIn, sealed } from "../DesktopSignIn.ts"
import worker from "../worker.ts"

const APP = "https://kira-app-test-abc.example.workers.dev"
const STATE = "c3RhdGUtb2Ytb25lLXF1ZXN0aW9u"
const TOKEN = "made.up.token"

const encode = (bytes: ArrayBuffer) => Buffer.from(bytes).toString("base64url")
const decode = (text: string) => Uint8Array.from(Buffer.from(text, "base64url"))
const utf8 = (text: string) => new TextEncoder().encode(text)
const CURVE = { name: "ECDH", namedCurve: "P-256" }

const pair = () => crypto.subtle.generateKey(CURVE, true, ["deriveBits"])

/** What the app does with an answer (SignIn.swift): opens it with the key only it holds. */
const opened = async (
	answer: string,
	key: CryptoKey,
	{ origin = APP, state = STATE }: { readonly origin?: string; readonly state?: string } = {},
) => {
	const bytes = decode(answer)
	const theirs = await crypto.subtle.importKey("raw", bytes.slice(0, 65), CURVE, false, [])
	const agreed = await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, key, 256)
	const secret = await crypto.subtle.deriveKey(
		{ name: "HKDF", hash: "SHA-256", salt: utf8(state), info: utf8("kira desktop sign-in") },
		await crypto.subtle.importKey("raw", agreed, "HKDF", false, ["deriveKey"]),
		{ name: "AES-GCM", length: 256 },
		false,
		["decrypt"],
	)
	const plain = await crypto.subtle.decrypt(
		{ name: "AES-GCM", iv: bytes.slice(65, 77), additionalData: utf8(origin) },
		secret,
		bytes.slice(77),
	)
	return new TextDecoder().decode(plain)
}

const asked = async () => {
	const { privateKey, publicKey } = await pair()
	return { privateKey, key: encode(await crypto.subtle.exportKey("raw", publicKey)) }
}

const press = (
	fields: Record<string, string>,
	headers: Record<string, string> = { origin: APP, "sec-fetch-site": "same-origin" },
) =>
	handleDesktopSignIn(
		new Request(`${APP}${DESKTOP_PATH}`, {
			method: "POST",
			headers,
			body: new URLSearchParams(fields),
		}),
		"ada@example.com",
		TOKEN,
	)

const failing = async (work: Promise<unknown>) => {
	try {
		await work
		return false
	} catch {
		return true
	}
}

describe("signing the desktop app in from the browser", () => {
	it("says who will be signed in, and hands nothing over until they say yes", async () => {
		const { key } = await asked()
		const page = await handleDesktopSignIn(
			new Request(`${APP}${DESKTOP_PATH}?key=${key}&state=${STATE}`),
			"ada@example.com",
			TOKEN,
		)
		const text = await page.text()
		assert.strictEqual(page.status, 200)
		assert.include(text, "ada@example.com")
		assert.notInclude(text, TOKEN)
		assert.include(page.headers.get("content-security-policy") ?? "", "frame-ancestors 'none'")
	})

	it("hands the sign-in to the app on this computer, sealed to the app that asked", async () => {
		const { key, privateKey } = await asked()
		const answer = await press({ key, state: STATE, answer: "allow" })
		assert.strictEqual(answer.status, 303)
		const back = new URL(answer.headers.get("location") ?? "")
		assert.strictEqual(`${back.protocol}//${back.host}`, "kira://signed-in")
		assert.strictEqual(back.searchParams.get("state"), STATE)
		assert.notInclude(back.href, TOKEN)
		const answered = back.searchParams.get("sealed") ?? ""
		assert.strictEqual(await opened(answered, privateKey), TOKEN)
		// nobody else's key opens it, nor does it answer another question or come from another kira
		assert.isTrue(await failing(opened(answered, (await asked()).privateKey)))
		assert.isTrue(await failing(opened(answered, privateKey, { state: `${STATE}x` })))
		assert.isTrue(await failing(opened(answered, privateKey, { origin: "https://other.example" })))
	})

	it("hands nothing over on Cancel", async () => {
		const { key } = await asked()
		const answer = await press({ key, state: STATE, answer: "deny" })
		assert.strictEqual(answer.headers.get("location"), `kira://signed-in?state=${STATE}`)
	})

	it("takes a yes from its own page alone, and only for a key that is one", async () => {
		const { key } = await asked()
		const fields = { key, state: STATE, answer: "allow" }
		const elsewhere = { origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" }
		assert.strictEqual((await press(fields, elsewhere)).status, 403)
		assert.strictEqual((await press(fields, {})).status, 403)
		assert.strictEqual((await press({ ...fields, key: "short" })).status, 400)
		assert.strictEqual((await press({ ...fields, key: "A".repeat(87) })).status, 400)
		assert.strictEqual((await press({ ...fields, state: '"><script>' })).status, 400)
	})

	it("is for someone signed in: a header that names a person signs nobody in", async () => {
		const { key } = await asked()
		const answer = await worker.fetch(
			new Request(`${APP}${DESKTOP_PATH}?key=${key}&state=${STATE}`, {
				headers: { "cf-access-jwt-assertion": "not.a.token" },
			}),
			{
				ASSETS: { fetch: async () => new Response("the page") },
				KIRA: { fetch: async () => new Response("the board") },
				OAUTH_KV: {
					get: async () => null,
					put: async () => undefined,
					delete: async () => undefined,
				},
				ACCESS_AUD: "aud",
			},
			{},
		)
		assert.strictEqual(answer.status, 401)
	})

	// an answer of this code's, made up, that the app's own tests open too (SignInTests.swift): the
	// two ends are written in two languages, and this is where they are held to one form
	const Example = Schema.fromJsonString(
		Schema.Struct({
			privateKey: Schema.String,
			state: Schema.String,
			origin: Schema.String,
			sealed: Schema.String,
			token: Schema.String,
		}),
	)
	const file = new URL("../../desktop/Tests/KiraDesktopTests/sign-in.json", import.meta.url)

	it("writes what the app reads", async () => {
		if (!existsSync(file)) {
			const { privateKey, publicKey } = await pair()
			const jwk = await crypto.subtle.exportKey("jwk", privateKey)
			const key = encode(await crypto.subtle.exportKey("raw", publicKey))
			const example = {
				privateKey: jwk.d ?? "",
				state: STATE,
				origin: APP,
				sealed: await sealed(TOKEN, { key, state: STATE, origin: APP }),
				token: TOKEN,
			}
			writeFileSync(file, `${JSON.stringify(example, null, "\t")}\n`)
		}
		const example = Schema.decodeSync(Example)(readFileSync(file, "utf8"))
		// PKCS#8 for a P-256 key, with the private number in its place
		const head = "3041020100301306072a8648ce3d020106082a8648ce3d030107042730250201010420"
		const key = await crypto.subtle.importKey(
			"pkcs8",
			Uint8Array.from([...Buffer.from(head, "hex"), ...decode(example.privateKey)]),
			CURVE,
			false,
			["deriveBits"],
		)
		assert.strictEqual(
			await opened(example.sealed, key, { origin: example.origin, state: example.state }),
			example.token,
		)
	})
})
