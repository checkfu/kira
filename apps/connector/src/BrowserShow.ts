import { readFromViewer, writeStands } from "@kira/wire/BrowserView"
import type { BrowserInput, BrowserStands } from "@kira/wire/BrowserView"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import type { SessionBrowser } from "./Browser.ts"
import type { Broken, Channel } from "./DataLine.ts"

// A session's browser, shown to its person on a channel of the data line, and handed to them. It is
// looked at only while such a channel is open, and the next picture is taken only once the page has
// drawn the last. Nothing that passes here is logged or kept: it may be a password.

/** The least time between two pictures: at most five go in a second. */
const EVERY = "200 millis"
/** How long until a browser that isn't there, or did not answer, is looked for again. */
const AGAIN = "1 second"
/** How long the owner's yes is taken as it was last read. */
const YES_LASTS = "5 seconds"

const withIt = <A, E>(
	browser: Effect.Effect<SessionBrowser | undefined>,
	ask: (its: SessionBrowser) => Effect.Effect<A, E>,
) => Effect.flatMap(browser, (its) => (its === undefined ? Effect.undefined : ask(its)))

export const showBrowser = (
	/** the session's, while its agent runs here: another takes its place when its agent starts again */
	browser: Effect.Effect<SessionBrowser | undefined>,
	/** whether this machine's owner lets kira type here: read again as it goes, so taking it back holds */
	mayType: Effect.Effect<boolean>,
	channel: Channel,
): Effect.Effect<void, Broken> =>
	Effect.gen(function* () {
		const typing = yield* Effect.cachedWithTTL(mayType, YES_LASTS)
		const drew = yield* Queue.sliding<void>(1)
		yield* channel.opened({ _tag: "Socket", protocol: "" })

		let told = ""
		/** the picture last sent: empty where there was none to show, null before any was */
		let shown: string | null = null
		const tell = (stands: BrowserStands) =>
			Effect.suspend(() => {
				const words = writeStands(stands)
				if (words === told) {
					return Effect.void
				}
				told = words
				process.stderr.write(`~ ${performance.now().toFixed(0)} told ${words.slice(0, 90)}\n`)
				return channel.send(words)
			})
		const look = Effect.gen(function* () {
			const now = yield* Effect.option(withIt(browser, (its) => its.look))
			if (Option.isNone(now)) {
				return yield* Effect.sleep(AGAIN)
			}
			if (now.value === undefined) {
				shown = null
				yield* tell({ _tag: "Shut" })
				return yield* Effect.sleep(AGAIN)
			}
			const { held, address, title, picture } = now.value
			yield* tell({ _tag: "Up", held, typing: yield* typing, address, title })
			const next = picture ?? ""
			if (next !== shown) {
				shown = next
				yield* channel.send(Buffer.from(next, "base64"))
				const sent = performance.now()
				yield* Queue.take(drew)
				if (performance.now() - sent > 300) {
					process.stderr.write(
						`~ ${performance.now().toFixed(0)} drew after ${(performance.now() - sent).toFixed(0)}\n`,
					)
				}
			}
			yield* Effect.sleep(EVERY)
		})

		const ifMayType = (what: (its: SessionBrowser) => Effect.Effect<void>) =>
			Effect.flatMap(typing, (may) => (may ? withIt(browser, what) : Effect.void))
		// a button that is down when the page goes would stay so: nobody is left to let go of it. Said before
		// the inputs are taken, so it is done once they no longer are
		yield* Effect.addFinalizer(() => withIt(browser, (its) => its.letGo))
		// in order, and beside what else is heard: the browser may take its time over each
		const inputs = yield* Queue.unbounded<BrowserInput>()
		yield* Effect.forkScoped(
			Effect.forever(
				Effect.flatMap(Queue.take(inputs), (input) =>
					// one the browser did not take is not said to anyone: the picture shows it
					ifMayType((its) => Effect.ignore(its.put(input))),
				),
			),
		)
		const hear = Stream.runForEach(channel.incoming, (message) => {
			const words =
				typeof message === "string" ? Option.getOrUndefined(readFromViewer(message)) : undefined
			switch (words?._tag) {
				case undefined:
					return Effect.void
				case "Drew":
					return Effect.asVoid(Queue.offer(drew, undefined))
				case "Take":
					// it waits for what its agent is in the middle of, and pictures go on meanwhile
					return Effect.asVoid(Effect.forkScoped(ifMayType((its) => its.take)))
				case "GiveBack":
					process.stderr.write(`~ ${performance.now().toFixed(0)} give back heard\n`)
					return withIt(browser, (its) => its.giveBack)
				case "Mouse":
				case "Wheel":
				case "Key":
				case "Text":
					return Effect.asVoid(Queue.offer(inputs, words))
			}
		})
		// kira ends its side only by closing the channel
		return yield* Effect.raceFirst(Effect.forever(look), Effect.andThen(hear, Effect.never))
	}).pipe(Effect.scoped)
