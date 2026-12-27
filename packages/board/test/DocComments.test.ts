import { assert, describe, it } from "vitest"
import { WHITEBOARD_PAGE } from "../src/Messages.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const ada = (at = 1000): Actor => person(ADA, at)
const ben = (at = 1000): Actor => person(BEN, at)
const claude = (at: number): Actor => ({
	by: "agent_claude",
	kind: "agent",
	for: ADA,
	door: "mcp",
	at,
})

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BEN, person(ADA, 1))
	made.people.join(BEN, "Ben", person(BEN, 1))
	made.docs.create(
		{ id: "d", title: "Plan", text: "Ship the list first.\n\nThen the board." },
		ada(),
		"kd",
	)
	made.issues.file({ id: "t", title: "Fix" }, ada(), "kt")
	return made
}
let keys = 0
const key = () => `c${++keys}`
const tagOf = (work: () => void) => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}
const SPOT = { quote: "the board", at: 1 }

describe("comments on a doc", () => {
	it("are messages in the doc's thread: the first names the words it is about, replies do not", () => {
		const made = board()
		const first = made.messages.post(
			{ id: "m1", homeType: "doc", home: "d", body: "Why second?", spot: SPOT },
			ada(2000),
			key(),
		)
		assert.deepStrictEqual([first.spot, first.resolved, first.parent], [SPOT, false, null])
		const reply = made.messages.post(
			{ id: "m2", homeType: "doc", home: "d", parent: "m1", body: "It needs the list." },
			ben(3000),
			key(),
		)
		assert.deepStrictEqual([reply.spot, reply.resolved], [null, false])
		assert.deepStrictEqual(
			made.messages.thread("doc", "d").map((message) => [message.id, message.spot?.quote ?? null]),
			[
				["m1", "the board"],
				["m2", null],
			],
		)
		// a comment with no quote is a comment on the doc as a whole
		assert.strictEqual(
			made.messages.post({ id: "m3", homeType: "doc", home: "d", body: "Good." }, ben(3500), key())
				.spot,
			null,
		)
		// a bot comments as it posts anywhere
		assert.strictEqual(
			made.messages.post(
				{ id: "m4", homeType: "doc", home: "d", body: "Noted.", spot: SPOT },
				claude(3600),
				key(),
			).by,
			"agent_claude",
		)
	})

	it("refuses a spot on a reply, anywhere but a doc, with no words or too many, and a doc that is not there", () => {
		const made = board()
		made.messages.post(
			{ id: "m1", homeType: "doc", home: "d", body: "One", spot: SPOT },
			ada(2000),
			key(),
		)
		for (const message of [
			{ id: "x1", homeType: "doc" as const, home: "d", parent: "m1", body: "Reply", spot: SPOT },
			{ id: "x2", homeType: "issue" as const, home: "t", body: "On an issue", spot: SPOT },
			{ id: "x3", homeType: "doc" as const, home: "d", body: "Empty", spot: { quote: "", at: 0 } },
			{
				id: "x4",
				homeType: "doc" as const,
				home: "d",
				body: "Long",
				spot: { quote: "x".repeat(501), at: 0 },
			},
		]) {
			assert.strictEqual(
				tagOf(() => made.messages.post(message, ada(2100), key())),
				"BadInput",
				message.id,
			)
		}
		assert.strictEqual(
			tagOf(() =>
				made.messages.post(
					{ id: "x5", homeType: "doc", home: "nope", body: "Hi" },
					ada(2100),
					key(),
				),
			),
			"NotFound",
		)
		assert.strictEqual(made.messages.thread("doc", "d").length, 1)
	})

	it("a thread is resolved and reopened by anyone, on its first message in a doc or an issue and nowhere else", () => {
		const made = board()
		made.messages.post(
			{ id: "m1", homeType: "doc", home: "d", body: "Why?", spot: SPOT },
			ada(2000),
			key(),
		)
		made.messages.post(
			{ id: "m2", homeType: "doc", home: "d", parent: "m1", body: "Because." },
			ben(2100),
			key(),
		)
		made.messages.post(
			{ id: "tm", homeType: "issue", home: "t", body: "On the issue" },
			ada(2200),
			key(),
		)
		// Ben did not write it: he settles it all the same
		assert.strictEqual(
			made.messages.edit("m1", "resolved", false, true, ben(3000), key()).resolved,
			true,
		)
		// a reply to a settled thread opens nothing by itself
		made.messages.post(
			{ id: "m3", homeType: "doc", home: "d", parent: "m1", body: "Thanks." },
			ada(3100),
			key(),
		)
		assert.strictEqual(made.messages.get("m1")?.resolved, true)
		// reopened by a bot
		assert.strictEqual(
			made.messages.edit("m1", "resolved", true, false, claude(3200), key()).resolved,
			false,
		)
		// what was seen must still hold
		assert.strictEqual(
			tagOf(() => made.messages.edit("m1", "resolved", true, false, ada(3300), key())),
			"Changed",
		)
		// not a reply
		assert.strictEqual(
			tagOf(() => made.messages.edit("m2", "resolved", false, true, ada(3400), key())),
			"BadInput",
		)
		// an issue's thread is settled by anyone, as a doc's is, and is open again
		assert.strictEqual(
			made.messages.edit("tm", "resolved", false, true, ben(3500), key()).resolved,
			true,
		)
		assert.strictEqual(
			made.messages.edit("tm", "resolved", true, false, ada(3505), key()).resolved,
			false,
		)
		// a channel's message is a conversation, which is never settled
		made.channels.create({ id: "c", title: "general" }, ada(3505), key())
		made.messages.post(
			{ id: "cm", homeType: "channel", home: "c", body: "Hello" },
			ada(3506),
			key(),
		)
		assert.strictEqual(
			tagOf(() => made.messages.edit("cm", "resolved", false, true, ada(3507), key())),
			"BadInput",
		)
		// settling and reopening are not edits: the words are as posted
		assert.isNull(made.messages.get("m1")?.editedAt)
		made.messages.edit("tm", "archived", false, true, ada(3510), key())
		made.messages.edit("tm", "archived", true, false, ada(3520), key())
		assert.isNull(made.messages.get("tm")?.editedAt)
		made.messages.edit("tm", "body", "On the issue", "On the issue, again", ada(3530), key())
		assert.deepStrictEqual(
			made.messages.thread("issue", "t").map((message) => message.editedAt),
			[3530],
		)
		// only its writer changes its words still
		assert.strictEqual(
			tagOf(() => made.messages.edit("m1", "body", "Why?", "Mine", ben(3600), key())),
			"NotYours",
		)
	})

	it("resolving is a line of history that undo puts back", () => {
		const made = board()
		made.messages.post(
			{ id: "m1", homeType: "doc", home: "d", body: "Why?", spot: SPOT },
			ada(2000),
			key(),
		)
		made.messages.edit("m1", "resolved", false, true, ada(3000), key())
		const line = made.history("message", "m1").find((each) => each.field === "resolved")
		assert.deepStrictEqual([line?.was, line?.now, line?.by], [false, true, ADA])
		made.undo(line?.seq ?? 0, ada(4000), key())
		assert.strictEqual(made.messages.get("m1")?.resolved, false)
	})

	it("tells whom the doc's thread names, and no more its followers", () => {
		const made = board()
		made.messages.post(
			{ id: "m1", homeType: "doc", home: "d", body: "Why second?", spot: SPOT },
			ada(2000),
			key(),
		)
		// nobody followed yet but Ada, who posted: Ben hears nothing
		assert.strictEqual(made.notices.inbox(BEN).entries.length, 0)
		made.messages.post(
			{ id: "m2", homeType: "doc", home: "d", parent: "m1", body: "Ask @Ben" },
			ada(2100),
			key(),
		)
		const [told] = made.notices.inbox(BEN).entries
		assert.deepStrictEqual(
			[told?.subjectType, told?.subject, told?.title, told?.reason],
			["doc", "d", "Plan", "mention"],
		)
		// Ben replies and follows; a reply lists no row now: Ada hears nothing of it
		made.messages.post(
			{ id: "m3", homeType: "doc", home: "d", parent: "m1", body: "Here." },
			ben(2200),
			key(),
		)
		assert.deepStrictEqual(made.notices.inbox(ADA).entries, [])
		// settling a thread tells nobody
		const before = made.notices.inbox(ADA).entries.length
		made.messages.edit("m1", "resolved", false, true, ben(2300), key())
		assert.strictEqual(made.notices.inbox(ADA).entries.length, before)
	})

	it("freezes comments and marks search results while an ancestor is archived", () => {
		const { docs, messages } = board()
		docs.create({ id: "c", title: "Child", home: "doc:d" }, ada(1100), key())
		const comment = { homeType: "doc", home: "c", body: "Review" } as const
		messages.post({ ...comment, id: "m" }, ada(1200), key())
		docs.edit("d", "archived", false, true, ada(1300), key())
		assert.deepStrictEqual(
			[
				tagOf(() => messages.post({ ...comment, id: "new" }, ben(1400), key())),
				tagOf(() => messages.post({ ...comment, id: "reply", parent: "m" }, ben(1500), key())),
				tagOf(() => messages.edit("m", "resolved", false, true, ben(1600), key())),
				tagOf(() => messages.edit("m", "body", "Review", "Changed", ada(1700), key())),
				messages.find("Review", 5, ADA).map((hit) => hit.homeArchived),
			],
			["Archived", "Archived", "Archived", "Archived", [true]],
		)
		docs.edit("d", "archived", true, false, ada(1800), key())
		messages.post({ ...comment, id: "reply", parent: "m" }, ben(1900), key())
		assert.isFalse(messages.find("Review", 5, ADA)[0]?.homeArchived)
	})

	it("an archived doc's thread is frozen, and a purged doc takes its comments and notices with it", () => {
		const made = board()
		made.messages.post(
			{ id: "m1", homeType: "doc", home: "d", body: "Ask @Ben", spot: SPOT },
			ada(2000),
			key(),
		)
		const doc = made.docs.get("d")
		made.docs.edit("d", "archived", false, true, ada(3000), key())
		assert.strictEqual(
			tagOf(() => made.messages.edit("m1", "resolved", false, true, ada(3100), key())),
			"Archived",
		)
		assert.strictEqual(
			tagOf(() =>
				made.messages.post(
					{ id: "m2", homeType: "doc", home: "d", body: "More" },
					ada(3200),
					key(),
				),
			),
			"Archived",
		)
		// its notice is not shown while it is archived
		assert.strictEqual(made.notices.inbox(BEN).entries.length, 0)
		assert.isDefined(doc)
		made.docs.purge("d", ada(4000), key())
		assert.isUndefined(made.messages.get("m1"))
		assert.deepStrictEqual(made.messages.thread("doc", "d"), [])
		assert.strictEqual(made.notices.inbox(BEN).entries.length, 0)
	})

	it("goes with a backup, and a backup from before comments restores with none settled", () => {
		const made = board()
		made.messages.post(
			{ id: "m1", homeType: "doc", home: "d", body: "Why?", spot: SPOT },
			ada(2000),
			key(),
		)
		made.messages.edit("m1", "resolved", false, true, ada(3000), key())
		made.messages.post(
			{ id: "tm", homeType: "issue", home: "t", body: "On the issue" },
			ada(3100),
			key(),
		)
		const taken = made.backup()
		const copy = makeBoard(memory())
		copy.restore(taken)
		assert.deepStrictEqual(
			[copy.messages.get("m1")?.spot, copy.messages.get("m1")?.resolved],
			[SPOT, true],
		)
		// a backup taken before these columns: its message rows have none of the three
		const messages = (taken.tables["messages"] ?? []).map((row) =>
			Object.fromEntries(
				Object.entries(row).filter(
					([column]) => !["spot_quote", "spot_at", "resolved"].includes(column),
				),
			),
		)
		const older = makeBoard(memory())
		older.restore({ version: 1, tables: { ...taken.tables, messages } })
		const read = older.messages.get("tm")
		assert.deepStrictEqual([read?.body, read?.spot, read?.resolved], ["On the issue", null, false])
	})

	it("keeps the block a comment was made on, when the page knew it, and goes on without", () => {
		const made = board()
		const named = made.messages.post(
			{
				id: "m1",
				homeType: "doc",
				home: "d",
				body: "This one.",
				spot: { ...SPOT, item: "item_7" },
			},
			ada(2000),
			key(),
		)
		assert.deepStrictEqual(named.spot, { ...SPOT, item: "item_7" })
		assert.deepStrictEqual(made.messages.thread("doc", "d")[0]?.spot, { ...SPOT, item: "item_7" })
		// one made without it reads as before: no item at all, not an empty one
		const plain = made.messages.post(
			{ id: "m2", homeType: "doc", home: "d", body: "That one.", spot: SPOT },
			ada(3000),
			key(),
		)
		assert.deepStrictEqual(plain.spot, SPOT)
		// an item is refused where a spot is, and an empty one anywhere
		assert.strictEqual(
			tagOf(() =>
				made.messages.post(
					{
						id: "m3",
						homeType: "doc",
						home: "d",
						parent: "m1",
						body: "x",
						spot: { ...SPOT, item: "i" },
					},
					ada(4000),
					key(),
				),
			),
			"BadInput",
		)
		// it goes with a backup, and a backup from before it restores with none
		const taken = made.backup()
		const fresh = makeBoard(memory())
		fresh.restore(taken)
		assert.deepStrictEqual(fresh.messages.thread("doc", "d")[0]?.spot, { ...SPOT, item: "item_7" })
		const older = makeBoard(memory())
		older.restore({
			version: 1,
			tables: {
				...taken.tables,
				messages: (taken.tables["messages"] ?? []).map(({ spot_item: _, ...row }) => row),
			},
		})
		assert.deepStrictEqual(older.messages.thread("doc", "d")[0]?.spot, SPOT)
	})

	it("on a whiteboard are pinned to a point on its one board, and stay once the shape is gone", () => {
		const made = board()
		made.docs.create({ id: "w", kind: "whiteboard", title: "Flow" }, ada(), key())
		made.whiteboards.change(
			"w",
			[{ _tag: "Create", shapes: [{ id: "note", kind: "sticky", parent: null, text: "Ask Bea" }] }],
			ada(1000),
			key(),
		)
		const place = { page: WHITEBOARD_PAGE, x: 310, y: -42.5 }
		const spot = { quote: "Ask Bea", at: 0, item: "note", place }
		const pinned = made.messages.post(
			{ id: "w1", homeType: "doc", home: "w", body: "Who asks?", spot },
			ada(2000),
			key(),
		)
		assert.deepStrictEqual(pinned.spot, spot)
		// a whiteboard has no pages to name, and a point is within reach
		const at = (id: string, given: { page: string; x: number; y: number }) =>
			tagOf(() =>
				made.messages.post(
					{ id, homeType: "doc", home: "w", body: "Here", spot: { ...spot, place: given } },
					ada(3000),
					key(),
				),
			)
		assert.strictEqual(at("w2", { page: "page-1", x: 0, y: 0 }), "BadInput")
		assert.notStrictEqual(at("w3", { page: WHITEBOARD_PAGE, x: 2_000_000, y: 0 }), "ran")
		// a doc of words still has nowhere to pin to, whichever page is named
		for (const page of [WHITEBOARD_PAGE, "page-1"]) {
			assert.strictEqual(
				tagOf(() =>
					made.messages.post(
						{
							id: `d${page}`,
							homeType: "doc",
							home: "d",
							body: "Here",
							spot: { ...SPOT, place: { page, x: 0, y: 0 } },
						},
						ada(3500),
						key(),
					),
				),
				"BadInput",
			)
		}
		// the pin keeps its place, and its quote, once the shape is taken off
		made.whiteboards.change("w", [{ _tag: "Remove", ids: ["note"] }], ada(4000), key())
		assert.deepStrictEqual(made.messages.thread("doc", "w")[0]?.spot, spot)
	})

	it("on a design are pinned to a place: its page and a point on it, kept with the comment", () => {
		const made = board()
		made.docs.create({ id: "f", kind: "design", title: "Home" }, ada(), key())
		const place = { page: "page-1", x: 120.5, y: -8 }
		const pinned = made.messages.post(
			{
				id: "p1",
				homeType: "doc",
				home: "f",
				body: "Bigger?",
				spot: { ...SPOT, item: "title", place },
			},
			ada(2000),
			key(),
		)
		assert.deepStrictEqual(pinned.spot, { ...SPOT, item: "title", place })
		assert.deepStrictEqual(made.messages.thread("doc", "f")[0]?.spot, {
			...SPOT,
			item: "title",
			place,
		})
		// a comment with no place reads as it always did
		made.messages.post(
			{ id: "p2", homeType: "doc", home: "f", body: "And this", spot: SPOT },
			ben(3000),
			key(),
		)
		assert.deepStrictEqual(made.messages.thread("doc", "f")[1]?.spot, SPOT)
		// a doc of words has no pages to pin to
		assert.strictEqual(
			tagOf(() =>
				made.messages.post(
					{ id: "p3", homeType: "doc", home: "d", body: "Here", spot: { ...SPOT, place } },
					ada(4000),
					key(),
				),
			),
			"BadInput",
		)
		// the page is one of the design's own, and the point within reach of it
		const at = (given: { page: string; x: number; y: number }) =>
			tagOf(() =>
				made.messages.post(
					{
						id: `p${given.page}${given.x}`,
						homeType: "doc",
						home: "f",
						body: "Here",
						spot: { ...SPOT, place: given },
					},
					ada(5000),
					key(),
				),
			)
		assert.strictEqual(at({ page: "page-9", x: 0, y: 0 }), "NotFound")
		assert.notStrictEqual(at({ page: "page-1", x: 2_000_000, y: 0 }), "ran")
		// a board from before places reads its comments without one
		const taken = made.backup()
		const older = makeBoard(memory())
		older.restore({
			version: 1,
			tables: {
				...taken.tables,
				messages: (taken.tables["messages"] ?? []).map(
					({ spot_page: _page, spot_x: _x, spot_y: _y, ...row }) => row,
				),
			},
		})
		assert.deepStrictEqual(older.messages.thread("doc", "f")[0]?.spot, { ...SPOT, item: "title" })
	})
})
