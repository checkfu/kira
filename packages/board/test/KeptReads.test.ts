import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { heldBy, readsOf } from "../src/Rehearse.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// An open page does not read again what it is told a change left as it was. So for each kind of
// change here: every read the Api serves is made before it and after it, and whatever was called
// left as it was must answer the same. One that does not is a page that shows something old.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const MAX = `agent_${"a".repeat(32)}`
const TASK = `task_${"1".repeat(32)}`
const MACHINE = `machine_${"1".repeat(32)}`
const CHAT = "chat_00000001"
const ada = (at: number) => person(ADA, at)
const ben = (at: number) => person(BEN, at)

const workspace = () => {
	const sql = memory()
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BEN, ada(1))
	made.people.join(BEN, "Ben", ben(2))
	made.projects.create({ id: "p", title: "Launch" }, ada(2), "p")
	made.issues.file({ id: "a", title: "Write the plan", project: "p" }, ada(3), "a")
	made.issues.file({ id: "b", title: "Ship it" }, ada(4), "b")
	made.labels.create({ id: "l", name: "Bug", color: "red" }, ada(5), "l")
	made.milestones.create({ id: "ms", project: "p", name: "Beta" }, ada(5), "ms")
	made.channels.create({ id: "c", title: "general" }, ada(6), "c")
	made.messages.post({ id: "m", homeType: "issue", home: "a", body: "On it" }, ada(6), "m")
	made.messages.post({ id: "mc", homeType: "channel", home: "c", body: "Hi" }, ben(6), "mc")
	made.docs.create({ id: "d", title: "Notes", text: "Hello" }, ada(7), "d")
	made.docs.create({ id: "f", kind: "design", title: "Home" }, ada(8), "f")
	made.docs.create({ id: "w", kind: "whiteboard", title: "Flow" }, ada(9), "w")
	made.bots.connect(CLAUDE, "Claude", ada(11))
	made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(13), null)
	made.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 14)
	made.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, ada(15))
	made.tasks.add(
		{ id: TASK, bot: MAX, prompt: "What's due?", cron: "0 9 * * *", timezone: "UTC" },
		ada(15),
	)
	made.machines.connect({ id: MACHINE, name: "Studio" }, ada(16))
	made.machines.saidAcp(MACHINE, true)
	made.code.start(
		{ id: "s", title: "Fix", prompt: "Fix it", harness: "acp", machine: MACHINE },
		ada(16),
		"s",
	)
	made.automations.create({ id: "auto", title: "Triage" }, ada(17), "auto")
	made.tables.create({ id: "t", title: "Vendors" }, ada(18), "t")
	made.tables.addField("t", { id: "said", name: "Said", kind: "text" }, ada(18), "t1")
	made.tables.addRow({ id: "r", table: "t", cells: {} }, ada(21), "r")
	return { sql, made }
}

