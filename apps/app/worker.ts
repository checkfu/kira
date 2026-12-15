import { AccessKey, AccessKeys, personIn } from "@kira/board/AccessToken"
import { ACTOR_HEADER, DOOR_URL_HEADER } from "@kira/board/Handlers"
import { AUTOMATION_HOOK_PATH } from "@kira/board/HookSecret"
import {
	dropClaims,
	FRAME_HEADERS,
	fromAnotherSite,
	GITHUB_HOOK_PATH,
} from "@kira/board/ScreensDoor"
import { CONSENT_PATH } from "@kira/door/Waiting"
import { Option, Schema } from "effect"
import type { WaitingStore } from "@kira/door/Waiting"
import { handleConsent } from "./Consent.ts"

interface Fetcher {
	fetch(request: Request): Promise<Response>
}

interface Env {
	readonly ASSETS: Fetcher
	readonly KIRA: Fetcher
	readonly OAUTH_KV: WaitingStore
	/** The audience tag of the sign-in application in front of this worker. */
	readonly ACCESS_AUD?: string
	/** Where this run's door is reached from outside, when it was told: a local run behind a tunnel. */
	readonly DOOR_URL?: string
	/** The address automations are sent email at, each with its secret after a "+", when there is one. */
	readonly MAIL_ADDRESS?: string
}

interface Access {
	getIdentity(): Promise<{ readonly email?: string } | undefined>
}

/** How long a team's published keys are kept before they are read again. */
const KEYS_LAST = 10 * 60_000
const teams = new Map<string, { readonly keys: ReadonlyArray<AccessKey>; readonly at: number }>()

/** An Access team's public keys, read from the team and kept for a while. */
const keysOf = async (team: string): Promise<ReadonlyArray<AccessKey>> => {
	const kept = teams.get(team)
	if (kept !== undefined && Date.now() - kept.at < KEYS_LAST) {
		return kept.keys
	}
	const answer = await fetch(`${team}/cdn-cgi/access/certs`)
	if (!answer.ok) {
		return kept?.keys ?? []
	}
	const published = Option.getOrUndefined(
		Schema.decodeUnknownOption(AccessKeys)(await answer.json()),
	)
	const keys = (published?.keys ?? []).flatMap((key) =>
		Option.toArray(Schema.decodeUnknownOption(AccessKey)(key)),
	)
	teams.set(team, { keys, at: Date.now() })
	return keys
}

/**
 * The person Cloudflare Access let through. Never a header that merely names
 * someone: a request can carry any header. Where the runtime hands over who
 * signed in, that is used (local dev). Deployed, this worker serves static
 * files and is handed nothing, so the token Access signed for this
 * deployment's sign-in is checked: its signature, its audience, its time.
 */
const emailOf = async (
	request: Request,
	env: Env,
	ctx: { readonly access?: Access },
): Promise<string | undefined> =>
	(await ctx.access?.getIdentity())?.email ??
	(await personIn(request.headers.get("cf-access-jwt-assertion"), {
		audience: env.ACCESS_AUD ?? "",
		now: Date.now(),
		keysOf,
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
		const email = await emailOf(request, env, ctx)
		return handleConsent(request, env.OAUTH_KV, email?.toLowerCase())
	}
	if (!path.startsWith("/api")) {
		return env.ASSETS.fetch(request)
	}
	// The code host's webhook, and automations' own: no person, no page. A signature over its bytes,
	// or the secret its address holds, is its only gate, checked by the server; nobody is named on it.
	if (path === GITHUB_HOOK_PATH || path.startsWith(AUTOMATION_HOOK_PATH)) {
		const delivered = new Request(request)
		dropClaims(delivered.headers)
		delivered.headers.delete(ACTOR_HEADER)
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
		return Response.json({ error: "That didn't come from Kira's own page." }, { status: 403 })
	}
	if (path === "/api/door") {
		return Response.json({
			url: doorOf(request, env),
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
