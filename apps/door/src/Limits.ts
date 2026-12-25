import { AUTOMATION_HOOK_PATH, digestOf, hookAtDoor } from "@kira/board/HookSecret"
import { GUEST_PATH } from "@kira/board/PublicLinks"
import * as Effect from "effect/Effect"

/**
 * How often one address may ask for what costs something before anyone has signed in. Nothing
 * stands in front of the door, and each of these writes to a store or wakes the workspace.
 *
 * Cloudflare counts per place and roughly: this takes the edge off a flood, and proves nothing.
 * A call that carries a sign-in (/mcp, /machine) is never counted. Nor is a bot's (/bot/mcp):
 * only the workspace can tell a good key from a bad one, and bots call from an address every
 * Worker shares, so counting there would let a stranger shut them out. A person's script is counted
 * by the key it holds, so one that runs away holds up nobody else's.
 */

/** One of Cloudflare's rate limit bindings, as far as the door uses it. */
export interface Limiter {
	readonly limit: (options: { readonly key: string }) => Promise<{ readonly success: boolean }>
}

/** The door's limits: each is a binding, with how many calls it lets through in how many seconds. */
export const LIMITS = {
	/** Starting a sign-in, or registering an app for one: a person does it now and then. */
	SIGN_IN_LIMIT: { namespaceId: 5_470_001, simple: { limit: 10, period: 60 } },
	/** What an app or the deployer asks on its own. */
	CALL_LIMIT: { namespaceId: 5_470_002, simple: { limit: 120, period: 60 } },
	/** Deliveries from other services, which come in bursts from few addresses. */
	HOOK_LIMIT: { namespaceId: 5_470_003, simple: { limit: 600, period: 60 } },
	/** A guest's page and the pictures on it, and every guess at a link. */
	GUEST_LIMIT: { namespaceId: 5_470_004, simple: { limit: 300, period: 60 } },
	/** One script's calls on the key its person made for it. */
	KEY_LIMIT: { namespaceId: 5_470_005, simple: { limit: 120, period: 60 } },
	/** One browser's requests to one running app: a page of one in development is hundreds of files. */
	PREVIEW_LIMIT: { namespaceId: 5_470_006, simple: { limit: 3000, period: 60 } },
} as const
type LimitName = keyof typeof LIMITS
/** Where a limit's binding is missing, nothing is counted by it. */
export type Limiters = { readonly [Name in LimitName]?: Limiter }

const COUNTED = new Map<string, LimitName>([
	["POST /register", "SIGN_IN_LIMIT"],
	["GET /authorize", "SIGN_IN_LIMIT"],
	["POST /oauth/token", "CALL_LIMIT"],
	["POST /dump", "CALL_LIMIT"],
	["POST /seed", "CALL_LIMIT"],
	["POST /rewind", "CALL_LIMIT"],
])

/** The limit a call counts against, if any. */
export const limitOf = (method: string, path: string): LimitName | undefined =>
	COUNTED.get(`${method} ${path}`) ??
	(path.startsWith(GUEST_PATH) ? "GUEST_LIMIT" : undefined) ??
	(hookAtDoor({ method, path, length: "0", signed: true })._tag === "Pass"
		? "HOOK_LIMIT"
		: undefined)

/**
 * The path as it is counted: an automation's address without the secret that ends it, and every
 * public link as one, so guessing at many is counted as trying one many times.
 */
const countedPath = (path: string) =>
	path.startsWith(GUEST_PATH)
		? GUEST_PATH
		: path.startsWith(AUTOMATION_HOOK_PATH)
			? path.slice(0, path.lastIndexOf("/"))
			: path

/** Whether a limit is reached for what `key` names. A limit with no binding counts nothing. */
const reached = async (limiter: Limiter | undefined, key: string): Promise<boolean> => {
	if (limiter === undefined) {
		return false
	}
	try {
		return !(await limiter.limit({ key })).success
	} catch (error) {
		// a count that can't be kept never closes the door
		Effect.runSync(Effect.logWarning("door: a call could not be counted", error))
		return false
	}
}

/** Whether a browser asks one running app for too much. */
export const lookedTooOften = (request: Request, limiters: Limiters) =>
	reached(
		limiters.PREVIEW_LIMIT,
		`${new URL(request.url).host}:${request.headers.get("cf-connecting-ip") ?? "unknown"}`,
	)

/** Whether a script calls too often, counted by a digest of its key: the key itself goes into no count. */
export const keyTooOften = async (request: Request, key: string, limiters: Limiters) =>
	reached(
		limiters.KEY_LIMIT,
		`${new URL(request.url).host}:key:${await Effect.runPromise(digestOf(key))}`,
	)

/**
 * Whether this call is one too many. Each address is counted on its own, for each path, so one
 * that asks too often shuts out nobody else. The door's own name goes into the count, because a
 * namespace is the whole account's and every stage counts in it.
 */
export const tooOften = async (request: Request, limiters: Limiters): Promise<boolean> => {
	const url = new URL(request.url)
	const name = limitOf(request.method, url.pathname)
	const address = request.headers.get("cf-connecting-ip") ?? "unknown"
	return reached(
		name === undefined ? undefined : limiters[name],
		`${url.host}:${countedPath(url.pathname)}:${address}`,
	)
}
