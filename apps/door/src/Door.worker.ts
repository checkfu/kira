import {
	AuthorizationError,
	CimdFetchError,
	OAuthAuthorizationServer,
	OAuthResourceServer,
} from "@cloudflare/workers-oauth-provider"
import {
	ACTOR_HEADER,
	AGENT_HEADER,
	APP_URL_HEADER,
	BOT_KEY_HEADER,
	SIGNED_OUT_HEADER,
} from "@kira/board/Handlers"
import { hookAtDoor } from "@kira/board/HookSecret"
import { dropClaims } from "@kira/board/ScreensDoor"
import {
	CONSENT_PATH,
	newWaitingId,
	readWaiting,
	RETURN_PATH,
	waitingKey,
	writeWaiting,
} from "./Waiting.ts"
import type { WaitingStore } from "./Waiting.ts"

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
	/** The sign-in library's store; the door itself reads and writes only who is waiting. */
	readonly OAUTH_KV: WaitingStore & { readonly delete: (key: string) => Promise<void> }
	readonly KIRA: { readonly fetch: (request: Request) => Promise<Response> }
	/** The app worker's origin, where the consent page lives. */
	readonly APP_URL: string
}

/**
 * What a grant carries: the person who allowed it, and the agent it made. One from when a
 * person's machine could sign in names no agent, and opens nothing.
 */
interface Grant {
	readonly person: string
	readonly agent?: string
}

/** The scope a machine's sign-in once asked for: refused now, in words. */
const MACHINE_SCOPE = "machine"
const SCOPES = ["kira", "offline_access"]

const roles = new Map<
	string,
	{
		readonly auth: OAuthAuthorizationServer<Env>
		readonly mcp: OAuthResourceServer<Env, Grant>
	}
>()

const forbidden = () => new Response("Forbidden", { status: 403 })

/**
 * Kira said this sign-in has ended: an app was disconnected, or its person was removed. Its grant is ended here, so its next refresh fails with
 * invalid_grant, and it is answered 401 with where to sign in again. A grant
 * can look alive in the store for a while; Kira's own read is what decided.
 */
/** Whether a grant's note says it was made for this agent. */
const madeFor = (note: unknown, agent: string) =>
	typeof note === "object" && note !== null && "agent" in note && note.agent === agent

