import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { HOST_HOOK_EVENTS } from "@kira/board/HostHook"
import type { HostHookShown } from "@kira/board/HostHook"
import { GITHUB_HOOK_PATH } from "@kira/board/ScreensDoor"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Answered, askBoard } from "./Answered.ts"
import type { Checkfu } from "./Checkfu.ts"
import type { Adopted } from "./ChatAppAdoption.ts"
import { lookAtSession } from "./CodeStandings.ts"
import type { CodeLooks } from "./CodeStandings.ts"
import { orNotOurs } from "./RouteCalls.ts"
import { answer, headerOf, notFound, readDelivery } from "./SignedDoor.ts"

/**
 * Kira hearing from the agent service as a session moves, instead of asking after each on a timer:
 *
 *   POST   /api/code/github      a signed call from the agent service (the same address the code host's
 *                                webhook comes in by, told apart by its Standard Webhooks headers)
 *   GET    /api/code/host-hook   how Kira stands with it, for Settings; never its secret
 *   POST   /api/code/host-hook   a person's press: register the webhook on the agent service, at the
 *                                door's address { door }
 *   DELETE /api/code/host-hook   take it away
 *
 * Nothing registers by itself, and a workspace with no public door never does. A call is believed only
 * after its signature over its bytes checks against the secret the service gave when it was made,
 * inside a five minute window; the service's id for each call is kept, so a replay does nothing again.
 * What a call names is one session: it is looked at as the timer would, at once. The timer stays as
 * the fallback (CodeStandings.ts), so a call that never came strands nothing.
 */

/** The most a call from the agent service may weigh. */
export const HOST_HOOK_MOST = 64 * 1024
/** How far a call's time may be from ours before it is taken for a replay, in seconds. */
export const HOST_HOOK_WINDOW = 300

const SCREEN_PATH = "/api/code/host-hook"
export { SCREEN_PATH as HOST_HOOK_SCREEN_PATH }

/** The parts of a call Kira reads: that it is an event, which, and what it is about. */
const Event = Schema.Struct({
	type: Schema.String,
	data: Schema.Struct({ type: Schema.String, id: Schema.String }),
})
const decodeEvent = Schema.decodeUnknownOption(Schema.fromJsonString(Event))

const bytesOfBase64 = (text: string): Uint8Array<ArrayBuffer> | undefined => {
	try {
		const raw = atob(text)
		const bytes = new Uint8Array(raw.length)
		for (let index = 0; index < raw.length; index += 1) {
			bytes[index] = raw.charCodeAt(index)
		}
		return bytes
	} catch {
		return undefined
	}
}

/**
 * Whether a call is the service's: its signature (`v1,` and the base64 HMAC-SHA256 of
 * "id.timestamp.body" under the whsec_ secret, as many as it sends while a secret is being
 * replaced) checks by Web Crypto's verify, which compares in constant time, and its time is inside
 * the window. Anything unreadable is not signed.
 */
export const signedByHost = (
	secret: string,
	body: Uint8Array<ArrayBuffer>,
	given: {
		readonly id: string | undefined
		readonly timestamp: string | undefined
		readonly signature: string | undefined
	},
	nowSeconds: number,
) =>
	Effect.promise(async () => {
		const { id, timestamp, signature } = given
		if (id === undefined || id === "" || timestamp === undefined || signature === undefined) {
			return false
		}
		if (!/^\d{1,12}$/u.test(timestamp.trim())) {
			return false
		}
		if (Math.abs(nowSeconds - Number(timestamp.trim())) > HOST_HOOK_WINDOW) {
			return false
		}
		const key = bytesOfBase64(secret.startsWith("whsec_") ? secret.slice(6) : secret)
		if (key === undefined || key.byteLength === 0) {
			return false
		}
		const signed = new TextEncoder().encode(`${id}.${timestamp.trim()}.`)
		const message = new Uint8Array(signed.byteLength + body.byteLength)
		message.set(signed)
		message.set(body, signed.byteLength)
		const imported = await crypto.subtle.importKey(
			"raw",
			key,
			{ name: "HMAC", hash: "SHA-256" },
			false,
			["verify"],
		)
		for (const token of signature.trim().split(/\s+/u)) {
			const candidate = token.startsWith("v1,") ? bytesOfBase64(token.slice(3)) : undefined
			if (
				candidate !== undefined &&
				(await crypto.subtle.verify("HMAC", imported, candidate, message))
			) {
				return true
			}
		}
		return false
	})

