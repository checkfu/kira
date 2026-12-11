import { Clock, Effect, Option } from "effect"
import { Headers } from "effect/http"
import { actorOf } from "./Agents.ts"
import { Api } from "./Api.ts"
import type { Board } from "./Board.ts"
import type { CodeSession } from "./CodeSessions.ts"
import { personOnly } from "./People.ts"
import { isRefused, refusal } from "./Refused.ts"
import type { Refused } from "./Refused.ts"
import type { Actor } from "./Values.ts"

/**
 * The headers that say who is calling. Only the server may set them, and a
 * caller must not be able to: an RPC message can carry headers of its own,
 * which the library adds to the request's. So the server passes names no
 * caller can know (`callerHeaders`), and these plain names are only what its
 * gate uses between its own workers, and what tests use.
 */
export const ACTOR_HEADER = "x-kira-actor"
export const AGENT_HEADER = "x-kira-agent"
export interface CallerHeaders {
	readonly actor: string
	readonly agent: string
}

/** The header the door's worker names the app's origin in, so an agent's links open in the app. */
export const APP_URL_HEADER = "x-kira-app-url"

/** The plain names, as a test's caller sets them. The server never passes these. */
export const PLAIN_HEADERS: CallerHeaders = { actor: ACTOR_HEADER, agent: AGENT_HEADER }

/** Names for the caller's headers that nothing outside this process can guess. */
export const callerHeaders = (secret: string): CallerHeaders => ({
	actor: `${ACTOR_HEADER}-${secret}`,
	agent: `${AGENT_HEADER}-${secret}`,
})

/** Runs a piece of the board. What it refuses is the call's failure; anything else is a defect. */
const run = <A>(work: () => A): Effect.Effect<A, Refused> =>
	Effect.suspend(() => {
		try {
			return Effect.succeed(work())
		} catch (error) {
			return isRefused(error) ? Effect.fail(error) : Effect.die(error)
		}
	})

/**
 * Runs a read. What the board refuses is the answer; anything else (a
 * database that can't answer) is logged and answered as Unavailable, a
 * failure the screen can word and try again, not a defect that fails it.
 */
const runRead = <A>(work: () => A): Effect.Effect<A, Refused> =>
	Effect.catchDefect(run(work), (defect) =>
		Effect.andThen(Effect.logError("A read failed", defect), Effect.fail(refusal("Unavailable"))),
	)

const found = <A>(record: A | undefined): A => {
	if (record === undefined) {
		throw refusal("NotFound")
	}
	return record
}

/**
 * The answers to everything in `Api`, from one board. Reading needs a
 * member; changing needs one too, and writes who it was into history.
 */
