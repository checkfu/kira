import {
	AuthorizationError,
	CimdFetchError,
	OAuthAuthorizationServer,
	OAuthResourceServer,
} from "@cloudflare/workers-oauth-provider"
import { ACTOR_HEADER, AGENT_HEADER, APP_URL_HEADER } from "@kira/board/Handlers"
import {
	CONSENT_PATH,
	newWaitingId,
	readWaiting,
	RETURN_PATH,
	waitingKey,
	writeWaiting,
} from "./Waiting.ts"

/**
 * The agent door (spec section 9). Public and outside Cloudflare Access: an
 * MCP client reaches /mcp, is told where to sign in, registers itself, and
 * sends the person's browser to /authorize. The door sends that browser on
 * to the consent page, which is behind Access, so Cloudflare signs the person
 * in. When they allow it, the door connects a new Agent for them and hands
 * the client its tokens. Each sign-in is its own agent; its calls reach the
 * server stamped as that agent, for that person, through door "mcp".
 */

export interface Env {
	readonly OAUTH_KV: KVNamespace
	readonly KIRA: Fetcher
	/** The app worker's origin, where the consent page lives. */
	readonly APP_URL: string
}

/** What a grant carries: the person who allowed it and the agent it made. */
interface Grant {
	readonly person: string
	readonly agent: string
}

const SCOPES = ["kira", "offline_access"]

const roles = new Map<
	string,
	{ readonly auth: OAuthAuthorizationServer<Env>; readonly mcp: OAuthResourceServer<Env, Grant> }
>()

/** The door's issuer is its own origin, so it needs no config naming itself. */
const rolesFor = (origin: string) => {
	const known = roles.get(origin)
	if (known !== undefined) {
		return known
	}
	const auth = new OAuthAuthorizationServer<Env>({
		issuer: origin,
		resources: [`${origin}/mcp`],
		scopesSupported: SCOPES,
		clientIdMetadataDocumentEnabled: true,
		clientRegistrationEndpoint: "/register",
		accessTokenTTL: 60 * 60,
		refreshTokenTTL: 30 * 24 * 60 * 60,
	})
	const mcp = new OAuthResourceServer<Env, Grant>({
		resourceMetadata: {
			resource: `${origin}/mcp`,
			authorization_servers: [origin],
			resource_name: "Kira",
		},
		requiredScopes: ["kira"],
		validateToken: (env) => (resource, token) => auth.validateToken(resource, token, env),
		handler: {
			fetch: (request, env, ctx) => {
				const forwarded = new Request(request)
				forwarded.headers.set(ACTOR_HEADER, ctx.props.person)
				forwarded.headers.set(AGENT_HEADER, ctx.props.agent)
				forwarded.headers.set(APP_URL_HEADER, env.APP_URL)
				return env.KIRA.fetch(forwarded)
			},
		},
	})
	const both = { auth, mcp }
	roles.set(origin, both)
	return both
}

const escape = (value: string) => value.replaceAll(/[&<>"']/gu, (c) => `&#${c.charCodeAt(0)};`)

const page = (status: number, message: string) =>
	new Response(
		`<!doctype html><meta charset="utf-8"><title>Kira</title><p>${escape(message)}</p>`,
		{
			status,
			headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
		},
	)

/** GET /authorize: check the request, then send the browser to the consent page. */
const authorize = async (request: Request, env: Env, auth: OAuthAuthorizationServer<Env>) => {
	const oauth = auth.getOAuthApi(env)
	const parsed = await oauth.parseAuthRequest(request)
	const details = await oauth.describeConsent(parsed)
	const consent = await oauth.beginConsent(parsed)
	const id = newWaitingId()
	await writeWaiting(env.OAUTH_KV, id, {
		handle: consent.handle,
		door: new URL(request.url).origin,
		client: {
			name: details.clientName,
			domain: details.clientDomain ?? null,
			redirectHost: details.redirectHost,
			loopback: details.redirectIsLoopback,
		},
		scope: details.scope,
	})
	const to = new URL(CONSENT_PATH, env.APP_URL)
	to.searchParams.set("sign-in", id)
	consent.headers.set("Location", to.toString())
	return new Response(null, { status: 302, headers: consent.headers })
}

/** GET /authorize/answered: the person said yes or no on the consent page. */
const answered = async (request: Request, env: Env, auth: OAuthAuthorizationServer<Env>) => {
	const oauth = auth.getOAuthApi(env)
	const id = new URL(request.url).searchParams.get("sign-in") ?? ""
	const waiting = await readWaiting(env.OAUTH_KV, id)
	if (waiting?.answer === undefined) {
		return page(400, "This sign-in has expired or was already used. Start again from your app.")
	}
	await env.OAUTH_KV.delete(waitingKey(id))
	if (!waiting.answer.approved) {
		const denied = await oauth.denyConsent(request, waiting.handle)
		return new Response(null, { status: 302, headers: denied.headers })
	}
	const approved = await oauth.approveConsent(request, waiting.handle)
	const person = waiting.answer.person
	const agent = `agent_${newWaitingId().slice(0, 32)}`
	const connected = await env.KIRA.fetch(
		new Request("https://kira.internal/door/connect", {
			method: "POST",
			headers: { [ACTOR_HEADER]: person, "Content-Type": "application/json" },
			body: JSON.stringify({
				agent,
				client: waiting.client.name,
				mayWrite: waiting.answer.mayWrite ?? true,
				trusted: waiting.answer.trusted ?? false,
			}),
		}),
	)
	if (!connected.ok) {
		return page(403, "Kira could not connect this app for you. Have you joined the workspace?")
	}
	const { redirectTo } = await oauth.completeAuthorization({
		request: approved.request,
		userId: person,
		metadata: { agent, client: waiting.client.name },
		scope: approved.request.scope,
		props: { person, agent } satisfies Grant,
	})
	approved.headers.set("Location", redirectTo)
	return new Response(null, { status: 302, headers: approved.headers })
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext) {
		const url = new URL(request.url)
		const { auth, mcp } = rolesFor(url.origin)
		// Nothing a caller sends may claim to be a person or an agent.
		const clean = new Request(request)
		clean.headers.delete(ACTOR_HEADER)
		clean.headers.delete(AGENT_HEADER)
		clean.headers.delete(APP_URL_HEADER)
		try {
			if (url.pathname === "/authorize" && request.method === "GET") {
				return await authorize(clean, env, auth)
			}
			if (url.pathname === RETURN_PATH && request.method === "GET") {
				return await answered(clean, env, auth)
			}
			if (
				url.pathname === "/mcp" ||
				url.pathname.startsWith("/.well-known/oauth-protected-resource")
			) {
				return await mcp.fetch(clean, env, ctx)
			}
			return await auth.fetch(clean, env, ctx)
		} catch (error) {
			if (error instanceof AuthorizationError && error.redirectTo !== undefined) {
				return Response.redirect(error.redirectTo, 302)
			}
			if (error instanceof AuthorizationError) {
				return page(400, error.description ?? "This sign-in could not be completed.")
			}
			if (error instanceof CimdFetchError) {
				return page(400, "This app could not be verified.")
			}
			throw error
		}
	},
}
