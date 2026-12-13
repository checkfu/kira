import { assert, describe, it } from "vitest"
import { actionOf, DESIGN_KEYS, heardOnRow, TEXT_KEYS, textStyled } from "../src/design/Keys.ts"
import type { Pressed } from "../src/design/Keys.ts"

// The keys ⌘/ lists on a design: each once, each written as the frame's list reads them.

/** A key pressed with these modifiers held. */
const press = (key: string, code: string, held: Partial<Pressed> = {}): Pressed => ({
	key,
	code,
	mod: false,
	shift: false,
	alt: false,
	...held,
})

/** The text key spelled so. */
const text = (keys: string) => {
	const found = TEXT_KEYS.find((each) => each.keys === keys)
	if (found === undefined) {
		throw new Error(`no text key ${keys}`)
	}
	return found
}

describe("a design's keys", () => {
	it("lists each key once, in the frame's spelling", () => {
		const keys = DESIGN_KEYS.map((each) => each.keys)
		assert.strictEqual(new Set(keys).size, keys.length)
		for (const each of keys) {
			// pressed together with "+", lower case, and never "++": the list splits on "+"
			assert.match(
				each,
				/^(?:(?:mod|shift|alt)\+)*(?:[a-z0-9]|f2|[=\-[\].,]|backspace|escape|enter|left|right|up|down)$/u,
			)
		}
	})

	it("leaves the tools' letters to the page on a layer's row, and answers the canvas's keys there", () => {
		for (const [key, code] of [
			["f", "KeyF"],
			["t", "KeyT"],
			["r", "KeyR"],
			["o", "KeyO"],
		] as const) {
			assert.isFalse(heardOnRow(press(key, code)), key)
		}
		assert.isTrue(heardOnRow(press("Backspace", "Backspace")))
		assert.isTrue(heardOnRow(press("A", "KeyA", { shift: true })))
		assert.isTrue(heardOnRow(press("5", "Digit5")))
		assert.isFalse(heardOnRow(press("q", "KeyQ")))
	})

	it("sets text styles by their keys, from what the layer keeps and what it is drawn with", () => {
		// matched by the key's place: Shift turns "." into ">", alt turns letters into others
		assert.strictEqual(actionOf(press("i", "KeyI", { mod: true })), "textStyle")
		assert.strictEqual(actionOf(press("u", "KeyU", { mod: true })), "textStyle")
		assert.strictEqual(actionOf(press(">", "Period", { mod: true, shift: true })), "textStyle")
		assert.strictEqual(actionOf(press("<", "Comma", { mod: true, shift: true })), "textStyle")
		for (const code of ["KeyL", "KeyT", "KeyR"]) {
			assert.strictEqual(actionOf(press("¬", code, { mod: true, alt: true })), "textStyle", code)
		}
		// what is kept, what is drawn, what the key sets: null takes the kept style away
		const rows: ReadonlyArray<
			readonly [string, string | undefined, string | undefined, string | null | undefined]
		> = [
			["mod+i", undefined, "normal", "italic"],
			["mod+i", "italic", "italic", null],
			// drawn italic by its frame, kept nothing: upright needs its own word
			["mod+i", undefined, "italic", "normal"],
			["mod+u", undefined, "none", "underline"],
			["mod+u", "underline", "underline", null],
			["mod+alt+t", undefined, "left", "center"],
			["mod+alt+t", "center", "center", undefined],
			["mod+alt+l", "center", "center", "left"],
			// a pixel either way, from what is kept in pixels, else what is drawn, else 16
			["mod+shift+.", "24px", "24px", "25px"],
			["mod+shift+,", undefined, "20px", "19px"],
			["mod+shift+.", "1.5rem", "24px", "25px"],
			["mod+shift+.", undefined, undefined, "17px"],
			["mod+shift+,", "1px", "1px", "1px"],
		]
		for (const [keys, stored, computed, set] of rows) {
			assert.strictEqual(
				textStyled(text(keys), stored, computed),
				set,
				`${keys} ${stored} ${computed}`,
			)
		}
	})

	it("stacks with shift+A, aligns with alt and a letter, and sets opacity by a digit", () => {
		assert.strictEqual(actionOf(press("A", "KeyA", { shift: true })), "group")
		// on a Mac, alt changes the letter: matched by where the key is
		for (const code of ["KeyA", "KeyD", "KeyW", "KeyS", "KeyH", "KeyV"]) {
			assert.strictEqual(actionOf(press("å", code, { alt: true })), "align", code)
		}
		assert.strictEqual(actionOf(press("5", "Digit5")), "opacity")
		assert.strictEqual(actionOf(press("0", "Digit0")), "opacity")
		// shift+1 is fitting, not an opacity
		assert.strictEqual(actionOf(press("!", "Digit1", { shift: true })), "fitAll")
		assert.isUndefined(actionOf(press("a", "KeyA")))
	})

	it("nudges with the arrows, with or without shift", () => {
		assert.strictEqual(actionOf(press("ArrowLeft", "ArrowLeft")), "nudgeLeft")
		assert.strictEqual(actionOf(press("ArrowDown", "ArrowDown", { shift: true })), "nudgeDown")
		assert.isUndefined(actionOf(press("ArrowUp", "ArrowUp", { mod: true })))
	})

	it("asks for what the list says, and only with the modifiers it names", () => {
		assert.strictEqual(actionOf(press("g", "KeyG", { mod: true, alt: true })), "group")
		assert.strictEqual(actionOf(press("G", "KeyG", { mod: true, shift: true })), "ungroup")
		// on a Mac, alt changes the letter: matched by where the key is
		assert.strictEqual(actionOf(press("©", "KeyC", { mod: true, alt: true })), "copyStyles")
		assert.strictEqual(actionOf(press("Backspace", "Backspace")), "delete")
		assert.strictEqual(actionOf(press("!", "Digit1", { shift: true })), "fitAll")
		assert.strictEqual(actionOf(press("=", "Equal", { mod: true })), "zoomIn")
		// a plain copy is the browser's; Backspace with a modifier is not a delete
		assert.isUndefined(actionOf(press("c", "KeyC", { mod: true })))
		assert.isUndefined(actionOf(press("Backspace", "Backspace", { mod: true })))
		// a tool by its letter, and only alone: ⌘R is the browser's reload
		assert.strictEqual(actionOf(press("f", "KeyF")), "addFrame")
		assert.strictEqual(actionOf(press("t", "KeyT")), "addText")
		assert.strictEqual(actionOf(press("r", "KeyR")), "addBox")
		assert.strictEqual(actionOf(press("o", "KeyO")), "addEllipse")
		assert.isUndefined(actionOf(press("r", "KeyR", { mod: true })))
		assert.isUndefined(actionOf(press("T", "KeyT", { shift: true })))
	})
})
