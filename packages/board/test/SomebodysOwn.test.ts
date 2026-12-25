import { assert, describe, it } from "@effect/vitest"
import { Effect, Result } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { memoryId } from "../src/Docs.ts"
import { questionOf } from "../src/Questions.ts"
import type { QuestionAsked } from "../src/Questions.ts"
import { heldBy, readsOf } from "../src/Rehearse.ts"
import { isRefused } from "../src/Refused.ts"
import type { Refused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { OWN, putOwnRows } from "./ownRows.ts"
import { memory } from "./sqlite.ts"

// Everyone in a workspace reads all the work there is, but a few things are one person's own: a direct
// conversation, a chat with a bot, a bot's notes. Nothing may tell anyone else that one exists: not a
// list, a search, a count, a line of history or a refusal. So two workspaces are made, alike but that
// in one Ada also has things of her own, and every read is asked by Ben in both: as a member, as a
// viewer, once he has left, and by the agents that act for him. What is answered must be the same.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const CY = "cy@example.com"
const MAX = `agent_${"a".repeat(32)}`
const PAL = `agent_${"d".repeat(32)}`
const CLAUDE = `agent_${"c".repeat(32)}`
const BENS = `agent_${"b".repeat(32)}`
/** A bot of Ben's that lives in kira. */
const BEA = `agent_${"e".repeat(32)}`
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

/**
 * What a chart may count, each in a way that tells who did what. One of history is not here: it counts
 * every line, as leaving out the ones a member may not read made it too slow (#4405).
 */
const CHARTS: ReadonlyArray<QuestionAsked> = [
	{ view: "lake_sessions", group: "owner" },
	{ view: "lake_spend", group: "bot" },
	{ view: "lake_runs", group: "automation" },
]

/** What Ben is here as he asks. */
type Standing = "member" | "viewer" | "left"

const workspace = (withHerOwn: boolean, standing: Standing = "member") => {
	const sql = memory()
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", ada(1))
	for (const who of [BEN, CY]) {
		made.people.invite(who, ada(1))
		made.people.join(who, who.slice(0, 3), person(who, 2))
	}
	made.bots.connect(CLAUDE, "Claude", ada(3))
	made.bots.connect(BENS, "Codex", person(BEN, 3))
	for (const [bot, name, owner] of [
		[MAX, "Max", ADA],
		[PAL, "Pal", ADA],
		[BEA, "Bea", BEN],
	] as const) {
		made.hosted.make({ id: bot, name, emoji: "🦊", instructions: "" }, person(owner, 4), null)
		made.hosted.made(bot, { agent: `h_${name}`, vault: `v_${name}`, keyDigest: name }, 5)
	}
	// Ada shares Pal, and Ben talks with it: it acts for him then
	made.hosted.edit(PAL, { shared: true }, ada(5))
	made.hosted.startChat({ id: "chat_00000002", bot: PAL, text: "Hello" }, person(BEN, 5))
	made.hosted.keyMade(PAL, BEN, { vault: "v_ben", keyDigest: "ben" })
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
		made.hosted.startChat({ id: "chat_00000003", bot: PAL, text: `${OWN} plan` }, ada(26))
		made.hosted.edit(MAX, { instructions: `Say ${OWN}` }, ada(26))
		made.botNotes.remember("a.md", `${OWN} dentist`, by(CLAUDE, 26))
		made.botNotes.remember("b.md", `${OWN} doctor`, by(PAL, 26))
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
	}
	if (standing === "viewer") {
		made.people.setRole(BEN, "viewer", ada(40))
	}
	if (standing === "left") {
		made.people.remove(BEN, ada(40))
	}
	const held = heldBy(sql)
	if (withHerOwn) {
		// and a row of hers in every other table that has any, those a later change adds too. Ben asks
		// for none by its id. What cost money is left out: Usage tells everyone the sums, by bot
		const costs = ["code_turn_costs", "side_costs", "bot_pictures"]
		putOwnRows(sql, { person: ADA, bot: MAX }, ["hosted_bots", ...costs])
	}
	return { made, held, standing }
}

// how large the database is, and how many changes it has had, tell of no one thing
const UNTOLD = new Set(["bytes", "backup", "pulse", "seq", "change", "position"])
const textOf = (answer: unknown): string =>
	JSON.stringify(answer, (key, value: unknown) => (UNTOLD.has(key) ? 0 : value))

