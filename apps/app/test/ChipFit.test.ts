import { assert, describe, it } from "vitest"
import { chipsThatFit } from "../src/ui/uicontext/components/ChipFit.ts"

// SEEN at 1440: a row with two labels, a project and a due day showed one label and half of "+1".
// Labels fold into "+N" before anything in a row is cut, "+N" itself above all.

const two = { gap: 4, widths: [94, 110], moreWidth: 26 }

describe("labels in a row with too little room", () => {
	it("all show when they fit, without keeping room for a +N nobody needs", () => {
		assert.strictEqual(chipsThatFit({ ...two, room: 208 }), 2)
		assert.strictEqual(chipsThatFit({ ...two, room: 207.4 }), 2)
	})

	it("fold from the last, and what shows leaves room for +N whole", () => {
		assert.strictEqual(chipsThatFit({ ...two, room: 200 }), 1)
		assert.strictEqual(chipsThatFit({ ...two, room: 124 }), 1)
		for (let room = 26; room < 260; room += 1) {
			const shown = chipsThatFit({ ...two, room })
			const drawn = two.widths.slice(0, shown).reduce((sum, width) => sum + width + two.gap, 0)
			const more = shown === two.widths.length ? -two.gap : two.moreWidth
			assert.isAtMost(drawn + more, room + 1, `at ${room}`)
		}
	})

	it("read +N alone before the first is cut", () => {
		assert.strictEqual(chipsThatFit({ ...two, room: 100 }), 0)
		assert.strictEqual(chipsThatFit({ gap: 4, widths: [94], moreWidth: 26, room: 60 }), 0)
	})
})
