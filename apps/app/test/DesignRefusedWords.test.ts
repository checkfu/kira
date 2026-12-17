import { whyRefused } from "@kira/board/Designs"
import { assert, describe, it } from "vitest"
import { REFUSED } from "../src/design/DesignPageRead.ts"

// What the page says of a refused change is what the door says of it: every refusal the canvas
// has words for on the door has them on the page too, never "That could not be done."

describe("the words of a refused design change", () => {
	it("has words on the page for each refusal the door has words for", () => {
		const door = [
			"NotThere",
			"NotAFrame",
			"TopNotAFrame",
			"BadStyle",
			"NotAColour",
			"BadValue",
			"BadImage",
			"InsideItself",
			"InInstance",
			"NotAnInstance",
			"NotAPart",
			"NotAnOpening",
			"NotAProp",
			"BadProps",
			"ComponentInInstance",
			"HasInstances",
		]
		for (const outcome of door) {
			assert.notStrictEqual(whyRefused(outcome), "That could not be changed.", outcome)
			assert.isString(REFUSED.get(outcome), outcome)
		}
	})
})
