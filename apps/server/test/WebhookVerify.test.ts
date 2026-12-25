import type { WebhookVerification } from "@kira/board/AutomationDefinition"
import { createHmac } from "node:crypto"
import { DateTime, Effect } from "effect"
import { assert, describe, it } from "@effect/vitest"
import { signedDelivery } from "../src/WebhookVerify.ts"
import type { SignatureVerdict, SigningKeyRefused } from "../src/WebhookVerify.ts"

// A delivery checked by the scheme its automation picked: known signatures, made once with the
// schemes' own rules, check; a changed one, an old one, and one missing its header are refused,
// each with its own reason. Every byte is compared, so it takes as long whichever way it
// goes; a secret that makes no key is an error, not a refusal, and never a fault.

const BODY = `{"alert":"disk full"}`
const BODY_BYTES = new TextEncoder().encode(BODY)
const SECRET = "kira-signing-secret"
const TOKEN = "kira-shared-token-7f3a"
const ID = "msg_1Q9G"
/** A time within the tolerance of every scheme that says one. */
const AT = 1_765_800_000
const FRESH = AT + 60
const OLD = AT + 6 * 60

const of_ = (headers: Record<string, string>) => ({ of: (name: string) => headers[name] })

/** The verdict of a delivery under a check. */
const verdict = (
	verification: WebhookVerification,
	secret: string,
	headers: Record<string, string>,
	body: Uint8Array<ArrayBuffer> = BODY_BYTES,
	at = FRESH,
): Effect.Effect<SignatureVerdict, SigningKeyRefused> =>
	signedDelivery(verification, secret, of_(headers), body, at)

const VERIFIED: SignatureVerdict = { _tag: "Verified" }
const MISMATCH: SignatureVerdict = { _tag: "Mismatch" }
const MISSING: SignatureVerdict = { _tag: "MissingHeader" }
const STALE: SignatureVerdict = { _tag: "Stale" }

const GITHUB: WebhookVerification = { _tag: "GitHub", secretRef: "{{secrets.SIGNING}}" }
const STANDARD: WebhookVerification = {
	_tag: "StandardWebhooks",
	secretRef: "{{secrets.STANDARD}}",
}
const STRIPE: WebhookVerification = { _tag: "Stripe", secretRef: "{{secrets.STRIPE}}" }
const SHARED: WebhookVerification = {
	_tag: "SharedToken",
	secretRef: "{{secrets.TOKEN}}",
	header: "x-webhook-token",
}
const header = (algorithm: "sha256" | "sha1"): WebhookVerification => ({
	_tag: "Header",
	secretRef: "{{secrets.SIGNING}}",
	header: "x-signature",
	algorithm,
})
const NONE: WebhookVerification = { _tag: "None" }

