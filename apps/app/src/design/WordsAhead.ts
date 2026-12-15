import { isTypingTarget } from "../ui/uicontext/components/PageKeys.ts"

/**
 * The words typed for a text before it is open to be typed in. A text is put down with a click, made
 * by the board, then drawn, and only then has the caret: on a slow computer a person types words in
 * that time. They are kept here from the click itself, and the text takes them as it opens.
 * SEEN: typed within half a second of the click, they were lost, or worked the tools' keys. A text
 * already there, double-clicked, is opened in the same way and has the same wait.
 */
export interface Ahead {
	readonly words: string
	/** Escape was pressed after them: the text takes them and closes */
	readonly ended: boolean
}

export const NOTHING_AHEAD: Ahead = { words: "", ended: false }

/** The most letters kept for a text that is slow to open. */
const MOST = 2000

/** A key by its name ("Tab", "ArrowLeft", "Dead"), not by what it writes. */
const NAMED = /^[A-Z][A-Za-z0-9]+$/u

/** What is typed so far once `key` is pressed too; null for a key that is not one of its own. */
export const aheadAfter = ({ words, ended }: Ahead, key: string): Ahead | null => {
	if (ended) {
		return null
	}
	switch (key) {
		case "Escape":
			return { words, ended: true }
		case "Backspace":
			// a whole character: one like an emoji is two units long
			return { words: Array.from(words).slice(0, -1).join(""), ended }
		case "Enter":
			return { words: `${words}\n`.slice(0, MOST), ended }
		default:
			return NAMED.test(key) ? null : { words: (words + key).slice(0, MOST), ended }
	}
}

/**
 * Whose the keys are: nobody's here (`Away`), those of a text whose click the page has not answered
 * (`PutDown`), of one asked for by a double click it has not answered (`Asked`), of a text that is yet
 * to open (`Waiting`), or of one that has the caret (`Open`). Words are kept with the text they were
 * typed for, so no other text takes them. A text put down has no name until the page has made it.
 * `refused` is the page's count of texts refused as the wait began: another count is its answer.
 */
type Keys =
	| { readonly _tag: "Away" }
	| { readonly _tag: "PutDown"; readonly ahead: Ahead; readonly refused: string | null }
	| {
			readonly _tag: "Asked"
			readonly layer: string
			readonly ahead: Ahead
			readonly refused: string | null
			/** the text that was still waiting when this one was asked for: its words stay its own */
			readonly before: { readonly layer: string | null; readonly ahead: Ahead } | null
	  }
	| { readonly _tag: "Waiting"; readonly layer: string; readonly ahead: Ahead }
	| { readonly _tag: "Open"; readonly layer: string }

/** What the stage says of itself when a key is pressed. */
export interface StageNow {
	/** the text tool is in hand */
	readonly armed: () => boolean
	/** the text being typed in, or about to be */
	readonly writing: () => string | null
	/** how many clicks and double clicks for a text came to none */
	readonly refused: () => string | null
}

type Pressed = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "isComposing">

const AWAY: Keys = { _tag: "Away" }

/**
 * Whether the keys held beside this one make it a command, not a character. With Option on a Mac, or
 * AltGr (Ctrl and Alt) elsewhere, a keyboard writes characters of its own: "@" on many of them.
 */
const commands = ({ key, metaKey, ctrlKey, altKey }: Pressed): boolean =>
	metaKey || (ctrlKey && !altKey) || (altKey && (NAMED.test(key) || /^[A-Za-z0-9 ]$/u.test(key)))

