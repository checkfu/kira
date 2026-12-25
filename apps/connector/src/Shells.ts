import { SHELLS_MOST } from "@kira/wire/MachineApi"
import type { ShellsTold, ShellsWant } from "@kira/wire/MachineApi"
import { packView, SHELL_AHEAD } from "@kira/wire/Machine"
import type { FromMachine, Size, ToMachine } from "@kira/wire/Machine"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as FiberMap from "effect/FiberMap"
import * as Queue from "effect/Queue"
import * as Schedule from "effect/Schedule"
import type { Scope } from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import type { OpenPty, Pty, PtyError } from "./Pty.ts"

// The shells this machine's person opened from kira, each in the folder of a session whose agent runs
// here. A shell is this whole computer, so there is none until its person said so on this computer
// (`allowed`, by `bun connector setup`), and one ends with its session, when that yes is taken back,
// when no page has shown it for a while, and with this program. What is typed goes to the shell
// alone; what it prints is kept in memory, its end only, for a page that comes back. Nothing of either
// is written or logged.

/** How much of what a shell printed is kept, for a page that fell behind or comes back. */
const KEPT = 1024 * 1024
/** The most of it one message carries, so what an agent says gets its turn on the line. */
const PIECE = 64 * 1024
/** What is printed in quick succession goes in one message. */
const GATHERED = "8 millis"
/** How long a shell goes on with no page showing it. */
const UNSEEN_FOR = 30 * 60 * 1000
const LOOK_EVERY = "20 seconds"
/** How big a shell is until a page says. */
const FIRST_SIZE: Size = { cols: 80, rows: 24 }

const ENDED = "The shell ended."
const CLOSED = "This terminal was closed."
const SWITCHED_OFF = "Terminals were turned off on this machine."
const SESSION_OVER = "The session ended, and its terminals with it."
const UNSEEN = "The terminal panel was closed for 30 minutes, so this terminal was closed too."
const NOT_RUNNING =
	"This session's agent is not running on its machine, so there is no terminal in its folder."

const NEW_LINE = 10

/** The end of what a shell printed. Places in it count every byte the shell ever printed. */
const makeTail = () => {
	const kept = new Uint8Array(KEPT)
	let end = 0
	const start = () => Math.max(0, end - KEPT)
	const from = (at: number, most: number) => {
		const size = Math.max(0, Math.min(most, end - at))
		const read = new Uint8Array(size)
		const place = at % KEPT
		const first = kept.subarray(place, Math.min(KEPT, place + size))
		read.set(first)
		read.set(kept.subarray(0, size - first.length), first.length)
		return read
	}
	return {
		add: (printed: Uint8Array) => {
			const last = printed.subarray(Math.max(0, printed.length - KEPT))
			const place = (end + printed.length - last.length) % KEPT
			const fits = last.subarray(0, KEPT - place)
			kept.set(fits, place)
			kept.set(last.subarray(fits.length), 0)
			end += printed.length
		},
		start,
		end: () => end,
		/** Up to so many bytes from a place that is still kept. */
		from,
		/** Where a page that shows it anew begins: what it can be sent at once, from a line's start. */
		replay: () => {
			const at = Math.max(start(), end - SHELL_AHEAD)
			return at === 0 ? 0 : at + from(at, end - at).indexOf(NEW_LINE) + 1
		},
	}
}

interface Shell {
	readonly id: string
	readonly session: string
	/** which one of its session it was, from 1 */
	readonly number: number
	readonly pty: Pty
	readonly tail: ReturnType<typeof makeTail>
	/** when its page last showed it, or listed it among its session's */
	seenAt: number
	over: boolean
}

/** A page showing a shell. */
interface View {
	readonly shell: Shell
	/** how far it was sent, and how far it has drawn; none before it began */
	sent: { at: number; drawn: number } | null
}

/** The pages showing shells over one line. */
interface Window {
	readonly views: Map<number, View>
	readonly say: (words: FromMachine) => Effect.Effect<void>
	readonly send: (message: Uint8Array) => Effect.Effect<void>
	readonly due: Queue.Queue<void>
}

type Shown = Extract<ToMachine, { readonly _tag: "open" }>

/** What pages say of their views over one line. */
export interface ShellViews {
	readonly show: (words: Shown) => Effect.Effect<void>
	readonly typed: (view: number, keys: Uint8Array) => Effect.Effect<void>
	readonly resized: (view: number, size: Size) => Effect.Effect<void>
	readonly drew: (view: number, bytes: number) => Effect.Effect<void>
	readonly left: (view: number) => Effect.Effect<void>
}