describe("a delivery's signature", () => {
	it.effect("checks by the reference code host's header, and refuses a changed one", () =>
		Effect.gen(function* () {
			const good = "cbfd064cb3afd1c3c6b192b8366a109553879ceaf689c6a684960c2a38772603"
			assert.deepStrictEqual(
				yield* verdict(GITHUB, SECRET, { "x-hub-signature-256": `sha256=${good}` }),
				VERIFIED,
			)
			const changed = "0".repeat(64)
			assert.deepStrictEqual(
				yield* verdict(GITHUB, SECRET, { "x-hub-signature-256": `sha256=${changed}` }),
				MISMATCH,
			)
			// signed for another body: the same words changed by one character do not check
			assert.deepStrictEqual(
				yield* verdict(
					GITHUB,
					SECRET,
					{ "x-hub-signature-256": `sha256=${good}` },
					new TextEncoder().encode(`{"alert":"disk full" }`),
				),
				MISMATCH,
			)
		}),
	)

	it.effect("refuses one with no signature header, as that, and one in the wrong secret", () =>
		Effect.gen(function* () {
			const good = "cbfd064cb3afd1c3c6b192b8366a109553879ceaf689c6a684960c2a38772603"
			assert.deepStrictEqual(yield* verdict(GITHUB, SECRET, {}), MISSING)
			assert.deepStrictEqual(
				yield* verdict(GITHUB, "another-secret-1", { "x-hub-signature-256": `sha256=${good}` }),
				MISMATCH,
			)
		}),
	)

	it.effect("checks by the reference webhook signing scheme, and refuses one too old", () =>
		Effect.gen(function* () {
			const headers = {
				"webhook-id": ID,
				"webhook-timestamp": String(AT),
				"webhook-signature": "v1,F7vT+8XRdATIBHXgPkxiHm2YNZ7jrcQ0HgqtI4pJktY=",
			}
			assert.deepStrictEqual(
				yield* verdict(STANDARD, "whsec_YS1zdGFuZGFyZC1zaWduaW5n", headers),
				VERIFIED,
			)
			assert.deepStrictEqual(
				yield* verdict(STANDARD, "whsec_YS1zdGFuZGFyZC1zaWduaW5n", headers, BODY_BYTES, OLD),
				STALE,
			)
			// no id, no time: nothing to check, so it is not signed
			assert.deepStrictEqual(
				yield* verdict(STANDARD, "whsec_YS1zdGFuZGFyZC1zaWduaW5n", {
					"webhook-signature": "v1,F7vT+8XRdATIBHXgPkxiHm2YNZ7jrcQ0HgqtI4pJktY=",
				}),
				MISSING,
			)
		}),
	)

	it.effect("checks by the reference payments provider's header, and refuses one too old", () =>
		Effect.gen(function* () {
			const good = "32fba3adb029918a25988ce006b8e53bd964d40080617b4698bf9a18f7327b24"
			const headers = { "stripe-signature": `t=${AT},v1=${good}` }
			assert.deepStrictEqual(yield* verdict(STRIPE, SECRET, headers), VERIFIED)
			assert.deepStrictEqual(yield* verdict(STRIPE, SECRET, headers, BODY_BYTES, OLD), STALE)
			assert.deepStrictEqual(
				yield* verdict(STRIPE, SECRET, { "stripe-signature": `t=${AT},v1=${"1".repeat(64)}` }),
				MISMATCH,
			)
		}),
	)

	it.effect("checks by a sender's own header, sha256 or sha1, and refuses one too old", () =>
		Effect.gen(function* () {
			const sha256 = "cbfd064cb3afd1c3c6b192b8366a109553879ceaf689c6a684960c2a38772603"
			const sha1 = "eca5782fc434a72162887f7a91c12b93de40e33e"
			assert.deepStrictEqual(
				yield* verdict(header("sha256"), SECRET, { "x-signature": sha256 }),
				VERIFIED,
			)
			assert.deepStrictEqual(
				yield* verdict(header("sha256"), SECRET, { "x-signature": `sha256= ${sha256}` }),
				VERIFIED,
			)
			assert.deepStrictEqual(
				yield* verdict(header("sha1"), SECRET, { "x-signature": `sha1=${sha1}` }),
				VERIFIED,
			)
			// where the delivery says when it was sent, a Date older than the tolerance is refused;
			// the header is the sender's own and is not signed, so this dates nothing it does not say
			const sent = DateTime.formatIso(DateTime.makeUnsafe(AT * 1000))
			const tooOld = DateTime.formatIso(DateTime.makeUnsafe((AT - 6 * 60) * 1000))
			assert.deepStrictEqual(
				yield* verdict(header("sha256"), SECRET, { "x-signature": sha256, date: sent }),
				VERIFIED,
			)
			assert.deepStrictEqual(
				yield* verdict(header("sha256"), SECRET, { "x-signature": sha256, date: tooOld }),
				STALE,
			)
			assert.deepStrictEqual(
				yield* verdict(header("sha1"), SECRET, { "x-signature": sha256 }),
				MISMATCH,
			)
		}),
	)

	it.effect("checks a shared token as it is sent, with nothing around it", () =>
		Effect.gen(function* () {
			// the door names a header as it is sent, in lower case
			assert.deepStrictEqual(yield* verdict(SHARED, TOKEN, { "x-webhook-token": TOKEN }), VERIFIED)
			assert.deepStrictEqual(
				yield* verdict(SHARED, TOKEN, { "x-webhook-token": ` ${TOKEN} ` }),
				VERIFIED,
			)
			// another token, the right one in another header, and no header at all
			assert.deepStrictEqual(
				yield* verdict(SHARED, TOKEN, { "x-webhook-token": "another" }),
				MISMATCH,
			)
			assert.deepStrictEqual(yield* verdict(SHARED, TOKEN, { "x-other": TOKEN }), MISSING)
			assert.deepStrictEqual(yield* verdict(SHARED, TOKEN, {}), MISSING)
			// a token that differs in its last character alone takes no less to refuse
			const almost = `${TOKEN.slice(0, -1)}0`
			assert.deepStrictEqual(yield* verdict(SHARED, TOKEN, { "x-webhook-token": almost }), MISMATCH)
		}),
	)

	it.effect("asks nothing of one that is checked by none", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* verdict(NONE, SECRET, {}), VERIFIED)
		}),
	)
	it.effect("takes a signature in either case of hex, and one said as base64", () =>
		Effect.gen(function* () {
			const sha256 = "CBFD064CB3AFD1C3C6B192B8366A109553879CEAF689C6A684960C2A38772603"
			assert.deepStrictEqual(
				yield* verdict(header("sha256"), SECRET, { "x-signature": sha256 }),
				VERIFIED,
			)
			assert.deepStrictEqual(
				yield* verdict(header("sha256"), SECRET, { "x-signature": sha256.toLowerCase() }),
				VERIFIED,
			)
			// the same bytes, said as base64
			const mac = createHmac("sha256", SECRET).update(BODY).digest("base64")
			assert.deepStrictEqual(
				yield* verdict(header("sha256"), SECRET, { "x-signature": mac }),
				VERIFIED,
			)
		}),
	)

	it.effect("answers no to a signature that is not decodable, and never throws", () =>
		Effect.gen(function* () {
			// the right letters at the wrong length, and letters that are not base64 at all
			for (const said of ["Z", "abcde", "a!b+c=="]) {
				assert.deepStrictEqual(
					yield* verdict(STANDARD, "whsec_YS1zdGFuZGFyZC1zaWduaW5n", {
						"webhook-id": ID,
						"webhook-timestamp": String(AT),
						"webhook-signature": `v1,${said}`,
					}),
					MISMATCH,
				)
			}
		}),
	)

	// SEEN: a secret that passes the form and decodes to no bytes made Web Crypto refuse the key,
	// the promise rejected, and the delivery was answered 500 as a fault where 401 was owed.
	it.effect("fails with its own error, not a fault, where the secret makes no key", () =>
		Effect.gen(function* () {
			const headers = {
				"webhook-id": ID,
				"webhook-timestamp": String(AT),
				"webhook-signature": "v1,F7vT+8XRdATIBHXgPkxiHm2YNZ7jrcQ0HgqtI4pJktY=",
			}
			const refusal = yield* Effect.flip(verdict(STANDARD, "whsec_", headers))
			assert.strictEqual(refusal._tag, "SigningKeyRefused")
		}),
	)

	it.effect("reads a header of thousands of signatures, or of spaces, at once", () =>
		Effect.gen(function* () {
			const body = new Uint8Array(256 * 1024)
			const mac = createHmac("sha256", SECRET).update(`${AT}.`).update(body).digest("hex")
			const wrong = "v1=00,".repeat(20_000)
			const from = performance.now()
			assert.deepStrictEqual(
				yield* verdict(STRIPE, SECRET, { "stripe-signature": `t=${AT},${wrong}v1=${mac}` }, body),
				VERIFIED,
			)
			assert.deepStrictEqual(
				yield* verdict(STRIPE, SECRET, { "stripe-signature": `t=${" ".repeat(120_000)}!` }, body),
				MISSING,
			)
			assert.isBelow(performance.now() - from, 1000)
		}),
	)
})
