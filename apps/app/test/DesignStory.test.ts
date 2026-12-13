import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import { FIRST_PAGE } from "@kira/board/Designs"
import { makeDoor } from "@kira/board/Door"
import type { DoorCall } from "@kira/board/Door"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { RpcTest } from "effect/rpc"
import { assert, describe, it } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"

// One story, end to end, on a real board: two people and a bot on one design. The people come
// by the Api, as a page does; the bot comes in at the door.

const ADA = "ada@example.com"
const BEA = "bea@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

describe("a design two people and a bot work on", () => {
	it("is drawn, read by the other, drawn on by the bot, restyled, brought back, talked on and archived", async () => {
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
			// Ada starts a design: it is in the list, with one page and nothing on it
			const made = yield* api.DocCreate(
				{ doc: { id: `doc_${"1".repeat(32)}`, kind: "design", title: "Launch page" }, key: "make" },
				asAda,
			)
			const id = made.id
			const empty = yield* api.DesignEdit({ id, since: 0, ops: [] }, asBea)
			assert.deepStrictEqual([empty.pages.length, empty.layers.length], [1, 0])

			// she adds a screen and a heading in it
			const drawn = yield* api.DesignEdit(
				{
					id,
					since: 0,
					ops: [
						{
							id: "o1",
							_tag: "AddLayer",
							layer: "screen",
							kind: "frame",
							home: { page: FIRST_PAGE },
							place: "i",
							name: "Screen",
							styles: { display: "flex", width: "390px" },
						},
						{
							id: "o2",
							_tag: "AddLayer",
							layer: "title",
							kind: "text",
							home: { parent: "screen" },
							place: "i",
							content: "Welcome",
							styles: { color: "#111111" },
						},
					],
				},
				asAda,
			)
			assert.deepStrictEqual(drawn.outcomes, ["applied", "applied"])

			// Bea opens it and has both; asked again from the count she holds, nothing is new
			const first = yield* api.DesignEdit({ id, since: 0, ops: [] }, asBea)
			assert.deepStrictEqual(first.layers.map((each) => each.id).toSorted(), ["screen", "title"])
			const again = yield* api.DesignEdit({ id, since: first.seq, ops: [] }, asBea)
			assert.deepStrictEqual([again.layers.length, again.seq], [0, first.seq])

			// the bot draws a button into the screen at the door, as HTML
			door.act(
				{
					command: "DesignDraw",
					input: {
						design: id,
						into: "screen",
						html: '<div style="padding: 8px 12px; background-color: #2563eb">Get started</div>',
					},
					key: "bot-draw",
				},
				asBot(20),
			)
			// Bea's page gets only what changed, and Ada is shown what the bot did, in words
			const withButton = yield* api.DesignEdit({ id, since: first.seq, ops: [] }, asBea)
			const button = withButton.layers.find((each) => each.content === "Get started")
			assert.isDefined(button)
			assert.strictEqual(button?.parent, "screen")
			const [botEdit] = yield* api.DesignAgentEdits({ id }, asAda)
			assert.deepStrictEqual([botEdit?.bot, botEdit?.for], [CLAUDE, ADA])
			assert.include(botEdit?.what ?? "", "added")
			yield* api.DesignAgentEditsSeen({ id, at: botEdit?.at ?? 0 }, asAda)
			assert.deepStrictEqual(yield* api.DesignAgentEdits({ id }, asAda), [])

			// Bea recolours the heading; Ada brings back the version before that
			const before = (yield* api.DesignVersions({ id }, asAda)).find((each) => each.shown)
			const recoloured = yield* api.DesignEdit(
				{
					id,
					since: withButton.seq,
					ops: [{ id: "o3", _tag: "SetStyle", layer: "title", prop: "color", value: "#ff0000" }],
				},
				asBea,
			)
			assert.strictEqual(
				recoloured.layers.find((each) => each.id === "title")?.styles["color"],
				"#ff0000",
			)
			yield* api.DesignRestore({ id, mark: before?.mark ?? -1, key: "restore" }, asAda)
			const back = yield* api.DesignEdit({ id, since: 0, ops: [] }, asBea)
			assert.strictEqual(
				back.layers.find((each) => each.id === "title")?.styles["color"],
				"#111111",
			)
			// and the bot's button is still there: it was in that version
			assert.isDefined(back.layers.find((each) => each.content === "Get started" && !each.deleted))

			// the bot reads the design at the door as HTML, the heading's words in it
			assert.include(JSON.stringify(door.get({ doc: id }, asBot(30)).doc), "Welcome")

			// Bea says something on it; Ada reads it in the design's thread
			board.messages.post(
				{ id: "m1", homeType: "doc", home: id, body: "The button reads well." },
				person(BEA, 40),
				"post:m1",
			)
			assert.include(
				JSON.stringify(yield* api.Thread({ homeType: "doc", home: id }, asAda)),
				"reads well",
			)

			// Ada archives it: the list has none that is not put away, and it is no longer drawn on
			yield* api.DocEdit({ id, field: "archived", was: false, to: true, key: "archive" }, asAda)
			const listed = yield* api.DocList({ filter: { kind: "design" } }, asBea)
			assert.deepStrictEqual(
				listed.filter((each) => !each.archived).map((each) => each.title),
				[],
			)
		}).pipe(Effect.scoped, Effect.runPromise)
	})
})
