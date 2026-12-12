import type { Board } from "@kira/board/Board"
import {
	CodeStartFailed,
	CodeState,
	stateIn,
	TerminalAddress,
	terminalIn,
} from "@kira/board/CodeSessions"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { NewMachine } from "@kira/board/Machines"
import { isRefused, refusal } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { MACHINE_HEADER, MACHINE_NAME_HEADER } from "@kira/wire/Machine"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { answerFor } from "./Answered.ts"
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
 *   GET  /machine/projects?name=…  the live projects with that name → { projects: [{ id, title }] }
 *   POST /machine/placed     { session, terminal }: the machine started its terminal
 *   POST /machine/told       { session, state, why? }: how the session's coding agent stands,
 *                            and with "ended" before a terminal, why it could not start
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

const refusedAs = (error: unknown) => {
	const { status, message } = answerFor(error)
	return { ok: false as const, status, error: message }
}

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

/** What the machine called itself when it signed in, as the door passes it on. */
export const nameIn = (headers: Headers.Headers) => {
	const sent = Option.getOrElse(Headers.get(headers, MACHINE_NAME_HEADER), () => "")
	try {
		return decodeURIComponent(sent).trim().slice(0, 80).trim() || "A machine"
	} catch {
		return "A machine"
	}
}

const Placed = Schema.Struct({ session: Schema.String, terminal: TerminalAddress })
const Told = Schema.Struct({
	session: Schema.String,
	state: CodeState,
	/** why it could not start, with "ended" before a terminal; older connectors send none */
	why: Schema.optional(CodeStartFailed),
})

export const makeMachineRoutes = (board: Board) => {
	/**
	 * The machine, if this is still the one its sign-in was for. Connects it
	 * the first time: only for a member, and never again once revoked.
	 */
	const admitted = (machine: string, owner: string, name: string, at: number) => {
		const actor = board.agents.admit(owner, null, "screen", at)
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
			machine: admitted(machine.value, owner.value, nameIn(request.headers), at),
			owner: person(owner.value, at),
		}))
	})

	/** A project as a machine is told of it: its id and its name, nothing else. */
	const projectOf = (id: string | null) => {
		const project = id === null ? undefined : board.projects.get(id)
		return project === undefined ? null : { id: project.id, title: project.title }
	}
	/** The live projects with this name, any case: for a machine to learn the id of one its person named. */
	const projects = Effect.gen(function* () {
		const caller = yield* calling
		const request = yield* HttpServerRequest
		const name = (new URL(request.url, "http://kira").searchParams.get("name") ?? "")
			.trim()
			.toLowerCase()
		return answer(caller, () => ({
			projects:
				name === ""
					? []
					: board.projects
							.list({ name }, { take: 50 })
							.entries.filter((project) => project.title.trim().toLowerCase() === name)
							.map((project) => ({ id: project.id, title: project.title })),
		}))
	})

	const sessions = Effect.map(calling, (caller) =>
		answer(caller, ({ machine }) => ({
			sessions: board.code.onMachine(machine.id).map((session) => ({
				id: session.id,
				title: session.title,
				harness: session.harness,
				terminal: terminalIn(session.life),
				state: stateIn(session.life),
				// what to ask first, only until its terminal has started
				prompt: terminalIn(session.life) === null ? session.prompt : null,
				// the project it is filed under: the machine may keep a folder of its own for it
				project: projectOf(session.project),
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
					throw refusal("NotYours", "That session is not on this machine.")
				}
				return {
					terminal: terminalIn(
						board.code.placed(session, terminal, caller.owner, `placed:${session}`).life,
					),
				}
			}),
			(done) => ({ terminal: done.terminal }),
		)
	})
	const told = Effect.gen(function* () {
		const caller = yield* calling
		if (!caller.ok) {
			return answer(caller, () => null)
		}
		const request = yield* HttpServerRequest
		const at = yield* Clock.currentTimeMillis
		const body = yield* Effect.option(
			Effect.flatMap(request.json, Schema.decodeUnknownEffect(Told)),
		)
		if (Option.isNone(body)) {
			return HttpServerResponse.jsonUnsafe(
				{ error: "Name a session and how it stands" },
				{ status: 400 },
			)
		}
		const { session, state, why } = body.value
		return answer(
			gated(() => {
				// its own machine's word only
				if (board.code.get(session)?.machine !== caller.machine.id) {
					throw refusal("NotYours", "That session is not on this machine.")
				}
				return { state: stateIn(board.code.told(session, state, caller.owner, at, why).life) }
			}),
			(done) => ({ state: done.state }),
		)
	})
	return {
		/** Where a session's terminal is, for a member, and whether they may type there. */
		reach: (session: string, email: string, at: number) =>
			gated(() => board.code.terminalOf(session, board.agents.admit(email, null, "screen", at))),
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
			if (path === "/machine/projects" && method === "GET") {
				return Option.some(projects)
			}
			if (path === "/machine/placed" && method === "POST") {
				return Option.some(placed)
			}
			if (path === "/machine/told" && method === "POST") {
				return Option.some(told)
			}
			return Option.none()
		},
	}
}
