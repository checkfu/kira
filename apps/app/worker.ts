import { makeKeyOf, personIn } from "@kira/board/AccessToken"
import { ACTOR_HEADER, DOOR_URL_HEADER } from "@kira/board/Handlers"
import { AUTOMATION_HOOK_PATH, handedHook, HOOK_SECRET_HEADER } from "@kira/board/HookSecret"
import { askedInPath, LOGO_GATE_PATH, LOGO_PATH } from "@kira/board/Logos"
import {
	dropClaims,
	PAGE_HEADERS,
	fromAnotherSite,
	GITHUB_HOOK_PATH,
	SIGN_OUT_PATH,
} from "@kira/board/ScreensDoor"
import { CONSENT_PATH } from "@kira/door/Waiting"
import type { WaitingStore } from "@kira/door/Waiting"
import { assetAnswer } from "./AssetFiles.ts"
import { handleConsent } from "./Consent.ts"
import { DESKTOP_PATH, handleDesktopSignIn } from "./DesktopSignIn.ts"
import { Effect } from "effect"
import { logoAnswer } from "./LogoProxy.ts"
import type { LogoCache } from "./LogoProxy.ts"

interface Fetcher {
	fetch(request: Request): Promise<Response>
}

interface Env {
	readonly ASSETS: Fetcher
	readonly KIRA: Fetcher
	readonly OAUTH_KV: WaitingStore
	/** The audience tag of the sign-in application in front of this worker. */
	readonly ACCESS_AUD?: string
	/** The address of the Access team that application is in. */
	readonly ACCESS_TEAM?: string
	/** Where this run's door is reached from outside, when it was told: a local run behind a tunnel. */
	readonly DOOR_URL?: string
	/** The address automations are sent email at, each with its secret after a "+", when there is one. */
	readonly MAIL_ADDRESS?: string
}

interface Access {
	getIdentity(): Promise<{ readonly email?: string } | undefined>
}

/** Access teams' public keys, kept by this isolate for a while. */
const keyOf = makeKeyOf((url, init) => fetch(url, init), Date.now)

/**
 * The person Cloudflare Access let through. Never a header that merely names
 * someone: a request can carry any header. Where the runtime hands over who
 * signed in, that is used (local dev). Deployed, this worker serves static
 * files and is handed nothing, so the token Access signed for this
 * deployment's sign-in is checked: its signature, its audience, its time and
 * its team. A worker told no audience or no team lets nobody in.
 */
const emailOf = async (
	request: Request,
	env: Env,
	ctx: { readonly access?: Access },
): Promise<string | undefined> =>
	(await ctx.access?.getIdentity())?.email ??
	(await personIn(request.headers.get("cf-access-jwt-assertion"), {
		audience: env.ACCESS_AUD ?? "",
		team: env.ACCESS_TEAM ?? "",
		now: Date.now(),
		keyOf,
	}))

/**
 * The bot door's origin. Deployed, the door's worker is named after this one ("kira-app-…" is
 * "kira-door-…") on the same workers.dev subdomain. Anywhere else the app can't tell, unless it was told.
 */
const doorOf = (request: Request, env: Env) => {
	const told = env.DOOR_URL?.trim().replace(/\/+$/u, "") ?? ""
	if (told !== "") {
		return told
	}
	const { protocol, hostname } = new URL(request.url)
	const [name = "", ...rest] = hostname.split(".")
	return hostname.endsWith(".workers.dev") && name.startsWith("kira-app-")
		? `${protocol}//${name.replace("kira-app-", "kira-door-")}.${rest.join(".")}`
		: null
}

/** Whether this worker is served from the machine it runs on: a local run, whose door is not named by its own. */
export const servedLocally = (hostname: string) =>
	hostname === "localhost" ||
	hostname === "127.0.0.1" ||
	hostname === "[::1]" ||
	hostname.endsWith(".localhost")

/** The same answer, never to be shown inside another site's page. */
const unframed = (response: Response) => {
	// a socket's answer is not a page, and its headers cannot be rewritten
	if (response.status === 101) {
		return response
	}
	const answer = new Response(response.body, response)
	// a page with a policy of its own is under that one alone: the app's laid over it, told of or
	// enforced, would refuse what the page is for, as the sign-in's form that leads back to its app
	const hasOwnPolicy = answer.headers.has("Content-Security-Policy")
	for (const [name, value] of Object.entries(PAGE_HEADERS)) {
		if (
			!answer.headers.has(name) &&
			!(hasOwnPolicy && name.startsWith("Content-Security-Policy"))
		) {
			answer.headers.set(name, value)
		}
	}
	return answer
}

