import { assert, describe, it } from "vitest"
import { whatHappened } from "../src/InboxPage.ts"

// A notice from a version newer than the page: its reason and its kind of subject are open.

describe("a notice from a newer version", () => {
	it("says what happened in general words when its reason is new", () => {
		const notice = {
			kind: "notice" as const,
			id: 1,
			subjectType: "automation",
			subject: "a1",
			title: "Morning summary",
			number: null,
			state: "unread" as const,
			reason: "celebrated",
			count: 2,
			by: "kira",
			via: null,
			at: 1,
			excerpt: null,
			message: null,
			path: "/automation/a1",
		}
		assert.strictEqual(whatHappened(notice, "Kira"), "Kira did something there · 2 new")
		assert.strictEqual(
			whatHappened({ ...notice, reason: "mention" }, "Ada"),
			"Ada mentioned you · 2 new",
		)
		// a bot that did something on its own
		assert.strictEqual(
			whatHappened({ ...notice, subjectType: "bot", reason: "bot_said" }, "Max"),
			"Max answered on its own · 2 new",
		)
	})
})