/** Whether a request is one of the agent service's calls rather than the code host's. */
export const isHostCall = (request: HttpServerRequest): boolean =>
	headerOf(request, "webhook-signature") !== undefined

/**
 * A signed call from the agent service. `looks`: what a look needs of the host; undefined where this
 * workspace has none, which is where nothing listens.
 */
export const makeHostCall = (
	board: Board,
	looks: CodeLooks | undefined,
	/** takes up a session a chat app's channel started, which Kira did not (ChatAppAdoption.ts) */
	adopt?: (run: string, at: number) => Effect.Effect<Adopted>,
	/** a session's turn ended: one the bot's agent changed under is given its tools (SessionTools.ts) */
	turnEnded?: (run: string) => Effect.Effect<void>,
	/** the host said a session moved: the clocks that ask it after sessions on a timer ask at once (HostMoved.ts) */
	moved?: (now: number) => void,
) =>
	Effect.gen(function* () {
		const secret = board.hostHook.secret()
		if (looks === undefined || secret === undefined) {
			return notFound()
		}
		const read = yield* readDelivery(HOST_HOOK_MOST)
		if ("refused" in read) {
			return read.refused
		}
		const { body, request } = read
		const now = yield* Clock.currentTimeMillis
		const id = headerOf(request, "webhook-id")
		const good = yield* signedByHost(
			secret,
			body,
			{
				id,
				timestamp: headerOf(request, "webhook-timestamp"),
				signature: headerOf(request, "webhook-signature"),
			},
			Math.floor(now / 1000),
		)
		if (!good || id === undefined) {
			yield* Effect.logWarning(
				"Code: a call from the agent service with no good signature was dropped",
			)
			return answer(401, "Bad signature")
		}
		// signed: only now is anything in it read. One sent again does nothing again.
		if (board.deliveries.taken("checkfu", id)) {
			return answer(200, "Taken before")
		}
		board.deliveries.keep("checkfu", id, now)
		board.hostHook.heard(now)
		const event = decodeEvent(new TextDecoder().decode(body))
		if (Option.isNone(event) || !HOST_HOOK_EVENTS.includes(event.value.data.type)) {
			return answer(202, "Not read")
		}
		// any session's move is heard, a bot's chat's or an automation's run as well as a code session's:
		// what Kira asks the host about on a timer it asks about now
		moved?.(now)
		// a session Kira did not start: one a chat app's channel did is taken up, when its channel is Kira's
		// own and standing, and ended when it is not. Only a session starting says so, once.
		const adopted =
			board.code.onRun(event.value.data.id) === undefined &&
			adopt !== undefined &&
			event.value.data.type === "session.status_run_started"
				? yield* adopt(event.value.data.id, now)
				: undefined
		const session = board.code.onRun(event.value.data.id)
		if (session === undefined) {
			return answer(202, adopted === "ended" ? "Not a session of Kira's" : "No such session")
		}
		if (turnEnded !== undefined && event.value.data.type === "session.status_idled") {
			yield* turnEnded(event.value.data.id)
		}
		const looked = yield* lookAtSession(board, looks, session, now)
		return HttpServerResponse.jsonUnsafe({ looked: looked !== "down" }, { status: 202 })
	})

/** Whether a door's address can be called from the internet: https, and not a machine's own. */
export const publicDoor = (door: string): URL | undefined => {
	try {
		const url = new URL(door)
		const host = url.hostname.toLowerCase()
		const own =
			host === "localhost" ||
			host.endsWith(".localhost") ||
			host.endsWith(".local") ||
			host.endsWith(".test") ||
			host === "[::1]" ||
			/^127\./u.test(host) ||
			/^10\./u.test(host) ||
			/^192\.168\./u.test(host)
		return url.protocol === "https:" && !own ? url : undefined
	} catch {
		return undefined
	}
}

const Pressed = Schema.Struct({ door: Schema.String })
const decodePressed = Schema.decodeUnknownOption(Schema.fromJsonString(Pressed))

type Answer = Effect.Effect<HttpServerResponse.HttpServerResponse, Answered, HttpServerRequest>

