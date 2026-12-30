import * as Effect from "effect/Effect"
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
import { CONNECT_PATH, connectBody, SCRIPT_BOTS_PATH, SCRIPT_KEY_STARTS } from "@kira/board/Connect"
import { handedHook, HOOK_SECRET_HEADER, hookAtDoor } from "@kira/board/HookSecret"
import { dropClaims } from "@kira/board/ScreensDoor"
import {
	MACHINE_CAN_HEADER,
	MACHINE_HEADER,
	MACHINE_NAME_HEADER,
	MACHINE_PROTOCOL,
	protocolToken,
} from "@kira/wire/Machine"
import { guestAsked } from "@kira/wire/LinksApi"
import { guest } from "./Guest.ts"
import { keyTooOften, tooOften } from "./Limits.ts"
import type { Limiters } from "./Limits.ts"
import {
	CONSENT_PATH,
	newWaitingId,
	readWaitingWhen,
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
 *
 * A person's machine signs in the same way, for a different thing: its
 * tokens are for /machine and carry the scope "machine", never "kira". So a
 * machine's token opens no MCP call, and an app's token opens no machine's
 * line. What a machine may do is hold its line and say where its sessions'
 * terminals are; it reads nothing of the board.
 */

interface GrantStore extends WaitingStore {
	list(options: {
		readonly prefix: string
		readonly cursor?: string
		readonly limit?: number
	}): Promise<{
		readonly keys: ReadonlyArray<{ readonly name: string }>
		readonly list_complete: boolean
		readonly cursor?: string | undefined
	}>
}

export interface Env extends Limiters {
	/** The sign-in library's store; the door itself reads and writes only who is waiting. */
	readonly OAUTH_KV: GrantStore
	readonly KIRA: { readonly fetch: (request: Request) => Promise<Response> }
	/** The app worker's origin, where the consent page lives. */
	readonly APP_URL: string
}

/** What a grant carries: the person who allowed it, and the agent or the machine it made. */
interface Grant {
	readonly person: string
	readonly agent?: string
	readonly machine?: string
	/** What the machine called itself when it signed in. */
	readonly name?: string
}

const MACHINE_SCOPE = "machine"
const SCOPES = ["kira", MACHINE_SCOPE, "offline_access"]
const MACHINE_PATH = "/machine"

export const cleanRequest = (request: Request) => {
	const clean = new Request(request)
	dropClaims(clean.headers)
	// A connector declares its own capabilities. Its identity comes from OAuth.
	const can = request.headers.get(MACHINE_CAN_HEADER)
	if (can !== null && new URL(request.url).pathname.startsWith(`${MACHINE_PATH}/`)) {
		clean.headers.set(MACHINE_CAN_HEADER, can)
	}
	return clean
}

const MACHINE_METADATA = "/.well-known/oauth-protected-resource/machine"

const roles = new Map<
	string,
	{
		readonly auth: OAuthAuthorizationServer<Env>
		readonly mcp: OAuthResourceServer<Env, Grant>
		readonly machine: OAuthResourceServer<Env, Grant>
	}
>()

const forbidden = () => new Response("Forbidden", { status: 403 })

/**
 * kira said this sign-in has ended: an app was disconnected, a machine was
 * revoked, or their person was removed. Its grant is ended here, so its next refresh fails with
 * invalid_grant, and it is answered 401 with where to sign in again. A grant
 * can look alive in the store for a while; kira's own read is what decided.
 */
/** Whether a grant's note says it was made for this agent or this machine. */
const madeFor = (
	note: unknown,
	made: { readonly agent: string } | { readonly machine: string },
) => {
	if (typeof note !== "object" || note === null) {
		return false
	}
	return "agent" in made
		? "agent" in note && note.agent === made.agent
		: "machine" in note && note.machine === made.machine
}

// The provider also pages internally over empty grant pages and a grant's tokens.
// Count the KV operations themselves, including each grant read and token deletion.
const cleanupStore = (store: GrantStore): GrantStore => {
	let left = 800
	const pages = new Set<string>()
	const spend = () => {
		if (left-- <= 0) {
			throw new Error("Grant cleanup exceeded its operation budget")
		}
	}
	return {
		list(options) {
			spend()
			const page = JSON.stringify([options.prefix, options.cursor])
			if (pages.has(page)) {
				throw new Error("Grant cleanup repeated a page")
			}
			pages.add(page)
			return store.list(options)
		},
		get(...args) {
			spend()
			return store.get(...args)
		},
		delete(key) {
			spend()
			return store.delete(key)
		},
		put(...args) {
			spend()
			return store.put(...args)
		},
	}
}

const signedOutEnds = async (
	response: Response,
	env: Env,
	auth: OAuthAuthorizationServer<Env>,
	origin: string,
	person: string,
	/** which grant: the one made for this agent, or for this machine */
	made: { readonly agent: string } | { readonly machine: string },
) => {
	if (response.status !== 401 || !response.headers.has(SIGNED_OUT_HEADER)) {
		return response
	}
	try {
		const oauth = auth.getOAuthApi({ ...env, OAUTH_KV: cleanupStore(env.OAUTH_KV) })
		let cursor: string | undefined
		do {
			const grants = await oauth.listUserGrants(person, {
				limit: 50,
				...(cursor === undefined ? {} : { cursor }),
			})
			for (const grant of grants.items) {
				if (madeFor(grant.metadata, made)) {
					await oauth.revokeGrant(grant.id, person)
				}
			}
			cursor = grants.cursor
		} while (cursor !== undefined)
	} catch {
		Effect.runSync(
			Effect.logWarning("The sign-in ended, but the door could not confirm grant revocation."),
		)
	}
	const resource = "agent" in made ? "mcp" : "machine"
	return new Response("This sign-in has ended. Connect again.", {
		status: 401,
		headers: {
			"WWW-Authenticate": `Bearer error="invalid_token", error_description="This sign-in has ended", resource_metadata="${origin}/.well-known/oauth-protected-resource/${resource}"`,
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
		resources: [`${origin}/mcp`, `${origin}${MACHINE_PATH}`],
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
			resource_name: "kira",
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
				return signedOutEnds(await env.KIRA.fetch(forwarded), env, auth, origin, ctx.props.person, {
					agent: ctx.props.agent,
				})
			},
		},
	})
	const machine = new OAuthResourceServer<Env, Grant>({
		resourceMetadata: {
			resource: `${origin}${MACHINE_PATH}`,
			authorization_servers: [origin],
			resource_name: "kira, for a machine",
		},
		requiredScopes: [MACHINE_SCOPE],
		validateToken: (env) => (resource, token) => auth.validateToken(resource, token, env),
		handler: {
			fetch: async (request, env, ctx) => {
				if (ctx.props.machine === undefined) {
					return forbidden()
				}
				const forwarded = new Request(request)
				forwarded.headers.set(ACTOR_HEADER, ctx.props.person)
				forwarded.headers.set(MACHINE_HEADER, ctx.props.machine)
				forwarded.headers.set(
					MACHINE_NAME_HEADER,
					encodeURIComponent(ctx.props.name ?? "A machine"),
				)
				// its token came in this header on a WebSocket: the server is not sent it
				if (forwarded.headers.has("sec-websocket-protocol")) {
					forwarded.headers.set("sec-websocket-protocol", MACHINE_PROTOCOL)
				}
				return signedOutEnds(await env.KIRA.fetch(forwarded), env, auth, origin, ctx.props.person, {
					machine: ctx.props.machine,
				})
			},
		},
	})
	const all = { auth, mcp, machine }
	roles.set(origin, all)
	return all
}