/** All that Ben is answered, by what he asked; a refusal in its words. */
const answersTo = ({ made, held, standing }: ReturnType<typeof workspace>) =>
	Effect.gen(function* () {
		const api = yield* RpcTest.makeClient(Api).pipe(
			Effect.provide(served(Effect.sync(() => handlers(made, PLAIN_HEADERS, { hosted: true })))),
		)
		const who = { headers: { [ACTOR_HEADER]: BEN } }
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
			const answer = yield* Effect.result<unknown, Refused, never>(call)
			answers.set(
				name,
				Result.isSuccess(answer) ? textOf(answer.success) : `refused: ${answer.failure.message}`,
			)
		}
		const door = makeDoor(made)
		// his own app, his own bot, and Ada's bot as it acts for him
		for (const [agent, bot] of Object.entries({ app: BENS, bot: BEA, shared: PAL })) {
			const asks = {
				whoami: (call: DoorCall) => door.whoami(call),
				approvals: (call: DoorCall) => door.approvals(call),
				activity: (call: DoorCall) => door.activity({}, call),
				"search plan": (call: DoorCall) => door.search({ text: "plan", archived: true }, call),
				[`search ${OWN}`]: (call: DoorCall) => door.search({ text: OWN, archived: true }, call),
				"get mentions": (call: DoorCall) => door.get({ mentions: true }, call),
				"get codes": (call: DoorCall) => door.get({ codes: true }, call),
				"get issue": (call: DoorCall) => door.get({ issue: "KIR-1" }, call),
				"get doc": (call: DoorCall) => door.get({ doc: "d" }, call),
				"get project": (call: DoorCall) => door.get({ project: "p" }, call),
				"get code": (call: DoorCall) => door.get({ code: "s" }, call),
				"get memory": (call: DoorCall) => door.get({ doc: memoryId(CLAUDE) }, call),
				"get direct": (call: DoorCall) => door.get({ channel: "dm" }, call),
				"get chat": (call: DoorCall) => door.get({ code: CHAT }, call),
				"get conversation": (call: DoorCall) => door.get({ conversation: CHAT }, call),
				"get asked": (call: DoorCall) => door.get({ chat: CHAT }, call),
				"get bot": (call: DoorCall) => door.get({ bot: "Max" }, call),
			}
			for (const [name, ask] of Object.entries(asks)) {
				const answer = answering(() =>
					textOf(
						ask({
							actor: made.bots.admit(BEN, bot, "mcp", 90),
							link: (path) => path,
							newId: (type) => type,
						}),
					),
				)
				answers.set(
					`${agent}: ${name}`,
					Result.isSuccess(answer) ? answer.success : `refused: ${textOf(answer.failure)}`,
				)
			}
		}
		// what he downloads; who has left is let nowhere near it (BackupRoute.ts)
		if (standing !== "left") {
			for (const [table, kept] of Object.entries(made.backup(BEN).tables)) {
				answers.set(`his backup: ${table}`, textOf(kept))
			}
		}
		return answers
	}).pipe(Effect.scoped)

describe("what is one person's own", () => {
	it.effect.each(["member", "viewer", "left"] as const)(
		"is told to nobody else, by any read, search, count, chart, backup or line of history: asked as %s",
		(standing) =>
			Effect.gen(function* () {
				const without = yield* answersTo(workspace(false, standing))
				const withHers = yield* answersTo(workspace(true, standing))
				const told = [...withHers].flatMap(([name, answer]) => {
					// what is asked with an id of something of Ada's is refused, or there is nothing in it
					const same = without.has(name)
						? answer === without.get(name)
						: answer.startsWith("refused") || answer === "[]"
					return same ? [] : [name]
				})
				assert.deepStrictEqual(told, [])
				assert.isAbove(withHers.size, 150)
				const answered = [...withHers].flatMap(([name, answer]) =>
					answer.startsWith("refused") ? [] : [name],
				)
				if (standing === "left") {
					// who they are signed in as, and that they are no member
					assert.deepStrictEqual(answered, ["Me "])
				} else {
					assert.isAbove(answered.length, 80)
				}
			}),
	)

	it("shows what a bot was told to whoever may open the bot, and to the bot", () => {
		const { made } = workspace(true)
		const told = (reader: string, bot: string) =>
			made
				.changesSince(0, 100, reader)
				.filter((line) => line.type === "hosted_bot" && line.record === bot)
				.map((line) => line.field)
		assert.deepStrictEqual(told(ADA, MAX), ["instructions"])
		assert.deepStrictEqual(told(MAX, MAX), ["instructions"])
		assert.deepStrictEqual(told(PAL, MAX), [])
		assert.deepStrictEqual(told(BEN, MAX), [])
		made.hosted.edit(MAX, { shared: true }, ada(60))
		assert.deepStrictEqual(told(BEN, MAX), ["instructions"])
		made.hosted.edit(MAX, { shared: false }, ada(61))
		assert.deepStrictEqual(told(BEN, MAX), [])
	})

	it("is not anyone else's to share with the world", () => {
		const { made } = workspace(true)
		const shared = answering(() =>
			made.publicLinks.make(
				{
					id: "link_1",
					digest: "e".repeat(64),
					item: { kind: "doc", id: memoryId(CLAUDE) },
					version: null,
					expiresAt: null,
					site: null,
					confirmed: null,
					keys: null,
				},
				person(BEN, 50),
			),
		)
		assert.isTrue(Result.isFailure(shared))
		assert.deepStrictEqual(made.publicLinks.list(51), [])
	})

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
