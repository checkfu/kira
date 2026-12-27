import {
	OUTPUT_MOST,
	RUN_LINE_MOST,
	RUN_LINES_AT_ONCE,
	RUN_LINES_KEPT,
	RUN_PORTS,
} from "@kira/wire/MachineApi"
import type { RunLog, RunLogTold, RunLogWant, RunState } from "@kira/wire/MachineApi"
import * as Clock from "effect/Clock"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import type { PlatformError } from "effect/PlatformError"
import { ChildProcess } from "effect/process"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { connect } from "node:net"
import { stripVTControlCharacters } from "node:util"
import { paths } from "./Paths.ts"
import { withoutSecrets } from "./Secrets.ts"
import { keptPath } from "./SignIn.ts"

// The run scripts that go on this machine, one a session: started in a group of their own, stopped as
// a group, on ten ports kept for each. What one writes is kept here, its last lines, for its session's
// owner to read. Whether a script may run is asked before (Agreed.ts), not here.

const { dirname, join } = paths

/** The ports runs are given, from this one on. */
const FIRST_PORT = 39_400
const BLOCKS = 60
/** How long a stopped script is given to end by itself. */
const TO_END = "5 seconds"
/** The most characters of lines answered at once. */
const ANSWER_MOST = 200_000
/** What is listened on is looked at again no sooner than this, in milliseconds. */
const PORTS_FOR = 2000

/** Whether something answers on a port of this computer. */
const answersOn = (host: string, port: number) =>
	Effect.callback<boolean>((resume) => {
		const socket = connect({ host, port })
		const done = (answered: boolean) => {
			socket.destroy()
			resume(Effect.succeed(answered))
		}
		socket.once("connect", () => done(true))
		socket.once("error", () => done(false))
		return Effect.sync(() => socket.destroy())
	}).pipe(Effect.timeoutOrElse({ duration: "1 second", orElse: () => Effect.succeed(false) }))
const isAnswered = (port: number) =>
	Effect.map(
		Effect.all([answersOn("127.0.0.1", port), answersOn("::1", port)], { concurrency: 2 }),
		(answers) => answers.includes(true),
	)

/** A program that listens on a port here: its group, and the address as lsof names it. */
interface Listener {
	readonly group: number
	readonly isV6: boolean
	readonly host: string
	readonly port: number
}

/** What `lsof -F gtn` says listens: a line for each fact, its first letter which. */
export const listenersIn = (said: string): ReadonlyArray<Listener> => {
	let group = 0
	let isV6 = false
	return said.split("\n").flatMap((line) => {
		const fact = line.slice(1)
		if (line.startsWith("g")) {
			group = Number(fact)
		} else if (line.startsWith("t")) {
			isV6 = fact === "IPv6"
		} else if (line.startsWith("n")) {
			const at = fact.lastIndexOf(":")
			const port = Number(fact.slice(at + 1))
			return Number.isInteger(port) ? [{ group, isV6, host: fact.slice(0, at), port }] : []
		}
		return []
	})
}

/** Whether what is sent to one of this computer's own two addresses may come to this listener. */
const mayHear = ({ host, isV6 }: Listener, home: "127.0.0.1" | "::1") =>
	home === "::1"
		? host === "[::1]" || (host === "*" && isV6)
		: // one that listens on every address of the newer kind mostly hears the older kind too
			host === "*" || host === "127.0.0.1" || host === "[::ffff:127.0.0.1]"

/**
 * This computer's own addresses at which a port is a group's and no other program's. Two programs can
 * hold one port, each at an address of its own, and which of them hears where both could is the
 * system's to choose.
 */
export const homesOf = (listeners: ReadonlyArray<Listener>, group: number, port: number) =>
	(["127.0.0.1", "::1"] as const).filter((home) => {
		const hear = listeners.filter((each) => each.port === port && mayHear(each, home))
		return hear.length > 0 && hear.every((each) => each.group === group)
	})
const portsFrom = (first: number): ReadonlyArray<number> =>
	Array.from({ length: RUN_PORTS }, (_, at) => first + at)

export interface RunAsked {
	readonly id: string
	/** the project it is of; null for a session of none */
	readonly project: string | null
	readonly script: string
	readonly cwd: string
	/** what it is told of its session, as a setup script is; its first port is added to it */
	readonly env: Readonly<Record<string, string>>
}

/** What a run wrote: its last lines, and the place of the first of them. */
interface Written {
	from: number
	lines: Array<string>
	/** what each stream wrote since its last line ended */
	readonly rest: { out: string; err: string }
	/** a private key is being written: its lines are hidden until it ends */
	inKey: boolean
}

