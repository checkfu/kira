import { Effect } from "effect"
import { GITHUB_HOOK_PATH } from "./ScreensDoor.ts"
import { ACT_BODY_MOST } from "./AutomationActWire.ts"

/**
 * A webhook address's secret: 32 random bytes as hex, shown once, kept only as its SHA-256 digest.
 * A delivery's secret is digested and compared with the kept ones in constant time.
 */

const hex = (bytes: Uint8Array) =>
	Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")

/** The SHA-256 of a text, as hex. */
export const digestOf = (text: string) =>
	Effect.promise(async () =>
		hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))),
	)

/** A new secret and its digest. */
export const newHookSecret = Effect.suspend(() => {
	const secret = hex(crypto.getRandomValues(new Uint8Array(32)))
	return Effect.map(digestOf(secret), (digest) => ({ secret, digest }))
})

/** Whether two digests are the same, taking as long whichever character differs. */
export const sameDigest = (one: string, other: string): boolean => {
	if (one.length !== other.length) {
		return false
	}
	let differ = 0
	for (let index = 0; index < one.length; index += 1) {
		differ |= one.charCodeAt(index) ^ other.charCodeAt(index)
	}
	return differ === 0
}

/** The most a delivery from the code host may weigh. */
export const GITHUB_HOOK_MOST = 1_000_000
/** The most an automation's delivery may weigh. */
export const AUTOMATION_HOOK_MOST = 256 * 1024
/** An automation's address after its prefix: its id, encoded, then its secret. */
const AUTOMATION_SHAPE = /^[^/]{1,600}\/[0-9a-f]{64}$/u

/**
 * A webhook as the public door meets it, before the workspace hears anything. Outside services
 * cannot sign in, so their deliveries come in by the door, which has no sign-in in front of it.
 * Each is still proven to the workspace by its own secret (the code host's signature over its
 * bytes; the secret in an automation's address). What the door turns away here costs the
 * workspace nothing: a path that is no webhook's, a method that is not POST, a delivery that
 * does not say how much it weighs or weighs too much, and one from the code host with no
 * signature at all.
 */
export const hookAtDoor = (call: {
	readonly method: string
	readonly path: string
	/** its Content-Length header, as it came */
	readonly length: string | null
	/** whether it carries the code host's signature header */
	readonly signed: boolean
}):
	| { readonly _tag: "NotAHook" }
	| { readonly _tag: "Refused"; readonly status: number; readonly words: string }
	| { readonly _tag: "Pass" } => {
	const github = call.path === GITHUB_HOOK_PATH
	// an automation's act step, called by the agent service: its proof is in a header the workspace checks
	const act =
		call.path.startsWith(AUTOMATION_ACT_PATH) &&
		/^[^/]{1,600}$/u.test(call.path.slice(AUTOMATION_ACT_PATH.length))
	const automation =
		call.path.startsWith(AUTOMATION_HOOK_PATH) &&
		AUTOMATION_SHAPE.test(call.path.slice(AUTOMATION_HOOK_PATH.length))
	if (!github && !automation && !act) {
		// an automation's prefix with anything else after it is no address at all
		return call.path.startsWith(AUTOMATION_HOOK_PATH) || call.path.startsWith(AUTOMATION_ACT_PATH)
			? { _tag: "Refused", status: 404, words: "Not Found" }
			: { _tag: "NotAHook" }
	}
	if (call.method !== "POST") {
		return { _tag: "Refused", status: 405, words: "A webhook is delivered with POST." }
	}
	const weighs =
		call.length === null || !/^\d{1,12}$/u.test(call.length) ? undefined : Number(call.length)
	if (weighs === undefined) {
		return { _tag: "Refused", status: 411, words: "A delivery says how much it weighs." }
	}
	if (weighs > (github ? GITHUB_HOOK_MOST : act ? ACT_BODY_MOST : AUTOMATION_HOOK_MOST)) {
		return { _tag: "Refused", status: 413, words: "That delivery is too large." }
	}
	if (github && !call.signed) {
		return { _tag: "Refused", status: 401, words: "A delivery is signed." }
	}
	return { _tag: "Pass" }
}

/** Where an automation's act steps call the door: its id; the proof is a header. */
export const AUTOMATION_ACT_PATH = "/api/automation/act/"

/** Where an automation's webhook is delivered: its id, then its secret. */
export const AUTOMATION_HOOK_PATH = "/api/hooks/automation/"
export const automationHookPath = (id: string, secret: string) =>
	`${AUTOMATION_HOOK_PATH}${encodeURIComponent(id)}/${secret}`
