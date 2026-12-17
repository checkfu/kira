// A stand-in for an APP that signs people in with an account, served by the agent-service stand-in
// (host-standin.ts) on its own port under /standin-app. For LOOKING AT the connect link on a dev stage; never
// deployed, nothing imports it but the stand-in. It is the app's side of the round: where kira is sent to
// sign in (a tiny page with Allow and Deny), what kira registers itself as, and what it trades a code for.
//
//   GET  /standin-app/.well-known/oauth-protected-resource      which server signs people in
//   GET  /standin-app/.well-known/oauth-authorization-server    where to register, ask and trade
//   POST /standin-app/register                                  kira registers itself, as a public client
//   GET  /standin-app/authorize?redirect_uri&state&...          the sign-in page: Allow or Deny
//   GET  /standin-app/allow?redirect_uri&state                  Allow: back to kira with a code
//   GET  /standin-app/deny?redirect_uri&state                   Deny: back to kira with access_denied
//   POST /standin-app/token                                     the code, for tokens (made up: not secrets)
//
// kira's server only asks an app on a public https address, by design, so the product will not go to this
// one on a machine's own port: the round is run end to end by tests/ConnectRound.test.ts against a client
// that answers as a public app, and this page shows what a person sees at the app's own page.
import type http from "node:http"

/** Where the stand-in app lives under the stand-in's port. */
export const APP_PATH = "/standin-app"
/** The code the stand-in app gives back: made up, and said by the page only as an address. */
export const STANDIN_CODE = "standin-code"

const page = (title: string, body: string): string =>
	`<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:16px system-ui;max-width:28rem;margin:4rem auto">${body}`

/** Whether an address is one a person is sent back to: kira's own, by path, whatever its host. */
const sendBack = (given: string | null): URL | undefined => {
	try {
		return given === null ? undefined : new URL(given)
	} catch {
		return undefined
	}
}

const escapeHtml = (text: string): string =>
	text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")

/**
 * Answers a call of the stand-in app, and says whether it was one. `body` is what was posted, as the
 * stand-in read it; `base` is the stand-in's own address.
 */
export const standinApp = (
	method: string,
	url: URL,
	base: string,
	res: http.ServerResponse,
): boolean => {
	if (!url.pathname.startsWith(`${APP_PATH}/`)) {
		return false
	}
	const here = `${base}${APP_PATH}`
	const json = (status: number, said: unknown) => {
		res.writeHead(status, { "content-type": "application/json" })
		res.end(JSON.stringify(said))
	}
	const rest = url.pathname.slice(APP_PATH.length)
	if (rest.startsWith("/.well-known/oauth-protected-resource")) {
		json(200, { resource: `${here}/mcp`, authorization_servers: [here] })
		return true
	}
	if (rest.startsWith("/.well-known/oauth-authorization-server")) {
		json(200, {
			issuer: here,
			authorization_endpoint: `${here}/authorize`,
			token_endpoint: `${here}/token`,
			registration_endpoint: `${here}/register`,
			code_challenge_methods_supported: ["S256"],
		})
		return true
	}
	if (rest === "/register" && method === "POST") {
		json(201, { client_id: "standin-client" })
		return true
	}
	if (rest === "/token" && method === "POST") {
		json(200, {
			access_token: "standin-access",
			refresh_token: "standin-refresh",
			expires_in: 3600,
			token_type: "Bearer",
		})
		return true
	}
	if (rest === "/authorize" && method === "GET") {
		const back = sendBack(url.searchParams.get("redirect_uri"))
		if (back === undefined) {
			res.writeHead(400, { "content-type": "text/html" })
			res.end(page("Stand-in app", "<p>This sign-in has nowhere to go back to.</p>"))
			return true
		}
		const carried = new URLSearchParams({
			redirect_uri: back.href,
			state: url.searchParams.get("state") ?? "",
		}).toString()
		res.writeHead(200, { "content-type": "text/html" })
		res.end(
			page(
				"Stand-in app: sign in",
				`<h1>Stand-in app</h1><p>kira asks to read and write your notes here.</p>` +
					`<p><a id="allow" href="${APP_PATH}/allow?${escapeHtml(carried)}">Allow</a> ` +
					`<a id="deny" href="${APP_PATH}/deny?${escapeHtml(carried)}">Deny</a></p>`,
			),
		)
		return true
	}
	if ((rest === "/allow" || rest === "/deny") && method === "GET") {
		const back = sendBack(url.searchParams.get("redirect_uri"))
		if (back === undefined) {
			res.writeHead(400, { "content-type": "text/plain" })
			res.end("Nowhere to go back to.")
			return true
		}
		if (rest === "/allow") {
			back.searchParams.set("code", STANDIN_CODE)
		} else {
			back.searchParams.set("error", "access_denied")
		}
		back.searchParams.set("state", url.searchParams.get("state") ?? "")
		res.writeHead(302, { location: back.href, "cache-control": "no-store" })
		res.end()
		return true
	}
	res.writeHead(404, { "content-type": "application/json" })
	res.end(JSON.stringify({ error: "not found" }))
	return true
}
