import { assert, describe, it } from "vitest"
import { personIn } from "../src/AccessToken.ts"
import type { AccessKey } from "../src/AccessToken.ts"

const TEAM = "https://team.cloudflareaccess.com"
const AUD = "a".repeat(64)
const NOW = 1_800_000_000_000

interface Claims {
	readonly iss: string
	readonly aud: string | ReadonlyArray<string>
	readonly exp: number
	readonly email: string
}

const part = (value: unknown) =>
	btoa(JSON.stringify(value)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")

const pair = async (kid: string) => {
	const keys = await crypto.subtle.generateKey(
		{
			name: "RSASSA-PKCS1-v1_5",
			modulusLength: 2048,
			publicExponent: new Uint8Array([1, 0, 1]),
			hash: "SHA-256",
		},
		true,
		["sign", "verify"],
	)
	const jwk = await crypto.subtle.exportKey("jwk", keys.publicKey)
	const published: AccessKey = { kid, kty: "RSA", n: jwk.n ?? "", e: jwk.e ?? "" }
	const sign = async (claims: Claims, head = { alg: "RS256", kid }) => {
		const signedPart = `${part(head)}.${part(claims)}`
		const signature = new Uint8Array(
			await crypto.subtle.sign(
				"RSASSA-PKCS1-v1_5",
				keys.privateKey,
				new TextEncoder().encode(signedPart),
			),
		)
		const text = btoa(String.fromCodePoint(...signature))
		return `${signedPart}.${text.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")}`
	}
	return { published, sign }
}

describe("the Access token", () => {
	it("names the person only when it is signed by its team, made for this sign-in, and not run out", async () => {
		const ours = await pair("k1")
		const theirs = await pair("k1")
		const given = {
			audience: AUD,
			now: NOW,
			keysOf: (team: string) => Promise.resolve(team === TEAM ? [ours.published] : []),
		}
		const claims = { iss: TEAM, aud: [AUD], exp: NOW / 1000 + 60, email: "Ada@Example.com" }
		const good = await ours.sign(claims)
		assert.strictEqual(await personIn(good, given), "ada@example.com")
		assert.strictEqual(
			await personIn(await ours.sign({ ...claims, aud: AUD }), given),
			"ada@example.com",
		)

		assert.isUndefined(await personIn(null, given))
		assert.isUndefined(await personIn("not.a.token", given))
		// made for another application, or run out
		assert.isUndefined(await personIn(await ours.sign({ ...claims, aud: ["b".repeat(64)] }), given))
		assert.isUndefined(await personIn(await ours.sign({ ...claims, exp: NOW / 1000 - 1 }), given))
		// signed by someone else's key under the same key name
		assert.isUndefined(await personIn(await theirs.sign(claims), given))
		// a team that isn't an Access team's address, and a key the team doesn't publish
		assert.isUndefined(
			await personIn(await ours.sign({ ...claims, iss: "https://team.example.com" }), {
				...given,
				keysOf: () => Promise.resolve([ours.published]),
			}),
		)
		assert.isUndefined(await personIn(await ours.sign(claims, { alg: "RS256", kid: "k2" }), given))
		// the words changed after signing
		const [head = "", , signature = ""] = good.split(".")
		const forged = `${head}.${part({ ...claims, email: "eve@example.com" })}.${signature}`
		assert.isUndefined(await personIn(forged, given))
		// no signature asked for
		assert.isUndefined(
			await personIn(`${part({ alg: "none", kid: "k1" })}.${part(claims)}.x`, given),
		)
		// a deployment with no audience believes nobody
		assert.isUndefined(await personIn(good, { ...given, audience: "" }))
	})
})
