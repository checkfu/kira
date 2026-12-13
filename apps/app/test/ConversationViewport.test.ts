import { describe, expect, it } from "vitest"
import { movedBy } from "../src/ui/uicontext/components/ConversationViewport.ts"

// Where the conversation view goes when what it is given changes. The pages that use it (a channel,
// a coding session, a bot's chat) say each send with a count that starts unset.

const at = { jump: 0, toUnread: 0 }

describe("the conversation view, as what it is given changes", () => {
	it("follows a reader's first send down: the count going from unset to 1 is a send", () => {
		expect(movedBy(at, { ...at, latest: "1" })).toBe("sent")
	})

	it("follows each send after it", () => {
		expect(movedBy({ ...at, latest: "1" }, { ...at, latest: "2" })).toBe("sent")
	})

	it("goes down and takes focus when the reader asks for the newest", () => {
		expect(movedBy(at, { ...at, jump: 1 })).toBe("asked")
	})

	it("goes back to the unread line when that is asked for", () => {
		expect(movedBy({ ...at, latest: "1" }, { ...at, latest: "1", toUnread: 1 })).toBe("unread")
	})

	it("stays put when nothing it is asked has changed", () => {
		expect(movedBy({ ...at, latest: "3" }, { ...at, latest: "3" })).toBe(null)
	})
})
