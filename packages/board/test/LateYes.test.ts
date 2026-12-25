import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { HOLDABLE, MANY_HELD, STEP_HELD } from "../src/Approvals.ts"
import type { Holdable } from "../src/Approvals.ts"
import type { Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { makeDoor } from "../src/Door.ts"
import type { Command, DoorCall } from "../src/DoorSchemas.ts"
import { isRefused } from "../src/Refused.ts"
import { rows } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A yes that comes late, for every kind of ask a bot can make: something changed between the question
// and the answer. It does what its card said, or it says why not and nothing of it was done. A new
// kind does not compile until it is placed in LATE.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const OWL = `agent_${"b".repeat(32)}`
const CLAUDE = `agent_${"c".repeat(32)}`
const MINI = `machine_${"1".repeat(32)}`
const LAPTOP = `machine_${"2".repeat(32)}`
const PAGE = "https://example.com/pricing"
const T0 = Date.UTC(2026, 11, 14, 8, 0)
const HOUR = 3_600_000
const ada = (at = T0) => person(ADA, at)

/** Ada, who runs the workspace, and Ben, with bots of `owner`'s. */
const people = (owner: string) => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada(1))
	board.people.invite(BEN, ada(1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	for (const [id, name] of [
		[MAX, "Max"],
		[OWL, "Owl"],
	] as const) {
		board.hosted.make({ id, name, emoji: "M", instructions: "" }, person(owner, 3), null)
		board.hosted.made(id, { agent: `host_${name}`, vault: `vlt_${name}`, keyDigest: name }, 4)
	}
	return { sql, board, door: makeDoor(board, true) }
}

/** Holds a command as the door does, for the kinds and the changes that need no more than that. */
const hold = (board: Board, command: Holdable, input: unknown, whose = ADA, by = MAX) =>
	board.approvals.ask(
		{
			id: `appr_${command}`,
			bot: by,
			for: whose,
			day: "2026-12-14",
			why: "Held for a test.",
			held: { command, input: JSON.stringify(input), key: command },
			shown: command,
		},
		T0,
	)

/** What came of a yes: how the question stands after it, and what the person is told. */
const answered = (
	{ board, door }: Pick<ReturnType<typeof people>, "board" | "door">,
	id: string,
	who = ADA,
	at = T0 + 1,
) => {
	try {
		const { state, result } = door.answer(id, true, person(who, at), { link: "d".repeat(64) })
		return { state, says: result ?? "", refused: null }
	} catch (error) {
		if (!isRefused(error)) {
			throw error
		}
		return { state: board.approvals.get(id)?.state, says: error.message, refused: error.tag }
	}
}

// ---- What changes about whoever asked, or whoever answers ----------------------------------------

/** Each happens to Ben, whose bot asked him. */
const CHANGES = {
	"the bot is retired": (board) => void board.disconnectBot(MAX, person(BEN, T0)),
	"the bot is paused": (board) => void board.bots.set(MAX, "paused", true, person(BEN, T0)),
	"its person is removed": (board) => board.removePerson(BEN, ada(), "gone"),
	"its person may only look now": (board) => void board.setRole(BEN, "viewer", ada()),
	"it is answered in another tab": (board) =>
		void makeDoor(board, true).answer(
			board.approvals.open(T0)[0]?.id ?? "",
			false,
			person(BEN, T0),
		),
} satisfies { readonly [change: string]: (board: Board) => void }
type Change = keyof typeof CHANGES
const isChange = (name: string): name is Change => name in CHANGES

/** How the question stands after a yes that comes then, and what the yes is refused with. */
const AFTER = {
	"the bot is retired": "withdrawn, Changed",
	// it waits still: resumed, the same yes does it
	"the bot is paused": "asked, Paused",
	"its person is removed": "withdrawn, Changed",
	"its person may only look now": "withdrawn, Changed",
	"it is answered in another tab": "denied, Changed",
} satisfies { readonly [Each in Change]: string }

// ---- What changes about the thing it was asked of ------------------------------------------------

const POSTS: Definition = {
	trigger: { kind: "schedule", cron: "0 9 * * 1-5", timezone: "Europe/London" },
	start: "post",
	steps: { post: { kind: "web", method: "POST", url: "https://hooks.example.com/x", next: null } },
	bot: CLAUDE,
	budget: 200,
}

const world = () => {
	const made = people(ADA)
	const { board, door } = made
	board.bots.connect(CLAUDE, "Claude", ada(2))
	for (const [id, name] of [
		[MINI, "Mini"],
		[LAPTOP, "Laptop"],
	] as const) {
		board.machines.connect({ id, name }, ada(2))
		board.machines.saidAcp(id, true)
		board.machines.saidRunsBots(id, true)
	}
	board.projects.create({ id: "p1", title: "Web", code: true }, ada(2), "p1")
	board.issues.file({ id: "i1", title: "One" }, ada(2), "i1")
	board.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi" }, ada(T0 - 1000))
	board.hosted.attach("chat_00000001", "run_1", T0 - 900)
	let ids = 0
	const call = (more: Partial<DoorCall["actor"]>): DoorCall => ({
		actor: { ...actorOf(ADA, MAX, "mcp", T0), ...more },
		link: (path) => path,
		newId: (type) => `${type}_01late${"0".repeat(8)}${(ids += 1)}`,
		runsOn: new Set([MINI]),
	})
	const act = (command: Command, input: unknown, more: Partial<DoorCall["actor"]> = {}) =>
		door.act({ command, input, key: `k${(ids += 1)}` }, call(more))
	/** Has the bot ask, as it does: refused with a question, and nothing done. */
	const ask = (command: Command, input: unknown, more: Partial<DoorCall["actor"]> = {}) => {
		try {
			act(command, input, more)
		} catch (error) {
			if (isRefused(error) && error.tag === "NeedsApproval") {
				return
			}
			throw error
		}
		assert.fail(`${command} asked nobody`)
	}
	return { ...made, act, ask }
}
type World = ReturnType<typeof world>

/** It read words from outside, so it asks before what it may do otherwise. */
const HEARD = { outside: true }

interface Late {
	/** what changes before the yes, for a reader */
	readonly when: string
	readonly asks: (made: World) => void
	readonly changes: (made: World) => void
	/** how the question stands after the yes: `failed` unless said */
	readonly state?: "used" | "withdrawn" | "asked"
	readonly says: RegExp
	readonly who?: string
	readonly later?: number
}

const folder = (machine: string, writes: "each" | "no" | null) => (made: World) =>
	void made.board.hosted.edit(MAX, { machineFolder: { machine, project: "p1", writes } }, ada())
const revoked = ({ board }: World) => void board.machines.revoke(MINI, ada())
const owlRetired = ({ board }: World) => void board.disconnectBot(OWL, ada())
const owlRunsOn = (machine: string | null) => (made: World) =>
	void made.board.hosted.edit(
		OWL,
		{ engine: machine === null ? null : { machine, tool: "claude", name: "Claude" } },
		ada(),
	)
const manages =
	(mayManage: boolean) =>
	({ board }: World) =>
		void board.hosted.edit(MAX, { mayManage }, ada())
const session = ({ board }: World) => {
	board.projects.edit("p1", "run_script", null, "bun dev", ada(3), "script")
	board.code.start(
		{ id: "hers", title: "hers", machine: MINI, harness: "acp", agent: "codex", project: "p1" },
		ada(3),
		"hers",
	)
	board.code.placed("hers", "agent", ada(4), "placed")
	board.code.told("hers", "idle", ada(5), 5)
}
/** A table with something in each column that is to go, and how to reach its columns. */
const leads = ({ act }: World): string => {
	const table =
		act("TableCreate", {
			title: "Leads",
			columns: [
				{ name: "Name", kind: "text" },
				{ name: "Size", kind: "number" },
				{ name: "Stage", kind: "status", choices: ["Won", "Lost"] },
			],
		}).table?.id ?? assert.fail("no table")
	act("RowAdd", { table, rows: [{ Name: "Acme", Size: 3, Stage: "Lost" }] })
	return table
}
const column = ({ board }: World, name: string) => {
	const [table] = board.tables.list()
	const field = table?.fields.find((each) => each.name === name)
	return table === undefined || field === undefined
		? assert.fail(`no column ${name}`)
		: { table: table.id, field }
}
/** A run of an automation that waits at its step for a yes. */
const stepWaits = ({ board }: World) => {
	const { automations } = board
	automations.create({ id: "a1", title: "Posts" }, ada(3), "a1")
	const saved = automations.saveDraft("a1", 0, POSTS, ada(4), "d1")
	automations.turnOn("a1", 1, saved.digest, {}, ada(5), "on")
	automations.sent("a1", "aut_1", automations.work().send[0]?.digest ?? "")
	automations.runNow("a1", ada(6), "k1")
	automations.started("a1.1", "run_1", 7)
	automations.yesFor("a1.1", { node: "post__ask", visit: 1, message: "POST /x" }, T0)
}
const STOPPING = { asks: stepWaits, state: "asked", says: /being stopped/u } as const

const BLOCKED = /blocked this website/u
const NO_BOT = /isn't another of the same person's/u
const CARD = /what this said has changed/u
const TELL = { prompt: "Say what is due.", cron: "0 9 * * *", timezone: "UTC" }

/** Every kind, and what may have come of the thing it is about by the time its person says yes. */
const LATE = {
	IssueFile: [
		{
			when: "the issue it goes under is gone",
			asks: ({ board }) => void hold(board, "IssueFile", { title: "Two", parent: "KIR-99" }),
			changes: () => undefined,
			says: /isn't here/u,
		},
	],
	IssueArchive: [
		{
			when: "it was archived by hand",
			asks: ({ board }) => void hold(board, "IssueArchive", { issue: "KIR-1" }),
			changes: ({ board }) =>
				void board.issues.edit("i1", "archived", false, true, ada(), "by hand"),
			state: "used",
			says: /^KIR-1 is already archived$/u,
		},
	],
	ProjectCreate: "about nothing but itself",
	ProjectArchive: [
		{
			when: "it was archived by hand",
			asks: ({ board }) => void hold(board, "ProjectArchive", { project: "Web" }),
			changes: ({ board }) =>
				void board.projects.edit("p1", "archived", false, true, ada(), "by hand"),
			state: "used",
			says: /^Web is already archived$/u,
		},
	],
	UndoSession: [
		{
			when: "a person changed all of it since",
			asks: ({ act, ask }) => {
				for (let index = 0; index < 21; index += 1) {
					act("IssueSetPriority", {
						issue: "KIR-1",
						priority: index % 2 === 0 ? "high" : "low",
					})
				}
				ask("UndoSession", {})
			},
			changes: ({ board }) =>
				void board.issues.edit("i1", "priority", "high", "urgent", ada(), "by hand"),
			says: /^Nothing was put back/u,
		},
	],
	CodeStart: [
		{
			when: "its machine was disconnected",
			asks: ({ ask }) =>
				ask("CodeStart", {
					prompt: "Fix it",
					harness: "acp",
					agent: "codex",
					machine: "Mini",
				}),
			changes: revoked,
			says: /not one of Ada's machines/u,
		},
	],
	CodeSay: [
		{
			when: "the session's machine was disconnected",
			asks: (made) => {
				session(made)
				made.ask("CodeSay", { code: "hers", text: "Go on" }, HEARD)
			},
			changes: revoked,
			says: /no longer connected|has ended/u,
		},
	],
	CodeRun: [
		{
			when: "the session's machine was disconnected",
			asks: (made) => {
				session(made)
				made.ask("CodeRun", { code: "hers", do: "start" }, HEARD)
			},
			changes: revoked,
			says: /no longer connected|has ended/u,
		},
	],
	Handoff: [
		{
			when: "the bot it hands to was retired",
			asks: ({ ask }) => ask("Handoff", { bot: "Owl", what: "Draft it." }, HEARD),
			changes: owlRetired,
			says: NO_BOT,
		},
		{
			when: "the bot it hands to was paused",
			asks: ({ ask }) => ask("Handoff", { bot: "Owl", what: "Draft it." }, HEARD),
			changes: ({ board }) => void board.bots.set(OWL, "paused", true, ada()),
			says: /Owl can't take work now: it is paused/u,
		},
	],
	HelpersStart: [
		{
			when: "a bot that was to help was retired",
			asks: ({ ask }) =>
				ask(
					"HelpersStart",
					{ helpers: [{ what: "Read." }, { what: "Count.", bot: "Owl" }] },
					HEARD,
				),
			changes: owlRetired,
			says: NO_BOT,
		},
	],
	Propose: [
		{
			when: "the bot is no longer shared with whom it asked",
			asks: ({ board, ask }) => {
				board.hosted.edit(MAX, { shared: true }, ada())
				ask("Propose", { path: "ben.md", text: "Ben's" }, { for: BEN })
			},
			changes: ({ board }) => void board.hosted.edit(MAX, { shared: false }, ada()),
			who: BEN,
			state: "withdrawn",
			says: /no longer shared/u,
		},
	],
	InstructionsSet: [
		{
			when: "its person wrote others",
			asks: ({ ask }) => ask("InstructionsSet", { text: "Be quick." }, HEARD),
			changes: ({ board }) => void board.hosted.edit(MAX, { instructions: "Be kind." }, ada()),
			says: CARD,
		},
	],
	SelfSet: "about nothing but the bot that asks",
	BotMake: [
		{
			when: "its person lets it set up no others now",
			asks: (made) => {
				manages(true)(made)
				made.ask("BotMake", { name: "Notes", instructions: "Write the notes." })
			},
			changes: manages(false),
			says: /^Max may not set up its person's other bots/u,
		},
	],
	BotChange: [
		{
			when: "the bot was retired",
			asks: (made) => {
				manages(true)(made)
				made.ask("BotChange", { bot: OWL, name: "Heron" })
			},
			changes: owlRetired,
			says: NO_BOT,
		},
		{
			when: "the bot was moved onto its person's computer",
			asks: (made) => {
				manages(true)(made)
				made.ask("BotChange", { bot: OWL, name: "Heron" })
			},
			changes: owlRunsOn(LAPTOP),
			says: CARD,
		},
		{
			when: "the bot was moved off its person's computer",
			asks: (made) => {
				manages(true)(made)
				owlRunsOn(LAPTOP)(made)
				made.ask("BotChange", { bot: OWL, name: "Heron" })
			},
			changes: owlRunsOn(null),
			says: CARD,
		},
	],
	BotRetire: [
		{
			when: "it was retired by hand",
			asks: (made) => {
				manages(true)(made)
				made.ask("BotRetire", { bot: OWL })
			},
			changes: owlRetired,
			says: NO_BOT,
		},
	],
	TaskAdd: [
		{
			when: "its one time has passed",
			asks: ({ ask }) =>
				ask("TaskAdd", { ...TELL, once: new Date(T0 + HOUR).toISOString() }, HEARD),
			changes: () => undefined,
			later: 2 * HOUR,
			says: /still to come/u,
		},
	],
	TaskChange: [
		{
			when: "the automation was put away",
			asks: ({ board, act, ask }) => {
				act("TaskAdd", TELL)
				ask(
					"TaskChange",
					{ task: board.automations.list()[0]?.id ?? "", prompt: "Say more." },
					HEARD,
				)
			},
			changes: ({ board }) =>
				void board.automations.edit(
					board.automations.list()[0]?.id ?? "",
					"archived",
					false,
					true,
					ada(),
					"by hand",
				),
			says: /is archived/u,
		},
	],
	WatchAdd: [
		{
			when: "its person blocked the website",
			asks: ({ ask }) =>
				ask("WatchAdd", { when: "page", page: PAGE, every: 30, prompt: "Tell me." }, HEARD),
			changes: ({ board }) =>
				void board.hosted.edit(MAX, { sites: [{ host: "example.com", says: "block" }] }, ada()),
			says: BLOCKED,
		},
	],
	PictureMake: [
		{
			when: "its person turned pictures off",
			asks: ({ board, ask }) => {
				board.hosted.edit(MAX, { pictures: true }, ada())
				board.sealed.keep("picture_key", "sealed", 6)
				ask("PictureMake", { name: "Harbour", prompt: "A harbour" }, HEARD)
			},
			changes: ({ board }) => void board.hosted.edit(MAX, { pictures: false }, ada()),
			says: /^Making pictures is off for Max/u,
		},
	],
	MachineRead: [
		{
			when: "its folder is on another machine now",
			asks: (made) => {
				folder(MINI, "each")(made)
				made.board.hosted.edit(MAX, { mode: "careful" }, ada())
				made.ask("MachineRead", { folder: "Web", path: "a.md" })
			},
			changes: (made) => {
				folder(MINI, null)(made)
				folder(LAPTOP, "each")(made)
			},
			says: /^Max has no such folder/u,
		},
	],
	MachineWrite: [
		{
			when: "its person lets it only read there now",
			asks: (made) => {
				folder(MINI, "each")(made)
				made.ask("MachineWrite", { folder: "Web", path: "a.md", text: "New" })
			},
			changes: folder(MINI, "no"),
			says: /^Max may only read in Web/u,
		},
	],
	MachineRun: [
		{
			when: "the machine was disconnected",
			asks: (made) => {
				folder(MINI, "each")(made)
				made.ask("MachineRun", { folder: "Web", command: "ls -a" })
			},
			changes: revoked,
			says: /^Max has no folder/u,
		},
	],
	DesignShare: [
		{
			when: "the design was put away",
			asks: ({ board, ask }) => {
				board.docs.create({ id: "home", kind: "design", title: "Home" }, ada(2), "home")
				ask("DesignShare", { design: "home" })
			},
			changes: ({ board }) =>
				void board.docs.edit("home", "archived", false, true, ada(), "by hand"),
			says: /isn't here/u,
		},
		{
			when: "public links were turned off",
			asks: ({ board, ask }) => {
				board.docs.create({ id: "home", kind: "design", title: "Home" }, ada(2), "home")
				ask("DesignShare", { design: "home" })
			},
			changes: ({ board }) => board.publicLinks.turn(false),
			says: /turned off/u,
		},
	],
	TableRemoveColumn: [
		{
			when: "the column was taken off by hand",
			asks: (made) => made.ask("TableRemoveColumn", { table: leads(made), column: "Size" }),
			changes: (made) => {
				const { table, field } = column(made, "Size")
				made.board.tables.editField(table, field.id, { retired: true }, ada(), "by hand")
			},
			says: /has no column/u,
		},
	],
	TableChangeColumn: [
		{
			when: "the choice was taken off by hand",
			asks: (made) =>
				made.ask("TableChangeColumn", { table: leads(made), column: "Stage", without: ["Lost"] }),
			changes: (made) => {
				const { table, field } = column(made, "Stage")
				const choices = field.choices.filter(({ name }) => name !== "Lost")
				made.board.tables.editField(table, field.id, { choices }, ada(), "by hand")
			},
			says: /has no choice/u,
		},
	],
	[MANY_HELD]: [
		{
			when: "all that it changes is gone",
			asks: ({ board }) =>
				void hold(board, MANY_HELD, [
					{ command: "IssueRename", input: { issue: "KIR-98", title: "x" } },
					{ command: "IssueRename", input: { issue: "KIR-99", title: "y" } },
				]),
			changes: () => undefined,
			says: /isn't here/u,
		},
	],
	[STEP_HELD]: [
		{
			asks: stepWaits,
			state: "asked",
			when: "the automation's bot was paused",
			changes: ({ board }) => void board.bots.set(CLAUDE, "paused", true, ada()),
			says: /^Claude is paused/u,
		},
		{
			...STOPPING,
			when: "a person stopped its run",
			changes: ({ board }) => void board.automations.stop("a1.1", ada(), "stop"),
		},
		{
			...STOPPING,
			when: "the automation was turned off, as one whose connection is gone is",
			changes: ({ board }) => void board.automations.turnOff("a1", ada(), "off"),
		},
		{
			...STOPPING,
			when: "every automation was paused",
			changes: ({ board }) => void board.automations.pause(true, ada(), "pause"),
		},
	],
} satisfies { readonly [Kind in Holdable]: ReadonlyArray<Late> | string }

const Named = Schema.Struct({ name: Schema.String })
/** All the database holds but the questions themselves, the log of refusals and the pulse. */
const kept = ({ sql }: World): string =>
	JSON.stringify(
		rows(sql, Named, "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").flatMap(
			({ name }) =>
				["approvals", "beats", "refusals"].includes(name)
					? []
					: [[name, sql.all(`SELECT * FROM "${name}"`)]],
		),
	)

describe("a yes that comes late", () => {
	it("does nothing, and says so, once whoever asked or answers may not any more: every kind", () => {
		for (const kind of HOLDABLE) {
			for (const change of Object.keys(CHANGES).filter(isChange)) {
				const made = people(BEN)
				const { id } = hold(made.board, kind, {}, BEN)
				CHANGES[change](made.board)
				const { state, refused } = answered(made, id, BEN)
				assert.strictEqual(`${state}, ${refused}`, AFTER[change], `${kind}, ${change}`)
			}
		}
	})

	it("does it after all once the bot that was paused is resumed", () => {
		const made = people(ADA)
		const { id } = hold(made.board, "IssueFile", { title: "Ship" })
		made.board.bots.set(MAX, "paused", true, ada())
		assert.include(answered(made, id).says, "Max is paused")
		assert.lengthOf(made.board.issues.list({}, { take: 5 }).entries, 0)
		made.board.bots.set(MAX, "paused", false, ada())
		assert.strictEqual(answered(made, id).state, "used")
		assert.lengthOf(made.board.issues.list({}, { take: 5 }).entries, 1)
	})

	it("leaves no question of a bot whose person was removed waiting for a teammate", () => {
		const made = people(BEN)
		made.board.hosted.edit(MAX, { shared: true }, person(BEN, 5))
		hold(made.board, "Propose", { path: "a.md", text: "Ada's" })
		made.board.removePerson(BEN, ada(), "gone")
		assert.deepStrictEqual(made.board.approvals.open(T0), [])
	})

	for (const kind of HOLDABLE) {
		const cases: ReadonlyArray<Late> | string = LATE[kind]
		for (const late of typeof cases === "string" ? [] : cases) {
			it(`${kind}: ${late.when}`, () => {
				const made = world()
				late.asks(made)
				const [asked, ...more] = made.board.approvals.open(T0)
				assert.lengthOf(more, 0)
				assert.strictEqual(asked?.command, kind)
				late.changes(made)
				const before = kept(made)
				const { state, says } = answered(made, asked?.id ?? "", late.who, T0 + (late.later ?? 1))
				assert.strictEqual(state, late.state ?? "failed", says)
				assert.match(says, late.says)
				if (state !== "used") {
					assert.strictEqual(kept(made), before, "it did something all the same")
				}
			})
		}
	}
})
