import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { memoryId } from "../src/Docs.ts"
import { questionOf } from "../src/Questions.ts"
import type { QuestionAsked } from "../src/Questions.ts"
import { heldBy, readsOf } from "../src/Rehearse.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { OWN, putOwnRows } from "./ownRows.ts"
import { memory } from "./sqlite.ts"

// Everyone in a workspace reads all the work there is, but a few things are one person's own: a direct
// conversation, a chat with a bot, a bot's notes. Nothing may tell anyone else that one exists: not a
// list, a search, a count, a line of history or a refusal. So two workspaces are made, alike but that
// in one Ada also has things of her own, and every read is asked by Ben in both. What he is answered
// must be the same.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const CY = "cy@example.com"
const MAX = `agent_${"a".repeat(32)}`
const PAL = `agent_${"d".repeat(32)}`
const CLAUDE = `agent_${"c".repeat(32)}`
const BENS = `agent_${"b".repeat(32)}`
const MACHINE = `machine_${"1".repeat(32)}`
const CHAT = "chat_00000001"

const ada = (at: number) => person(ADA, at)
const by = (bot: string, at: number): Actor => ({
	by: bot,
	kind: "agent",
	for: ADA,
	door: "mcp",
	at,
})

const workspace = (withHerOwn: boolean) => {
	const sql = memory()
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", ada(1))
	for (const who of [BEN, CY]) {
		made.people.invite(who, ada(1))
		made.people.join(who, who.slice(0, 3), person(who, 2))
	}
	made.bots.connect(CLAUDE, "Claude", ada(3))
	made.bots.connect(BENS, "Codex", person(BEN, 3))
	for (const [bot, name] of [
		[MAX, "Max"],
		[PAL, "Pal"],
	] as const) {
		made.hosted.make({ id: bot, name, emoji: "🦊", instructions: "" }, ada(4), null)
		made.hosted.made(bot, { agent: `h_${name}`, vault: `v_${name}`, keyDigest: name }, 5)
	}
	made.docs.remember(CLAUDE, "Claude", 5)
	made.projects.create({ id: "p", title: "Launch" }, ada(6), "p")
	made.issues.file({ id: "i", title: "Plan", project: "p" }, ada(7), "i")
	made.docs.create({ id: "d", title: "Notes", text: "Hello" }, ada(8), "d")
	made.channels.create({ id: "c", title: "general" }, ada(9), "c")
	made.messages.post({ id: "m", homeType: "channel", home: "c", body: "Hi" }, ada(10), "m")
	made.machines.connect({ id: MACHINE, name: "Studio" }, ada(11))
	made.machines.saidAcp(MACHINE, true)
	made.code.start(
		{ id: "s", title: "Fix", machine: MACHINE, harness: "acp", issue: "i" },
		ada(12),
		"s",
	)
	if (withHerOwn) {
		made.channels.start({ id: "dm", with: [CY] }, ada(20), "dm")
		made.messages.post(
			{ id: "o1", homeType: "channel", home: "dm", body: `${OWN} plan: /doc/d and KIR-1` },
			ada(21),
			"o1",
		)
		made.pins.set("o1", true, ada(22), "o2")
		made.hosted.startChat({ id: CHAT, bot: MAX, text: `${OWN} plan` }, ada(23))
		made.editChat(CHAT, "title", `${OWN} plan`, `${OWN} week`, ada(24), "o3")
		made.botGroups.create({ id: "group_00000001", title: OWN, bots: [MAX, PAL] }, ada(25), "o4")
		made.botNotes.remember("a.md", `${OWN} dentist`, by(CLAUDE, 26))
		made.skills.propose({ id: "k", name: OWN, when: OWN, text: OWN }, undefined, by(MAX, 27), "o5")
		made.codeComments.add(
			{
				id: "o6",
				session: "s",
				path: "a.ts",
				side: "after",
				from: 1,
				to: 1,
				quoted: "",
				text: OWN,
			},
			ada(28),
			"o6",
		)
		// a memory doc from before notes: words in it, and talk on it from when it could be opened
		sql.run("UPDATE docs SET text = ? WHERE id = ?", `${OWN} tea /doc/d KIR-1`, memoryId(CLAUDE))
		made.messages.post({ id: "o7", homeType: "issue", home: "i", body: OWN }, ada(30), "o7")
		sql.run("UPDATE messages SET home_type = 'doc', home = ? WHERE id = 'o7'", memoryId(CLAUDE))
		// and a row of hers in every table that has any, made by this code or by the next. What a turn
		// cost is not among them: Usage shows everyone the sums, by bot and by person
		putOwnRows(sql, { person: ADA, bot: MAX }, ["code_turn_costs", "side_costs"])
	}
	return { sql, made }
}

/** What a chart may count, each in a way that tells who did what. */
const CHARTS: ReadonlyArray<QuestionAsked> = [
	{ view: "lake_changes", group: "type" },
	{ view: "lake_changes", group: "by", bucket: "day" },
	{ view: "lake_sessions", group: "owner" },
	{ view: "lake_spend", group: "bot" },
	{ view: "lake_runs", group: "automation" },
]

