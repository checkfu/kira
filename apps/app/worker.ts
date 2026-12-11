import { MEMBER_HEADER } from "@kira/core/Pulse"
import { ACTOR_HEADER, AGENT_HEADER } from "@kira/core/Session.middleware"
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

// Cloudflare Access names the person in this header on every request it lets through.
const emailOf = async (request: Request, ctx: { readonly access?: Access }) =>
	(await ctx.access?.getIdentity())?.email ??
	request.headers.get("cf-access-authenticated-user-email") ??
	undefined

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

export default {
	async fetch(request: Request, env: Env, ctx: { readonly access?: Access }) {
		const path = new URL(request.url).pathname
		if (path === CONSENT_PATH) {
			const email = await emailOf(request, ctx)
			return handleConsent(request, env.OAUTH_KV, email?.toLowerCase())
		}
		if (path === "/api/door") {
			return Response.json({ url: doorOf(request) })
		}
		if (!path.startsWith("/api")) {
			return env.ASSETS.fetch(request)
		}
		const forwarded = new Request(request)
		forwarded.headers.delete(ACTOR_HEADER)
		forwarded.headers.delete(AGENT_HEADER)
		forwarded.headers.delete(MEMBER_HEADER)
		const email = await emailOf(request, ctx)
		if (email !== undefined) {
			forwarded.headers.set(ACTOR_HEADER, email.toLowerCase())
		}
		return env.KIRA.fetch(forwarded)
	},
}