/** What a route answers with: a refusal in its words. */
const answering = (reply: Answer) =>
	Effect.catchTag(reply, "Answered", (failed) =>
		Effect.succeed(answer(failed.status, failed.message)),
	)

/**
 * Where a person registers the webhook, takes it away, and reads how it stands. `checkfu`: undefined
 * where this workspace has no agent service. Registering is the person's press and nothing else.
 */
export const makeHostHookScreen = (
	board: Board,
	checkfu:
		| Pick<
				Checkfu,
				"addWebhook" | "dropWebhook" | "hasRoute" | "lacks" | "setsMachines" | "setsBudgets"
		  >
		| undefined,
) => {
	const release: Effect.Effect<Pick<HostHookShown, "lacks" | "machines" | "budgets">> =
		checkfu === undefined
			? Effect.succeed({ lacks: [], machines: null, budgets: null })
			: Effect.all({
					lacks: checkfu.lacks,
					machines: checkfu.setsMachines,
					budgets: checkfu.setsBudgets,
				})
	const shown = Effect.map(release, (known) =>
		HttpServerResponse.jsonUnsafe({ ...board.hostHook.shown(), ...known } satisfies HostHookShown, {
			headers: { "cache-control": "no-store" },
		}),
	)
	/** The member calling, on a screen: no bot comes this way. */
	const member = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = yield* Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Answered({ status: 401, message: "Signed out" }),
		)
		const at = yield* Clock.currentTimeMillis
		return yield* askBoard(() => board.bots.admit(email, null, "screen", at))
	})
	const host =
		checkfu === undefined
			? Effect.fail(
					new Answered({
						status: 409,
						message: "This workspace has no agent service set up to hear from.",
					}),
				)
			: Effect.succeed(checkfu)
	const unreached = new Answered({
		status: 502,
		message: "The agent service couldn't be reached, so nothing changed: try again.",
	})
	const read: Answer = Effect.andThen(member, shown)

	const remove: Answer = Effect.gen(function* () {
		yield* member
		const service = yield* host
		const held = board.hostHook.registered()
		if (held !== undefined) {
			yield* Effect.mapError(service.dropWebhook(held.webhook), () => unreached)
			board.hostHook.forget()
		}
		return yield* shown
	})

	const press: Answer = Effect.gen(function* () {
		yield* member
		const service = yield* host
		const request = yield* HttpServerRequest
		const text = yield* Effect.orElseSucceed(request.text, () => "")
		const pressed = decodePressed(text)
		const door = Option.isSome(pressed) ? publicDoor(pressed.value.door) : undefined
		if (door === undefined) {
			return yield* new Answered({
				status: 409,
				message:
					"Kira can hear from the agent service only where this workspace has a public address. A local stage has none.",
			})
		}
		if (!(yield* Effect.mapError(service.hasRoute("POST", "/v1/webhooks"), () => unreached))) {
			return yield* new Answered({
				status: 409,
				message: "This agent service's release doesn't send webhooks.",
			})
		}
		const url = `${door.origin}${GITHUB_HOOK_PATH}`
		// one at a time: one made before is taken away first, so no two call
		const before = board.hostHook.registered()
		if (before !== undefined) {
			yield* Effect.mapError(service.dropWebhook(before.webhook), () => unreached)
		}
		const made = yield* Effect.mapError(service.addWebhook(url, HOST_HOOK_EVENTS), () => unreached)
		board.hostHook.register(made.id, made.signing_secret, url, yield* Clock.currentTimeMillis)
		return yield* shown
	})

	/** Any other method is refused in words, to a member only. */
	const refuseOther: Answer = Effect.as(member, answer(405, "Only GET, POST or DELETE"))

	const routes = Layer.mergeAll(
		HttpRouter.add("GET", SCREEN_PATH, answering(read)),
		HttpRouter.add("POST", SCREEN_PATH, answering(press)),
		HttpRouter.add("DELETE", SCREEN_PATH, answering(remove)),
		HttpRouter.add("PUT", SCREEN_PATH, answering(refuseOther)),
		HttpRouter.add("PATCH", SCREEN_PATH, answering(refuseOther)),
	)

	/** Answers the host hook's screen call, or None when it is not one. */
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}
