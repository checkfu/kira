import type { WebhookVerification } from "@kira/board/AutomationDefinition"
import { createHmac } from "node:crypto"
import { DateTime, Effect } from "effect"
import { assert, describe, it } from "@effect/vitest"
import { signedDelivery } from "../src/WebhookVerify.ts"

// A delivery checked by the scheme its automation picked: known signatures, made once with the
// schemes' own rules, check; a changed one, an old one, and one missing its header do not. Web
// Crypto verifies, so the comparison takes as long whichever way it goes.

const BODY = `{"alert":"disk full"}`
const BODY_BYTES = new TextEncoder().encode(BODY)
const SECRET = "kira-signing-secret"
const ID = "msg_1Q9G"
/** A time within the tolerance of every scheme that says one. */
const AT = 1_765_800_000
const FRESH = AT + 60
const OLD = AT + 6 * 60

const of_ = (headers: Record<string, string>) => ({ of: (name: string) => headers[name] })

const checks = (
	verification: WebhookVerification,
	secret: string,
	headers: Record<string, string>,
	body: Uint8Array<ArrayBuffer> = BODY_BYTES,
	at = FRESH,
) => signedDelivery(verification, secret, of_(headers), body, at)
const GITHUB: WebhookVerification = { _tag: "GitHub", secretRef: "{{secrets.SIGNING}}" }
const STANDARD: WebhookVerification = {
	_tag: "StandardWebhooks",
	secretRef: "{{secrets.STANDARD}}",
}
const STRIPE: WebhookVerification = { _tag: "Stripe", secretRef: "{{secrets.STRIPE}}" }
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
			assert.strictEqual(
				yield* checks(GITHUB, SECRET, { "x-hub-signature-256": `sha256=${good}` }),
				true,
			)
			const changed = "0".repeat(64)
			assert.strictEqual(
				yield* checks(GITHUB, SECRET, { "x-hub-signature-256": `sha256=${changed}` }),
				false,
			)
			// signed for another body: the same words changed by one character do not check
			assert.strictEqual(
				yield* checks(
					GITHUB,
					SECRET,
					{ "x-hub-signature-256": `sha256=${good}` },
					new TextEncoder().encode(`{"alert":"disk full" }`),
				),
				false,
			)
		}),
	)

	it.effect("refuses one with no signature header, and one in the wrong secret", () =>
		Effect.gen(function* () {
			const good = "cbfd064cb3afd1c3c6b192b8366a109553879ceaf689c6a684960c2a38772603"
			assert.strictEqual(yield* checks(GITHUB, SECRET, {}), false)
			assert.strictEqual(
				yield* checks(GITHUB, "another-secret-1", { "x-hub-signature-256": `sha256=${good}` }),
				false,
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
			assert.strictEqual(yield* checks(STANDARD, "whsec_YS1zdGFuZGFyZC1zaWduaW5n", headers), true)
			assert.strictEqual(
				yield* checks(STANDARD, "whsec_YS1zdGFuZGFyZC1zaWduaW5n", headers, BODY_BYTES, OLD),
				false,
			)
			// no id, no time: nothing to check, so it is not signed
			assert.strictEqual(
				yield* checks(STANDARD, "whsec_YS1zdGFuZGFyZC1zaWduaW5n", {
					"webhook-signature": "v1,F7vT+8XRdATIBHXgPkxiHm2YNZ7jrcQ0HgqtI4pJktY=",
				}),
				false,
			)
		}),
	)

	it.effect("checks by the reference payments provider's header, and refuses one too old", () =>
		Effect.gen(function* () {
			const good = "32fba3adb029918a25988ce006b8e53bd964d40080617b4698bf9a18f7327b24"
			const headers = { "stripe-signature": `t=${AT},v1=${good}` }
			assert.strictEqual(yield* checks(STRIPE, SECRET, headers), true)
			assert.strictEqual(yield* checks(STRIPE, SECRET, headers, BODY_BYTES, OLD), false)
			assert.strictEqual(
				yield* checks(STRIPE, SECRET, { "stripe-signature": `t=${AT},v1=${"1".repeat(64)}` }),
				false,
			)
		}),
	)

	it.effect("checks by a sender's own header, sha256 or sha1, and refuses one too old", () =>
		Effect.gen(function* () {
			const sha256 = "cbfd064cb3afd1c3c6b192b8366a109553879ceaf689c6a684960c2a38772603"
			const sha1 = "eca5782fc434a72162887f7a91c12b93de40e33e"
			assert.strictEqual(yield* checks(header("sha256"), SECRET, { "x-signature": sha256 }), true)
			assert.strictEqual(
				yield* checks(header("sha256"), SECRET, { "x-signature": `sha256= ${sha256}` }),
				true,
			)
			assert.strictEqual(
				yield* checks(header("sha1"), SECRET, { "x-signature": `sha1=${sha1}` }),
				true,
			)
			// where the delivery says when it was sent, a Date older than the tolerance is refused
			const sent = DateTime.formatIso(DateTime.makeUnsafe(AT * 1000))
			const tooOld = DateTime.formatIso(DateTime.makeUnsafe((AT - 6 * 60) * 1000))
			assert.strictEqual(
				yield* checks(header("sha256"), SECRET, { "x-signature": sha256, date: sent }),
				true,
			)
			assert.strictEqual(
				yield* checks(header("sha256"), SECRET, { "x-signature": sha256, date: tooOld }),
				false,
			)
			assert.strictEqual(yield* checks(header("sha1"), SECRET, { "x-signature": sha256 }), false)
		}),
	)

	it.effect("asks nothing of one that is checked by none", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* checks(NONE, SECRET, {}), true)
		}),
	)
	it.effect("takes a signature in either case of hex, and one said as base64", () =>
		Effect.gen(function* () {
			const sha256 = "CBFD064CB3AFD1C3C6B192B8366A109553879CEAF689C6A684960C2A38772603"
			assert.strictEqual(yield* checks(header("sha256"), SECRET, { "x-signature": sha256 }), true)
			assert.strictEqual(
				yield* checks(header("sha256"), SECRET, { "x-signature": sha256.toLowerCase() }),
				true,
			)
			// the same bytes, said as base64
			const mac = createHmac("sha256", SECRET).update(BODY).digest("base64")
			assert.strictEqual(yield* checks(header("sha256"), SECRET, { "x-signature": mac }), true)
		}),
	)

	it.effect("answers no to a signature that is not decodable, and never throws", () =>
		Effect.gen(function* () {
			// the right letters at the wrong length, and letters that are not base64 at all
			for (const said of ["Z", "abcde", "a!b+c=="]) {
				assert.strictEqual(
					yield* checks(
						STANDARD,
						"whsec_YS1zdGFuZGFyZC1zaWduaW5n",
						{ "webhook-id": ID, "webhook-timestamp": String(AT), "webhook-signature": `v1,${said}` },
					),
					false,
				)
			}
		}),
	)
})
