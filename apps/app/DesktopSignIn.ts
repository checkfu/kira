import { escaped, plainPage, fromThisPage } from "./Consent.ts"

/**
 * Signing the desktop app in from the person's own browser, behind Cloudflare Access: Cloudflare has
 * signed them in before this runs. On their yes the sign-in this browser has for kira is handed to the
 * app on the same computer.
 *
 * It is handed over sealed. The app makes a key pair for this one sign-in and sends the public half
 * here; only the app that asked can open what comes back, whoever else sees the address it comes in.
 * Nothing is kept here: an answer never used is lost with the address it was in. The answer goes to
 * the app's own scheme, so to the computer this browser runs on, and never to an address asked for.
 */

/** Under /api, which a deployment hands to the worker before it looks for a page (alchemy.run.ts). */
export const DESKTOP_PATH = "/api/desktop/sign-in"
/** Where the browser is sent back to: the app holds this scheme on the computer it is on. */
const BACK = "kira://signed-in"

/** A public key on P-256 as raw bytes: 65 of them, in base64url. */
const KEY = /^[\w-]{87}$/u
/** What the app knows its own question by: 16 bytes or more. */
const STATE = /^[\w-]{22,86}$/u

const bytesIn = (text: string): Uint8Array<ArrayBuffer> => {
	const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"))
	return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}
const textOf = (bytes: Uint8Array): string =>
	btoa(String.fromCharCode(...bytes))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replaceAll("=", "")
const utf8 = (text: string) => new TextEncoder().encode(text)

const CURVE = { name: "ECDH", namedCurve: "P-256" }

/**
 * The token, for the holder of `key` alone: a key pair made for this answer agrees on a secret with
 * it, and what that gives seals the token. The question's state and this kira's own address are bound
 * in, so an answer opens for no other question and as no other kira's.
 */
export const sealed = async (
	token: string,
	to: { readonly key: string; readonly state: string; readonly origin: string },
): Promise<string> => {
	const theirs = await crypto.subtle.importKey("raw", bytesIn(to.key), CURVE, false, [])
	const { privateKey, publicKey } = await crypto.subtle.generateKey(CURVE, false, ["deriveBits"])
	const agreed = await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, privateKey, 256)
	const secret = await crypto.subtle.deriveKey(
		{ name: "HKDF", hash: "SHA-256", salt: utf8(to.state), info: utf8("kira desktop sign-in") },
		await crypto.subtle.importKey("raw", agreed, "HKDF", false, ["deriveKey"]),
		{ name: "AES-GCM", length: 256 },
		false,
		["encrypt"],
	)
	const iv = crypto.getRandomValues(new Uint8Array(12))
	const body = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv, additionalData: utf8(to.origin) },
		secret,
		utf8(token),
	)
	const mine = new Uint8Array(await crypto.subtle.exportKey("raw", publicKey))
	return textOf(new Uint8Array([...mine, ...iv, ...new Uint8Array(body)]))
}

const malformed = () =>
	plainPage(
		400,
		"Start again",
		"<h1>This sign-in can't be used</h1><p>Start again from the kira app.</p>",
	)

/** Answers the page and the press on it. `person` is who Access let through, and `token` what it signed. */
export const handleDesktopSignIn = async (
	request: Request,
	person: string | undefined,
	token: string | null,
): Promise<Response> => {
	if (person === undefined || token === null) {
		return plainPage(
			401,
			"Signed out",
			"<h1>You're signed out</h1><p>Sign in to kira, then start again from the kira app.</p>",
		)
	}
	if (request.method !== "GET" && request.method !== "POST") {
		return new Response(null, { status: 405, headers: { Allow: "GET, POST" } })
	}
	const { origin, searchParams } = new URL(request.url)
	if (request.method === "GET") {
		const key = searchParams.get("key") ?? ""
		const state = searchParams.get("state") ?? ""
		return KEY.test(key) && STATE.test(state)
			? plainPage(
					200,
					"Sign in to the kira app?",
					`<h1>Sign in to the kira app on this computer?</h1>
<p>It will be signed in as you, <strong>${escaped(person)}</strong>, for as long as this browser is.</p>
<p class="warn">Continue only if you just pressed Sign in in the app.</p>
<form method="post" action="${DESKTOP_PATH}">
	<input type="hidden" name="key" value="${escaped(key)}">
	<input type="hidden" name="state" value="${escaped(state)}">
	<div class="row">
		<button name="answer" value="deny">Cancel</button>
		<button name="answer" value="allow">Sign in</button>
	</div>
</form>`,
				)
			: malformed()
	}
	if (!fromThisPage(request)) {
		return plainPage(
			403,
			"Refused",
			"<h1>Refused</h1><p>That answer did not come from this page.</p>",
		)
	}
	const form = await request.formData()
	const key = String(form.get("key") ?? "")
	const state = String(form.get("state") ?? "")
	if (!KEY.test(key) || !STATE.test(state)) {
		return malformed()
	}
	const back = new URLSearchParams({ state })
	if (form.get("answer") === "allow") {
		try {
			back.set("sealed", await sealed(token, { key, state, origin }))
		} catch {
			// 65 bytes that are no point of the curve
			return malformed()
		}
	}
	return new Response(null, {
		status: 303,
		headers: { Location: `${BACK}?${back}`, "Cache-Control": "no-store" },
	})
}
