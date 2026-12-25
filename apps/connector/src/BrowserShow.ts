import { readFromViewer, writeStands } from "@kira/wire/BrowserView"
import type { BrowserInput, BrowserStands } from "@kira/wire/BrowserView"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import type { PageAt, SessionBrowser } from "./Browser.ts"
import type { Broken, Channel } from "./DataLine.ts"

// A session's browser, shown to its person on a channel of the data line, and handed to them. It is
// looked at only while such a channel is open, and the next picture is taken only once the page has
// drawn the last. Who has it is said beside the pictures and never waits for one: a browser may leave
// one unanswered, and a page nobody looks at draws none. Nothing that passes here is logged or kept: it
// may be a password.

/** How often it is looked at: at most five pictures go in a second. */
const EVERY = "200 millis"
/** How long the browser may take to say what page it is at, before who has it is said without. */
const PAGE_TAKES = "500 millis"
/** How long it may take over a picture, before the next is asked for in its place. */
const PICTURE_TAKES = "5 seconds"
/** How long the owner's yes is taken as it was last read. */
const YES_LASTS = "5 seconds"

const NOWHERE: PageAt = { address: "", title: "" }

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
		const tell = (stands: BrowserStands) =>
			Effect.suspend(() => {
				const words = writeStands(stands)
				if (words === told) {
					return Effect.void
				}
				told = words
				return channel.send(words)
			})
		let at: PageAt = NOWHERE
		const stand = Effect.gen(function* () {
			const page = yield* withIt(browser, (its) => its.page).pipe(
				Effect.timeout(PAGE_TAKES),
				Effect.option,
			)
			at = Option.isSome(page) ? (page.value ?? NOWHERE) : at
			const may = yield* typing
			// read last, so it is never older than what was said before it
			const held = yield* withIt(browser, (its) => its.held)
			yield* tell(held === undefined ? { _tag: "Shut" } : { _tag: "Up", held, typing: may, ...at })
			yield* Effect.sleep(EVERY)
		})

		/** the picture last sent: empty where there was none to show, undefined before any was */
		let shown: string | undefined
		const show = Effect.gen(function* () {
			const picture = yield* withIt(browser, (its) => its.picture).pipe(
				Effect.timeout(PICTURE_TAKES),
				Effect.option,
			)
			if (Option.isSome(picture)) {
				const next = picture.value === null ? "" : picture.value
				if (next !== undefined && next !== shown) {
					yield* channel.send(Buffer.from(next, "base64"))
					yield* Queue.take(drew)
				}
				shown = next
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
					return withIt(browser, (its) => its.giveBack)
				case "Mouse":
				case "Wheel":
				case "Key":
				case "Text":
					return Effect.asVoid(Queue.offer(inputs, words))
			}
		})
		// kira ends its side only by closing the channel
		return yield* Effect.raceAllFirst([
			Effect.forever(stand),
			Effect.forever(show),
			Effect.andThen(hear, Effect.never),
		])
	}).pipe(Effect.scoped)
