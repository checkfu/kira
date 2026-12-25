import * as Effect from "effect/Effect"
import { CONSENT_PATH, readWaitingWhen, RETURN_PATH, writeWaiting } from "@kira/door/Waiting"
import type { Waiting, WaitingStore } from "@kira/door/Waiting"

/**
 * The consent page, behind Cloudflare Access: Cloudflare has signed the
 * person in before this runs. It shows what the spec asks of it (section 9):
 * the app's name, the domain that publishes it, where its access goes, and a
 * warning when that is an app on this computer.
 */

export const escaped = (value: string) =>
	value.replaceAll(/[&<>"']/gu, (c) => `&#${c.charCodeAt(0)};`)

const headers = {
	"Content-Type": "text/html; charset=utf-8",
	"Cache-Control": "no-store",
	"Content-Security-Policy":
		"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self' http: https: kira:; frame-ancestors 'none'",
	"X-Frame-Options": "DENY",
	"Referrer-Policy": "same-origin",
}

const shell = (title: string, body: string) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escaped(title)}</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<style>
	:root { color-scheme: light dark; font-family: system-ui, sans-serif; }
	body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: light-dark(#f7f7f8, #111113); color: light-dark(#1b1b1f, #ececf0); }
	main { box-sizing: border-box; width: min(420px, calc(100vw - 32px)); background: light-dark(#fff, #1b1b1f); border: 1px solid light-dark(#e4e4e8, #2c2c32); border-radius: 12px; padding: 24px; }
	h1 { font-size: 17px; font-weight: 600; margin: 0 0 12px; }
	p { font-size: 14px; line-height: 1.5; margin: 0 0 12px; color: light-dark(#4a4a55, #b4b4bf); }
	strong { color: light-dark(#1b1b1f, #ececf0); font-weight: 600; }
	.warn { border-radius: 8px; padding: 10px 12px; background: light-dark(#fff6e5, #2b2210); color: light-dark(#7a4b00, #f3c26b); }
	.choice { display: flex; gap: 10px; align-items: flex-start; font-size: 14px; line-height: 1.5; margin: 0 0 10px; color: light-dark(#4a4a55, #b4b4bf); }
	.choice input { margin-top: 4px; }
	.row { display: flex; gap: 8px; justify-content: flex-end; margin-top: 20px; }
	button { font: inherit; font-size: 14px; border-radius: 8px; padding: 8px 14px; border: 1px solid light-dark(#d9d9df, #33333a); background: transparent; color: inherit; cursor: pointer; }
	button[value="allow"] { background: #5e6ad2; border-color: #5e6ad2; color: #fff; }
</style>
<main>${body}</main>
</html>`

/** One of the pages a person answers behind the sign-in, in kira's plain dress. */
export const plainPage = (status: number, title: string, body: string) =>
	new Response(shell(title, body), { status, headers })

const expired = () =>
	plainPage(
		400,
		"Sign-in expired",
		"<h1>This sign-in has expired</h1><p>Start again from your app.</p>",
	)

/**
 * A machine asking to be connected: what it will do, and, in plain words,
 * that the rest of the workspace can watch what runs on it.
 */
const machineConsent = (id: string, waiting: Waiting, person: string) =>
	plainPage(
		200,
		`Connect ${waiting.client.name}?`,
		`<h1>Connect ${escaped(waiting.client.name)} to kira as you?</h1>
<p>This computer will run your Code sessions, with the coding tools you are signed in to there. kira is given none of those sign-ins.</p>
<p class="warn"><strong>Everyone in this workspace can watch</strong> the Code sessions on this machine as they happen, and read them afterwards. Only you, <strong>${escaped(person)}</strong>, can message them.</p>
<p>It cannot read or change issues, messages or files in kira. You can disconnect it in kira at any time.</p>
<p>Access goes to <strong>${escaped(waiting.client.redirectHost)}</strong>. Continue only if you just started this from that computer.</p>
<form method="post" action="${CONSENT_PATH}">
	<input type="hidden" name="sign-in" value="${escaped(id)}">
	<div class="row">
		<button name="answer" value="deny">Deny</button>
		<button name="answer" value="allow" autofocus>Connect</button>
	</div>
</form>`,
	)

const consent = (id: string, waiting: Waiting, person: string) => {
	if (waiting.scope.includes("machine")) {
		return machineConsent(id, waiting, person)
	}
	const name = escaped(waiting.client.name)
	const origin =
		waiting.client.domain === null
			? "<p>This app registered itself, so its name is not verified.</p>"
			: `<p>Published by <strong>${escaped(waiting.client.domain)}</strong>.</p>`
	const local = waiting.client.loopback
		? `<p class="warn">This sends access to an app on your computer. Continue only if you just started signing in from it.</p>`
		: ""
	return plainPage(
		200,
		`Allow ${waiting.client.name}?`,
		`<h1>Allow ${name} to use kira as you?</h1>
${origin}
<p>It can read everything in this workspace that you can, your direct conversations included, as <strong>${escaped(person)}</strong>. Everything it does is recorded as this app, acting for you, and can be undone.</p>
<p>Access goes to <strong>${escaped(waiting.client.redirectHost)}</strong>.</p>
${local}
<form method="post" action="${CONSENT_PATH}">
	<input type="hidden" name="sign-in" value="${escaped(id)}">
	<label class="choice"><input type="checkbox" name="may-write" checked> <span><strong>Let it change things.</strong> Without this, it only reads and posts messages.</span></label>
	<label class="choice"><input type="checkbox" name="trusted" checked> <span><strong>Trust what it writes.</strong> Without this, its writing is marked as coming from outside until a person takes it over. You can change this later in Settings.</span></label>
	<div class="row">
		<button name="answer" value="deny">Deny</button>
		<button name="answer" value="allow" autofocus>Allow</button>
	</div>
</form>`,
	)
}

/** A form post from this page only: browsers send Sec-Fetch-Site, and Origin on a POST. */
export const fromThisPage = (request: Request) => {
	const site = request.headers.get("Sec-Fetch-Site")
	const origin = request.headers.get("Origin")
	return (
		(site === null || site === "same-origin") &&
		origin !== null &&
		origin === new URL(request.url).origin
	)
}

export const handleConsent = async (
	request: Request,
	kv: WaitingStore,
	person: string | undefined,
): Promise<Response> => {
	if (person === undefined) {
		return plainPage(
			401,
			"Signed out",
			"<h1>You're signed out</h1><p>Sign in to kira, then start again from your app.</p>",
		)
	}
	const read = (id: string) =>
		Effect.runPromise(
			readWaitingWhen(kv, id, () => true),
			{ signal: request.signal },
		)
	if (request.method === "GET") {
		const id = new URL(request.url).searchParams.get("sign-in") ?? ""
		const waiting = await read(id)
		return waiting === null || waiting.answer !== undefined
			? expired()
			: consent(id, waiting, person)
	}
	if (request.method !== "POST") {
		return new Response(null, { status: 405, headers: { Allow: "GET, POST" } })
	}
	if (!fromThisPage(request)) {
		return plainPage(
			403,
			"Refused",
			"<h1>Refused</h1><p>That answer did not come from this page.</p>",
		)
	}
	const form = await request.formData()
	const id = String(form.get("sign-in") ?? "")
	const waiting = await read(id)
	if (waiting === null || waiting.answer !== undefined) {
		return expired()
	}
	await writeWaiting(kv, id, {
		...waiting,
		answer: {
			approved: form.get("answer") === "allow",
			person,
			mayWrite: form.get("may-write") !== null,
			trusted: form.get("trusted") !== null,
		},
	})
	const back = new URL(RETURN_PATH, waiting.door)
	back.searchParams.set("sign-in", id)
	return new Response(null, {
		status: 303,
		headers: { Location: back.toString(), "Cache-Control": "no-store" },
	})
}
