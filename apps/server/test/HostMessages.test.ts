import { assert, describe, it } from "@effect/vitest"
import { ABOUT_SESSION, withOneOpening } from "@kira/board/CodeFeed"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { MESSAGE_MOST, openingOf, piecesOf, seenAtFirst } from "../src/HostMessages.ts"

// The host refuses a message over its length, the same each time: nothing longer is ever sent.

/** The messages as the host tells of them in its feed, and a turn's first event after them. */
const feedOf = (texts: ReadonlyArray<string>): ReadonlyArray<CodeEvent> =>
	[
		...texts.map((text) => ["user.message", text] as const),
		["session.status_running", ""] as const,
	].map(([type, text], at) => ({
		seq: at + 1,
		id: `e${at + 1}`,
		type,
		at: "",
		text,
		tool: null,
		toolId: null,
		kind: null,
		isError: false,
		tokens: 0,
	}))
const asked = (texts: ReadonlyArray<string>) =>
	withOneOpening(feedOf(texts)).flatMap((event) =>
		event.type === "user.message" ? [event.text] : [],
	)

const paragraph = `${"Word ".repeat(60)}end.\n\n`

describe("a message too long for the host", () => {
	it("goes in pieces that fit, cut between paragraphs where it can, and is the same together", () => {
		const prompt = paragraph.repeat(330)
		assert.isAbove(prompt.length, 99_000)
		const pieces = piecesOf(prompt)
		assert.isTrue(pieces.every((piece) => piece.length <= MESSAGE_MOST))
		assert.isTrue(pieces.slice(0, -1).every((piece) => piece.endsWith("end.\n\n")))
		assert.strictEqual(pieces.join(""), prompt)
		// the host takes eight events at a time, and a fork's first message has one ahead of it
		assert.isAtMost(piecesOf(`${"a".repeat(14_400)} `.repeat(7).slice(0, 100_000)).length, 7)
	})

	it("is cut anywhere when it has no space, but never through a character", () => {
		const pieces = piecesOf(`a${"🦊".repeat(20_000)}`)
		assert.isTrue(pieces.every((piece) => piece.length <= MESSAGE_MOST && piece.isWellFormed()))
		assert.strictEqual(pieces.join("").length, 40_001)
	})

	it("starts a session with everything in order, and its feed shows only what was asked", () => {
		const prompt = paragraph.repeat(160)
		const opening = openingOf({
			about: "b".repeat(40_000),
			text: prompt,
			given: "g".repeat(80_000),
		})
		assert.isTrue(opening.every((text) => text.length <= MESSAGE_MOST))
		assert.isAtMost(opening.length, 50)
		assert.deepStrictEqual(asked(opening), [prompt])
		// a long one with nothing else to tell is still read as one prompt
		assert.deepStrictEqual(asked(openingOf({ text: prompt })), [prompt])
		// a short one alone is sent as it is
		assert.deepStrictEqual(openingOf({ text: "Build it" }), ["Build it"])
	})

	it("leaves the messages of an older session, and its person's own, as they were sent", () => {
		assert.deepStrictEqual(asked(["The project.\n\n---\n\nBuild it"]), [
			"The project.\n\n---\n\nBuild it",
		])
		assert.deepStrictEqual(asked(["One", "Two"]), ["One", "Two"])
		assert.deepStrictEqual(asked([`${ABOUT_SESSION}all of it`]), [`${ABOUT_SESSION}all of it`])
	})
})

describe("the pictures among a session's files", () => {
	const MB = 1_000_000

	it("are shown in the first message as they fit, the rest being files alone", () => {
		const files = [
			{ file: "notes", picture: null },
			{ file: "shot", picture: 600_000 },
			{ file: "poster", picture: 5 * MB },
			{ file: "icon", picture: 2000 },
			{ file: "second", picture: 600_000 },
		]
		assert.deepStrictEqual(seenAtFirst(files, ["Look"]), ["shot", "icon"])
		// the words take of the same room, counted as they are sent
		assert.deepStrictEqual(seenAtFirst(files, ["\n".repeat(400_000)]), ["icon"])
	})

	it("are eight at most", () => {
		const files = Array.from({ length: 12 }, (_, at) => ({ file: `p${at}`, picture: 1000 }))
		assert.strictEqual(seenAtFirst(files, ["Look"]).length, 8)
	})
})