/** What listens here, as last looked at for a run; null where that can't be told. */
interface Ports {
	readonly at: number
	readonly are: RunLog["ports"]
	readonly listeners: ReadonlyArray<Listener> | null
}

interface Held {
	readonly id: string
	readonly project: string | null
	readonly port: number
	readonly written: Written
	state: RunState
	/** what it is, while it goes */
	going: { readonly fiber: Fiber.Fiber<void>; readonly pid: number } | undefined
	ports: Ports | undefined
}

/** A line without the returns at its end. Counted from there: a pattern would try again at each of many. */
const withoutReturns = (raw: string): string => {
	let end = raw.length
	while (raw[end - 1] === "\r") {
		end -= 1
	}
	return raw.slice(0, end)
}

/** A line as it is kept: without what draws on a screen, or what looks like a secret. */
const kept = (written: Written, raw: string): string => {
	// a line drawn over itself is kept as it stood last
	const line = stripVTControlCharacters(withoutReturns(raw).split("\r").at(-1) ?? "")
	const begins = /-----BEGIN [A-Z ]*PRIVATE KEY-----/u.test(line)
	const hidden = written.inKey || begins
	written.inKey = hidden && !/-----END [A-Z ]*PRIVATE KEY-----/u.test(line)
	return hidden ? "[hidden]" : withoutSecrets(line).slice(0, RUN_LINE_MOST)
}

const add = (written: Written, raw: string) => {
	written.lines.push(kept(written, raw))
	if (written.lines.length > RUN_LINES_KEPT) {
		written.lines.shift()
		written.from += 1
	}
}

const wrote = (written: Written, from: "out" | "err", more: string) => {
	const lines = (written.rest[from] + more).split("\n")
	const rest = lines.pop() ?? ""
	for (const line of lines) {
		add(written, line)
	}
	// one that never ends its line is cut where a line ends anyway
	if (rest.length > RUN_LINE_MOST * 4) {
		add(written, rest)
		written.rest[from] = ""
	} else {
		written.rest[from] = rest
	}
}

/** What it wrote after its last whole line, once it writes no more. */
const flush = (written: Written) => {
	for (const from of ["out", "err"] as const) {
		if (written.rest[from] !== "") {
			add(written, written.rest[from])
			written.rest[from] = ""
		}
	}
}

/** What a stream says, as text, so a letter cut between two reads is still one letter. */
const hear = (stream: Stream.Stream<Uint8Array, PlatformError>, said: (text: string) => void) =>
	Stream.runForEach(Stream.decodeText(stream), (more) => Effect.sync(() => said(more)))

const isLeft = (pid: number): boolean => {
	try {
		process.kill(pid, 0)
		return true
	} catch {
		return false
	}
}

/** What is written down of one that goes, so a connector that starts after a crash can stop it. */
const Note = Schema.fromJsonString(
	Schema.Struct({
		pid: Schema.Int.check(Schema.isGreaterThan(1)),
		/** when it began, as this computer says it: another program given its number began later */
		began: Schema.String,
		/** the connector that started it */
		by: Schema.Int,
	}),
)
const notesPath = () => join(dirname(keptPath()), "runs")
const noteOf = (session: string) => join(notesPath(), `${session}.json`)

const over = (why: Extract<RunState, { _tag: "Over" }>["why"], code: number | null, output = "") =>
	({ _tag: "Over", why, code, output }) as const satisfies RunState

