import * as Cloudflare from "@alchemy.run/cloudflare"
import { HistoryMoved } from "@kira/core/History/HistoryStore"
import { MEMBER_HEADER, Pulse, PulseJson } from "@kira/core/Pulse"
import { WORKSPACE } from "@kira/core/Workspace"
import * as Clock from "effect/Clock"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { readPulse } from "./HistoryDatabase.ts"
import { pushAt, pushPulses } from "./Pulse.ts"
import { run } from "./TextDatabase.ts"
import type { PulseSocket } from "./Pulse.ts"

/** What a socket keeps through hibernation: the member the gate fixed on it, and the pulse it was last sent. */
const Attachment = Schema.Struct({ member: Schema.String, last: Schema.NullOr(Pulse) })
const attachmentOf = Schema.decodeUnknownOption(Attachment)
const encodePulse = Schema.encodeSync(PulseJson)

/**
 * The pulse room (spec §3): one Durable Object with hibernated WebSockets,
 * holding the socket of every open page in the workspace. Whatever writes
 * History tells it after it writes (`moved`); it then reads the pulse again
 * for each member with a page open, and sends each socket its own member's
 * pulse, only if it moved. Writes close together become one push, at most 4
 * a second. A page says nothing to the room; the room keeps nothing but its
 * sockets, and sleeps while it has nothing to send.
 *
 * Only the server reaches it, after the gate: the member comes from the
 * request's MEMBER_HEADER, which the server sets after admitting the person.
 */
/** A socket as a push sees it, or none for one with no member fixed on it. */
const socketOf = (socket: Cloudflare.WebSocket): ReadonlyArray<PulseSocket> =>
	Option.match(attachmentOf(socket.deserializeAttachment()), {
		onNone: () => [],
		onSome: ({ member, last }) => [
			{
				member,
				last,
				send: (pulse) =>
					Effect.andThen(
						Effect.sync(() => socket.serializeAttachment({ member, last: pulse })),
						socket.send(encodePulse(pulse)),
					).pipe(Effect.ignoreCause),
			},
		],
	})

const isUpgrade = (headers: Headers.Headers) =>
	Option.getOrUndefined(Headers.get(headers, "upgrade")) === "websocket"

export class PulseRoom extends Cloudflare.DurableObject<PulseRoom>()(
	"PulseRoom",
	Effect.map(
		Effect.all([Effect.service(Cloudflare.DurableObjectState), readPulse]),
		([state, pulseOf]) =>
			Effect.sync(() => {
				// Lost when the room sleeps, which takes longer than a gap.
				let lastPush = 0
				const push = Effect.gen(function* () {
					lastPush = yield* Clock.currentTimeMillis
					const sockets = yield* state.getWebSockets()
					yield* pushPulses(sockets.flatMap(socketOf), pulseOf)
				})
				return {
					fetch: Effect.gen(function* () {
						const request = yield* HttpServerRequest
						const member = Headers.get(request.headers, MEMBER_HEADER)
						if (Option.isNone(member)) {
							return HttpServerResponse.text("Signed out", { status: 401 })
						}
						if (!isUpgrade(request.headers)) {
							return HttpServerResponse.text("Expected a WebSocket", { status: 426 })
						}
						const [response, socket] = yield* Cloudflare.upgrade()
						// Where the pulse stands now, so the page knows when it next moves.
						const pulse = yield* pulseOf(member.value)
						socket.serializeAttachment({ member: member.value, last: pulse })
						yield* socket.send(encodePulse(pulse))
						return response
					}),
					/** History moved: one push soon, for every write until then. */
					moved: () =>
						Effect.gen(function* () {
							if ((yield* state.getWebSockets()).length === 0) {
								return
							}
							if ((yield* state.storage.getAlarm()) === null) {
								yield* state.storage.setAlarm(pushAt(yield* Clock.currentTimeMillis, lastPush))
							}
						}),
					alarm: () => push,
					// Pages send nothing; a stray message is dropped.
					webSocketMessage: () => Effect.void,
					webSocketClose: (socket: Cloudflare.WebSocket, code: number, reason: string) =>
						Effect.try({ try: () => socket.ws.close(code, reason), catch: () => undefined }).pipe(
							Effect.ignore,
						),
				}
			}),
	),
) {}

/**
 * Where the room is made: a Cloudflare location hint near the team, such as
 * `wnam` or `weur`, from KIRA_LOCATION_HINT. It counts only when the room is
 * first made. Unset, the room is made near its first caller, which is the team.
 */
const LocationHint = Schema.Literals([
	"wnam",
	"enam",
	"sam",
	"weur",
	"eeur",
	"apac",
	"apac-ne",
	"apac-se",
	"oc",
	"afr",
	"me",
] satisfies ReadonlyArray<Cloudflare.DurableObjectLocationHint>)
const isLocationHint = Schema.is(LocationHint)

const locationHint = Config.String("KIRA_LOCATION_HINT").pipe(
	Config.withDefault(""),
	Config.map((hint) => (isLocationHint(hint) ? hint : undefined)),
)

/** The workspace's one pulse room. */
export const pulseRoom = Effect.gen(function* () {
	const rooms = yield* PulseRoom
	const hint = yield* locationHint
	return () => rooms.getByName(WORKSPACE, hint === undefined ? undefined : { locationHint: hint })
})

/**
 * History tells the room after each write. A room that cannot be reached
 * never holds History up: pages fall back to asking for the pulse.
 */
export const HistoryMovedToRoom = Layer.effect(
	HistoryMoved,
	Effect.map(pulseRoom, (room) => ({
		tell: () =>
			run(
				room()
					.moved()
					.pipe(
						Effect.timeout("2 seconds"),
						Effect.catchCause((cause) =>
							Effect.logWarning("The pulse room could not be told History moved", cause),
						),
					),
			),
	})),
)
