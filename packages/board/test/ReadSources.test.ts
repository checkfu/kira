import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { makeBoard } from "../src/Board.ts"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { makeReadSources } from "../src/ReadSources.ts"
import { tryOut } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// An open page reads again only what a change moved. Which reads those are is learned from what each
// one asks, so these are the promises that keep a page from showing something old.

const ADA = "ada@example.com"
const AS_ADA = { headers: { [ACTOR_HEADER]: ADA } }

const setUp = Effect.gen(function* () {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.issues.file({ id: "t", title: "Fix the lamp" }, person(ADA, 2), "file")
	board.channels.create({ id: "c", title: "general" }, person(ADA, 3), "c")
	const api = yield* RpcTest.makeClient(Api).pipe(
		Effect.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS)))),
	)
	const issues = api.IssueList({ filter: {}, take: 50 }, AS_ADA)
	const channel = api.ChannelPage({ id: "c", from: { _tag: "Newest" }, way: "older" }, AS_ADA)
	/** Whether a change leaves each of the two reads as it was. */
	const leaves = (change: () => void) => {
		board.moved()
		change()
		const kept = board.moved()?.kept ?? []
		return { issues: kept.includes("IssueList"), channel: kept.includes("ChannelPage") }
	}
	return { sql, board, issues, channel, leaves }
})

describe("the reads a change leaves as they were", () => {
	it.effect("are none before a read is seen, and those of other tables after", () =>
		Effect.gen(function* () {
			const { board, issues, channel, leaves } = yield* setUp
			const renamed = (was: string, to: string) => () =>
				board.issues.edit("t", "title", was, to, person(ADA, 10), to)
			assert.deepStrictEqual(leaves(renamed("Fix the lamp", "Lamp")), {
				issues: false,
				channel: false,
			})
			yield* issues
			yield* channel
			assert.deepStrictEqual(leaves(renamed("Lamp", "Lamps")), { issues: false, channel: true })
			const said = leaves(() =>
				board.messages.post(
					{ id: "m", homeType: "channel", home: "c", body: "Hi" },
					person(ADA, 20),
					"m",
				),
			)
			assert.deepStrictEqual(said, { issues: true, channel: false })
		}),
	)

	it.effect("are none when nothing says what moved", () =>
		Effect.gen(function* () {
			const { board, issues, leaves } = yield* setUp
			yield* issues
			assert.isFalse(leaves(() => board.beat()).issues)
			// something told, then something no table says
			const both = leaves(() => {
				board.messages.post(
					{ id: "m", homeType: "channel", home: "c", body: "Hi" },
					person(ADA, 20),
					"m",
				)
				board.beat()
				board.beat()
			})
			assert.isFalse(both.issues)
		}),
	)

	it.effect("are still known to a board opened again on the same database", () =>
		Effect.gen(function* () {
			const { sql, issues } = yield* setUp
			yield* issues
			const again = makeBoard(sql)
			again.moved()
			again.messages.post(
				{ id: "m", homeType: "channel", home: "c", body: "Hi" },
				person(ADA, 30),
				"m",
			)
			const kept = again.moved()?.kept ?? []
			assert.include(kept, "IssueList")
			assert.notInclude(kept, "ChannelPage", "never read, so not known")
		}),
	)

	it.effect("are not those that a view or a trigger carries the change to", () =>
		Effect.gen(function* () {
			const { board } = yield* setUp
			const asks = <A>(read: string, ask: () => A) => board.reading(read)(Effect.sync(ask))
			yield* asks("AChart", () =>
				board.ask(
					{
						view: "lake_issues",
						filters: [],
						measure: { count: true },
						order: "value_desc",
						limit: 10,
						shape: "number",
					},
					50,
				),
			)
			yield* asks("AWord", () => board.issues.list({ text: "lamp" }, { take: 5 }))
			yield* asks("AChannel", () => board.channels.list(ADA))
			board.moved()
			board.issues.edit("t", "title", "Fix the lamp", "Lamp", person(ADA, 10), "a")
			assert.deepStrictEqual(board.moved()?.kept, ["AChannel"])
		}),
	)

	it.effect("keep what a preview asked, though all it wrote is taken back", () =>
		Effect.gen(function* () {
			const { sql } = yield* setUp
			const sources = makeReadSources(sql)
			const ask = (table: string) => sources.sql.all(`SELECT id FROM ${table}`)
			yield* sources.reading("APreview")(
				Effect.sync(() => {
					ask("channels")
					tryOut(sources.sql, () => ask("issues"))
				}),
			)
			// the workspace closed and opened again: what it knows is what it kept
			const again = makeReadSources(sql)
			again.sql.run("UPDATE issues SET title = 'Light'")
			assert.notInclude(again.kept(), "APreview")
			again.sql.run("UPDATE docs SET title = 'Plan'")
			again.sql.run("UPDATE people SET name = 'Ada L'")
			assert.include(again.kept(), "APreview")
		}),
	)

	it.effect("are said once for each move of the pulse, from the one said before", () =>
		Effect.gen(function* () {
			const { board } = yield* setUp
			yield* board.reading("AChannel")(Effect.sync(() => board.channels.list(ADA)))
			board.moved()
			const before = board.pulse()
			assert.isNull(board.moved())
			board.issues.edit("t", "title", "Fix the lamp", "Lamp", person(ADA, 10), "a")
			board.issues.edit("t", "title", "Lamp", "Light", person(ADA, 11), "b")
			assert.deepStrictEqual(board.moved(), {
				pulse: board.pulse(),
				since: before,
				kept: ["AChannel"],
			})
			assert.isNull(board.moved())
		}),
	)
})