const escape = (value: string) => value.replaceAll(/[&<>"']/gu, (c) => `&#${c.charCodeAt(0)};`)

const page = (status: number, message: string) =>
	new Response(
		`<!doctype html><meta charset="utf-8"><title>kira</title><p>${escape(message)}</p>`,
		{
			status,
			headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
		},
	)

/** A machine's name in kira: what it called itself when it signed in, cut to fit. */
const machineName = (client: string) => client.trim().slice(0, 80).trim() || "A machine"

/**
 * A machine's line is a WebSocket, which cannot carry an Authorization
 * header from every runtime. So its token comes as the second subprotocol it
 * offers, after the protocol's own name, and is moved to the header here.
 */
const withLineToken = (request: Request) => {
	const [protocol, spelled = ""] = (request.headers.get("sec-websocket-protocol") ?? "")
		.split(",")
		.map((each) => each.trim())
	const token = protocolToken(spelled)
	if (
		protocol !== MACHINE_PROTOCOL ||
		token === undefined ||
		request.headers.has("authorization")
	) {
		return request
	}
	const carried = new Request(request)
	carried.headers.set("authorization", `Bearer ${token}`)
	return carried
}

/** The line's answer names the protocol it speaks, as a WebSocket client expects. */
const asLine = (response: Response) =>
	response.status === 101
		? new Response(null, {
				status: 101,
				webSocket: response.webSocket,
				headers: { "Sec-WebSocket-Protocol": MACHINE_PROTOCOL },
			})
		: response

/** GET /authorize: check the request, then send the browser to the consent page. */
const authorize = async (request: Request, env: Env, auth: OAuthAuthorizationServer<Env>) => {
	const oauth = auth.getOAuthApi(env)
	const parsed = await oauth.parseAuthRequest(request)
	// a sign-in is for an app or for a machine, never both: neither token may open the other's way in
	const forMachine = parsed.resource === `${new URL(request.url).origin}${MACHINE_PATH}`
	const asksMachine = parsed.scope.includes(MACHINE_SCOPE)
	if (forMachine !== asksMachine || (asksMachine && parsed.scope.includes("kira"))) {
		return page(400, "A sign-in is for an app or for a machine, never both. Start again.")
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
	const waiting = await Effect.runPromise(
		readWaitingWhen(env.OAUTH_KV, id, ({ answer }) => answer !== undefined),
		{ signal: request.signal },
	)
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
	if (approved.request.scope.includes(MACHINE_SCOPE)) {
		// the machine is connected in kira the first time it uses this sign-in, not before:
		// a sign-in whose code is never traded leaves nothing behind
		const machine = `machine_${newWaitingId().slice(0, 32)}`
		const name = machineName(waiting.client.name)
		const { redirectTo } = await oauth.completeAuthorization({
			request: approved.request,
			userId: person,
			metadata: { machine, client: waiting.client.name },
			scope: approved.request.scope,
			props: { person, machine, name } satisfies Grant,
		})
		approved.headers.set("Location", redirectTo)
		return new Response(null, { status: 302, headers: approved.headers })
	}
	const agent = `agent_${newWaitingId().slice(0, 32)}`
	const connected = await env.KIRA.fetch(
		new Request(`https://kira.internal${CONNECT_PATH}`, {
			method: "POST",
			headers: { [ACTOR_HEADER]: person, "Content-Type": "application/json" },
			body: connectBody({
				bot: agent,
				client: waiting.client.name,
				mayWrite: waiting.answer.mayWrite,
				trusted: waiting.answer.trusted,
			}),
		}),
	)
	if (connected.status === 403) {
		return page(
			403,
			"kira could not connect this app for you. A member of the workspace can connect one. A viewer can't.",
		)
	}
	if (!connected.ok) {
		return page(
			503,
			"kira couldn't connect this app right now. Start sign-in again from your app in a few minutes.",
		)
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

/** What is said to a caller that came too often. */
const waits = () =>
	new Response("Too many requests. Wait a minute, then try again.", {
		status: 429,
		headers: { "Retry-After": "60" },
	})

/** Where what holds a key calls the door: a bot that lives in kira, or a person's own script. */
const BOT_MCP_PATH = "/bot/mcp"
/** A bot's key: "kbt_" and 64 hex characters, as the server makes them. A script's is written the same way. */
const KEY = new RegExp(`^Bearer ((?:kbt_|${SCRIPT_KEY_STARTS})[0-9a-f]{64})$`, "u")

/** Where a person's script talks to bots, on its key (the workspace's ScriptRoutes.ts). */
const SCRIPT_PATH = "/api/bots"

/**
 * A call that carries a key: passed on to `path` for the server to check whose it is. Anything else
 * is refused here. A script is counted, by its key; a bot is not (Limits.ts).
 */
const keyCall = async (request: Request, path: string, env: Env) => {
	const key = KEY.exec(request.headers.get("authorization") ?? "")?.[1]
	if (key === undefined) {
		return new Response("A key is needed here.", {
			status: 401,
			headers: { "WWW-Authenticate": 'Bearer error="invalid_token"' },
		})
	}
	if (key.startsWith(SCRIPT_KEY_STARTS) && (await keyTooOften(request, key, env))) {
		return waits()
	}
	const forwarded = new Request(new URL(path, "https://kira.internal"), request)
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
const delivered = (request: Request, address: string, env: Env) => {
	const { path, secret } = handedHook(address)
	const forwarded = new Request(new URL(path, "https://kira.internal"), request)
	if (secret !== undefined) {
		forwarded.headers.set(HOOK_SECRET_HEADER, secret)
	}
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
		if (await tooOften(request, env)) {
			return waits()
		}
		const { auth, mcp, machine } = rolesFor(url.origin)
		// Nothing a caller sends may claim to be a person or an agent.
		const clean = cleanRequest(request)
		try {
			if (url.pathname === "/authorize" && request.method === "GET") {
				return await authorize(clean, env, auth)
			}
			// a link that opens one thing, to look at, for someone with no sign-in
			const guestOf = guestAsked(url.pathname)
			if (guestOf !== undefined) {
				return await guest(clean, guestOf, env.KIRA)
			}
			// An empty workspace takes the backup its deployer left in its bucket. The call
			// carries nothing: no body, no claim of who is calling.
			if (url.pathname === "/seed" && (request.method === "POST" || request.method === "HEAD")) {
				return await env.KIRA.fetch(
					new Request("https://kira.internal/api/seed", { method: request.method }),
				)
			}
			// The workspace's database goes back to a moment its deployer named in the bucket, if a
			// request is there. The call carries nothing, and says nothing of who asks.
			if (url.pathname === "/rewind" && request.method === "POST") {
				return await env.KIRA.fetch(
					new Request("https://kira.internal/api/rewind", { method: "POST" }),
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
				// the code host signs its way, the agent service the Standard Webhooks way: the workspace checks which
				signed:
					request.headers.has("x-hub-signature-256") || request.headers.has("webhook-signature"),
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
			if (url.pathname === MACHINE_METADATA) {
				return await machine.fetch(clean, env, ctx)
			}
			if (url.pathname.startsWith(`${MACHINE_PATH}/`)) {
				return asLine(await machine.fetch(withLineToken(clean), env, ctx))
			}
			// A bot that lives in kira calls with its key, not a sign-in: the key goes to the server
			// unread, and the server says which bot it opens the door for, if any.
			if (url.pathname === BOT_MCP_PATH) {
				return await keyCall(clean, "/mcp", env)
			}
			if (url.pathname === SCRIPT_PATH || url.pathname.startsWith(`${SCRIPT_PATH}/`)) {
				const rest = url.pathname.slice(SCRIPT_PATH.length)
				return await keyCall(clean, `${SCRIPT_BOTS_PATH}${rest}${url.search}`, env)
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
