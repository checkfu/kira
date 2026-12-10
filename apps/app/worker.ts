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

export default {
	async fetch(request: Request, env: Env, ctx: { readonly access?: Access }) {
		const path = new URL(request.url).pathname
		if (path === CONSENT_PATH) {
			const email = (await ctx.access?.getIdentity())?.email
			return handleConsent(request, env.OAUTH_KV, email?.toLowerCase())
		}
		if (!path.startsWith("/api")) {
			return env.ASSETS.fetch(request)
		}
		const forwarded = new Request(request)
		forwarded.headers.delete(ACTOR_HEADER)
		forwarded.headers.delete(AGENT_HEADER)
		const email = (await ctx.access?.getIdentity())?.email
		if (email !== undefined) {
			forwarded.headers.set(ACTOR_HEADER, email.toLowerCase())
		}
		return env.KIRA.fetch(forwarded)
	},
}
