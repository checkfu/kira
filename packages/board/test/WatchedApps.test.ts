import type { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import type { OutwardPolicy } from "../src/Outward.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { answerText, PAGE_FAILS_MOST } from "../src/WatchedPages.ts"
import { memory } from "./sqlite.ts"
import { toldTo } from "./Told.ts"

// A connected app a bot watches: one tool that only reads, asked with no model, and an answer that
// is not what it was is what starts the bot.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const WATCH = `watch_${"1".repeat(32)}`
const T0 = Date.UTC(2026, 11, 14, 8, 0)
const HOUR = 3_600_000
const SHEETS = "https://sheets.example.com/mcp"

const setUp = () => {
	const sql = memory()
	const b = makeBoard(sql)
	b.people.join(ADA, "Ada", person(ADA, 1))
	b.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	b.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	const connect = (id: string, owner: string) => {
		b.connections.start({ id, owner, server: SHEETS }, person(ADA, 4), `${id}:start`)
		b.connections.checked(
			id,
			{
				attempt: 1,
				ok: true,
				tools: [
					{
						name: "list_rows",
						description: "Lists rows.",
						readOnly: true,
						inputSchema: { type: "object", properties: { sheet: { type: "string" } } },
					},
					{ name: "add_row", description: "Adds a row.", readOnly: false },
				],
			},
			5,
		)
		b.connections.confirm(
			id,
			b.connections.get(id)?.foundDigest ?? "",
			["list_rows", "add_row"],
			person(ADA, 6),
			`${id}:confirm`,
		)
	}
	connect("sheets", MAX)
	const add = (
		over: {
			readonly tool?: string
			readonly connection?: string
			readonly pick?: string
			readonly input?: Readonly<Record<string, Schema.Json>>
		} = {},
		by = person(ADA, T0),
	) =>
		b.watches.add(
			{
				id: WATCH,
				bot: MAX,
				prompt: "Tell me who signed up.",
				kind: "app",
				app: {
					connection: "sheets",
					tool: "list_rows",
					input: { sheet: "Sign-ups" },
					every: 60,
					...over,
				},
			},
			by,
		)
	let set = 0
	const policy = (to: OutwardPolicy) => {
		const was = b.connections.get("sheets")?.tools.find(({ name }) => name === "list_rows")?.policy
		b.connections.setPolicy(
			"sheets",
			"list_rows",
			was ?? "ask",
			to,
			person(ADA, T0),
			`policy:${(set += 1)}`,
		)
	}
	const answered = (rows: ReadonlyArray<string>, at: number) =>
		b.watches.pageRead(
			WATCH,
			answerText([{ type: "text", text: JSON.stringify({ rows }) }]),
			false,
			at,
		)
	return { b, sql, add, connect, policy, answered, watch: () => b.watches.of(MAX, ADA)[0] }
}

const refusedWith = (work: () => void): string => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? `${error.tag}: ${error.message}` : String(error)
	}
	return "not refused"
}

