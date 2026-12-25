// The browser's hearing and speaking, played by a test: neither is in the test's own page.

export class Utterance extends EventTarget {
	rate = 1
	lang = ""
	voice: { readonly voiceURI: string } | null = null
	readonly text: string
	constructor(text: string) {
		super()
		this.text = text
	}
}

/** The browser's speech synthesis: it keeps what it is told, and ends when the test says so. */
export class Synthesis extends EventTarget {
	voices = [
		{ voiceURI: "urn:kate", name: "Kate", lang: "en-GB", localService: true, default: true },
		{ voiceURI: "urn:tom", name: "Tom", lang: "en-US", localService: false, default: false },
	]
	queue: ReadonlyArray<Utterance> = []
	paused = false
	getVoices() {
		return this.voices
	}
	speak(utterance: Utterance) {
		this.queue = [...this.queue, utterance]
	}
	cancel() {
		this.queue = []
	}
	pause() {
		this.paused = true
	}
	resume() {
		this.paused = false
	}
	/** Says all there is to its end. */
	finish() {
		const said = this.queue
		this.queue = []
		for (const utterance of said) {
			utterance.dispatchEvent(new Event("end"))
		}
	}
}

/** The browser's speech recognition, as far as dictation uses it, said to by the test. */
export class Hearing {
	static now: Hearing | null = null
	onresult: ((event: unknown) => void) | null = null
	onerror: ((event: { readonly error: string }) => void) | null = null
	onend: (() => void) | null = null
	start() {
		Hearing.now = this
	}
	abort() {
		Hearing.now = null
	}
	/** One result, settled or still being heard. */
	say(text: string, isFinal: boolean) {
		this.onresult?.({
			resultIndex: 0,
			results: [Object.assign([{ transcript: text }], { isFinal })],
		})
	}
}
