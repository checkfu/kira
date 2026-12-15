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

/** What is typed so far once `key` is pressed too; null for a key that is not one of its own. */
export const aheadAfter = ({ words, ended }: Ahead, key: string): Ahead | null => {
	if (ended) {
		return null
	}
	switch (key) {
		case "Escape":
			return { words, ended: true }
		case "Backspace":
			return { words: words.slice(0, -1), ended }
		case "Enter":
			return { words: `${words}\n`.slice(0, MOST), ended }
		default:
			return key.length === 1 ? { words: (words + key).slice(0, MOST), ended } : null
	}
}

/**
 * Whose the keys are: nobody's here (`Away`), those of a text asked for that the page has not said it
 * opens (`Asked`), a text's that is yet to open (`Waiting`), or a text's that has the caret (`Open`).
 */
type Keys =
	| { readonly _tag: "Away" }
	| { readonly _tag: "Asked"; readonly ahead: Ahead }
	| { readonly _tag: "Waiting"; readonly ahead: Ahead }
	| { readonly _tag: "Open" }

/** What the stage says of itself when a key is pressed. */
export interface StageNow {
	/** the text tool is in hand */
	readonly armed: () => boolean
	/** a text is being typed in, or about to be */
	readonly writing: () => boolean
}

type Pressed = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "isComposing">

/** Keeps the keys pressed for a text until it opens. */
export const wordsAhead = (stage: StageNow) => {
	let keys: Keys = { _tag: "Away" }
	return {
		/** The click that puts a text down was let go: the keys are its own from here. */
		putDown: () => {
			keys = { _tag: "Waiting", ahead: NOTHING_AHEAD }
		},
		/**
		 * A text already there was double-clicked: the keys are its own from here. Nothing on the stage
		 * says so before the page has heard it, so they stay its own until it opens or `pressed`.
		 */
		asked: () => {
			keys = { _tag: "Asked", ahead: NOTHING_AHEAD }
		},
		/** Something else is pressed: a text asked for that never opened has no keys any more. */
		pressed: () => {
			if (keys._tag === "Asked") {
				keys = { _tag: "Away" }
			}
		},
		/** Whether the key is kept for a text. */
		keeps: (event: Pressed): boolean => {
			if (keys._tag === "Away" && stage.writing()) {
				// one added or opened another way than by the click
				keys = { _tag: "Waiting", ahead: NOTHING_AHEAD }
			}
			if (keys._tag === "Asked" && stage.writing()) {
				keys = { _tag: "Waiting", ahead: keys.ahead }
			}
			// the tool put away and no text to come of it: it was refused, or given up
			if (keys._tag !== "Asked" && !stage.writing() && !stage.armed()) {
				keys = { _tag: "Away" }
			}
			if (
				(keys._tag !== "Waiting" && keys._tag !== "Asked") ||
				event.metaKey ||
				event.ctrlKey ||
				event.altKey ||
				event.isComposing
			) {
				return false
			}
			const ahead = aheadAfter(keys.ahead, event.key)
			if (ahead === null) {
				return false
			}
			keys = { _tag: keys._tag, ahead }
			return true
		},
		/** The text opens: what was typed for it, and its keys are its own from here. */
		opened: (): Ahead => {
			const ahead = keys._tag === "Waiting" || keys._tag === "Asked" ? keys.ahead : NOTHING_AHEAD
			keys = { _tag: "Open" }
			return ahead
		},
		/** The text that was open is gone. */
		closed: () => {
			if (keys._tag === "Open") {
				keys = { _tag: "Away" }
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
		writing: () => stage.hasAttribute("data-writing"),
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
