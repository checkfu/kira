import type { Board } from "@kira/board/Board"
import { HOSTED_HARNESS, stateIn, terminalIn } from "@kira/board/CodeSessions"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { NewMachine } from "@kira/board/Machines"
import { isRefused, refusal } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { MACHINE_HEADER, MACHINE_NAME_HEADER } from "@kira/wire/Machine"
import {
	Admitted,
	CallingMachine,
	MachineApi,
	MachineBadInput,
	MachineConflict,
	MachineNotAllowed,
	MachineNotFound,
	MachineSignedOut,
} from "@kira/wire/MachineApi"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { HttpApiBuilder } from "effect/http-api"
import * as Headers from "effect/http/Headers"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import { causeResponse } from "effect/http/HttpServerError"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { answerFor } from "./Answered.ts"

/**
 * What a person's machine, and the gates in front of it, ask of the board.
 *
 * The gates, asked by the server before it hands a line to a machine's
 * object:
 *
 *   reach    may this person see this session's terminal, and may they type
 *   admit    is this still the machine its sign-in was for
 *
 * The machine's own calls, declared in the wire package's `MachineApi` and
 * answered here. The door forwards them once it has checked the machine's
 * sign-in and named the machine and its owner in the headers:
 *
 *   GET  /machine/sessions   the live sessions on this machine → { sessions }
 *   GET  /machine/projects?name=…  the live projects with that name → { projects: [{ id, title }] }
 *   POST /machine/placed     { session, terminal }: the machine started its terminal
 *   POST /machine/told       { session, state, why? }: how the session's coding agent stands,
 *                            and with "ended" before a terminal, why it could not start
 *   POST /machine/housed     { session, place }: where on the machine it works
 *   POST /machine/worked     { session, work }: the files its work changed there, and line counts
 *
 * A machine is connected in Kira the first time its sign-in is used: the
 * door names it, its owner and what it called itself, and the board makes
 * its row then. A sign-in that is never used leaves nothing behind.
 *
 * A machine acts as nobody but its owner, and only to say where a session's
 * terminal is and how it stands. It reads no issue, message or file, and nothing of a terminal
 * passes through here. Of projects it learns an id and a name: the ones its sessions are filed
 * under, and one its person names to it, so it can keep a folder of its own for each.
 */

/** What a gate answers: the thing asked for, or why not, as an HTTP status and a sentence. */
export type Gated<A> =
	| ({ readonly ok: true } & A)
	| { readonly ok: false; readonly status: number; readonly error: string }

const gated = <A>(work: () => A): Gated<A> => {
	try {
		return { ok: true, ...work() }
	} catch (error) {
		const { status, message } = answerFor(error)
		return { ok: false, status, error: message }
	}
}

/** What the machine called itself when it signed in, as the door passes it on. */
export const nameIn = (headers: Headers.Headers) => {
	const sent = Option.getOrElse(Headers.get(headers, MACHINE_NAME_HEADER), () => "")
	try {
		return decodeURIComponent(sent).trim().slice(0, 80).trim() || "A machine"
	} catch {
		return "A machine"
	}
}

/** The declared refusal for each status a refusal of the board's comes to. */
const REFUSED = {
	400: MachineBadInput,
	401: MachineSignedOut,
	403: MachineNotAllowed,
	404: MachineNotFound,
	409: MachineConflict,
} as const
const isDeclared = (status: number): status is keyof typeof REFUSED => status in REFUSED

/**
 * Asks the board for a machine: a refusal becomes the declared answer with
 * the status it has always had, and a fault of ours stays a fault.
 */
const asked = <A>(work: () => A) =>
	Effect.suspend(() => {
		try {
			return Effect.succeed(work())
		} catch (error) {
			const { status, message } = answerFor(error)
			return isDeclared(status)
				? Effect.fail(new REFUSED[status]({ error: message }))
				: Effect.die(error)
		}
	})

