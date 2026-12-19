import { Effect, Queue, Stream } from "effect"

// Dictation: what a person says, as words in the field they are writing in. The browser does the
// hearing (its own speech recognition), so kira keeps no sound and sends none anywhere itself; a
// browser may send the sound to its maker to turn it into words, which the mic's hint says. Where a
// browser has no speech recognition there is no mic.

/** What dictation tells the field: words as they are heard, and that it is over, with why if it broke. */
export type Heard =
	| {
			readonly _tag: "Words"
			readonly text: string
			/** settled words; words still being heard may change, and replace the ones before them */
			readonly final: boolean
	  }
	| { readonly _tag: "Ended"; readonly why: string | null }

/** The part of the browser's speech recognition that dictation uses. */
interface Recognition {
	continuous: boolean
	interimResults: boolean
	lang: string
	onresult: ((event: RecognitionResults) => void) | null
	onerror: ((event: { readonly error: string }) => void) | null
	onend: (() => void) | null
	start(): void
	abort(): void
}

interface RecognitionResults {
	readonly resultIndex: number
	readonly results: ArrayLike<
		ArrayLike<{ readonly transcript: string }> & { readonly isFinal: boolean }
	>
}

type RecognitionMaker = new () => Recognition

const isMaker = (value: unknown): value is RecognitionMaker => typeof value === "function"

/** The page, with what TypeScript's browser types leave out. */
const speech: typeof globalThis & {
	readonly SpeechRecognition?: unknown
	readonly webkitSpeechRecognition?: unknown
} = globalThis

/** The browser's recognizer, under its own name or the prefixed one. */
const maker = (): RecognitionMaker | undefined =>
	[speech.SpeechRecognition, speech.webkitSpeechRecognition].find(isMaker)

/** Whether this browser can take dictation. */
export const canDictate = (): boolean => maker() !== undefined

const COULD_NOT_START = "Dictation couldn't start. Try again."

/** What to say when dictation stops, by the browser's error code; null says nothing. */
interface StopReasons {
	readonly [code: string]: string | null
}

/**
 * Why dictation ended, by the browser's code for it, in words for the person. Null: it ended with
 * nothing to say (silence, or stopped by the person). A code not listed here is said plainly.
 */
const WHY: StopReasons = {
	"no-speech": null,
	aborted: null,
	"not-allowed":
		"The browser didn't let kira use the microphone. Allow it for this page, then try again.",
	"service-not-allowed":
		"The browser didn't let kira use the microphone. Allow it for this page, then try again.",
	"audio-capture": "No microphone was found.",
	network: "The browser couldn't reach its speech service. Check the connection, then try again.",
	"language-not-supported": "The browser can't take dictation in this language.",
}

/** Why dictation ended, from the browser's error code. */
export const endedWhy = (code: string): string | null =>
	Object.hasOwn(WHY, code) ? (WHY[code] ?? null) : "Dictation stopped. Try again."

/**
 * The words before, with what was said after them: one space between, none doubled, and nothing
 * added by silence.
 */
export const saidAfter = (before: string, said: string): string => {
	const words = said.trim()
	return words === ""
		? before
		: before === "" || /\s$/u.test(before)
			? before + words
			: `${before} ${words}`
}

/** The draft while dictating: what was said, set between the text before the caret and the text after. */
export const withSaid = (before: string, said: string, after: string): string => {
	const head = saidAfter(before, said)
	return after === "" || head === "" || /^\s/u.test(after) ? head + after : `${head} ${after}`
}

/**
 * Hears until it is let go of. Settled words come once; words still being heard come again as they
 * change. When the browser stops (silence, an error, no leave to use the microphone) it says so
 * and the stream stays quiet until it is dropped.
 */
export const hear: Stream.Stream<Heard> = /* @__PURE__ */ Stream.callback<Heard>((queue) =>
	Effect.acquireRelease(
		Effect.sync(() => {
			const Maker = maker()
			if (Maker === undefined) {
				Queue.offerUnsafe(queue, { _tag: "Ended", why: COULD_NOT_START })
				return undefined
			}
			const recognition = new Maker()
			recognition.continuous = true
			recognition.interimResults = true
			// the browser's own language: what the person most likely speaks to it
			recognition.lang = globalThis.navigator?.language ?? "en-US"
			recognition.onresult = (event) => {
				let settled = ""
				let passing = ""
				for (let index = event.resultIndex; index < event.results.length; index++) {
					const result = event.results[index]
					const text = result?.[0]?.transcript ?? ""
					if (result?.isFinal === true) {
						settled += text
					} else {
						passing += text
					}
				}
				if (settled.trim() !== "") {
					Queue.offerUnsafe(queue, { _tag: "Words", text: settled, final: true })
				}
				// said even when empty: it takes down the passing words the settled ones replaced
				Queue.offerUnsafe(queue, { _tag: "Words", text: passing, final: false })
			}
			recognition.onerror = (event) => {
				Queue.offerUnsafe(queue, { _tag: "Ended", why: endedWhy(event.error) })
			}
			recognition.onend = () => {
				Queue.offerUnsafe(queue, { _tag: "Ended", why: null })
			}
			try {
				recognition.start()
			} catch {
				Queue.offerUnsafe(queue, { _tag: "Ended", why: COULD_NOT_START })
			}
			return recognition
		}),
		(recognition) =>
			Effect.sync(() => {
				if (recognition !== undefined) {
					recognition.onresult = null
					recognition.onerror = null
					recognition.onend = null
					recognition.abort()
				}
			}),
	),
)
