import type { CodeEvent } from "@kira/board/CodeFeed"
import type { SessionState } from "@kira/board/MachineWords"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type { Scope } from "effect/Scope"
import * as Stream from "effect/Stream"
import { makeAcp, type AcpConnection, type PermissionAsk, type Update } from "./Acp.ts"
import { make as makeFeed, type AcpFeed } from "./AcpFeed.ts"

// An agent session that is not in a terminal: the agent speaks the protocol
// over its stdio, and this carries its words to kira as feed events, and the
// person's words and their answers to it.
//
// One turn at a time. The person's words queue and are sent in order when the
// turn ends. What the agent says is drained on a short beat and always before
// an ask, a turn's end, or a death — nothing is discarded, and the tail of a
// turn is never lost. Where the agent's session went, and how far the feed
// counts, are kept in the connector's config dir, never in the worktree.

/** The acp state beside the connector's sign-in, one file a session: where the agent's session
 * went, whether it can be asked for again, and how far the feed has counted. */
export const SessionKept = Schema.Struct({
	sessionId: Schema.NullOr(Schema.String),
	loadSession: Schema.Boolean,
	lastSeq: Schema.NullOr(Schema.Number),
})
export type SessionKept = typeof SessionKept.Type

export interface AcpRunner {
	readonly session: string
	/** The person said something: queued while a turn runs, sent in order when it ends. */
	readonly say: (text: string) => Effect.Effect<void>
	/** The person answered an ask of the agent: the gate goes on the call it belongs to. */
	readonly pick: (askId: string, option: string | null) => Effect.Effect<void>
	/** Stop the turn under way: the agent stays for the next words. */
	readonly stop: () => Effect.Effect<void>
	/** The session is asked to end: the agent is stopped, kindly first. */
	readonly end: () => Effect.Effect<void>
	/** When the runner is over, and why it stopped. */
	readonly exited: Effect.Effect<"ended" | "died", never>
}

/** What the runner needs from its world. */
export interface AcpRunnerOptions {
	readonly session: string
	readonly title: string
	/** the start command, looked up from the machine's agents by the session's agent; null when the machine has no such agent */
	readonly command: string | null
	/** the agent's own id, for the words when it is missing */
	readonly agentName: string | null
	readonly cwd: string
	readonly prompt: string | null
	/** what a previous run kept: the agent's session, its resume word, and the feed's last place */
	readonly kept: SessionKept | null
	/** says feed events to kira, in batches */
	readonly said: (events: ReadonlyArray<CodeEvent>) => Effect.Effect<void>
	/** says a reply being written, before it is done: not stored, for the live page only */
	readonly preview: (text: string) => Effect.Effect<void>
	readonly previewClear: () => Effect.Effect<void>
	/** says how the session stands, as the machine always has */
	readonly told: (state: SessionState) => Effect.Effect<void>
	/** reads and writes the session's kept state in the connector's config dir */
	readonly keptRead: () => Effect.Effect<SessionKept | null, unknown>
	readonly keptWrite: (kept: SessionKept) => Effect.Effect<void, unknown>
	/** a line for this machine's own output */
	readonly log: (line: string) => Effect.Effect<void>
	readonly run: AcpFactory
}

interface AcpFactory {
	readonly run: (options: {
		readonly command: string
		readonly cwd: string
		readonly env?: Readonly<Record<string, string>> | undefined
	}) => Effect.Effect<AcpConnection, unknown, Scope>
}