/** The runtime's cache storage, as far as the worker uses it: its own cache, named `default`. */
const isCacheStorage = (value: unknown): value is { readonly default: LogoCache } =>
	typeof value === "object" && value !== null && "default" in value

/** The worker's own cache, where the runtime has one (a test run has none): never an object's. */
const runtimeCache = (): LogoCache | undefined =>
	"caches" in globalThis && isCacheStorage(globalThis.caches)
		? globalThis.caches.default
		: undefined

/**
 * An app's logo, for a member only: the board's server is asked whether the caller is one, and
 * nothing of the web is fetched for anyone else. The picture is fetched and kept here, in the
 * worker's cache, and never in the workspace's Durable Object. A host the door will not fetch is
 * answered with its tile, so a page that names such an app never shows a broken picture.
 */
const logo = async (request: Request, env: Env, ctx: { readonly access?: Access }) => {
	const asked = askedInPath(new URL(request.url).pathname)
	if (request.method !== "GET" || asked._tag === "None") {
		return Response.json({ error: "That isn't a domain kira asks for." }, { status: 404 })
	}
	const gate = new Headers()
	const email = await emailOf(request, env, ctx)
	if (email !== undefined) {
		gate.set(ACTOR_HEADER, email.toLowerCase())
	}
	const member = await env.KIRA.fetch(
		new Request(new URL(LOGO_GATE_PATH, request.url), { headers: gate }),
	)
	if (!member.ok) {
		return member
	}
	return logoAnswer(
		{
			cache: runtimeCache(),
			ask: (url, init) => fetch(url, init),
			// said where the worker's operator reads
			warn: (what, error) => Effect.runFork(Effect.logWarning(what, error)),
		},
		asked,
	)
}

const wayOut = (at: string, returnTo: string) =>
	`${at}/cdn-cgi/access/logout?${new URLSearchParams({ returnTo }).toString()}`

/**
 * Signs whoever asks out, and brings them back to sign in again. Access keeps a sign-in in two
 * places: a cookie at this address, and one at its team's own, which would sign the same person
 * straight back in. Its two ways out are taken one after the other, so both are gone. A run with no
 * sign-in in front of it has nobody to sign out.
 */
const signOut = (request: Request, env: Env): Response => {
	const { origin } = new URL(request.url)
	const home = `${origin}/`
	const team = env.ACCESS_TEAM ?? ""
	return new Response(null, {
		status: 302,
		headers: {
			Location: team === "" ? home : wayOut(origin, wayOut(team, home)),
			"Cache-Control": "no-store",
		},
	})
}

const answer = async (request: Request, env: Env, ctx: { readonly access?: Access }) => {
	const path = new URL(request.url).pathname
	if (path === CONSENT_PATH) {
		const email = await emailOf(request, env, ctx)
		return handleConsent(request, env.OAUTH_KV, email?.toLowerCase())
	}
	if (path === DESKTOP_PATH) {
		return handleDesktopSignIn(
			request,
			await emailOf(request, env, ctx),
			request.headers.get("cf-access-jwt-assertion"),
		)
	}
	if (!path.startsWith("/api")) {
		// the build's own files are answered here: a file kept a year, a missing one a plain 404
		return assetAnswer(path, await env.ASSETS.fetch(request))
	}
	// The code host's webhook, and automations' own: no person, no page. A signature over its bytes,
	// or the secret its address holds, is its only gate, checked by the server; nobody is named on it.
	if (path === GITHUB_HOOK_PATH || path.startsWith(AUTOMATION_HOOK_PATH)) {
		const handed = handedHook(path)
		const delivered = new Request(new URL(handed.path, request.url), request)
		dropClaims(delivered.headers)
		delivered.headers.delete(ACTOR_HEADER)
		if (handed.secret !== undefined) {
			delivered.headers.set(HOOK_SECRET_HEADER, handed.secret)
		}
		return env.KIRA.fetch(delivered)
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
		return Response.json({ error: "That didn't come from kira's own page." }, { status: 403 })
	}
	if (path === SIGN_OUT_PATH) {
		return signOut(request, env)
	}
	if (path.startsWith(LOGO_PATH)) {
		return logo(request, env, ctx)
	}
	if (path === "/api/door") {
		return Response.json({
			url: doorOf(request, env),
			local: servedLocally(new URL(request.url).hostname),
			...(env.MAIL_ADDRESS === undefined ? {} : { mail: env.MAIL_ADDRESS }),
		})
	}
	const forwarded = new Request(request)
	dropClaims(forwarded.headers)
	// where the door is, for a bot made here to be given: this worker's word, never a caller's
	const door = doorOf(request, env)
	if (door !== null) {
		forwarded.headers.set(DOOR_URL_HEADER, door)
	}
	const email = await emailOf(request, env, ctx)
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
