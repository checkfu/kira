import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Where a doc is linked from: the issues, docs and messages whose words link to its page. A
// message in a direct conversation is there only for the conversation's members.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const CY = "cy@example.com"

const world = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	for (const email of [BEN, CY]) {
		board.people.invite(email, person(ADA, 1))
		board.people.join(email, email.slice(0, 3), person(email, 2))
	}
	const doc = (id: string, title: string, text: string) =>
		board.docs.create({ id, title, text }, person(ADA, 3), `doc:${id}`)
	doc("plan", "Plan", "The plan.\n")
	doc("notes", "Notes", "See [@Plan](/doc/plan).\n")
	doc("longer", "Longer", "Only [@Plans](/doc/plans).\n")
	doc("self", "Self", "Here: [@Self](/doc/self) and [@Plan](/doc/plan)\n")
	board.issues.file(
		{ id: "i1", title: "Ship it", description: "Per [@Plan](https://app.example/doc/plan)." },
		person(ADA, 4),
		"i1",
	)
	board.issues.file(
		{ id: "i2", title: "Other", description: "Nothing here." },
		person(ADA, 4),
		"i2",
	)
	board.channels.create({ id: "general", title: "general" }, person(ADA, 5), "c0")
	board.messages.post(
		{ id: "said1", homeType: "channel", home: "general", body: "read /doc/plan first" },
		person(ADA, 6),
		"m1",
	)
	board.channels.start({ id: "dm1", with: [BEN] }, person(ADA, 7), "d0")
	board.messages.post(
		{ id: "said2", homeType: "channel", home: "dm1", body: "between us: /doc/plan" },
		person(ADA, 8),
		"m2",
	)
	return board
}

describe("where a doc is linked from", () => {
	it("lists the issues, docs and messages that link to it, and not a longer address", () => {
		const board = world()
		const found = board.mentionsOfDoc("plan", BEN)
		assert.deepStrictEqual(
			found.issues.map((issue) => issue.id),
			["i1"],
		)
		assert.deepStrictEqual(
			found.docs.map((doc) => doc.id),
			["notes", "self"],
		)
		assert.deepStrictEqual(
			found.messages.map((message) => message.id),
			["said2", "said1"],
		)
	})

	it("never shows a message of a direct conversation to someone not in it", () => {
		const board = world()
		assert.deepStrictEqual(
			board.mentionsOfDoc("plan", CY).messages.map((message) => message.id),
			["said1"],
		)
	})

	it("leaves out the doc itself, and what is archived", () => {
		const board = world()
		assert.deepStrictEqual(
			board.mentionsOfDoc("self", ADA).docs.map((doc) => doc.id),
			[],
		)
		board.docs.edit("notes", "archived", false, true, person(ADA, 9), "a1")
		board.issues.edit("i1", "archived", false, true, person(ADA, 9), "a2")
		const found = board.mentionsOfDoc("plan", ADA)
		assert.deepStrictEqual(
			found.docs.map((doc) => doc.id),
			["self"],
		)
		assert.deepStrictEqual(found.issues, [])
	})

	it("is nothing for a doc nobody links to", () => {
		assert.deepStrictEqual(world().mentionsOfDoc("longer", ADA), {
			issues: [],
			docs: [],
			messages: [],
		})
	})
})
