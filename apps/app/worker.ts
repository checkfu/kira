import { ACTOR_HEADER } from "@kira/kernel/Session.middleware"

interface Fetcher {
	fetch(request: Request): Promise<Response>
}

interface Env {
	readonly ASSETS: Fetcher
	readonly KIRA: Fetcher
}

interface Access {
	getIdentity(): Promise<{ readonly email?: string } | undefined>
}

export default {
	async fetch(request: Request, env: Env, ctx: { readonly access?: Access }) {
		if (!new URL(request.url).pathname.startsWith("/api")) {
			return env.ASSETS.fetch(request)
		}
		const forwarded = new Request(request)
		forwarded.headers.delete(ACTOR_HEADER)
		const email = (await ctx.access?.getIdentity())?.email
		if (email !== undefined) {
			forwarded.headers.set(ACTOR_HEADER, email.toLowerCase())
		}
		return env.KIRA.fetch(forwarded)
	},
}
