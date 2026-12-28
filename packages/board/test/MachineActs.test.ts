import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { makeDoor } from "../src/Door.ts"
import type { Command, DoorCall } from "../src/DoorSchemas.ts"
import type { FolderWrites } from "../src/MachineFolders.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What a bot does in the folders its person gave it on their own computer (MachineActs.ts): for whom,
// when, what waits for a yes, and what ends it at once.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const MINI = `machine_${"1".repeat(32)}`
const BOBS = `machine_${"2".repeat(32)}`
const CHAT = "chat_00000001"
const OTHER = "chat_00000002"
const T0 = Date.UTC(2026, 11, 14, 8, 0)
const ada = (at = T0) => person(ADA, at)

const refusedAs = (work: () => void): string => {
	try {
		work()
		return "none"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

/** Max, who may work in Ada's App folder, in a conversation she just wrote in. */
const setUp = (writes: FolderWrites = "each") => {
	const sql = memory()
	const b = makeBoard(sql)
	b.people.join(ADA, "Ada", ada(1))
	b.people.invite(BOB, ada(1))
	b.people.join(BOB, "Bob", person(BOB, 1))
	b.projects.create({ id: "p_app", title: "App" }, ada(1), "p")
	b.machines.connect({ id: MINI, name: "Mini" }, ada(2))
	b.machines.connect({ id: BOBS, name: "Laptop" }, person(BOB, 2))
	b.hosted.make({ id: MAX, name: "Max", emoji: "M", instructions: "" }, ada(3), null)
	b.hosted.made(MAX, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 4)
	const give = (to: FolderWrites | null, machine = MINI) =>
		b.hosted.edit(MAX, { machineFolder: { machine, project: "p_app", writes: to } }, ada(5))
	give(writes)
	b.hosted.startChat({ id: CHAT, bot: MAX, text: "Fix the app" }, ada(T0 - 1000))
	b.hosted.attach(CHAT, "run_1", T0 - 900)
	const door = makeDoor(b, true)
	let made = 0
	const call = (at = T0, who = ADA): DoorCall => ({
		actor: actorOf(who, MAX, "mcp", at),
		link: (path) => path,
		newId: (type) => `${type}_${(made += 1)}`,
	})
	const act = (command: Command, input: unknown, key: string | undefined = command, at = T0) =>
		door.act({ command, input, key }, call(at))
	const read = (key = "r", at = T0) => act("MachineRead", { folder: "App", path: "a.md" }, key, at)
	const write = (key = "w") =>
		act("MachineWrite", { folder: "app", path: "a.md", text: "New" }, key)
	const run = (key = "x") => act("MachineRun", { folder: "App", command: "ls -a" }, key)
	const waiting = () => b.approvals.open(T0 + 1)
	const yes = () => door.answer(waiting()[0]?.id ?? "", true, ada(T0 + 1))
	return { sql, b, door, give, call, act, read, write, run, waiting, yes }
}

describe("a bot in a folder on its person's computer", () => {
	it("reads there without asking, and hears what the computer answered, once for one key", () => {
		const { b, read } = setUp()
		const id = read().machineAct ?? ""
		assert.deepStrictEqual(b.machineActs.begin(id, T0), {
			machine: MINI,
			asked: { id, project: "p_app", act: { _tag: "Read", path: "a.md", from: 1 } },
		})
		// whoever takes it is the only one who does
		assert.isUndefined(b.machineActs.begin(id, T0))
		b.machineActs.settled(id, { _tag: "Done", said: "Old" }, T0 + 1)
		assert.strictEqual(read().done, "Old")
		assert.deepStrictEqual(b.machineActs.wanted(), [])
		// what a file said is let go of a day later
		b.machineActs.tidy(T0 + 25 * 3_600_000)
		assert.notInclude(b.machineActs.said(id) ?? "", "Old")
	})

	it("refuses an act without a key, a folder it was not given, and one it may only read", () => {
		const { door, call, act, write, run } = setUp("no")
		assert.strictEqual(
			refusedAs(() => door.act({ command: "MachineRead", input: { folder: "App" } }, call())),
			"BadInput",
		)
		assert.strictEqual(
			refusedAs(() => act("MachineRead", { folder: "Taxes" })),
			"NotFound",
		)
		assert.strictEqual(refusedAs(write), "NotAllowedHere")
		assert.strictEqual(refusedAs(run), "NotAllowedHere")
	})

	it("asks before a write, showing all of it, and does it once on a yes", () => {
		const { b, write, waiting, yes } = setUp()
		assert.strictEqual(refusedAs(write), "NeedsApproval")
		assert.deepStrictEqual(b.machineActs.wanted(), [])
		assert.strictEqual(waiting()[0]?.shown, "Folder: App on Mini\nFile: a.md\n\nNew")
		assert.strictEqual(yes().state, "used")
		assert.lengthOf(b.machineActs.wanted(), 1)
		// the same call again asks nobody and writes nothing more
		assert.strictEqual(refusedAs(write), "none")
		assert.lengthOf(b.machineActs.wanted(), 1)
		assert.lengthOf(waiting(), 0)
	})

	it("sends what its person said yes to hours later: the time it may wait counts from the yes", () => {
		const { b, door, write, waiting } = setUp()
		refusedAs(write)
		const later = T0 + 10 * 3_600_000
		assert.strictEqual(door.answer(waiting()[0]?.id ?? "", true, ada(later)).state, "used")
		const [id] = b.machineActs.wanted()
		assert.strictEqual(b.machineActs.begin(id ?? "", later + 60_000)?.asked.act._tag, "Write")
	})

	it("shows a path as it is, and does nothing on a yes to a card that no longer says where", () => {
		const { b, act, waiting, yes } = setUp()
		refusedAs(() => act("MachineWrite", { folder: "App", path: "a  b.md ", text: "New" }))
		assert.include(waiting()[0]?.shown, "File: a⟨U+0020⟩⟨U+0020⟩b.md⟨U+0020⟩")
		b.machines.rename(MINI, "Studio", ada(T0))
		assert.strictEqual(yes().state, "failed")
		assert.deepStrictEqual(b.machineActs.wanted(), [])
	})

	it("writes without asking only where its person said so, and always asks before a command", () => {
		const { b, write, run, waiting } = setUp("always")
		assert.strictEqual(refusedAs(write), "none")
		assert.strictEqual(refusedAs(run), "NeedsApproval")
		assert.strictEqual(waiting()[0]?.shown, "Folder: App on Mini\n\nls -a")
		b.hosted.edit(MAX, { mode: "careful" }, ada())
		assert.strictEqual(
			refusedAs(() => write("w2")),
			"NeedsApproval",
		)
	})

	it("asks all the same before a file that something runs later", () => {
		const { act, waiting } = setUp("always")
		const writes = (path: string) =>
			refusedAs(() => act("MachineWrite", { folder: "App", path, text: "New" }, path))
		const asked = [
			"package.json",
			"web/Package.JSON",
			"web//package.json/",
			// some disks take this letter for an s
			"pac\u212Aage.j\u017Fon",
			"Makefile",
			".vscode/tasks.json",
			".husky/pre-commit",
			"hooks/pre-push",
			".zshrc",
			"web/vite.config.ts",
			"node_modules/left/index.js",
			"scripts/start.sh",
			"AGENTS.md",
			"bare/HEAD",
		]
		for (const path of asked) {
			assert.strictEqual(writes(path), "NeedsApproval", path)
		}
		assert.lengthOf(waiting(), asked.length)
		for (const path of ["src/app.ts", "docs/notes.md", "package.md", "src/header.css", "a.b.txt"]) {
			assert.strictEqual(writes(path), "none", path)
		}
	})

	it("asks before it reads too, in careful mode", () => {
		const { b, read } = setUp("always")
		b.hosted.edit(MAX, { mode: "careful" }, ada())
		assert.strictEqual(
			refusedAs(() => read()),
			"NeedsApproval",
		)
	})

	it("lets nobody but its person answer, whatever they are asked", () => {
		const { b, door, run, waiting } = setUp()
		refusedAs(run)
		assert.strictEqual(
			refusedAs(() => door.answer(waiting()[0]?.id ?? "", true, person(BOB, T0))),
			"NotYours",
		)
		assert.deepStrictEqual(b.machineActs.wanted(), [])
	})

	it("does nothing there on a day it read words from outside", () => {
		const { b, read, run } = setUp("always")
		b.bots.mark(MAX, T0, "a page")
		assert.strictEqual(
			refusedAs(() => read()),
			"NotAllowedHere",
		)
		assert.strictEqual(refusedAs(run), "NotAllowedHere")
	})

	it("requires a direct conversation and no active group work", () => {
		const { b, read } = setUp()
		const sam = `agent_${"b".repeat(32)}`
		b.hosted.make({ id: sam, name: "Sam", emoji: "S", instructions: "" }, ada(5), null)
		b.hosted.made(sam, { agent: "agent_2", vault: "vlt_2", keyDigest: "d2" }, 6)
		b.botGroups.create(
			{ id: "group_abcdefgh", title: "Planning", bots: [MAX, sam], chats: [CHAT] },
			ada(T0),
			"group",
		)
		b.hosted.stood(CHAT, "working", T0)
		assert.strictEqual(
			refusedAs(() => read("group")),
			"NotAllowedHere",
		)
		b.hosted.startChat({ id: OTHER, bot: MAX, text: "Check the app" }, ada(T0))
		b.hosted.attach(OTHER, "run_2", T0)
		assert.strictEqual(
			refusedAs(() => read("both")),
			"NotAllowedHere",
		)
		assert.isEmpty(b.machineActs.wanted())
		b.hosted.stood(CHAT, "idle", T0)
		assert.strictEqual(
			refusedAs(() => read("direct")),
			"none",
		)
	})

	it("does nothing there unless its person spoke last, and nothing else of it is at work", () => {
		const { sql, b, read } = setUp()
		// kira's own words went to it: a task came round, or a watch
		b.hosted.wordGoes("run_1")
		assert.strictEqual(
			refusedAs(() => read("one")),
			"NotAllowedHere",
		)
		b.hosted.spoke(CHAT, T0)
		assert.strictEqual(
			refusedAs(() => read("two")),
			"none",
		)
		b.hosted.startChat({ id: OTHER, bot: MAX, text: "A task" }, ada(T0))
		b.hosted.attach(OTHER, "run_2", T0)
		b.hosted.wordGoes("run_2")
		assert.strictEqual(
			refusedAs(() => read("beside")),
			"NotAllowedHere",
		)
		// kira woke it there, and it is yet to be heard at work
		b.hosted.stood(OTHER, "idle", T0)
		sql.run("UPDATE code_sessions SET woken_at = ? WHERE id = ?", T0, OTHER)
		assert.strictEqual(
			refusedAs(() => read("woken")),
			"NotAllowedHere",
		)
		sql.run("UPDATE code_sessions SET woken_at = NULL WHERE id = ?", OTHER)
		// only that kept it from the folder
		assert.strictEqual(
			refusedAs(() => read("alone")),
			"none",
		)
		b.hosted.stood(CHAT, "idle", T0)
		assert.strictEqual(
			refusedAs(() => read("three", T0 + 3 * 60_000)),
			"NotAllowedHere",
		)
	})

	it("is only its person's to give, on a computer of their own", () => {
		const { b, give } = setUp()
		assert.strictEqual(
			refusedAs(() => give("no", BOBS)),
			"NotFound",
		)
		const change = { machineFolder: { machine: MINI, project: "p_app", writes: "always" } } as const
		assert.strictEqual(
			refusedAs(() => b.hosted.edit(MAX, change, actorOf(ADA, MAX, "mcp", T0))),
			"PeopleOnly",
		)
		b.hosted.edit(MAX, { shared: true }, ada())
		assert.strictEqual(
			refusedAs(() => b.hosted.edit(MAX, change, person(BOB, T0))),
			"NotYours",
		)
		// they never read where it works, nor by changing what is theirs to change
		assert.deepStrictEqual(b.hosted.sharedWith(BOB)[0]?.machineFolders, [])
		assert.deepStrictEqual(b.hosted.edit(MAX, { emoji: "X" }, person(BOB, T0)).machineFolders, [])
		// nor in its history, which they may read the rest of, as the bot may in a chat of theirs
		const fieldsRead = (reader: string) =>
			b
				.changesSince(undefined, 100, reader)
				.flatMap((line) => (line.type === "hosted_bot" ? [line.field] : []))
		assert.include(fieldsRead(ADA), "machine_folders")
		assert.include(fieldsRead(BOB), "emoji")
		assert.notInclude(fieldsRead(BOB), "machine_folders")
		assert.notInclude(fieldsRead(MAX), "machine_folders")
	})

	it("is nothing a teammate's conversation reaches, even once the bot is shared no more", () => {
		const { door, call } = setUp("always")
		const readFor = (who: string) =>
			door.act(
				{ command: "MachineRead", input: { folder: "App", path: "a.md" }, key: who },
				call(T0, who),
			)
		assert.throws(() => readFor(BOB), "Max has no folder to use on a computer here")
		assert.isDefined(readFor(ADA).machineAct)
	})

	it("stops at once: shared, its folder taken away or the computer disconnected", () => {
		const ends: ReadonlyArray<(made: ReturnType<typeof setUp>) => void> = [
			({ b }) => b.hosted.edit(MAX, { shared: true }, ada()),
			({ b }) => b.hosted.edit(MAX, { sharing: { _tag: "People", people: [BOB] } }, ada()),
			({ b }) => b.machines.revoke(MINI, ada()),
			({ give }) => give(null),
		]
		for (const end of ends) {
			const made = setUp("always")
			const id = made.write().machineAct ?? ""
			end(made)
			// one asked for already is not sent any more
			assert.isUndefined(made.b.machineActs.begin(id, T0))
			assert.include(made.b.machineActs.said(id), "Not done")
			assert.strictEqual(
				refusedAs(() => made.read()),
				"NotAllowedHere",
			)
		}
	})

	it("asks before each file again once it was shared, with everyone or with one person", () => {
		const rule = (b: ReturnType<typeof setUp>["b"]) =>
			b.hosted.of(ADA)[0]?.machineFolders.map(({ writes }) => writes)
		for (const sharing of [{ _tag: "Everyone" }, { _tag: "People", people: [BOB] }] as const) {
			const { b, give, write, waiting } = setUp("always")
			b.hosted.edit(MAX, { sharing }, ada(T0 - 500))
			// in the write that shares it, not the one that stops
			assert.deepStrictEqual(rule(b), ["each"])
			assert.strictEqual(
				refusedAs(() => give("always")),
				"BadInput",
			)
			b.hosted.edit(MAX, { sharing: { _tag: "Mine" } }, ada(T0 - 400))
			assert.strictEqual(refusedAs(write), "NeedsApproval")
			assert.lengthOf(waiting(), 1)
			// its person may let it again, now that they can read what it is told
			const machineFolder = { machine: MINI, project: "p_app", writes: "always" } as const
			b.hosted.edit(MAX, { machineFolder }, ada())
			assert.deepStrictEqual(rule(b), ["always"])
		}
	})

	it("writes without asking still where it was never shared", () => {
		const { b, write, waiting } = setUp("always")
		b.hosted.edit(MAX, { sharing: { _tag: "Mine" } }, ada(T0 - 500))
		assert.strictEqual(refusedAs(write), "none")
		assert.lengthOf(waiting(), 0)
	})

	it("is let write without asking by no undo", () => {
		const { b, give } = setUp("always")
		b.hosted.edit(MAX, { shared: true }, ada(T0 - 500))
		b.hosted.edit(MAX, { shared: false }, ada(T0 - 400))
		const undoLast = (at: number) => {
			const line = b.history("hosted_bot", MAX).findLast(({ field }) => field === "machine_folders")
			return refusedAs(() => b.undo(line?.seq ?? 0, ada(T0 + at), `undo-${at}`))
		}
		assert.strictEqual(undoLast(1), "NotAllowedHere")
		assert.strictEqual(b.hosted.get(MAX)?.machineFolders[0]?.writes, "each")
		// one taken away comes back as it was, asking each time
		give(null)
		assert.strictEqual(undoLast(2), "none")
		assert.strictEqual(b.hosted.get(MAX)?.machineFolders[0]?.writes, "each")
	})

	it("has its agent told again as it is shared, and as it is its person's alone again", () => {
		const { b } = setUp()
		const isTold = () => {
			const [work] = b.hosted.work()
			b.hosted.heard(MAX, work?.asOf ?? 0)
			return work?.bot.shared
		}
		isTold()
		assert.isUndefined(isTold())
		b.hosted.edit(MAX, { sharing: { _tag: "People", people: [BOB] } }, ada(T0 + 1))
		assert.isTrue(isTold())
		b.hosted.edit(MAX, { sharing: { _tag: "Mine" } }, ada(T0 + 2))
		assert.isFalse(isTold())
	})

	it("drops one kira could not ask for in time, and never asks twice for one whose answer is lost", () => {
		const { b, write } = setUp("always")
		const late = write("late").machineAct ?? ""
		assert.isUndefined(b.machineActs.begin(late, T0 + 3 * 60_000))
		const lost = write("lost").machineAct ?? ""
		b.machineActs.begin(lost, T0)
		b.machineActs.tidy(T0 + 6 * 60_000)
		assert.include(b.machineActs.said(lost), "may have been done")
		assert.deepStrictEqual(b.machineActs.wanted(), [])
	})

	it("keeps what a bot did for 90 days and no longer, whether or not it does more, and not past its bot", () => {
		const day = 24 * 3_600_000
		const { sql, b, read } = setUp()
		const kept = () => sql.all("SELECT id FROM bot_machine_acts").length
		const id = read().machineAct ?? ""
		b.machineActs.begin(id, T0)
		b.machineActs.settled(id, { _tag: "Done", said: "Old" }, T0)
		assert.strictEqual(b.machineActs.nextDue(T0 + 1), T0 + day)
		b.machineActs.tidy(T0 + day)
		assert.strictEqual(b.machineActs.nextDue(T0 + day), T0 + 90 * day)
		b.machineActs.tidy(T0 + 90 * day - 1)
		assert.strictEqual(kept(), 1)
		b.machineActs.tidy(T0 + 90 * day)
		assert.strictEqual(kept(), 0)
		assert.isNull(b.machineActs.nextDue(T0 + 90 * day))

		read("again")
		assert.strictEqual(kept(), 1)
		b.disconnectBot(MAX, ada(T0 + 1))
		b.deleteBot(MAX, ada(T0 + 2))
		assert.strictEqual(kept(), 0)
	})

	it("puts a file back for its person alone, once, and lists both in what the bot did", () => {
		const { b, write, call } = setUp("always")
		const id = write().machineAct ?? ""
		b.machineActs.begin(id, T0)
		b.machineActs.settled(id, { _tag: "Done", said: "" }, T0)
		assert.strictEqual(
			refusedAs(() => b.machineActs.putBack(id, person(BOB, T0))),
			"NotFound",
		)
		assert.strictEqual(
			refusedAs(() => b.machineActs.putBack(id, call().actor)),
			"PeopleOnly",
		)
		b.machineActs.putBack(id, ada(T0 + 1))
		assert.strictEqual(
			refusedAs(() => b.machineActs.putBack(id, ada(T0 + 2))),
			"Changed",
		)
		const [back] = b.machineActs.wanted()
		assert.deepStrictEqual(b.machineActs.begin(back ?? "", T0 + 2)?.asked.act, {
			_tag: "PutBack",
			of: id,
		})
		const did = b.timeline.of({ bot: MAX, kind: "changes", take: 10 }, ada(T0 + 3)).did
		assert.deepStrictEqual(
			did.flatMap((each) =>
				each._tag === "OnMachine" ? [[each.kind, each.what, each.state, each.undoable]] : [],
			),
			[
				["put_back", "a.md", "sent", false],
				["write", "a.md", "done", false],
			],
		)
	})
})
