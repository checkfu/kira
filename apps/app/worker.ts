import { ACTOR_HEADER, AGENT_HEADER } from "@kira/board/Handlers"
import { FRAME_HEADERS, fromAnotherSite } from "@kira/board/ScreensDoor"
import { CONSENT_PATH } from "@kira/door/Waiting"
import type { WaitingStore } from "@kira/door/Waiting"
import { handleConsent } from "./Consent.ts"

interface Fetcher {
	fetch(request: Request): Promise<Response>
}

interface Env {
	readonly ASSETS: Fetcher
	readonly KIRA: Fetcher
	readonly OAUTH_KV: WaitingStore
}

interface Access {
	getIdentity(): Promise<{ readonly email?: string } | undefined>
}

// The person Cloudflare Access let through. Never a header: a request can carry any header.
const emailOf = async (ctx: { readonly access?: Access }) =>
	(await ctx.access?.getIdentity())?.email

/**
 * The agent door's origin. Deployed, the door's worker is named after this one ("kira-app-…" is
 * "kira-door-…") on the same workers.dev subdomain. Anywhere else the app can't tell.
 */
const doorOf = (request: Request) => {
	const { protocol, hostname } = new URL(request.url)
	const [name = "", ...rest] = hostname.split(".")
	return hostname.endsWith(".workers.dev") && name.startsWith("kira-app-")
		? `${protocol}//${name.replace("kira-app-", "kira-door-")}.${rest.join(".")}`
		: null
}

/** The same answer, never to be shown inside another site's page. */
const unframed = (response: Response) => {
	// a socket's answer is not a page, and its headers cannot be rewritten
	if (response.status === 101) {
		return response
	}
	const answer = new Response(response.body, response)
	for (const [name, value] of Object.entries(FRAME_HEADERS)) {
		if (!answer.headers.has(name)) {
			answer.headers.set(name, value)
		}
	}
	return answer
}

const answer = async (request: Request, env: Env, ctx: { readonly access?: Access }) => {
	const path = new URL(request.url).pathname
	if (path === CONSENT_PATH) {
		const email = await emailOf(ctx)
		return handleConsent(request, env.OAUTH_KV, email?.toLowerCase())
	}
	if (!path.startsWith("/api")) {
		return env.ASSETS.fetch(request)
	}
	// Another site's page cannot send a command, or read, as the person signed in here.
	if (
		fromAnotherSite({
			method: request.method,
			url: request.url,
			origin: request.headers.get("origin"),
			site: request.headers.get("sec-fetch-site"),
			upgrade: request.headers.get("upgrade") !== null,
		})
	) {
		return Response.json({ error: "That didn't come from Kira's own page." }, { status: 403 })
	}
	if (path === "/api/door") {
		return Response.json({ url: doorOf(request) })
	}
	const forwarded = new Request(request)
	forwarded.headers.delete(ACTOR_HEADER)
	forwarded.headers.delete(AGENT_HEADER)
	const email = await emailOf(ctx)
	if (email !== undefined) {
		forwarded.headers.set(ACTOR_HEADER, email.toLowerCase())
	}
	return env.KIRA.fetch(forwarded)
}

export default {
	async fetch(request: Request, env: Env, ctx: { readonly access?: Access }) {
		return unframed(await answer(request, env, ctx))
	},
}