/** Each kind of change, in order: every one is made on what those before it left. */
const CHANGES: ReadonlyArray<readonly [what: string, change: (made: Board) => void]> = [
	["an issue filed", (b) => b.issues.file({ id: "n", title: "New" }, ada(30), "n")],
	["an issue renamed", (b) => b.issues.edit("a", "title", "Write the plan", "Plan", ben(31), "a1")],
	[
		"an issue's status",
		(b) => b.issues.edit("a", "status", "backlog", "in_progress", ada(32), "a2"),
	],
	["an issue given", (b) => b.issues.edit("a", "assignee", null, ADA, ben(33), "a3")],
	["an issue's labels", (b) => b.issues.edit("a", "labels", "[]", '["l"]', ada(34), "a4")],
	["an issue's milestone", (b) => b.issues.edit("a", "milestone", null, "ms", ada(35), "a5")],
	["an issue put away", (b) => b.issues.edit("b", "archived", false, true, ada(36), "b1")],
	["an undo", (b) => b.undo(b.records.lastLine(), ada(37), "undo")],
	["a label renamed", (b) => b.labels.edit("l", "name", "Bug", "Fault", ada(38), "l1")],
	["a project renamed", (b) => b.projects.edit("p", "title", "Launch", "Ship", ada(39), "p1")],
	[
		"a comment",
		(b) =>
			b.messages.post(
				{ id: "m2", homeType: "issue", home: "a", body: "Done?", parent: "m" },
				ben(40),
				"m2",
			),
	],
	[
		"a channel's message",
		(b) =>
			b.messages.post(
				{ id: "mc2", homeType: "channel", home: "c", body: `<@${ADA}> look` },
				ben(41),
				"mc2",
			),
	],
	[
		"a message's words",
		(b) => b.messages.edit("mc2", "body", `<@${ADA}> look`, "Look", ben(42), "e"),
	],
	["a message taken back", (b) => b.messages.edit("m2", "archived", false, true, ben(43), "m3")],
	["an emoji", (b) => b.emoji.set("mc", "👍", true, ada(44))],
	["a pin", (b) => b.pins.set("mc", true, ada(45), "pin")],
	["a channel renamed", (b) => b.channels.edit("c", "title", "general", "all", ada(46), "c1")],
	["a channel muted", (b) => b.channels.mute("c", true, ada(47))],
	["a star", (b) => b.stars.star("issue", "a", ada(48))],
	["a follow", (b) => b.notices.follow("project", "p", false, ada(49))],
	[
		"a doc's words",
		(b) => b.docs.save("d", b.docs.get("d")?.body ?? "", "Hello there", ben(50), "d1"),
	],
	["a doc renamed", (b) => b.docs.edit("d", "title", "Notes", "Log", ada(51), "d2")],
	[
		"a design's token",
		(b) =>
			b.designs.edit(
				"f",
				0,
				[{ _tag: "SetToken", id: "set", token: "color-brand", value: "#eee" }],
				ada(52),
			),
	],
	[
		"a whiteboard's shape",
		(b) =>
			b.whiteboards.change(
				"w",
				[{ _tag: "Create", shapes: [{ id: "x", kind: "rect", x: 0, y: 0, w: 10, h: 10 }] }],
				ada(53),
				"w1",
			),
	],
	["a table's row", (b) => b.tables.addRow({ id: "r2", table: "t", cells: {} }, ada(54), "r2")],
	["a row's cell", (b) => b.tables.setCells("r", { said: null }, { said: "Yes" }, ben(55), "r3")],
	["a bot's words", (b) => b.hosted.edit(MAX, { name: "Maxine" }, ada(56))],
	["a chat at work", (b) => b.hosted.attach(CHAT, "sesn_1", 57)],
	["a chat at rest", (b) => b.hosted.stood(CHAT, "idle", 58)],
	["a chat's cost", (b) => b.costs.keep(CHAT, [{ turn: 1, micros: 5, unpriced: 0, at: 59 }])],
	["a bot connected", (b) => b.bots.connect(`agent_${"d".repeat(32)}`, "Dee", ada(60))],
	["a bot let go", (b) => b.bots.disconnect(CLAUDE, ada(61))],
	["a coding session placed", (b) => b.code.placed("s", "t1", ada(61), "placed")],
	["a coding session at work", (b) => b.code.told("s", "working", ada(62), 62)],
	["a coding session renamed", (b) => b.code.edit("s", "title", "Fix", "Mend", ada(63), "s1")],
	[
		"an automation renamed",
		(b) => b.automations.edit("auto", "title", "Triage", "Sort", ada(64), "o"),
	],
	["a person's name", (b) => b.people.rename(BEN, "Benno", ben(66))],
	[
		"a notice read",
		(b) => {
			for (const { id } of b.notices.inbox(ADA).entries) {
				b.notices.mark(id, "read", ada(66))
			}
		},
	],
	["a person let go", (b) => b.people.remove(BEN, ada(67))],
]

describe("what a change is said to leave as it was", () => {
	it.effect("answers as it did, for each kind of change and every read", () =>
		Effect.gen(function* () {
			const { sql, made } = workspace()
			const api = yield* RpcTest.makeClient(Api).pipe(
				Effect.provide(served(Effect.sync(() => handlers(made, PLAIN_HEADERS, { hosted: true })))),
			)
			let answers = new Map<string, string>()
			// each read is known by what it was made of, and by its place where that takes several
			let of = ""
			const { reading } = made
			made.reading = (name) => (answer) =>
				reading(name)(answer).pipe(
					Effect.onExit((exit) =>
						Effect.sync(() => {
							answers.set(`${name} ${of} ${answers.size}`, JSON.stringify(exit))
						}),
					),
				)
			/** Every read there is, and what each answers now. */
			const readAll = Effect.gen(function* () {
				const all = new Map<string, string>()
				const reads = readsOf(api, heldBy(sql), { headers: { [ACTOR_HEADER]: ADA } }, ADA)
				for (const read of Object.values(reads).flat()) {
					answers = new Map()
					;({ of } = read)
					yield* Effect.exit(read.call)
					for (const [name, answer] of answers) {
						all.set(name, answer)
					}
				}
				return all
			})
			let before = yield* readAll
			const old: Array<string> = []
			made.moved()
			for (const [what, change] of CHANGES) {
				change(made)
				const told = made.moved()
				const after = yield* readAll
				const other = [...after].flatMap(([read, answer]) =>
					before.has(read) && before.get(read) !== answer ? [read] : [],
				)
				// a change no read shows would prove nothing
				assert.isNotEmpty(other, what)
				// a person's own mark (a star, a notice read) moves no pulse: the next one told holds it too
				if (told === null) {
					continue
				}
				assert.isNotEmpty(told.kept, what)
				old.push(
					...other.flatMap((read) =>
						told.kept.includes(read.slice(0, read.indexOf(" "))) ? [`${what}: ${read}`] : [],
					),
				)
				before = after
			}
			assert.deepStrictEqual(old, [])
		}),
	)
})