/** Runs one agent session that is not in a terminal, until it is ended or dies. */
export const runAcpSession = (
	options: AcpRunnerOptions,
): Effect.Effect<AcpRunner, unknown, Scope> =>
	Effect.gen(function* () {
		const log = (line: string) => options.log(`"${options.title}": ${line}`)
		const now = () => new Date().toISOString()
		// the feed continues where the last run of this session stopped: a restart never
		// restarts the count, or the server would drop everything said after it
		const seed = options.kept?.lastSeq ?? null
		const feed: AcpFeed = makeFeed({ seq: (seed ?? 0) + 1, id: options.session }, now)

		/** the person's words that wait: one prompt at a time, in order */
		const queue: Array<string> = []
		let turning = false
		let openAsk: PermissionAsk | null = null
		let done = false

		const send = (events: ReadonlyArray<CodeEvent>) =>
			events.length === 0 ? Effect.void : options.said(events).pipe(Effect.ignore)

		// no command for the agent the session names: the session ends with why
		if (options.command === null || options.command === undefined || options.command === "") {
			const words = `The agent '${options.title ? "" : ""}${options.agentName ?? "chosen"}' isn't set up on this machine. Add it on the machine's page, then start a new session.`
			yield* send(feed.died(words))
			yield* options.told("ended")
			yield* log(words)
			const noop: AcpRunner = {
				session: options.session,
				say: () => Effect.void,
				pick: () => Effect.void,
				stop: () => Effect.void,
				end: () => Effect.void,
				exited: Effect.succeed("ended" as const),
			}
			return noop
		}
		const connection = yield* options.run.run({
			command: options.command,
			cwd: options.cwd,
			env: { KIRA_SESSION: options.session },
		})

		/** what the agent has said since it was last said to kira: never dropped */
		const saidSo: Update[] = []
		const drain = () =>
			Effect.gen(function* () {
				if (saidSo.length === 0) {
					return
				}
				const events: Array<CodeEvent> = []
				for (const update of saidSo) {
					events.push(...feed.update(update))
				}
				saidSo.length = 0
				yield* send(events)
			})

		/** says the gathered updates, and remembers how far the feed counts */
		const saidAndKept = () =>
			Effect.gen(function* () {
				yield* drain()
				yield* options
					.keptWrite({ sessionId, loadSession, lastSeq: feed.nextSeq() - 1 })
					.pipe(Effect.ignore)
			})

		/** hello: the session ends with why if the agent does not answer, and its page says
		 * what to do next; what it can do is kept either way */
		const about = yield* connection.initialize.pipe(
			Effect.tap((hello) => log(`the agent is ${hello.name ?? "unnamed"} ${hello.version ?? ""}`)),
			Effect.catch((error) =>
				Effect.gen(function* () {
					const words =
						error.kind === "lost"
							? "The agent did not answer. Is it installed on this machine?"
							: error.message
					yield* send(feed.died(words))
					yield* options.told("ended")
					yield* log(`the agent did not say hello: ${error.message}`)
					return yield* Effect.fail(error)
				}),
			),
		)
		const loadSession = about.loadSession

		/** the turn: asked for, read while it goes, said when it ends */
		const turn = (text: string) =>
			Effect.gen(function* () {
				yield* send([feed.userSaid(text), feed.running()])
				yield* options.told("working")
				const stop = yield* connection
					.prompt(sessionId ?? "", text)
					.pipe(Effect.catch((error) => Effect.succeed(error.kind === "lost" ? "lost" : "refused")))
				// everything the agent said in the turn is said before the end, never after
				yield* saidAndKept()
				yield* options.previewClear().pipe(Effect.ignore)
				if (stop === "lost") {
					const died = feed.died("The agent stopped unexpectedly.")
					yield* send(died)
					yield* options.told("ended")
					return "died" as const
				}
				const events = feed.ended(stop, 0)
				yield* send(events)
				yield* options.told("idle")
				return "ended" as const
			})

		/** the turns under way, one at a time; the person's words queue until it ends */
		const pump = Effect.gen(function* () {
			if (turning) {
				return
			}
			turning = true
			while (queue.length > 0 && !done) {
				const text = queue.shift() ?? ""
				const how = yield* turn(text).pipe(Effect.catch(() => Effect.succeed("ended" as const)))
				if (how === "died") {
					break
				}
			}
			turning = false
		})

		/** the agent's updates, drained on a short beat and always before anything that ends */
		yield* Effect.forkScoped(
			Stream.runForEach(connection.updates, (update) =>
				Effect.gen(function* () {
					saidSo.push(update)
					// a reply being written streams to the live page; the finished words are stored
					const last = saidSo[saidSo.length - 1]
					if (last !== undefined && last._tag === "message") {
						yield* options.preview(last.text).pipe(Effect.ignore)
					}
					yield* Effect.sleep("150 millis")
					yield* drain().pipe(Effect.ignore)
				}),
			).pipe(Effect.ignore),
		)

		/** the agent's asks: said at once, with nothing gathered thrown away */
		yield* Effect.forkScoped(
			Stream.runForEach(connection.permissionAsks, (ask) =>
				Effect.gen(function* () {
					openAsk = ask
					yield* saidAndKept()
					yield* send(feed.ask(ask))
					yield* options.told("waiting")
				}),
			).pipe(Effect.ignore),
		)

		// where the agent's session went, and whether it can be asked for again: kept, always
		const sessionId: string | null = yield* Effect.gen(function* () {
			const kept = options.kept
			if (kept !== null && kept.loadSession && kept.sessionId !== null) {
				const picked = yield* connection
					.loadSession(kept.sessionId, options.cwd)
					.pipe(Effect.catch(() => Effect.succeed(false)))
				if (picked === true && kept.sessionId !== null) {
					return kept.sessionId
				}
			}
			const made = yield* connection
				.newSession(options.cwd)
				.pipe(Effect.catch(() => Effect.succeed(undefined)))
			return made ?? null
		})
		if (sessionId === undefined || sessionId === null) {
			yield* options.told("ended")
			yield* log("the agent gave no session to speak in")
		} else {
			yield* options.keptWrite({ sessionId, loadSession, lastSeq: seed }).pipe(Effect.ignore)
		}

		// the agent's own end settles the runner's end, in the words the board reads
		const exitedRef = yield* Deferred.make<"ended" | "died">()
		yield* Effect.forkScoped(
			Effect.flatMap(connection.ended, (how) =>
				Effect.gen(function* () {
					done = true
					yield* saidAndKept().pipe(Effect.ignore)
					if (how === "died") {
						yield* send(feed.died("The agent stopped unexpectedly."))
					}
					yield* options.previewClear().pipe(Effect.ignore)
					yield* Deferred.succeed(
						exitedRef,
						how === "closed" ? ("ended" as const) : ("died" as const),
					)
				}).pipe(Effect.ignore),
			),
		)

		const runner: AcpRunner = {
			session: options.session,
			say: (text) =>
				Effect.gen(function* () {
					if (done) {
						return
					}
					// a yes said while it waits on one: matched by the ask's own ways, answered on
					// the call it belongs to
					const ask = openAsk
					if (ask !== null) {
						const way = ask.options.find((each) => each.name === text.trim())
						if (way !== undefined) {
							openAsk = null
							const gate = feed.answered(ask.id, way.id, way.kind)
							yield* send(gate === null ? [] : [gate])
							yield* connection.answerPermission(ask.id, way.id)
							yield* options.told("working")
							return
						}
					}
					// queued in order; the pump sends them as each turn ends
					queue.push(text)
					yield* pump.pipe(Effect.ignore)
				}),
			pick: (askId, option) =>
				Effect.gen(function* () {
					const ask = openAsk
					if (ask === null || String(ask.id) !== askId) {
						return
					}
					openAsk = null
					const way = ask.options.find((each) => each.id === option) ?? null
					const gate = feed.answered(ask.id, option, way?.kind)
					yield* send(gate === null ? [] : [gate])
					yield* connection.answerPermission(ask.id, option)
					// the turn goes on once its person said
					yield* options.told("working")
				}),
			stop: () =>
				Effect.gen(function* () {
					// the turn under way is cancelled; the agent stays for the next words
					if (sessionId !== undefined && sessionId !== null) {
						yield* connection.cancel(sessionId).pipe(Effect.ignore)
					}
				}),
			end: () =>
				Effect.gen(function* () {
					if (done) {
						return
					}
					done = true
					if (sessionId !== undefined && sessionId !== null) {
						yield* connection.cancel(sessionId).pipe(Effect.ignore)
					}
					yield* connection.kill
				}),
			exited: Deferred.await(exitedRef),
		}
		return runner
	})