export const handlers = (
	board: Board,
	names: CallerHeaders,
	/** Starts a code session's run, after the command that asked for it has answered. */
	startRun: (session: CodeSession, actor: Actor) => Effect.Effect<void> = () => Effect.void,
) => {
	const signedIn = (headers: Headers.Headers) =>
		Effect.mapError(Effect.fromOption(Headers.get(headers, names.actor)), () =>
			refusal("SignedOut"),
		)
	/** The member calling, and the agent acting for them if one is. */
	const member = (headers: Headers.Headers) =>
		Effect.gen(function* () {
			const email = yield* signedIn(headers)
			const agent = Option.getOrNull(Headers.get(headers, names.agent))
			const at = yield* Clock.currentTimeMillis
			return yield* run(() =>
				board.agents.admit(email, agent, agent === null ? "screen" : "mcp", at),
			)
		})
	/**
	 * A read: for members only. Someone not let in is refused, as an answer
	 * the screen can word, not a defect.
	 */
	const read = <A>(headers: Headers.Headers, work: () => A) =>
		Effect.andThen(member(headers), runRead(work))
	/** A command: by a member, who is written into history. */
	const change = <A>(headers: Headers.Headers, work: (actor: Actor) => A) =>
		Effect.flatMap(member(headers), (actor) => run(() => work(actor)))
	return Api.of({
		Me: (_, { headers }) =>
			Effect.map(Effect.orDie(signedIn(headers)), (email) => ({
				email,
				name: board.people.get(email)?.name ?? null,
				prefix: board.settings.prefix(),
			})),
		Join: ({ name }, { headers }) =>
			Effect.gen(function* () {
				const email = yield* signedIn(headers)
				const agent = Option.getOrNull(Headers.get(headers, names.agent))
				const at = yield* Clock.currentTimeMillis
				yield* run(() =>
					board.people.join(
						email,
						name,
						actorOf(email, agent, agent === null ? "screen" : "mcp", at),
					),
				)
			}),
		People: (_, { headers }) => read(headers, () => board.people.list()),
		Agents: (_, { headers }) =>
			Effect.flatMap(member(headers), (actor) =>
				runRead(() => board.agents.of(actor.for ?? actor.by)),
			),
		AgentDisconnect: ({ id }, { headers }) =>
			change(headers, (actor) => board.agents.disconnect(id, actor)),
		Pulse: (_, { headers }) => read(headers, () => board.pulse()),

		TaskList: ({ filter, order, after, take }, { headers }) =>
			read(headers, () =>
				board.tasks.list(filter, {
					take,
					...(order === undefined ? {} : { order }),
					...(after === undefined ? {} : { after }),
				}),
			),
		TaskCounts: ({ filter }, { headers }) => read(headers, () => board.tasks.counts(filter)),
		TaskGet: ({ number }, { headers }) =>
			change(headers, () => {
				const task = found(board.tasks.byNumber(number))
				const original = task.original === null ? undefined : board.tasks.get(task.original)
				const parent = task.parent === null ? undefined : board.tasks.get(task.parent)
				return {
					task,
					history: board.activity("task", task.id),
					original:
						original === undefined
							? null
							: { id: original.id, number: original.number, title: original.title },
					duplicates: board.tasks.duplicatesOf(task.id),
					parent:
						parent === undefined
							? null
							: { id: parent.id, number: parent.number, title: parent.title },
					subtasks: board.tasks.subtasksOf(task.id),
					links: board.links.of("task", task.id),
				}
			}),
		TaskFile: ({ task, key }, { headers }) =>
			change(headers, (actor) => board.tasks.file(task, actor, key)),
		TaskImport: ({ task, key }, { headers }) =>
			change(headers, (actor) => {
				personOnly("ImportTask", actor)
				return board.tasks.import(task, { ...actor, door: "import" }, key)
			}),
		TaskEdit: ({ id, field, was, to, key }, { headers }) =>
			change(headers, (actor) => board.tasks.edit(id, field, was, to, actor, key)),

		ProjectList: ({ filter, after, take }, { headers }) =>
			read(headers, () =>
				board.projects.list(filter, { take, ...(after === undefined ? {} : { after }) }),
			),
		ProjectGet: ({ id }, { headers }) =>
			change(headers, () => ({
				project: found(board.projects.get(id)),
				history: board.activity("project", id),
				links: board.links.of("project", id),
			})),
		ProjectCreate: ({ project, key }, { headers }) =>
			change(headers, (actor) => board.projects.create(project, actor, key)),
		ProjectEdit: ({ id, field, was, to, key }, { headers }) =>
			change(headers, (actor) => board.projects.edit(id, field, was, to, actor, key)),
		TaskPurge: ({ id, key }, { headers }) =>
			change(headers, (actor) => board.tasks.purge(id, actor, key)),
		ProjectPurge: ({ id, key }, { headers }) =>
			change(headers, (actor) => board.projects.purge(id, actor, key)),

		BackupTake: (_, { headers }) =>
			change(headers, (actor) => {
				personOnly("TakeBackup", actor)
				return board.backup()
			}),
		// Whoever the gate lets in may fill an empty workspace: there is no member yet to ask.
		BackupRestore: ({ backup }, { headers }) =>
			Effect.andThen(
				signedIn(headers),
				run(() => board.restore(backup)),
			),
		CodeList: ({ filter, after, take }, { headers }) =>
			Effect.flatMap(member(headers), (actor) =>
				runRead(() =>
					board.code.list(actor.for ?? actor.by, filter, {
						take,
						...(after === undefined ? {} : { after }),
					}),
				),
			),
		CodeGet: ({ id }, { headers }) =>
			change(headers, (actor) => {
				const session = found(board.code.get(id))
				if (session.owner !== (actor.for ?? actor.by)) {
					throw refusal("NotYours")
				}
				return { session, history: board.history("code_session", id) }
			}),
		CodeStart: ({ session, key }, { headers }) =>
			Effect.flatMap(member(headers), (actor) =>
				Effect.tap(
					run(() => board.code.start(session, actor, key)),
					(started) => startRun(started, actor),
				),
			),
		CodeRetry: ({ id }, { headers }) =>
			Effect.flatMap(member(headers), (actor) =>
				Effect.tap(
					run(() => board.code.retry(id, actor)),
					(session) => startRun(session, actor),
				),
			),
		CodeEdit: ({ id, field, was, to, key }, { headers }) =>
			change(headers, (actor) => board.code.edit(id, field, was, to, actor, key)),

		Search: ({ text, take }, { headers }) => read(headers, () => board.search(text, take)),
		Stars: (_, { headers }) =>
			Effect.flatMap(member(headers), (actor) =>
				runRead(() => board.stars.of(actor.for ?? actor.by)),
			),
		StarSet: ({ type, id, on }, { headers }) =>
			change(headers, (actor) =>
				on ? board.stars.star(type, id, actor) : board.stars.unstar(type, id, actor),
			),
		LinkSet: ({ link, key }, { headers }) =>
			change(headers, (actor) => board.links.link(link, actor, key)),
		Unlink: ({ link, key }, { headers }) =>
			change(headers, (actor) => board.links.unlink(link, actor, key)),
		Updates: ({ project }, { headers }) => read(headers, () => board.updates.of(project)),
		UpdatePost: ({ update, key }, { headers }) =>
			change(headers, (actor) => board.updates.post(update, actor, key)),
		UpdateEdit: ({ id, field, was, to, key }, { headers }) =>
			change(headers, (actor) => board.updates.edit(id, field, was, to, actor, key)),
		Thread: ({ homeType, home }, { headers }) =>
			read(headers, () => board.messages.thread(homeType, home)),
		MessagePost: ({ message, key }, { headers }) =>
			change(headers, (actor) => board.messages.post(message, actor, key)),
		MessageEdit: ({ id, field, was, to, key }, { headers }) =>
			change(headers, (actor) => board.messages.edit(id, field, was, to, actor, key)),

		Undo: ({ seq, key }, { headers }) => change(headers, (actor) => board.undo(seq, actor, key)),
		UndoLast: ({ since, key }, { headers }) =>
			change(headers, (actor) => board.undoLast(actor, since, key)),
	})
}
