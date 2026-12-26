import { assert, describe, it } from "vitest"
import { commentsWord, openIn } from "../src/thread/ChannelRead.ts"

const said = (over: { parent?: string; archived?: boolean; resolved?: boolean }) => ({
	parent: null,
	archived: false,
	resolved: false,
	...over,
})

// SEEN: a whiteboard with one comment on a shape and one about the whole board said "Comments 1",
// and one with comments about the whole board alone said nothing of them.
describe("the comments button of a design and a whiteboard", () => {
	it("counts every open comment, about a shape or not, and no reply", () => {
		const thread = [
			said({}),
			said({}),
			said({ parent: "one" }),
			said({ resolved: true }),
			said({ archived: true }),
		]
		assert.strictEqual(commentsWord(openIn(thread)), "Comments 2")
		assert.strictEqual(commentsWord(openIn([])), "Comments")
	})
})