export interface Shells {
	/** Lists the shells of a session, once one was opened or closed where that is wanted. */
	readonly ask: (session: string, want: ShellsWant) => Effect.Effect<ShellsTold>
	/** Ends every shell of a session, and is done once they are gone. */
	readonly endOf: (session: string) => Effect.Effect<void>
	readonly over: (
		say: Window["say"],
		send: Window["send"],
	) => Effect.Effect<ShellViews, never, Scope>
}

export interface ShellsNeed {
	/** whether this machine's person allows them, read afresh each time */
	readonly allowed: Effect.Effect<boolean>
	readonly open: OpenPty
}

/** Said of a shell that is not to be opened. */
class NotOpened extends Data.TaggedError("NotOpened")<{ readonly why: string }> {}

export const makeShells = (
	{ allowed, open }: ShellsNeed,
	/** where a session's agent runs here and what its shells are told of it; none once it runs no more */
	placeOf: (session: string) => Effect.Effect<
		| {
				readonly cwd: string
				readonly env: Readonly<Record<string, string>>
		  }
		| undefined
	>,
	log: (line: string) => Effect.Effect<void>,
): Effect.Effect<Shells, never, Scope> =>
	Effect.gen(function* () {
		const going = yield* FiberMap.make<string>()
		const shells = new Map<string, Shell>()
		/** How many each session has had. */
		const had = new Map<string, number>()
		const windows = new Set<Window>()
		/** One opened, closed or ended at a time: an id asked for twice is one shell. */
		const one = yield* Semaphore.make(1)
		const wake = Effect.suspend(() =>
			Effect.forEach(windows, ({ due }) => Queue.offer(due, undefined), { discard: true }),
		)
		const of = (session: string) => [...shells.values()].filter((each) => each.session === session)

		/** Ends one now, and the pages showing it say why. */
		const end = (shell: Shell, why: string) =>
			Effect.gen(function* () {
				for (const { views, say } of windows) {
					for (const [view, shown] of views) {
						if (shown.shell === shell) {
							views.delete(view)
							yield* say({ _tag: "closed", view, reason: why })
						}
					}
				}
				yield* FiberMap.remove(going, shell.id)
			})
		const endAll = (which: ReadonlyArray<Shell>, why: string) =>
			Effect.forEach(which, (shell) => end(shell, why), { discard: true, concurrency: "unbounded" })

		const start = (session: string, id: string) =>
			Effect.gen(function* () {
				const place = yield* placeOf(session)
				if (place === undefined) {
					return yield* new NotOpened({ why: NOT_RUNNING })
				}
				const seenAt = yield* Clock.currentTimeMillis
				const opened = yield* Deferred.make<void, PtyError>()
				yield* FiberMap.run(
					going,
					id,
				)(
					Effect.gen(function* () {
						const pty = yield* open({ ...place, size: FIRST_SIZE })
						const number = (had.get(session) ?? 0) + 1
						had.set(session, number)
						const shell: Shell = {
							id,
							session,
							number,
							pty,
							tail: makeTail(),
							seenAt,
							over: false,
						}
						shells.set(id, shell)
						yield* Effect.addFinalizer(() =>
							Effect.andThen(
								Effect.sync(() => {
									shell.over = true
									shells.delete(id)
								}),
								wake,
							),
						)
						yield* Deferred.succeed(opened, undefined)
						yield* Stream.runForEach(pty.output, (printed) =>
							Effect.andThen(
								Effect.sync(() => shell.tail.add(printed)),
								wake,
							),
						)
					}).pipe(
						Effect.scoped,
						Effect.catch((error: PtyError) => Deferred.fail(opened, error)),
						Effect.asVoid,
					),
				)
				yield* Deferred.await(opened).pipe(
					Effect.mapError(({ message }) => new NotOpened({ why: message })),
				)
				yield* log(`A terminal was opened from kira (${session})`)
			})

		const ask = (session: string, want: ShellsWant): Effect.Effect<ShellsTold> =>
			Effect.gen(function* () {
				if (!(yield* allowed)) {
					yield* endAll([...shells.values()], SWITCHED_OFF)
					return { _tag: "Off" } satisfies ShellsTold
				}
				const now = yield* Clock.currentTimeMillis
				for (const shell of of(session)) {
					shell.seenAt = now
				}
				const known = want._tag === "List" ? undefined : shells.get(want.shell)
				if (known !== undefined && known.session !== session) {
					return yield* new NotOpened({ why: "That terminal is not this session's." })
				}
				if (want._tag === "Close" && known !== undefined) {
					yield* end(known, CLOSED)
				}
				if (want._tag === "Open" && known === undefined) {
					if (of(session).length >= SHELLS_MOST) {
						return yield* new NotOpened({
							why: `A session has ${SHELLS_MOST} terminals at most. Close one first.`,
						})
					}
					yield* start(session, want.shell)
				}
				return {
					_tag: "Shells",
					shells: of(session).map(({ id, number }) => ({ id, number })),
				} satisfies ShellsTold
			}).pipe(
				one.withPermits(1),
				Effect.catch(({ why }: NotOpened) =>
					Effect.succeed({ _tag: "Not", why } satisfies ShellsTold),
				),
			)

		const endOf = (session: string) =>
			one.withPermits(1)(
				Effect.andThen(
					Effect.suspend(() => endAll(of(session), SESSION_OVER)),
					Effect.sync(() => void had.delete(session)),
				),
			)

		/** Ends each shell that is no longer to be here. */
		const look = one.withPermits(1)(
			Effect.gen(function* () {
				if (shells.size === 0) {
					return
				}
				if (!(yield* allowed)) {
					return yield* endAll([...shells.values()], SWITCHED_OFF)
				}
				const now = yield* Clock.currentTimeMillis
				const shown = new Set(
					[...windows].flatMap(({ views }) => [...views.values()].map(({ shell }) => shell)),
				)
				for (const shell of [...shells.values()]) {
					if (shown.has(shell)) {
						shell.seenAt = now
					}
					if ((yield* placeOf(shell.session)) === undefined) {
						yield* end(shell, SESSION_OVER)
					} else if (now - shell.seenAt >= UNSEEN_FOR) {
						yield* end(shell, UNSEEN)
						yield* log(`Closed a terminal whose page was closed for 30 minutes (${shell.session})`)
					}
				}
			}),
		)
		yield* Effect.forkScoped(Effect.repeat(look, Schedule.spaced(LOOK_EVERY)))

		/** Sends a page what it may have now, and says so when that was all there will be. */
		const pass = ({ views, say, send }: Window, number: number, view: View) =>
			Effect.gen(function* () {
				const { shell } = view
				// a page that left, or a view opened again under its number, is sent nothing more
				while (views.get(number) === view) {
					const { sent } = view
					if (
						sent === null ||
						// it fell so far behind that what comes next is gone: once it has drawn what it was
						// sent, it begins again from what is kept
						(sent.at < shell.tail.start() && sent.drawn === sent.at)
					) {
						const at = shell.tail.replay()
						view.sent = { at, drawn: at }
						yield* say({ _tag: "opened", view: number, bytes: shell.tail.end() - at })
						continue
					}
					const printed =
						sent.at < shell.tail.start()
							? new Uint8Array()
							: shell.tail.from(sent.at, Math.min(PIECE, sent.drawn + SHELL_AHEAD - sent.at))
					if (printed.length === 0) {
						if (shell.over && sent.at === shell.tail.end()) {
							views.delete(number)
							yield* say({ _tag: "closed", view: number, reason: ENDED })
						}
						return
					}
					sent.at += printed.length
					yield* send(packView(number, printed))
				}
			})

		return {
			ask,
			endOf,
			over: (say, send) =>
				Effect.gen(function* () {
					const due = yield* Queue.sliding<void>(1)
					const window: Window = { views: new Map(), say, send, due }
					yield* Effect.acquireRelease(
						Effect.sync(() => windows.add(window)),
						() => Effect.sync(() => windows.delete(window)),
					)
					const { views } = window
					yield* Queue.take(due).pipe(
						Effect.andThen(Effect.sleep(GATHERED)),
						Effect.andThen(
							Effect.suspend(() =>
								Effect.forEach([...views], ([number, view]) => pass(window, number, view), {
									discard: true,
								}),
							),
						),
						Effect.forever,
						Effect.forkScoped,
					)
					return {
						show: ({ view, session, shell: id, cols, rows }) =>
							Effect.gen(function* () {
								const shell = shells.get(id)
								if (shell === undefined || shell.session !== session) {
									return yield* say({ _tag: "closed", view, reason: ENDED })
								}
								if (!(yield* allowed)) {
									return yield* say({ _tag: "closed", view, reason: SWITCHED_OFF })
								}
								yield* shell.pty.resize({ cols, rows })
								views.set(view, { shell, sent: null })
								shell.seenAt = yield* Clock.currentTimeMillis
								yield* Queue.offer(due, undefined)
							}),
						typed: (view, keys) => views.get(view)?.shell.pty.write(keys) ?? Effect.void,
						resized: (view, size) => views.get(view)?.shell.pty.resize(size) ?? Effect.void,
						drew: (number, bytes) =>
							Effect.suspend(() => {
								const sent = views.get(number)?.sent
								if (sent === null || sent === undefined) {
									return Effect.void
								}
								sent.drawn = Math.min(sent.at, sent.drawn + bytes)
								return Effect.asVoid(Queue.offer(due, undefined))
							}),
						left: (view) =>
							Effect.gen(function* () {
								const shell = views.get(view)?.shell
								views.delete(view)
								if (shell !== undefined) {
									shell.seenAt = yield* Clock.currentTimeMillis
								}
							}),
					}
				}),
		}
	})