/** Keeps the keys pressed for a text until it opens. */
export const wordsAhead = (stage: StageNow) => {
	let keys: Keys = AWAY
	/** Whose the keys are by what the stage says now. */
	const now = (): Keys => {
		const writing = stage.writing()
		switch (keys._tag) {
			case "PutDown":
				if (writing !== null) {
					return { _tag: "Waiting", layer: writing, ahead: keys.ahead }
				}
				// the tool put away and no text to come of it, or the click refused with it still in hand
				return stage.armed() && stage.refused() === keys.refused ? keys : AWAY
			case "Asked":
				if (writing === keys.layer) {
					return { _tag: "Waiting", layer: writing, ahead: keys.ahead }
				}
				return stage.refused() === keys.refused ? keys : AWAY
			case "Away":
			case "Waiting":
			case "Open":
				if (writing === null) {
					return AWAY
				}
				// one added or opened another way than by the click has none typed for it yet
				return keys._tag !== "Away" && keys.layer === writing
					? keys
					: { _tag: "Waiting", layer: writing, ahead: NOTHING_AHEAD }
		}
	}
	return {
		/** The click that puts a text down was let go: the keys are its own from here. */
		putDown: () => {
			keys = now()
			if (keys._tag === "PutDown") {
				// a second press before the page has heard the first: it makes one text, with these words
				return
			}
			keys = { _tag: "PutDown", ahead: NOTHING_AHEAD, refused: stage.refused() }
		},
		/**
		 * A text already there was double-clicked: the keys are its own from here. Nothing on the stage
		 * says so before the page has heard it, so they stay its own until the page answers or `pressed`.
		 */
		asked: (layer: string) => {
			const was = now()
			if (was._tag === "Waiting" && was.layer === layer) {
				return
			}
			keys = {
				_tag: "Asked",
				layer,
				ahead: NOTHING_AHEAD,
				refused: stage.refused(),
				before:
					was._tag === "PutDown"
						? { layer: null, ahead: was.ahead }
						: was._tag === "Waiting"
							? { layer: was.layer, ahead: was.ahead }
							: null,
			}
		},
		/** Something else is pressed: a text asked for that never opened has no keys any more. */
		pressed: () => {
			keys = now()
			if (keys._tag === "Asked") {
				keys = AWAY
			}
		},
		/** Whether the key is kept for a text. */
		keeps: (event: Pressed): boolean => {
			keys = now()
			if (keys._tag === "Away" || keys._tag === "Open" || event.isComposing || commands(event)) {
				return false
			}
			const ahead = aheadAfter(keys.ahead, event.key)
			if (ahead === null) {
				return false
			}
			keys = { ...keys, ahead }
			return true
		},
		/** The text `layer` opens: what was typed for it, and its keys are its own from here. */
		opened: (layer: string): Ahead => {
			const was = keys
			if (was._tag === "Asked" && was.layer !== layer) {
				// the one before it, opening late: the keys stay those of the one asked for
				const { before } = was
				return before !== null && (before.layer ?? layer) === layer ? before.ahead : NOTHING_AHEAD
			}
			keys = { _tag: "Open", layer }
			return was._tag === "PutDown" ||
				((was._tag === "Waiting" || was._tag === "Asked") && was.layer === layer)
				? was.ahead
				: NOTHING_AHEAD
		},
		/** The text that was open is gone. */
		closed: (layer: string) => {
			if (keys._tag === "Open" && keys.layer === layer) {
				keys = AWAY
			}
		},
	}
}

/** Each stage's, for the text that opens on it. */
const kept = new WeakMap<Element, ReturnType<typeof wordsAhead>>()

/** What is kept ahead on the stage a text is drawn on. */
export const aheadOn = (text: Element) => {
	const stage = text.closest('[role="application"]')
	return stage === null ? undefined : kept.get(stage)
}

/** Listens on a stage, before anything else hears a key; `heard` is told each one kept. */
export const keepAhead = (stage: HTMLElement, heard: (key: string) => void) => {
	const ahead = wordsAhead({
		armed: () => stage.getAttribute("data-armed") === "text",
		writing: () => stage.getAttribute("data-writing"),
		refused: () => stage.getAttribute("data-refused"),
	})
	kept.set(stage, ahead)
	const onKey = (event: KeyboardEvent) => {
		// in a field, or in a text that is open, the keys are its own
		if (!isTypingTarget(event.target) && ahead.keeps(event)) {
			event.preventDefault()
			event.stopImmediatePropagation()
			heard(event.key)
		}
	}
	window.addEventListener("keydown", onKey, true)
	window.addEventListener("pointerdown", ahead.pressed, true)
	return {
		putDown: ahead.putDown,
		asked: ahead.asked,
		stop: () => {
			window.removeEventListener("keydown", onKey, true)
			window.removeEventListener("pointerdown", ahead.pressed, true)
		},
	}
}
