import { assert, describe, it } from "vitest"
import { whatHappened } from "../src/InboxRows.ts"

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
			latest: null,
			path: "/automation/a1",
			subjectKind: null,
			reasons: [],
			snoozedUntil: null,
			asks: false,
		}
		assert.strictEqual(whatHappened(notice, "Kira"), "Kira did something there · 2 new")
		assert.strictEqual(
			whatHappened({ ...notice, reason: "mention" }, "Ada"),
			"Ada mentioned you · 2 new",
		)
		// a reply after a standing mention says the reply: the words go with who did the latest
		assert.strictEqual(
			whatHappened({ ...notice, reason: "mention", latest: "reply" }, "Cat"),
			"Cat replied · 2 new",
		)
		// put in a project, or taken off an issue, by someone
		assert.strictEqual(
			whatHappened({ ...notice, subjectType: "project", reason: "added", count: 1 }, "Ada"),
			"Ada added you to it",
		)
		assert.strictEqual(
			whatHappened({ ...notice, subjectType: "issue", reason: "taken_off", count: 1 }, "Ada"),
			"Ada took you off it",
		)
		// a bot that did something on its own
		assert.strictEqual(
			whatHappened({ ...notice, subjectType: "bot", reason: "bot_said" }, "Max"),
			"Max answered on its own · 2 new",
		)
		// a coding session says what happened in its own words
		assert.strictEqual(
			whatHappened(
				{
					...notice,
					subjectType: "code_session",
					reason: "session",
					excerpt: "Finished.",
					count: 1,
				},
				"code",
			),
			"Finished.",
		)
		// a coding session's notice, on a page from before it knew them: general words, and its
		// row's detail carries what the session said
		assert.strictEqual(
			whatHappened({ ...notice, subjectType: "code_session", reason: "from_later" }, "code"),
			"code did something there · 2 new",
		)
	})
})
