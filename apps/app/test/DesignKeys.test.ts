import { assert, describe, it } from "vitest"
import { actionOf, DESIGN_KEYS } from "../src/design/Keys.ts"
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

describe("a design's keys", () => {
	it("lists each key once, in the frame's spelling", () => {
		const keys = DESIGN_KEYS.map((each) => each.keys)
		assert.strictEqual(new Set(keys).size, keys.length)
		for (const each of keys) {
			// pressed together with "+", lower case, and never "++": the list splits on "+"
			assert.match(
				each,
				/^(?:(?:mod|shift|alt)\+)*(?:[a-z0-9]|f2|[=\-[\]]|backspace|escape|enter|left|right|up|down)$/u,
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
