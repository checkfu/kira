import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import { makeDoor } from "@kira/board/Door"
import type { DoorCall } from "@kira/board/Door"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { WhiteboardChange } from "@kira/board/Whiteboards"
import type { Shape as Stored } from "@kira/board/Whiteboards"
import { Effect, Schema } from "effect"
import { RpcTest } from "effect/rpc"
import { assert, describe, it } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { changesBetween, forBoard } from "../src/whiteboard/Sync.ts"

// One story, end to end, on a real board: two people and a bot on one whiteboard. What a page
// sends is what the page's own code makes of two scenes; what it reads is what the Api answers;
// the bot comes in at the door.

const ADA = "ada@example.com"
const BEA = "bea@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const decode = Schema.decodeUnknownSync(Schema.Array(WhiteboardChange))

const box = (id: string, parent: string | null = null, more: Partial<Shape> = {}): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent,
	x: 0,
	y: 0,
	w: 120,
	h: 60,
	...more,
})

/** The shapes' ids, each with what it is inside. */
const held = (shapes: ReadonlyArray<Stored>) =>
	shapes.map((each) => {
		const parent = each["parent"]
		return typeof parent === "string" ? `${String(each["id"])} in ${parent}` : String(each["id"])
	})

describe("a whiteboard two people and a bot draw on", () => {
	it("is drawn on, read by the other, drawn on by the bot, grouped, taken apart, talked on and archived", async () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.people.invite(BEA, person(ADA, 2))
		board.people.join(BEA, "Bea", person(BEA, 3))
		board.bots.connect(CLAUDE, "Claude", person(ADA, 4))
		board.bots.set(CLAUDE, "trusted", true, person(ADA, 5))
		const door = makeDoor(board, true)
		const asBot = (at: number): DoorCall => ({
			actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at },
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_1`,
		})
		const asAda = { headers: { [ACTOR_HEADER]: ADA } }
		const asBea = { headers: { [ACTOR_HEADER]: BEA } }

		await Effect.gen(function* () {
			const api = yield* RpcTest.makeClient(Api).pipe(
				Effect.provide(
					Api.toLayer(
						Effect.sync(() => handlers(board, PLAIN_HEADERS, undefined, undefined, true)),
					),
				),
			)
			// Ada starts a whiteboard: it is in the list, with nothing on it
			const made = yield* api.DocCreate(
				{
					doc: { id: `doc_${"1".repeat(32)}`, kind: "whiteboard", title: "Launch sketch" },
					key: "make",
				},
				asAda,
			)
			const id = made.id
			const listed = yield* api.DocList({ filter: { kind: "whiteboard" } }, asBea)
			assert.deepStrictEqual(
				listed.map((each) => each.title),
				["Launch sketch"],
			)
			assert.deepStrictEqual((yield* api.WhiteboardGet({ id }, asBea)).shapes, [])

			// Ada's page sends what it drew, as the difference between its two scenes
			let scene: ReadonlyArray<Shape> = []
			const draws = (after: ReadonlyArray<Shape>, key: string) =>
				Effect.gen(function* () {
					const changes = decode(forBoard(changesBetween(scene, after)))
					scene = after
					return yield* api.WhiteboardChange({ id, changes, key }, asAda)
				})
			yield* draws([box("a"), box("b", null, { x: 200 })], "draw")

			// Bea reads it; asked again with the count she holds, she is told nothing changed
			const first = yield* api.WhiteboardGet({ id }, asBea)
			assert.deepStrictEqual(held(first.shapes), ["a", "b"])
			const again = yield* api.WhiteboardGet({ id, since: first.mark }, asBea)
			assert.deepStrictEqual([again.same, again.shapes.length], [true, 0])

			// the bot draws a note at the door; Bea's next read has it, on top
			door.act(
				{
					command: "WhiteboardDraw",
					input: {
						whiteboard: id,
						shapes: [{ id: "note", kind: "sticky", x: 400, y: 0, w: 160, h: 160, text: "Ask Bea" }],
					},
					key: "bot-draw",
				},
				asBot(20),
			)
			const withNote = yield* api.WhiteboardGet({ id, since: first.mark }, asBea)
			assert.notStrictEqual(withNote.same, true)
			assert.deepStrictEqual(held(withNote.shapes), ["a", "b", "note"])
			// the page holds what the board holds from here: the bot's note with Ada's boxes
			scene = [...scene, box("note", null, { kind: "sticky" })]

			// Ada groups her two boxes, then takes the group apart: what was inside stays
			const note = box("note", null, { kind: "sticky" })
			yield* draws(
				[
					box("g", null, { kind: "group", name: "Group" }),
					box("a", "g"),
					box("b", "g", { x: 200 }),
					note,
				],
				"group",
			)
			assert.deepStrictEqual(held((yield* api.WhiteboardGet({ id }, asBea)).shapes), [
				"g",
				"a in g",
				"b in g",
				"note",
			])
			yield* draws([box("a"), box("b", null, { x: 200 }), note], "ungroup")
			assert.deepStrictEqual(held((yield* api.WhiteboardGet({ id }, asBea)).shapes), [
				"a",
				"b",
				"note",
			])

			// the bot reads the board at the door: the three shapes, its own note's words among them
			const read = door.get({ doc: id }, asBot(30)).doc
			assert.include(JSON.stringify(read?.shapes), "Ask Bea")
			assert.strictEqual(read?.shapes?.length, 3)

			// Bea says something on it; Ada reads it in the whiteboard's thread
			board.messages.post(
				{ id: "m1", homeType: "doc", home: id, body: "The note is right. Ship it." },
				person(BEA, 40),
				"post:m1",
			)
			const thread = yield* api.Thread({ homeType: "doc", home: id }, asAda)
			assert.include(JSON.stringify(thread), "Ship it.")

			// Ada archives it: it is still read, and the list says it is put away
			yield* api.DocEdit({ id, field: "archived", was: false, to: true, key: "archive" }, asAda)
			const after = yield* api.DocList({ filter: { kind: "whiteboard" } }, asBea)
			assert.deepStrictEqual(
				after.filter((each) => !each.archived).map((each) => each.title),
				[],
			)
			assert.deepStrictEqual(held((yield* api.WhiteboardGet({ id }, asBea)).shapes), [
				"a",
				"b",
				"note",
			])
		}).pipe(Effect.scoped, Effect.runPromise)
	})
})