export const makeMachineRoutes = (board: Board) => {
	/**
	 * The machine, if this is still the one its sign-in was for. Connects it
	 * the first time: only for a member, and never again once revoked.
	 */
	const admitted = (machine: string, owner: string, name: string, at: number) => {
		const actor = board.bots.admit(owner, null, "screen", at)
		try {
			board.machines.get(machine, actor)
		} catch (error) {
			if (!isRefused(error) || error.tag !== "NotFound") {
				throw error
			}
			board.machines.connect(Schema.decodeSync(NewMachine)({ id: machine, name }), actor)
		}
		return board.machines.admit(machine, owner)
	}

	/** Every call is from a machine the door named, admitted before anything is answered. */
	const admitting = Layer.succeed(Admitted, (answering) =>
		Effect.gen(function* () {
			const request = yield* HttpServerRequest
			const at = yield* Clock.currentTimeMillis
			const owner = Option.getOrUndefined(Headers.get(request.headers, ACTOR_HEADER))
			const machine = Option.getOrUndefined(Headers.get(request.headers, MACHINE_HEADER))
			if (owner === undefined || machine === undefined) {
				// the door names both on every call it lets through: without them the fault is ours
				return yield* Effect.die("A machine's call named no machine or no person")
			}
			const { id } = yield* asked(() => admitted(machine, owner, nameIn(request.headers), at))
			return yield* Effect.provideService(answering, CallingMachine, { machine: id, owner, at })
		}),
	)

	/** A project as a machine is told of it: its id and its name, nothing else. */
	const projectOf = (id: string | null) => {
		const project = id === null ? undefined : board.projects.get(id)
		return project === undefined ? null : { id: project.id, title: project.title }
	}
	/** Its own machine's word only: a session on another machine is not this one's to speak of. */
	const own = (session: string, machine: string) => {
		if (board.code.get(session)?.machine !== machine) {
			throw refusal("NotYours", "That session is not on this machine.")
		}
	}

	const answers = HttpApiBuilder.group(MachineApi, "machine", (handlers) =>
		handlers.handleAll({
			sessions: () =>
				Effect.map(CallingMachine, ({ machine }) => ({
					sessions: board.code.onMachine(machine).flatMap((session) =>
						// a session on a machine runs one of the machine's tools, never the host's agent
						session.harness === HOSTED_HARNESS
							? []
							: [
									{
										id: session.id,
										title: session.title,
										harness: session.harness,
										terminal: terminalIn(session.life),
										state: stateIn(session.life),
										// what to ask first, only until its terminal has started
										prompt: terminalIn(session.life) === null ? session.prompt : null,
										project: projectOf(session.project),
									},
								],
					),
				})),
			projects: ({ query }) => {
				const name = (query.name ?? "").trim().toLowerCase()
				return Effect.succeed({
					projects:
						name === ""
							? []
							: board.projects
									.list({ name }, { take: 50 })
									.entries.filter((project) => project.title.trim().toLowerCase() === name)
									.map((project) => ({ id: project.id, title: project.title })),
				})
			},
			placed: ({ payload: { session, terminal } }) =>
				Effect.flatMap(CallingMachine, ({ machine, owner, at }) =>
					asked(() => {
						own(session, machine)
						return {
							terminal: terminalIn(
								board.code.placed(session, terminal, person(owner, at), `placed:${session}`).life,
							),
						}
					}),
				),
			told: ({ payload: { session, state, why } }) =>
				Effect.flatMap(CallingMachine, ({ machine, owner, at }) =>
					asked(() => {
						own(session, machine)
						return {
							state: stateIn(board.code.told(session, state, person(owner, at), at, why).life),
						}
					}),
				),
			housed: ({ payload: { session, place } }) =>
				Effect.flatMap(CallingMachine, ({ machine, owner, at }) =>
					asked(() => {
						own(session, machine)
						return { place: board.code.housed(session, place, person(owner, at)).place }
					}),
				),
			worked: ({ payload: { session, work } }) =>
				Effect.flatMap(CallingMachine, ({ machine, owner, at }) =>
					asked(() => {
						own(session, machine)
						return { files: board.code.worked(session, work, person(owner, at)).files.length }
					}),
				),
		}),
	)

	return {
		/** Where a session's terminal is, for a member, and whether they may type there. */
		reach: (session: string, email: string, at: number) =>
			gated(() => board.code.terminalOf(session, board.bots.admit(email, null, "screen", at))),
		/** Whether this is still the machine its sign-in was for. Marks it seen. */
		admit: (machine: string, owner: string, name: string, at: number): boolean => {
			try {
				admitted(machine, owner, name, at)
				board.machines.seen(machine, at)
				return true
			} catch {
				return false
			}
		},
		/**
		 * What answers a machine's calls: made once, then given each request
		 * under /machine that reaches the workspace.
		 */
		calls: Effect.map(
			HttpRouter.toHttpEffect(
				HttpApiBuilder.layer(MachineApi).pipe(
					Layer.provide(answers),
					Layer.provide([admitting, HttpServer.layerServices]),
				),
			),
			// every way a call fails is an answer: what could not be read 400, no such call 404, a fault of ours 500
			Effect.catchCause((cause) =>
				Effect.flatMap(causeResponse(cause), ([response]) =>
					response.status < 500
						? Effect.succeed(response)
						: Effect.as(Effect.logError("A machine's call failed", cause), response),
				),
			),
		),
	}
}