// how large the database is, and how many changes it has had, tell of no one thing
const UNTOLD = new Set(["bytes", "backup", "pulse", "seq", "change", "position"])
const textOf = (answer: unknown): string =>
	JSON.stringify(answer, (key, value: unknown) => (UNTOLD.has(key) ? 0 : value))

/** What a read outside the Api answers; "refused" where it does not. */
const answeredOr = (read: () => unknown): string => {
	try {
		return textOf(read())
	} catch (error) {
		if (isRefused(error)) {
			return "refused"
		}
		throw error
	}
}

/** All that Ben is answered, by what he asked; a refusal is its name. */
const answersTo = ({ sql, made }: ReturnType<typeof workspace>) =>
	Effect.gen(function* () {
		const api = yield* RpcTest.makeClient(Api).pipe(
			Effect.provide(served(Effect.sync(() => handlers(made, PLAIN_HEADERS, { hosted: true })))),
		)
		const who = { headers: { [ACTOR_HEADER]: BEN } }
		const held = heldBy(sql)
		// asked of all that is Ada's, by its id: Ben may have one from anywhere
		const { BotTimeline: _, Pulse: __, ...reads } = readsOf(api, held, who, ADA)
		const asked = [
			...Object.entries(reads).flatMap(([read, each]) =>
				each.map(({ of, call }) => ({ name: `${read} ${of}`, call })),
			),
			...["Search", "plan", OWN].map((text) => ({
				name: `Search "${text}"`,
				call: api.Search({ text, take: 50 }, who),
			})),
			{ name: "the old memory", call: api.DocBodyGet({ id: memoryId(CLAUDE), since: 0 }, who) },
			{ name: "talk on it", call: api.Thread({ homeType: "doc", home: memoryId(CLAUDE) }, who) },
			...CHARTS.map((asked) => ({
				name: `a chart of ${asked.view} by ${asked.group}`,
				call: api.QuestionAsk({ question: questionOf(asked), offset: 0 }, who),
			})),
			{
				name: "what Ada changed",
				call: api.GroupChanges({ group: { by: ADA, from: 0, until: 100 } }, who),
			},
		]
		const answers = new Map<string, string>()
		for (const { name, call } of asked) {
			const exit = yield* Effect.exit(call)
			answers.set(name, Exit.isSuccess(exit) ? textOf(exit.value) : "refused")
		}
		const door = makeDoor(made)
		const call: DoorCall = {
			actor: { by: BENS, kind: "agent", for: BEN, door: "mcp", at: 90 },
			link: (path) => path,
			newId: (type) => type,
		}
		for (const text of ["plan", OWN]) {
			answers.set(`door search "${text}"`, textOf(door.search({ text, archived: true }, call)))
		}
		answers.set("door activity", textOf(door.activity({}, call)))
		// a record by its id or its name, in each of the door's words for one
		const wanted: ReadonlyArray<Parameters<typeof door.get>[0]> = [
			...[CHAT, OWN].flatMap((id) => [
				{ chat: id },
				{ conversation: id },
				{ code: id },
				{ channel: id },
				{ doc: id },
				{ dashboard: id },
			]),
			{ channel: "dm" },
			{ doc: memoryId(CLAUDE) },
			{ bot: "Max" },
			{ codes: true },
			{ mentions: true },
			...CHARTS.map((question) => ({ question })),
		]
		for (const asked of wanted) {
			answers.set(
				`door get ${JSON.stringify(asked)}`,
				answeredOr(() => door.get(asked, call)),
			)
		}
		const ben = person(BEN, 90)
		answers.set(
			"a public link to the old memory",
			answeredOr(() => {
				made.publicLinks.make(
					{
						id: "link_1",
						digest: "e".repeat(64),
						item: { kind: "doc", id: memoryId(CLAUDE) },
						version: null,
						expiresAt: null,
						site: null,
						confirmed: null,
					},
					ben,
				)
				return "made"
			}),
		)
		for (const [table, held] of Object.entries(made.backup(BEN).tables)) {
			answers.set(`his backup's ${table}`, textOf(held))
		}
		return answers
	}).pipe(Effect.scoped)

describe("what is one person's own", () => {
	it.effect("is told to nobody else, by any read, search, count, chart, link or backup", () =>
		Effect.gen(function* () {
			const without = yield* answersTo(workspace(false))
			const withHers = yield* answersTo(workspace(true))
			const told = [...withHers].flatMap(([name, answer]) => {
				// what is asked with an id of something of Ada's is refused, or there is nothing in it
				const same = without.has(name)
					? answer === without.get(name)
					: answer === "refused" || answer === "[]"
				return same ? [] : [name]
			})
			assert.deepStrictEqual(told, [])
			assert.isAbove(withHers.size, 100)
		}),
	)

	it("is not anyone else's to undo", () => {
		const { made } = workspace(true)
		const [line] = made
			.changesSince(0, 100, ADA)
			.filter((change) => change.type === "code_session" && change.record === CHAT)
		assert.isDefined(line)
		try {
			made.undo(line?.seq ?? 0, person(BEN, 50), "u")
			assert.fail("it was undone")
		} catch (error) {
			assert.isTrue(isRefused(error) && error.tag === "NotFound")
		}
		made.undo(line?.seq ?? 0, ada(51), "u2")
		assert.strictEqual(made.hosted.chat(CHAT)?.title, `${OWN} plan`)
	})
})
