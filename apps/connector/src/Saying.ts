import type { SaidPicture, SayOutcome } from "@kira/wire/Machine"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import type { Scope } from "effect/Scope"
import type { Core, CoreError, Terminal } from "./Core.ts"
import type { Pictures, PicturesError } from "./Pictures.ts"
import { standingOf } from "./Standing.ts"

// What a session's owner says to its agent from Kira: typed into its terminal as they would type
// it. Never into a program that waits on an answer: the words could answer its question. Words for
// an agent at work are held here and go in, one at a time, as it comes to rest. They are held in
// memory alone, and no log line has them.

/** How long a message is watched for going in: less than Kira waits to hear. */
const SENDING = "8 seconds"
/** The most messages held for one session. */
export const HELD_MOST = 20

/** Finds a session's live terminal, if it has one. */
export type Find = (session: string) => Effect.Effect<Terminal | undefined, CoreError>

/**
 * The words as they are pasted: line breaks and tabs as they are, and no other control
 * character, so none of them is a key to the program.
 */
const pasted = (text: string): string =>
	text.replaceAll(/\r\n?/gu, "\n").replaceAll(/[^\P{Cc}\n\t]/gu, "")

/** What typing a message came to; `working` for one that went to work just before it went in. */
type Typed = "sent" | "asks" | "working" | "no_terminal" | "failed"

export const typedAs = (error: CoreError): Typed => {
	switch (error.kind) {
		case "blocked": {
			return "asks"
		}
		case "status_mismatch": {
			return "working"
		}
		case "not_found":
		case "finished": {
			return "no_terminal"
		}
		default: {
			return "failed"
		}
	}
}

/** A message as it is typed: its words, then where each picture sent with them is kept. */
export const wordsWith = (
	keep: Pictures["keep"],
	session: string,
	said: string,
	pictures: ReadonlyArray<SaidPicture>,
) =>
	Effect.map(
		pictures.length === 0 ? Effect.succeed<ReadonlyArray<string>>([]) : keep(session, pictures),
		(paths) => pasted([said, ...paths].filter((part) => part !== "").join("\n")),
	)

export const makeSaying = (
	core: Pick<Core, "send">,
	find: Find,
	keep: Pictures["keep"],
	log: (line: string) => Effect.Effect<void>,
) => {
	/** What waits for each session's agent to come to rest, the oldest first. */
	const held = new Map<string, Array<string>>()
	/** The sessions something is being typed to now: one message at a time, in order. */
	const typing = new Set<string>()

	const hold = (session: string, text: string, where: "first" | "last") => {
		const waiting = held.get(session) ?? []
		held.set(session, where === "first" ? [text, ...waiting] : [...waiting, text])
	}

	const type = (session: string, terminal: Terminal, text: string): Effect.Effect<Typed> =>
		Effect.suspend(() => {
			typing.add(session)
			// one that says it is idle is typed to only while it still is. One that finished its
			// turn, or never says, has no such word to hold it to
			return core.send(terminal.address, text, {
				onlyIdle: terminal.status?.state === "idle",
			})
		}).pipe(
			Effect.as<Typed>("sent"),
			Effect.catch((error: CoreError) =>
				Effect.as(
					log(`Could not type a message into ${terminal.address}: ${error.kind}`),
					typedAs(error),
				),
			),
			Effect.ensuring(Effect.sync(() => typing.delete(session))),
		)

	/** Says one thing to a session's agent: at once when it rests, else when it next does. */
	const say = (
		session: string,
		said: string,
		pictures: ReadonlyArray<SaidPicture> = [],
	): Effect.Effect<SayOutcome, CoreError | PicturesError, Scope> =>
		Effect.gen(function* () {
			const terminal = yield* find(session)
			if (terminal === undefined) {
				return "no_terminal"
			}
			const { state } = standingOf(terminal)
			if (state === "waiting") {
				return "asks"
			}
			if (state === "working" || typing.has(session) || held.has(session)) {
				if ((held.get(session)?.length ?? 0) >= HELD_MOST) {
					return "full"
				}
				hold(session, yield* wordsWith(keep, session, said, pictures), "last")
				return "queued"
			}
			const text = yield* wordsWith(keep, session, said, pictures)
			// whether its person was told it waits: from then on it is held rather than handed back
			let answered: "no" | "queued" = "no"
			const settled = yield* Effect.forkScoped(
				type(session, terminal, text).pipe(
					Effect.tap((typed) =>
						Effect.sync(() => {
							if (typed === "working" || (typed === "asks" && answered === "queued")) {
								hold(session, text, "first")
							}
						}),
					),
				),
			)
			// the core waits for what its person has half typed there: it goes in after that
			const typed = yield* Effect.timeoutOption(Fiber.join(settled), SENDING)
			if (Option.isSome(typed) && typed.value !== "working") {
				return typed.value
			}
			answered = "queued"
			return "queued"
		})

	/** Types what is held for each session whose agent has come to rest: one message each. */
	const drain: Effect.Effect<void, CoreError> = Effect.suspend(() =>
		Effect.forEach(
			[...held.keys()].filter((session) => !typing.has(session)),
			(session) =>
				Effect.gen(function* () {
					const terminal = yield* find(session)
					if (terminal === undefined) {
						held.delete(session)
						return yield* log("A session ended before what was said to it could be typed.")
					}
					const [next, ...rest] = held.get(session) ?? []
					if (next === undefined || standingOf(terminal).state !== "idle" || typing.has(session)) {
						return
					}
					if (rest.length === 0) {
						held.delete(session)
					} else {
						held.set(session, rest)
					}
					const typed = yield* type(session, terminal, next)
					// it began something else first: this still goes before what was said after it
					if (typed === "working" || typed === "asks") {
						hold(session, next, "first")
					}
				}),
			{ concurrency: "unbounded", discard: true },
		),
	)

	return { say, drain }
}