export const makeRunScripts = (
	/** one ended by itself */
	ended: (session: string, run: string, state: RunState) => Effect.Effect<void>,
) =>
	Effect.gen(function* () {
		const scope = yield* Effect.scope
		const spawner = yield* ChildProcessSpawner
		const files = yield* FileSystem.FileSystem
		const held = new Map<string, Held>()

		/** What another program here answers, or nothing where it isn't there. */
		const asked = (program: string, args: ReadonlyArray<string>) =>
			Effect.scoped(
				Effect.gen(function* () {
					const child = yield* spawner.spawn(
						ChildProcess.make(program, args, { stdin: "ignore", stderr: "ignore" }),
					)
					return yield* Stream.mkString(Stream.decodeText(child.stdout))
				}),
			).pipe(Effect.timeout("5 seconds"), Effect.option)
		const began = (pid: number) =>
			Effect.map(asked("ps", ["-o", "lstart=", "-p", String(pid)]), (said) =>
				Option.getOrElse(said, () => "").trim(),
			)

		const noted = (session: string, pid: number) =>
			Effect.gen(function* () {
				const note = yield* Schema.encodeEffect(Note)({
					pid,
					began: yield* began(pid),
					by: process.pid,
				})
				yield* files.makeDirectory(notesPath(), { recursive: true, mode: 0o700 })
				yield* files.writeFileString(noteOf(session), note, { mode: 0o600 })
			}).pipe(Effect.ignore)
		const unnoted = (session: string) => Effect.ignore(files.remove(noteOf(session)))

		// what a connector that crashed left running is stopped: nobody could stop it from kira
		yield* Effect.gen(function* () {
			for (const name of yield* files.readDirectory(notesPath())) {
				const path = join(notesPath(), name)
				const note = yield* Effect.option(
					Effect.flatMap(files.readFileString(path), Schema.decodeEffect(Note)),
				)
				if (Option.isSome(note)) {
					const { by, pid, began: then } = note.value
					// another connector here still holds it
					if (by !== process.pid && isLeft(by)) {
						continue
					}
					if (then !== "" && (yield* began(pid)) === then) {
						yield* Effect.ignore(
							Effect.try({
								try: () => process.kill(-pid, "SIGKILL"),
								catch: () => "gone" as const,
							}),
						)
					}
				}
				yield* Effect.ignore(files.remove(path))
			}
		}).pipe(Effect.ignore)

		/** Ten ports nothing here answers on, that no other run was given. */
		const freePort = Effect.gen(function* () {
			const taken = new Set(
				[...held.values()].flatMap(({ going, port }) => (going === undefined ? [] : [port])),
			)
			for (let block = 0; block < BLOCKS; block += 1) {
				const first = FIRST_PORT + block * RUN_PORTS
				if (taken.has(first)) {
					continue
				}
				const answered = yield* Effect.forEach(portsFrom(first), isAnswered, {
					concurrency: "unbounded",
				})
				if (!answered.includes(true)) {
					return first
				}
			}
			return undefined
		})

		/** Runs it to its end: what it left running is stopped with it. Answers what it exited with. */
		const running = (
			{ script, cwd, env }: RunAsked,
			port: number,
			written: Written,
			started: Deferred.Deferred<number | null>,
		) =>
			Effect.scoped(
				Effect.gen(function* () {
					const child = yield* spawner.spawn(
						ChildProcess.make("/bin/sh", ["-c", script], {
							cwd,
							env: { ...env, KIRA_PORT: String(port) },
							extendEnv: true,
							stdin: "ignore",
							killSignal: "SIGTERM",
							forceKillAfter: TO_END,
						}),
					)
					yield* Deferred.succeed(started, Number(child.pid))
					const heard = yield* Effect.forkScoped(
						Effect.all(
							[
								hear(child.stdout, (more) => wrote(written, "out", more)),
								hear(child.stderr, (more) => wrote(written, "err", more)),
							],
							{ concurrency: 2 },
						),
					)
					// one ended by a signal has no code
					const code = yield* Effect.option(child.exitCode)
					yield* Effect.ignore(child.kill({ killSignal: "SIGTERM", forceKillAfter: TO_END }))
					yield* Effect.ignore(Effect.timeout(Fiber.join(heard), "2 seconds"))
					return Option.isSome(code) ? Number(code.value) : null
				}),
			).pipe(Effect.ensuring(Deferred.succeed(started, null)))

		/** Where a run answers: what its processes listen on, or the ports kept for it that answer. */
		const portsOf = (run: Held): Effect.Effect<Ports> =>
			Effect.gen(function* () {
				const { going, port: first } = run
				const at = yield* Clock.currentTimeMillis
				if (going === undefined) {
					return { at, are: [], listeners: null }
				}
				if (run.ports !== undefined && at - run.ports.at < PORTS_FOR) {
					return run.ports
				}
				const mine = portsFrom(first)
				const listed = yield* asked("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fgtn"])
				const listeners = Option.getOrNull(Option.map(listed, listenersIn))
				const open =
					listeners === null
						? yield* Effect.filter(mine, isAnswered, { concurrency: "unbounded" })
						: listeners.flatMap(({ group, port }) => (group === going.pid ? [port] : []))
				const are = [...new Set(open)]
					.toSorted((one, two) => one - two)
					.slice(0, 50)
					.map((port) => ({ port, kept: mine.includes(port) }))
				run.ports = { at, are, listeners }
				return run.ports
			})

		return {
			/** A session's run, as it stands or as it ended. */
			of: (session: string): { readonly id: string; readonly state: RunState } | undefined =>
				held.get(session),
			whenOver: (session: string, id: string) => {
				const run = held.get(session)
				return run?.id === id && run.going !== undefined ? Fiber.await(run.going.fiber) : undefined
			},
			isGoing: (session: string): boolean => held.get(session)?.going !== undefined,
			/** The sessions with a run that goes, of this project. */
			goingOf: (project: string): ReadonlyArray<string> =>
				[...held].flatMap(([session, run]) =>
					run.going !== undefined && run.project === project ? [session] : [],
				),
			/** The sessions something is held of. */
			sessions: (): ReadonlyArray<string> => [...held.keys()],

			/** Starts one, and answers how it stands. The session's last one is over. */
			start: (session: string, run: RunAsked): Effect.Effect<RunState> =>
				Effect.gen(function* () {
					const port = yield* freePort
					if (port === undefined) {
						return over("no_ports", null)
					}
					const written: Written = {
						from: 0,
						lines: [],
						rest: { out: "", err: "" },
						inKey: false,
					}
					const started = yield* Deferred.make<number | null>()
					const own: Held = {
						id: run.id,
						project: run.project,
						port,
						written,
						state: { _tag: "Going", port },
						going: undefined,
						ports: undefined,
					}
					const life = running(run, port, written, started).pipe(
						Effect.option,
						Effect.flatMap((code) =>
							Effect.gen(function* () {
								flush(written)
								// one that never began is said by who started it, and one stopped by who stopped it
								if (own.going === undefined) {
									return
								}
								own.going = undefined
								own.state = over(
									"exited",
									Option.getOrNull(code),
									written.lines.join("\n").slice(-OUTPUT_MOST),
								)
								yield* unnoted(session)
								yield* ended(session, run.id, own.state)
							}),
						),
					)
					const fiber = yield* Effect.forkIn(life, scope)
					const pid = yield* Deferred.await(started)
					if (pid === null) {
						return over("not_started", null)
					}
					own.going = { fiber, pid }
					held.set(session, own)
					yield* noted(session, pid)
					return own.state
				}),

			/** Stops a session's run and everything it started. Answers once none of it is left. */
			stop: (session: string, why: "stopped" | "replaced" = "stopped"): Effect.Effect<void> =>
				Effect.suspend(() => {
					const run = held.get(session)
					const going = run?.going
					if (run === undefined || going === undefined) {
						return Effect.void
					}
					run.going = undefined
					run.state = over(why, null)
					return Effect.andThen(Fiber.interrupt(going.fiber), unnoted(session))
				}),
			/** Lets go of what is kept of a session's run that is over. */
			forget: (session: string) => {
				if (held.get(session)?.going === undefined) {
					held.delete(session)
				}
			},

			/**
			 * Where a session's run listens on a port: one of those kept for it, or, where its owner
			 * picked it, another that the run itself listens on. Nothing for any other port here, nor
			 * where another program could be the one that answers, or that can't be told.
			 */
			listens: (session: string, port: number, picked: boolean) =>
				Effect.gen(function* () {
					const run = held.get(session)
					if (run?.going === undefined) {
						return undefined
					}
					const { pid } = run.going
					const { are, listeners } = yield* portsOf(run)
					const found = are.find((each) => each.port === port)
					if (found === undefined || listeners === null || !(found.kept || picked)) {
						return undefined
					}
					for (const home of homesOf(listeners, pid, port)) {
						if (yield* answersOn(home, port)) {
							return home
						}
					}
					return undefined
				}),

			/** What a run wrote from a place on, and where it answers. */
			log: (session: string, { run: id, after, last }: RunLogWant): Effect.Effect<RunLogTold> =>
				Effect.gen(function* () {
					const run = held.get(session)
					if (run?.id !== id) {
						return { _tag: "Gone" } as const
					}
					const { are: ports } = yield* portsOf(run)
					const { from, lines } = run.written
					const first = Math.max(
						after,
						last === undefined ? from : from + lines.length - last,
						from,
					)
					const answered: Array<string> = []
					let size = 0
					for (const line of lines.slice(first - from, first - from + RUN_LINES_AT_ONCE)) {
						size += line.length
						if (size > ANSWER_MOST) {
							break
						}
						answered.push(line)
					}
					return {
						_tag: "Log",
						log: {
							from: first,
							lines: answered,
							more: first + answered.length < from + lines.length,
							going: run.going !== undefined,
							ports,
						},
					} as const
				}),
		}
	})
