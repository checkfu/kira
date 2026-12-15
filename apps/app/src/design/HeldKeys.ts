import { elementOf } from "./Targets.ts"

/**
 * The keys that make the pointer do something else for as long as they are held over the canvas:
 * Space carries the view, Z zooms in where it is clicked, and out with alt. One at a time, and
 * none once the window is left: a key let go elsewhere is never heard here.
 */
export type Hold = "carry" | "zoom"

const HOLDS: ReadonlyMap<string, Hold> = new Map([
	["Space", "carry"],
	["KeyZ", "zoom"],
])

/** What a key going down or up holds from then on. With ⌘ or Ctrl, Z is undo and holds nothing. */
export const heldAfter = (
	now: Hold | null,
	event: {
		readonly type: string
		readonly code: string
		readonly metaKey: boolean
		readonly ctrlKey: boolean
	},
): Hold | null => {
	const hold = HOLDS.get(event.code)
	return hold === undefined
		? now
		: event.type === "keydown" && !(hold === "zoom" && (event.metaKey || event.ctrlKey))
			? hold
			: now === hold
				? null
				: now
}

/** Listens for them on the stage, and shows on the pointer what it would do. */
export const heldKeys = (stage: HTMLElement) => {
	let hold: Hold | null = null
	let out = false
	const shown = () => {
		stage.style.cursor =
			hold === "carry" ? "grab" : hold === "zoom" ? (out ? "zoom-out" : "zoom-in") : ""
	}
	const onKey = (event: KeyboardEvent) => {
		// in words being typed they are letters
		if ((elementOf(event.target)?.closest("[contenteditable]") ?? null) !== null) {
			return
		}
		const next = heldAfter(hold, event)
		if (event.code === "Space" || (event.code === "KeyZ" && next === "zoom")) {
			event.preventDefault()
		}
		if (next !== hold || out !== event.altKey) {
			hold = next
			out = event.altKey
			shown()
		}
	}
	const onLeft = () => {
		hold = null
		out = false
		shown()
	}
	return {
		now: () => hold,
		/** The pointer as these keys have it, once something else is done with it. */
		shown,
		listen: () => {
			stage.addEventListener("keydown", onKey)
			stage.addEventListener("keyup", onKey)
			window.addEventListener("blur", onLeft)
			return () => {
				stage.removeEventListener("keydown", onKey)
				stage.removeEventListener("keyup", onKey)
				window.removeEventListener("blur", onLeft)
			}
		},
	}
}
