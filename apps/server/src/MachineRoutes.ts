import type { Board } from "@kira/board/Board"
import { TerminalAddress } from "@kira/board/CodeSessions"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { MachineId, MachineName } from "@kira/board/Machines"
import { isRefused } from "@kira/board/Refused"
import type { RefusalTag } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { MACHINE_HEADER } from "@kira/wire/Machine"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/**
 * What a person's machine, and the gates in front of it, ask of the board.
 *
 * The gates, asked by the server before it hands a line to a machine's
 * object:
 *
 *   reach    may this person see this session's terminal, and may they type
 *   admit    is this still the machine its sign-in was for
 *   known    the machines whose state a member may ask after
 *
 * The machine's own calls, which the door forwards once it has checked the
 * machine's sign-in and named the machine and its owner in the headers:
 *
 *   GET  /machine/sessions   the live sessions on this machine → { sessions }
 *   POST /machine/placed     { session, terminal }: the machine started its terminal
 *
 * And the door's, when a person has allowed a machine on the consent page:
 *
 *   POST /door/machine       { machine, name } → connects it for that person
 *
 * A machine acts as nobody but its owner, and only to say where a session's
 * terminal is. It reads no task, message or file, and nothing of a terminal
 * passes through here.
 */

/** What a gate answers: the thing asked for, or why not, as an HTTP status and a sentence. */
export type Gated<A> =
	| ({ readonly ok: true } & A)
	| { readonly ok: false; readonly status: number; readonly error: string }

const STATUS: Partial<Record<RefusalTag, number>> = {
	NotFound: 404,
	Unavailable: 409,
	IdTaken: 409,
	BadInput: 400,
	SignedOut: 401,
}

const refusedAs = (error: unknown): { ok: false; status: number; error: string } =>
	isRefused(error)
		? { ok: false, status: STATUS[error.tag] ?? 403, error: error.message }
		: { ok: false, status: 500, error: "Kira couldn't do that." }

const gated = <A>(work: () => A): Gated<A> => {
	try {
		return { ok: true, ...work() }
	} catch (error) {
		return refusedAs(error)
	}
}

type Json =
	| string
	| number
	| boolean
	| null
	| ReadonlyArray<Json>
	| { readonly [key: string]: Json }

const answer = <A>(result: Gated<A>, body: (value: A) => Json) =>
	result.ok
		? HttpServerResponse.jsonUnsafe(body(result))
		: HttpServerResponse.jsonUnsafe({ error: result.error }, { status: result.status })

const Placed = Schema.Struct({ session: Schema.String, terminal: TerminalAddress })
const Connect = Schema.Struct({ machine: MachineId, name: MachineName })

export const makeMachineRoutes = (board: Board) => {
	/** The machine a request is from, and its owner: the door named both. */
	const calling = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const owner = Headers.get(request.headers, ACTOR_HEADER)
		const machine = Headers.get(request.headers, MACHINE_HEADER)
		const at = yield* Clock.currentTimeMillis
		if (Option.isNone(owner) || Option.isNone(machine)) {
			return refusedAs(undefined)
		}
		return gated(() => ({
			machine: board.machines.admit(machine.value, owner.value),
			owner: person(owner.value, at),
		}))
	})

	const sessions = Effect.map(calling, (caller) =>
		answer(caller, ({ machine }) => ({
			sessions: board.code.onMachine(machine.id).map((session) => ({
				id: session.id,
				title: session.title,
				harness: session.harness,
				terminal: session.terminal,
			})),
		})),
	)
	const placed = Effect.gen(function* () {
		const caller = yield* calling
		if (!caller.ok) {
			return answer(caller, () => null)
		}
		const request = yield* HttpServerRequest
		const body = yield* Effect.option(
			Effect.flatMap(request.json, Schema.decodeUnknownEffect(Placed)),
		)
		if (Option.isNone(body)) {
			return HttpServerResponse.jsonUnsafe(
				{ error: "Name a session and its terminal" },
				{ status: 400 },
			)
		}
		const { session, terminal } = body.value
		return answer(
			gated(() => {
				// its own machine's word only: a session on another machine is not this one's to place
				if (board.code.get(session)?.machine !== caller.machine.id) {
					throw new Error("Not this machine's session")
				}
				return {
					terminal: board.code.placed(session, terminal, caller.owner, `placed:${session}`)
						.terminal,
				}
			}),
			(done) => ({ terminal: done.terminal }),
		)
	})
	const connect = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const owner = Headers.get(request.headers, ACTOR_HEADER)
		const body = yield* Effect.option(
			Effect.flatMap(request.json, Schema.decodeUnknownEffect(Connect)),
		)
		const at = yield* Clock.currentTimeMillis
		if (Option.isNone(owner) || Option.isNone(body)) {
			return HttpServerResponse.jsonUnsafe({ error: "Refused" }, { status: 403 })
		}
		return answer(
			gated(() => ({
				machine: board.machines.connect(
					{ id: body.value.machine, name: body.value.name },
					person(owner.value, at),
				).id,
			})),
			(done) => ({ machine: done.machine }),
		)
	})

	return {
		/** Where a session's terminal is, for a member, and whether they may type there. */
		reach: (session: string, email: string, at: number) =>
			gated(() => board.code.terminalOf(session, board.agents.admit(email, null, "screen", at))),
		/** Whether this is still the machine its sign-in was for. Marks it seen. */
		admit: (machine: string, owner: string, at: number): boolean => {
			try {
				board.machines.admit(machine, owner)
				board.machines.seen(machine, at)
				return true
			} catch {
				return false
			}
		},
		/** The machines a member may ask after: every one that still stands. */
		known: (email: string, at: number) =>
			gated(() => ({
				machines: board.machines
					.all(board.agents.admit(email, null, "screen", at))
					.map((machine) => machine.id),
			})),
		/** Answers a machine's or the door's call, or None when the path is not one. */
		route: (path: string, method: string) => {
			if (path === "/machine/sessions" && method === "GET") {
				return Option.some(sessions)
			}
			if (path === "/machine/placed" && method === "POST") {
				return Option.some(placed)
			}
			if (path === "/door/machine" && method === "POST") {
				return Option.some(connect)
			}
			return Option.none()
		},
	}
}
