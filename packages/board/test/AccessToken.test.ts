import { assert, describe, it } from "vitest"
import { accessTeamAt, makeKeyOf, personIn } from "../src/AccessToken.ts"
import type { AccessKey, KeyOf } from "../src/AccessToken.ts"

const TEAM = "https://team.cloudflareaccess.com"
const AUD = "a".repeat(64)
const NOW = 1_800_000_000_000

interface Claims {
	readonly iss: string
	readonly aud: string | ReadonlyArray<string>
	readonly exp: number
	readonly nbf?: number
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

/** The one key one team publishes. */
const keyIn =
	(team: string, key: AccessKey): KeyOf =>
	(asked, kid) =>
		Promise.resolve(asked === team && kid === key.kid ? key : undefined)

describe("the Access token", () => {
	const claims = { iss: TEAM, aud: [AUD], exp: NOW / 1000 + 60, email: "ada@example.com" }

	it("is believed only from the deployment's own team", async () => {
		const other = "https://other.cloudflareaccess.com"
		const theirs = await pair("k1")
		const asked: Array<string> = []
		const given = {
			audience: AUD,
			now: NOW,
			keyOf: (team: string) => {
				asked.push(team)
				return Promise.resolve(theirs.published)
			},
		}
		// made for this sign-in and properly signed, but by another team
		const token = await theirs.sign({ ...claims, iss: other })
		assert.isUndefined(await personIn(token, { ...given, team: TEAM }))
		// a team set to nothing believes nobody
		assert.isUndefined(await personIn(token, { ...given, team: "" }))
		// and nobody was asked for a key
		assert.deepStrictEqual(asked, [])
		assert.strictEqual(
			await personIn(await theirs.sign(claims), { ...given, team: TEAM }),
			"ada@example.com",
		)
	})

	it("takes a team's address from its domain, and none from anything else", () => {
		assert.strictEqual(accessTeamAt("Team.cloudflareaccess.com"), TEAM)
		for (const none of [
			undefined,
			null,
			"",
			"team.example.com",
			"https://x",
			"a/b.cloudflareaccess.com",
		]) {
			assert.isUndefined(accessTeamAt(none))
		}
	})

	it("is not believed before its time, nor read at all when it is too long", async () => {
		const ours = await pair("k1")
		let asked = 0
		const given = {
			audience: AUD,
			team: TEAM,
			now: NOW,
			keyOf: () => {
				asked += 1
				return Promise.resolve(ours.published)
			},
		}
		const at = NOW / 1000
		assert.isUndefined(
			await personIn(await ours.sign({ ...claims, exp: at + 900, nbf: at + 600 }), given),
		)
		const long = await ours.sign({ ...claims, email: `${"a".repeat(8 * 1024)}@example.com` })
		assert.isUndefined(await personIn(long, given))
		assert.strictEqual(asked, 0)
		assert.strictEqual(
			await personIn(await ours.sign({ ...claims, nbf: at }), given),
			"ada@example.com",
		)
	})
	it("names the person only when it is signed by its team, made for this sign-in, and not run out", async () => {
		const ours = await pair("k1")
		const theirs = await pair("k1")
		const given = {
			audience: AUD,
			team: TEAM,
			now: NOW,
			keyOf: keyIn(TEAM, ours.published),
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
				team: "https://team.example.com",
				keyOf: () => Promise.resolve(ours.published),
			}),
		)
		assert.isUndefined(await personIn(await ours.sign(claims, { alg: "RS256", kid: "k2" }), given))
		// the words changed after signing
		const [head = "", , signature = ""] = good.split(".")
		const forged = `${head}.${part({ ...claims, email: "eve@example.com" })}.${signature}`
		assert.isUndefined(await personIn(forged, given))
		// our own key and signature, under another way of signing than the one a team uses
		assert.isUndefined(await personIn(await ours.sign(claims, { alg: "HS256", kid: "k1" }), given))
		// no signature asked for
		assert.isUndefined(
			await personIn(`${part({ alg: "none", kid: "k1" })}.${part(claims)}.x`, given),
		)
		// a deployment with no audience believes nobody
		assert.isUndefined(await personIn(good, { ...given, audience: "" }))
	})
})

describe("a team's keys", () => {
	const key = (kid: string): AccessKey => ({ kid, kty: "RSA", n: "n", e: "AQAB" })
	const setUp = () => {
		let now = NOW
		const asked: Array<string> = []
		let answer = (): Response => Response.json({ keys: [] })
		const keyOf = makeKeyOf(
			(url) => {
				asked.push(url)
				return Promise.resolve(answer())
			},
			() => now,
		)
		return {
			asked,
			keyOf,
			pass: (by: number) => {
				now += by
			},
			answers: (next: () => Response) => {
				answer = next
			},
		}
	}

	it("are read once and kept, and read once more for a key they don't have", async () => {
		const { asked, keyOf, pass, answers } = setUp()
		answers(() => Response.json({ keys: [key("k1"), { kid: "not a key" }] }))
		assert.deepStrictEqual(await keyOf(TEAM, "k1"), key("k1"))
		pass(90_000)
		assert.deepStrictEqual(await keyOf(TEAM, "k1"), key("k1"))
		assert.deepStrictEqual(asked, [`${TEAM}/cdn-cgi/access/certs`])
		// the team changed keys: the new one is found at once
		answers(() => Response.json({ keys: [key("k2")] }))
		assert.deepStrictEqual(await keyOf(TEAM, "k2"), key("k2"))
		assert.strictEqual(asked.length, 2)
		// one that is nowhere is not looked for again within the minute
		assert.isUndefined(await keyOf(TEAM, "k3"))
		assert.isUndefined(await keyOf(TEAM, "k3"))
		assert.strictEqual(asked.length, 2)
		pass(61_000)
		assert.isUndefined(await keyOf(TEAM, "k3"))
		assert.strictEqual(asked.length, 3)
	})

	it("stay in use when the team stops answering, or says too much", async () => {
		const { asked, keyOf, pass, answers } = setUp()
		// nothing is known yet: the next is let in a few seconds later, not a minute
		answers(() => new Response("down", { status: 503 }))
		assert.isUndefined(await keyOf(TEAM, "k1"))
		assert.isUndefined(await keyOf(TEAM, "k1"))
		assert.strictEqual(asked.length, 1)
		pass(6000)
		answers(() => Response.json({ keys: [key("k1")] }))
		assert.deepStrictEqual(await keyOf(TEAM, "k1"), key("k1"))
		pass(11 * 60_000)
		for (const broken of [
			() => Response.error(),
			() => new Response("not json"),
			() => Response.json({ keys: [key("k9")], more: "x".repeat(200 * 1024) }),
			() => {
				throw new Error("The operation timed out")
			},
		]) {
			answers(broken)
			assert.deepStrictEqual(await keyOf(TEAM, "k1"), key("k1"))
			assert.isUndefined(await keyOf(TEAM, "k9"))
			pass(6000)
		}
		assert.strictEqual(asked.length, 6)
	})
})
