import { assert, describe, it } from "@effect/vitest"
import { ABOUT_SESSION, aboutSession, withOneOpening } from "@kira/board/CodeFeed"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { noteOf, sentWithBlock, withAttached } from "@kira/board/SentWith"
import { keptOpening, messagesOf, MESSAGE_MOST, openingOf, piecesOf } from "../src/HostMessages.ts"
import type { HostMessage } from "../src/HostMessages.ts"

// The host refuses a message over its length, the same each time: nothing longer is ever sent.

/** The messages as the host tells of them in its feed, and a turn's first event after them. */
const feedOf = (messages: ReadonlyArray<HostMessage>): ReadonlyArray<CodeEvent> =>
	[
		...messages.map(({ text, sent }) => ["user.message", text, sent?.kira ?? null] as const),
		["session.status_running", "", null] as const,
	].map(([type, text, kira], at) => ({
		kira,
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
const plain = (...texts: ReadonlyArray<string>) => texts.map((text) => ({ text, sent: null }))
const asked = (messages: ReadonlyArray<HostMessage>) =>
	withOneOpening(feedOf(messages)).flatMap((event) =>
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
			about: `${"b".repeat(40_000)}\n\n${"g".repeat(80_000)}`,
			text: prompt,
		})
		assert.isTrue(
			opening.every(
				({ text, sent }) =>
					text.length + (sent === null ? 0 : sentWithBlock(sent).length) <= MESSAGE_MOST,
			),
		)
		assert.isAtMost(opening.length, 50)
		assert.deepStrictEqual(asked(opening), [prompt])
		// what kira told it is known by its note, and can still be read
		const about = aboutSession(feedOf(opening)) ?? ""
		assert.include(about, "b".repeat(10_000))
		assert.include(about, "g".repeat(10_000))
		assert.notInclude(about, "Word Word")
		// a long one with nothing else to tell is still read as one prompt
		assert.deepStrictEqual(asked(openingOf({ text: prompt })), [prompt])
		// a short one alone is sent as it is
		assert.deepStrictEqual(openingOf({ text: "Build it" }), plain("Build it"))
	})

	it("sends what kira read of what a first message names, and keeps it within what the host takes", () => {
		const items = [{ name: "KIR-1", title: "A", text: "t".repeat(6000) }]
		const sent = withAttached({}, items)
		const pieces = messagesOf(paragraph.repeat(160), sent)
		assert.isTrue(
			pieces.every(
				({ text, sent: carried }) =>
					text.length + (carried === null ? 0 : sentWithBlock(carried).length) <= MESSAGE_MOST,
			),
		)
		// it goes once, with the first
		assert.deepStrictEqual(
			pieces.map((piece) => piece.sent?.attached?.length ?? 0).filter((count) => count > 0),
			[1],
		)
		// kept, it is sent with a person's own first words: it is not nothing
		assert.deepStrictEqual(keptOpening(sent).sent, sent)
	})

	it("sends what was kept for a first message: what comes before it, and whose words it is", () => {
		const kira = noteOf("group-turn", "Asked to answer next")
		const opening = openingOf({
			text: "Your turn.",
			...keptOpening({ about: "You are in a group.", kira }),
		})
		assert.deepStrictEqual(
			opening.map(({ text, sent }) => [text, sent?.kira?.kind]),
			[
				["You are in a group.", "about"],
				["Your turn.", "group-turn"],
			],
		)
		// files go with the first piece of a long one, and only there
		const files = [{ name: "note.txt", path: "/mnt/session/uploads/a/note.txt" }]
		assert.deepStrictEqual(
			openingOf({ text: "long ".repeat(5000), ...keptOpening({ files }) }).flatMap(({ sent }) =>
				sent?.kira === undefined ? [sent] : [],
			),
			[{ files }, null],
		)
		// a person's own words, told only of where they are said, stay theirs
		assert.deepStrictEqual(openingOf({ text: "Hi", ...keptOpening({}) }), plain("Hi"))
	})

	it("leaves the messages of an older session, and its person's own, as they were sent", () => {
		assert.deepStrictEqual(asked(plain("The project.\n\n---\n\nBuild it")), [
			"The project.\n\n---\n\nBuild it",
		])
		assert.deepStrictEqual(asked(plain("One", "Two")), ["One", "Two"])
		assert.deepStrictEqual(asked(plain(`${ABOUT_SESSION}all of it`)), [`${ABOUT_SESSION}all of it`])
	})
})
