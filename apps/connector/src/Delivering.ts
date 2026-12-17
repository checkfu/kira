import type { SayOutcome, ToMachine } from "@kira/wire/Machine"
import * as Effect from "effect/Effect"
import type { Core, CoreError } from "./Core.ts"
import type { Pictures, PicturesError } from "./Pictures.ts"
import { isKnown, mayBeShell } from "./Program.ts"
import { typedAs, wordsWith } from "./Saying.ts"
import type { Find } from "./Saying.ts"
import { standingOf } from "./Standing.ts"

// One message kira has for an agent now: typed into its terminal, or turned away with why. Nothing
// is held here: what waits, waits in kira, where its person sees it and can take it back.

type Say = Extract<ToMachine, { readonly _tag: "say" }>
export type Delivered = Pick<Say, "id" | "text" | "pictures" | "byItself"> & {
	readonly mode: NonNullable<Say["mode"]>
}

/** What became of a message that may have been typed; `unsure` while it goes in, and for good if it was cut off. */
type Typed = "unsure" | Extract<SayOutcome, "sent" | "steered">

/** How many names of messages are remembered: far more than kira sends again. */
const REMEMBERED = 500

/**
 * The messages typed here, by the names kira gave them, so one sent again is not typed again. It
 * outlasts the line to kira, and not this program.
 */
export const makeTyped = () => {
	const names = new Map<string, Typed>()
	return {
		of: (name: string) => names.get(name),
		is: (name: string, typed: Typed) => {
			names.set(name, typed)
			const [oldest] = names.keys()
			if (names.size > REMEMBERED && oldest !== undefined) {
				names.delete(oldest)
			}
		},
		forget: (name: string) => void names.delete(name),
	}
}
export type TypedNames = ReturnType<typeof makeTyped>

export const makeDelivering =
	(core: Pick<Core, "send">, find: Find, keep: Pictures["keep"], names: TypedNames) =>
	(
		session: string,
		{ id, text, pictures = [], mode, byItself }: Delivered,
	): Effect.Effect<SayOutcome, CoreError | PicturesError> => {
		const typing: Effect.Effect<SayOutcome, CoreError | PicturesError> = Effect.gen(function* () {
			const terminal = yield* find(session)
			if (terminal === undefined) {
				return "no_terminal"
			}
			// its agent is gone from there, or it is another one and nobody sent this to it
			if (mayBeShell(terminal) || (byItself === true && !isKnown(terminal))) {
				return "no_terminal"
			}
			const { state } = standingOf(terminal)
			if (state === "waiting") {
				return "asks"
			}
			if (state === "working" && mode === "rest") {
				return "busy"
			}
			const words = yield* wordsWith(keep, session, text, pictures)
			return yield* core
				.send(terminal.address, words, {
					// one that waits for rest goes in only while the agent still says it is idle. One
					// that finished its turn, or never says, has no such word to hold it to
					onlyIdle: mode === "rest" && terminal.status?.state === "idle",
				})
				.pipe(
					Effect.as<SayOutcome>(state === "working" ? "steered" : "sent"),
					Effect.catch((error) => {
						const typed = typedAs(error)
						return Effect.succeed<SayOutcome>(typed === "working" ? "busy" : typed)
					}),
				)
		})
		if (id === undefined) {
			return typing
		}
		return Effect.suspend(() => {
			const before = names.of(id)
			if (before !== undefined) {
				return Effect.succeed<SayOutcome>(before === "unsure" ? "failed" : before)
			}
			names.is(id, "unsure")
			return typing.pipe(
				Effect.tap((outcome) =>
					Effect.sync(() => {
						if (outcome === "sent" || outcome === "steered") {
							names.is(id, outcome)
						} else if (outcome !== "failed") {
							// turned away, so nothing was typed: it may be tried again
							names.forget(id)
						}
					}),
				),
				// it did not get as far as its terminal
				Effect.tapError(() => Effect.sync(() => names.forget(id))),
			)
		})
	}