describe("a connected app a bot watches", () => {
	it("starts nothing while it answers the same, and one run, marked as from outside, when it answers something new", () => {
		const { b, add, watch, answered } = setUp()
		assert.strictEqual(add().phrase, "the answer of list_rows on sheets.example.com changes")
		assert.deepStrictEqual(b.watches.pagesDue(5), [], "it is no page to read")
		const [due] = b.watches.appsDue(5)
		assert.deepInclude(due, {
			watch: WATCH,
			bot: MAX,
			connection: "sheets",
			tool: "list_rows",
			input: { sheet: "Sign-ups" },
			due: T0,
			copy: null,
			run: null,
			refused: undefined,
		})
		answered(["Bob"], T0)
		answered(["Bob"], T0 + HOUR)
		assert.isNull(b.watches.due(T0 + HOUR))
		answered(["Bob", "Cleo"], T0 + 2 * HOUR)
		b.watches.wake(T0 + 2 * HOUR)
		assert.strictEqual(watch()?.runs, 1)
		const [chat] = b.hosted.unstarted(5)
		assert.include(chat?.first, "What list_rows answers changed.")
		assert.include(chat?.first, '"Cleo"')
		assert.include(chat?.first, "from outside the team")
	})

	it("keeps what it asked for until the answer comes, and lets go of it when it is paused", () => {
		const { b, add, watch, answered } = setUp()
		add()
		b.watches.appCopied(WATCH, "auto_1", "digest")
		b.watches.appAsked(WATCH, "run_1", T0, T0 + 5000)
		assert.deepInclude(b.watches.appsDue(5)[0], {
			copy: "auto_1",
			sent: "digest",
			run: "run_1",
			runAt: T0,
			due: T0 + 5000,
		})
		answered(["Bob"], T0 + 5000)
		assert.deepInclude(b.watches.appsDue(5)[0], { run: null, due: T0 + 5000 + HOUR })
		b.watches.appAsked(WATCH, "run_2", T0 + HOUR, T0 + HOUR + 5000)
		b.watches.pause(WATCH, true, person(ADA, T0 + HOUR + 1))
		assert.deepStrictEqual(b.watches.appsDue(5), [])
		b.watches.pause(WATCH, false, person(ADA, T0 + 2 * HOUR))
		assert.deepInclude(b.watches.appsDue(5)[0], { run: null, copy: "auto_1", due: T0 + 2 * HOUR })
		// the service was away: nothing is held against the app, and it is asked at its next time
		b.watches.appAsked(WATCH, "run_3", T0 + 2 * HOUR, T0 + 2 * HOUR + 5000)
		b.watches.appPutOff(WATCH, T0 + 2 * HOUR)
		assert.deepInclude(b.watches.appsDue(5)[0], { run: null, due: T0 + 3 * HOUR })
		assert.isNull(watch()?.page?.fault)
	})

	it("still waits for the same app run when resume is repeated", () => {
		const { b, add, answered } = setUp()
		add()
		b.watches.pause(WATCH, true, person(ADA, T0 + 1))
		b.watches.pause(WATCH, false, person(ADA, T0 + 2))
		answered(["Bob"], T0 + 3)
		const next = T0 + 3 + HOUR
		b.watches.appAsked(WATCH, "run_1", next, next + 5000)
		b.watches.pause(WATCH, false, person(ADA, next + 1))
		assert.deepInclude(b.watches.appsDue(1)[0], { run: "run_1", runAt: next, due: next + 5000 })
		answered(["Bob", "Cleo"], next + 5000)
		assert.lengthOf(b.watches.wake(next + 5000), 1)
		assert.include(b.hosted.unstarted(1)[0]?.first, '"Cleo"')
	})

	it("asks only a tool that reads, that a person confirmed and left on, and only a person sets it", () => {
		const { b, add, policy } = setUp()
		assert.match(
			refusedWith(() => add({ tool: "add_row" })),
			/only a tool that reads/u,
		)
		assert.match(
			refusedWith(() => add({ tool: "drop_sheet" })),
			/not a tool a person confirmed/u,
		)
		assert.match(
			refusedWith(() => add({ connection: "other" })),
			/connected to/u,
		)
		assert.match(
			refusedWith(() => add({ input: { sheet: "{{trigger.body}}" } })),
			/can't hold/u,
		)
		assert.match(
			refusedWith(() => add({ input: { sheet: "x".repeat(5000) } })),
			/4000/u,
		)
		assert.match(
			refusedWith(() => add({}, actorOf(ADA, MAX, "mcp", T0))),
			/^PeopleOnly/u,
		)
		policy("each")
		assert.match(
			refusedWith(() => add()),
			/asks for a yes each time/u,
		)
		policy("off")
		assert.match(
			refusedWith(() => add()),
			/turned off/u,
		)
		policy("ask")
		add()
		// what was true when it was set is looked at again each time
		policy("off")
		assert.match(b.watches.appsDue(5)[0]?.refused ?? "", /turned off/u)
		policy("ask")
		b.connections.disconnect("sheets", person(ADA, T0 + 1), "gone")
		assert.match(b.watches.appsDue(5)[0]?.refused ?? "", /disconnected/u)
	})

	it("may ask the workspace's app only for a bot that takes it", () => {
		const { b, add, connect } = setUp()
		connect("shared", "workspace")
		assert.match(
			refusedWith(() => add({ connection: "shared" })),
			/connected to/u,
		)
		b.connections.attach("shared", MAX, true, person(ADA, 9), "take")
		add({ connection: "shared" })
		assert.isUndefined(b.watches.appsDue(5)[0]?.refused)
		b.connections.attach("shared", MAX, false, person(ADA, 10), "leave")
		assert.match(b.watches.appsDue(5)[0]?.refused ?? "", /connected to/u)
	})

	it("is paused after a few failures in a row, and its person is told which", () => {
		const { b, sql, add, watch } = setUp()
		add()
		for (let n = 0; n < PAGE_FAILS_MOST; n += 1) {
			b.watches.pageUnread(WATCH, "the app answered: no such sheet", T0 + n * HOUR)
		}
		assert.isTrue(watch()?.paused)
		const [told = ""] = toldTo(sql, ADA, "bot").filter((said) => said.includes("I stopped"))
		assert.include(told, "list_rows on sheets.example.com")
		assert.include(told, "no such sheet")
	})

	it("leaves its copy to be archived, whether it is removed or its bot is deleted", () => {
		for (const end of ["watch", "bot"] as const) {
			const { b, sql, add } = setUp()
			add()
			b.watches.appCopied(WATCH, "auto_1", "digest")
			assert.deepStrictEqual(b.watches.copiesGone(5), [])
			if (end === "watch") {
				b.watches.remove(WATCH, person(ADA, T0 + 1))
			} else {
				b.bots.disconnect(MAX, person(ADA, T0 + 1))
				b.deleteBot(MAX, person(ADA, T0 + 2))
			}
			assert.deepStrictEqual(sql.all("SELECT watch FROM bot_watch_pages"), [], end)
			assert.deepStrictEqual(b.watches.copiesGone(5), ["auto_1"], end)
			b.watches.copyDropped("auto_1")
			// one made while the watch went is let go of too
			b.watches.appCopied(WATCH, "auto_2", "digest")
			assert.deepStrictEqual(b.watches.copiesGone(5), ["auto_2"], end)
			b.watches.copyDropped("auto_2")
			assert.deepStrictEqual(b.watches.copiesGone(5), [])
		}
	})

	it("stays behind when its bot is copied or put in a file, and that is said", () => {
		const { b, add } = setUp()
		add()
		const copy = `agent_${"c".repeat(32)}`
		const { left } = b.copyBot(MAX, copy, "UTC", person(ADA, T0 + 1), null)
		assert.isTrue(left.some((line) => line.startsWith("A watch on a connected app")))
		assert.deepStrictEqual(b.watches.of(copy, ADA), [])
		const made = b.botFiles.of({ _tag: "Bot", id: MAX }, person(ADA, T0 + 2))
		assert.deepStrictEqual(made.file.bots[0]?.watches, [])
		assert.deepStrictEqual(made.left, [
			"1 of Max's watches: they ask a connected app, which is only named here",
		])
	})

	it("is offered with what its tool takes, as the app said when it was checked", () => {
		const { b } = setUp()
		assert.deepStrictEqual(
			b.connections.get("sheets")?.tools.map(({ name, inputSchema }) => [name, inputSchema]),
			[
				["add_row", undefined],
				["list_rows", { type: "object", properties: { sheet: { type: "string" } } }],
			],
		)
	})
})

describe("what a tool answered, as lines", () => {
	it("is its text, and JSON with a value to a line", () => {
		assert.strictEqual(answerText([{ type: "text", text: "two\nrows" }]), "two\nrows")
		assert.strictEqual(answerText('{"a":1,"b":[2]}'), '{\n "a": 1,\n "b": [\n  2\n ]\n}')
		assert.strictEqual(answerText("42 rows"), "42 rows")
		assert.strictEqual(answerText({ rows: 1 }), '{\n "rows": 1\n}')
	})
})
