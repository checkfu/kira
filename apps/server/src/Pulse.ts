import type { Email } from "@kira/core/Email"
import { PUSH_GAP, samePulse } from "@kira/core/Pulse"
import type { Pulse } from "@kira/core/Pulse"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import type * as Headers from "effect/http/Headers"
import * as Option from "effect/Option"
import { actorOf, agentOf } from "./Session.ts"

/** Why the gate let no socket in: no person signed in (401), or one who may not see the workspace (403). */
export class Refused extends Data.TaggedError("Refused")<{
	readonly status: 401 | 403
	readonly message: string
}> {}

/**
 * The gate for the pulse room (RoomsAdmitOnlyMembers). The member is the
 * person the app worker read from Cloudflare Access, and must be active in
 * the workspace. Agents have no socket. Nothing else the client sends says
 * who it is: the member fixed on the socket is the one returned here.
 */
export const admit = (
	headers: Headers.Headers,
	isMember: (email: Email) => Effect.Effect<boolean>,
): Effect.Effect<Email, Refused> =>
	Option.match(actorOf(headers), {
		onNone: () => Effect.fail(new Refused({ status: 401, message: "Signed out" })),
		onSome: (email) =>
			Option.isSome(agentOf(headers))
				? Effect.fail(new Refused({ status: 403, message: "Agents have no socket" }))
				: Effect.flatMap(isMember(email), (member) =>
						member
							? Effect.succeed(email)
							: Effect.fail(new Refused({ status: 403, message: "Not a member" })),
					),
	})

/** A socket in the room, with its member and the pulse it was last sent. */
export interface PulseSocket {
	readonly member: string
	readonly last: Pulse | null
	/** Sends the pulse and remembers it as the last sent. */
	readonly send: (pulse: Pulse) => Effect.Effect<void>
}

/**
 * One push: the pulse is read again for each member with a page open, and
 * each socket is sent its own member's pulse, only if it moved since it was
 * last sent (PulseIsPerMember). A member whose pulse cannot be read is left
 * for the next push.
 */
export const pushPulses = Effect.fnUntraced(function* <E>(
	sockets: ReadonlyArray<PulseSocket>,
	pulseOf: (member: string) => Effect.Effect<Pulse, E>,
) {
	const members = [...new Set(sockets.map((socket) => socket.member))]
	const read = yield* Effect.forEach(
		members,
		(member) =>
			pulseOf(member).pipe(
				Effect.map((pulse) => [member, pulse] as const),
				Effect.option,
			),
		{ concurrency: 4 },
	)
	const pulses = new Map(read.flatMap(Option.toArray))
	yield* Effect.forEach(
		sockets,
		(socket) => {
			const pulse = pulses.get(socket.member)
			return pulse === undefined || (socket.last !== null && samePulse(socket.last, pulse))
				? Effect.void
				: socket.send(pulse)
		},
		{ discard: true },
	)
})

/** When the push for a write should run: at once, or a gap after the last push. */
export const pushAt = (now: number, lastPush: number) => Math.max(now, lastPush + PUSH_GAP)
