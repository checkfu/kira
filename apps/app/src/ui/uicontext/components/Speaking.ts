import type { Cause } from "effect"
import { Effect, Queue, Schema, Stream } from "effect"

// Speaking: words said aloud by the browser's own speech synthesis. kira makes no sound file and
// sends no words anywhere itself; some voices are made online, so the words go to the voice's maker,
// which `online` says and whoever offers a voice tells.
// Where a browser has no speech there is nothing to press.

/** A voice of this device, by the browser's own id for it. */
export interface DeviceVoice {
	readonly id: string
	readonly name: string
	readonly language: string
	/** made by a service of its maker's, which is sent the words, and not on the device */
	readonly online: boolean
	/** the one the device speaks in where none is chosen */
	readonly usual: boolean
}

/** How something is said: a voice's id (null for the device's own choice) and how fast. */
export const Manner = Schema.Struct({ voice: Schema.NullOr(Schema.String), speed: Schema.Finite })
export type Manner = typeof Manner.Type

const synthesis = (): SpeechSynthesis | undefined =>
	"speechSynthesis" in globalThis && "SpeechSynthesisUtterance" in globalThis
		? globalThis.speechSynthesis
		: undefined

/** Whether this browser can speak. */
export const canSpeak = (): boolean => synthesis() !== undefined

const voicesNow = (): ReadonlyArray<DeviceVoice> =>
	(synthesis()?.getVoices() ?? []).map((voice) => ({
		id: voice.voiceURI,
		name: voice.name,
		language: voice.lang,
		online: !voice.localService,
		usual: voice.default,
	}))

/** This device's voices, and again when the browser has loaded more of them. */
export const deviceVoices: Stream.Stream<ReadonlyArray<DeviceVoice>> =
	/* @__PURE__ */ Stream.callback((queue) => {
		const tell = () => {
			Queue.offerUnsafe(queue, voicesNow())
		}
		return Effect.acquireRelease(
			Effect.sync(() => {
				tell()
				synthesis()?.addEventListener("voiceschanged", tell)
			}),
			() =>
				Effect.sync(() => {
					synthesis()?.removeEventListener("voiceschanged", tell)
				}),
		)
	})

/** What a person is told of it: that the voice they chose is not here, once, and how it ended. */
export type Said =
	| { readonly _tag: "OtherVoice" }
	| {
			readonly _tag: "Ended"
			readonly why: string | null
			/** it was stopped before all of it was said, as when something else is said in its place */
			readonly cut: boolean
	  }

/** The longest piece said in one go: some browsers fall silent partway through a longer one. */
const PIECE_MOST = 220

/** The words in pieces short enough to say, each ending where a sentence does if it can. */
export const piecesOf = (words: string): ReadonlyArray<string> => {
	const pieces: Array<string> = []
	for (const line of words.split("\n")) {
		let left = line.trim()
		while (left.length > PIECE_MOST) {
			const head = left.slice(0, PIECE_MOST)
			const sentence = Math.max(
				...[". ", "! ", "? ", "; ", ": "].map((end) => head.lastIndexOf(end)),
			)
			const at = sentence > 0 ? sentence + 1 : head.lastIndexOf(" ")
			const end = at > 0 ? at : PIECE_MOST
			pieces.push(left.slice(0, end).trim())
			left = left.slice(end).trim()
		}
		if (left !== "") {
			pieces.push(left)
		}
	}
	return pieces
}

const COULD_NOT_SPEAK = "This device couldn't read it aloud. Try again, or pick another voice."

/** The one being said, and how it is told that another took its place: the browser has one queue a page. */
let speaking: { readonly over: () => void } | undefined

/** The voices already told of as missing, so it is said once and not at every answer. */
const toldMissing = new Set<string>()

/** Waits for the device's voices, which some browsers load only once they are asked for. */
const voicesLoaded = deviceVoices.pipe(
	Stream.filter((voices) => voices.length > 0),
	Stream.runHead,
	Effect.timeoutOption("1 second"),
)

const begin = (words: string, manner: Manner, queue: Queue.Queue<Said, Cause.Done>) => {
	const ended = (why: string | null, cut = false) => {
		Queue.offerUnsafe(queue, { _tag: "Ended", why, cut })
	}
	const mine = { over: () => ended(null, true) }
	const synth = synthesis()
	const pieces = piecesOf(words)
	if (synth === undefined || pieces.length === 0) {
		ended(synth === undefined ? COULD_NOT_SPEAK : null)
		return mine
	}
	speaking?.over()
	speaking = mine
	synth.cancel()
	// a pause outlives what was paused
	synth.resume()
	const voice = synth.getVoices().find((each) => each.voiceURI === manner.voice)
	if (manner.voice !== null && voice === undefined && !toldMissing.has(manner.voice)) {
		toldMissing.add(manner.voice)
		Queue.offerUnsafe(queue, { _tag: "OtherVoice" })
	}
	for (const [index, piece] of pieces.entries()) {
		const utterance = new SpeechSynthesisUtterance(piece)
		utterance.rate = manner.speed
		if (voice !== undefined) {
			utterance.voice = voice
			utterance.lang = voice.lang
		}
		utterance.addEventListener("error", ({ error }) => {
			const cut = error === "canceled" || error === "interrupted"
			ended(cut ? null : COULD_NOT_SPEAK, cut)
		})
		if (index === pieces.length - 1) {
			utterance.addEventListener("end", () => ended(null))
		}
		synth.speak(utterance)
	}
	return mine
}

/**
 * Says the words until it is let go of, and tells how it ended. The page says one thing at a time:
 * what was being said before stops, and is told that it is over.
 */
export const speak = (words: string, manner: Manner): Stream.Stream<Said> =>
	Stream.callback<Said>((queue) =>
		Effect.andThen(
			manner.voice === null ? Effect.void : voicesLoaded,
			Effect.acquireRelease(
				Effect.sync(() => begin(words, manner, queue)),
				(mine) =>
					Effect.sync(() => {
						if (speaking === mine) {
							speaking = undefined
							synthesis()?.cancel()
						}
					}),
			),
		),
	)

/** Holds what is being said where it is, until it is let go of. */
export const hold: Stream.Stream<never> = /* @__PURE__ */ Stream.callback<never>(() =>
	Effect.acquireRelease(
		Effect.sync(() => {
			synthesis()?.pause()
		}),
		() =>
			Effect.sync(() => {
				synthesis()?.resume()
			}),
	),
)