const signedOutEnds = async (
	response: Response,
	env: Env,
	auth: OAuthAuthorizationServer<Env>,
	origin: string,
	person: string,
	/** which grant: the one made for this agent */
	agent: string,
) => {
	if (response.status !== 401 || !response.headers.has(SIGNED_OUT_HEADER)) {
		return response
	}
	const oauth = auth.getOAuthApi(env)
	try {
		const grants = await oauth.listUserGrants(person, { limit: 1000 })
		for (const grant of grants.items) {
			if (madeFor(grant.metadata, agent)) {
				await oauth.revokeGrant(grant.id, person)
			}
		}
	} catch {
		// the answer below stands either way: the call is refused whether or not the store answered
	}
	return new Response("This sign-in has ended. Connect again.", {
		status: 401,
		headers: {
			"WWW-Authenticate": `Bearer error="invalid_token", error_description="This sign-in has ended", resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
		},
	})
}

/** The door's issuer is its own origin, so it needs no config naming itself. */
const rolesFor = (origin: string) => {
	const known = roles.get(origin)
	if (known !== undefined) {
		return known
	}
	const auth = new OAuthAuthorizationServer<Env>({
		issuer: origin,
		resources: [`${origin}/mcp`],
		defaultResource: `${origin}/mcp`,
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
			fetch: async (request, env, ctx) => {
				if (ctx.props.agent === undefined) {
					return forbidden()
				}
				const forwarded = new Request(request)
				forwarded.headers.set(ACTOR_HEADER, ctx.props.person)
				forwarded.headers.set(AGENT_HEADER, ctx.props.agent)
				forwarded.headers.set(APP_URL_HEADER, env.APP_URL)
				return signedOutEnds(
					await env.KIRA.fetch(forwarded),
					env,
					auth,
					origin,
					ctx.props.person,
					ctx.props.agent,
				)
			},
		},
	})
	const all = { auth, mcp }
	roles.set(origin, all)
	return all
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
	// a program that once put a person's machine on Code asks for this: nothing answers it now
	if (parsed.scope.includes(MACHINE_SCOPE)) {
		return page(400, "Kira no longer connects machines: coding sessions run on its agents' host.")
	}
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

/** Where a bot that lives in Kira calls the door. */
const BOT_MCP_PATH = "/bot/mcp"
/** A bot's key: "kbt_" and 64 hex characters, as the server makes them. */
const BOT_KEY = /^Bearer (kbt_[0-9a-f]{64})$/u

/**
 * A call from a bot that lives in Kira: its key, passed on for the server to check, and the
 * workspace's MCP door answering as that bot. Anything else is refused here.
 */
const botCall = async (request: Request, env: Env) => {
	const key = BOT_KEY.exec(request.headers.get("authorization") ?? "")?.[1]
	if (key === undefined) {
		return new Response("A bot's key is needed here.", {
			status: 401,
			headers: { "WWW-Authenticate": 'Bearer error="invalid_token"' },
		})
	}
	const forwarded = new Request(new URL("/mcp", "https://kira.internal"), request)
	forwarded.headers.delete("authorization")
	forwarded.headers.delete(ACTOR_HEADER)
	forwarded.headers.delete(AGENT_HEADER)
	forwarded.headers.set(BOT_KEY_HEADER, key)
	forwarded.headers.set(APP_URL_HEADER, env.APP_URL)
	return env.KIRA.fetch(forwarded)
}

/**
 * A webhook handed to the workspace: its bytes and its own headers as they came (its signature
 * is over those bytes), and nothing that names a person, an agent, a bot or an address.
 */
const delivered = (request: Request, path: string, env: Env) => {
	const forwarded = new Request(new URL(path, "https://kira.internal"), request)
	forwarded.headers.delete(ACTOR_HEADER)
	forwarded.headers.delete(AGENT_HEADER)
	forwarded.headers.delete(BOT_KEY_HEADER)
	forwarded.headers.delete(APP_URL_HEADER)
	forwarded.headers.delete("authorization")
	forwarded.headers.delete("cookie")
	return env.KIRA.fetch(forwarded)
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext) {
		const url = new URL(request.url)
		const { auth, mcp } = rolesFor(url.origin)
		// Nothing a caller sends may claim to be a person or an agent.
		const clean = new Request(request)
		dropClaims(clean.headers)
		try {
			if (url.pathname === "/authorize" && request.method === "GET") {
				return await authorize(clean, env, auth)
			}
			// An empty workspace takes the backup its deployer left in its bucket. The call
			// carries nothing: no body, no claim of who is calling.
			if (url.pathname === "/seed" && request.method === "POST") {
				return await env.KIRA.fetch(
					new Request("https://kira.internal/api/seed", { method: "POST" }),
				)
			}
			// The workspace leaves a backup of itself in its own bucket, which only its deployer
			// reads. The call carries nothing and is told nothing but that it was kept.
			if (url.pathname === "/dump" && request.method === "POST") {
				return await env.KIRA.fetch(
					new Request("https://kira.internal/api/dump", { method: "POST" }),
				)
			}
			// A webhook from outside: the code host's, or an automation's. Outside services cannot
			// sign in, so they deliver here, where no sign-in stands in front. The door checks what
			// it can without the workspace; the workspace proves each by its own secret.
			const hook = hookAtDoor({
				method: request.method,
				path: url.pathname,
				length: request.headers.get("content-length"),
				signed: request.headers.has("x-hub-signature-256"),
			})
			if (hook._tag === "Refused") {
				return new Response(hook.words, { status: hook.status })
			}
			if (hook._tag === "Pass") {
				return await delivered(clean, url.pathname, env)
			}
			if (url.pathname === RETURN_PATH && request.method === "GET") {
				return await answered(clean, env, auth)
			}
			// A bot that lives in Kira calls with its key, not a sign-in: the key goes to the server
			// unread, and the server says which bot it opens the door for, if any.
			if (url.pathname === BOT_MCP_PATH) {
				return await botCall(clean, env)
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
