import { assert, describe, it } from "vitest"
import { APPROVAL_LASTS } from "../src/Approvals.ts"
import { BotId } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import type { BotDid, TimelineAsked } from "../src/BotTimeline.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Everything one bot did on one line of time, for its person (KIR-479): read from the rows that
// already keep each kind, never a log of its own.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const TASK = `task_${"1".repeat(32)}`
/** Monday 14 December 2026, at eight in the morning, UTC. */
const EIGHT = Date.UTC(2026, 11, 14, 8)
const HOUR = 3_600_000
const DAY = 24 * HOUR
const ada = (at: number) => person(ADA, at)
/** Max at the door, acting for one person. */
const max = (at: number, who = ADA): Actor => ({
	by: MAX,
	kind: "agent",
	for: who,
	door: "mcp",
	at,
})

/** Ada's bot Max, shared with Ben, with a task at nine each morning in a chat of its own. */
const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BEN, ada(1))
	made.people.join(BEN, "Ben", person(BEN, 1))
	made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(2), null)
	made.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	made.hosted.edit(MAX, { shared: true }, ada(4))
	made.issues.file({ id: "i1", title: "Sort the invoices", status: "todo" }, ada(5), "i1")
	made.tasks.add(
		{
			id: TASK,
			bot: MAX,
			prompt: "Summarise my day",
			cron: "0 9 * * *",
			timezone: "UTC",
			runsIn: "chat",
		},
		ada(EIGHT),
	)
	return made
}
type Made = ReturnType<typeof board>

const read = (made: Made, asked: Partial<TimelineAsked> = {}, at = EIGHT + 12 * HOUR) =>
	made.timeline.of({ bot: BotId.make(MAX), take: 50, ...asked }, ada(at))
/** A line in short: its kind, and what tells it from the others. */
const short = (did: BotDid): string => {
	switch (did._tag) {
		case "Ran":
			return `ran ${did.cause} ${did.state}`
		case "Changed":
			return `changed ${did.line.field}${did.line.standing ? "" : " (put back)"}`
		case "Refused":
			return `refused ${did.command} ${did.refused}`
		case "Asked":
			return `asked ${did.command} ${did.state}`
		case "Reviewed":
			return `reviewed ${did.tool} ${did.state}`
		case "OnMachine":
			return `${did.kind} ${did.what} ${did.state}`
	}
}
const ask = (made: Made, id: string, at: number, who = ADA) =>
	made.approvals.ask(
		{
			id,
			bot: MAX,
			for: who,
			day: "2026-12-14",
			why: "More than 20 in a day.",
			held: { command: "IssueFile", input: `{"title":"${id}"}`, key: id },
			shown: "IssueFile",
		},
		at,
	)

/** One of each kind, an hour apart from nine. */
const busy = () => {
	const made = board()
	made.tasks.due(EIGHT + HOUR)
	made.issues.edit("i1", "status", "todo", "in_progress", max(EIGHT + 2 * HOUR), "m1")
	made.refusals.note("IssueArchive", "NotFound", max(EIGHT + 3 * HOUR))
	ask(made, "approval_1", EIGHT + 4 * HOUR)
	made.issues.edit("i1", "delegate", null, MAX, ada(EIGHT + 5 * HOUR), "give")
	made.delegations.wake(EIGHT + 5 * HOUR + 1)
	return made
}

describe("everything a bot did", () => {
	it("is one list, the newest first, of its runs, changes, refusals and asks", () => {
		assert.deepStrictEqual(read(busy()).did.map(short), [
			"ran issue waiting",
			"asked IssueFile asked",
			"refused IssueArchive NotFound",
			"changed status",
			"ran task waiting",
		])
	})

	it("says a call held for a yes once, as what it asked", () => {
		const made = board()
		ask(made, "approval_1", EIGHT)
		made.refusals.note("IssueFile", "NeedsApproval", max(EIGHT))
		assert.deepStrictEqual(read(made).did.map(short), ["asked IssueFile asked"])
		assert.deepStrictEqual(read(made, { kind: "refused" }).did, [])
	})

	it("is narrowed to one kind, and to one span of time", () => {
		const made = busy()
		const of = (asked: Partial<TimelineAsked>) => read(made, asked).did.map(short)
		assert.deepStrictEqual(of({ kind: "runs" }), ["ran issue waiting", "ran task waiting"])
		assert.deepStrictEqual(of({ kind: "changes" }), ["changed status"])
		assert.deepStrictEqual(of({ kind: "refused" }), ["refused IssueArchive NotFound"])
		assert.deepStrictEqual(of({ kind: "asked" }), ["asked IssueFile asked"])
		assert.deepStrictEqual(of({ span: { from: EIGHT + 2 * HOUR, until: EIGHT + 4 * HOUR } }), [
			"refused IssueArchive NotFound",
			"changed status",
		])
		assert.deepStrictEqual(of({ span: { from: EIGHT + DAY, until: EIGHT + 2 * DAY } }), [])
	})

	it("answers the newest of all kinds together, and says when there is more", () => {
		const made = busy()
		const two = read(made, { take: 2 })
		assert.deepStrictEqual(
			[two.did.map(short), two.more],
			[["ran issue waiting", "asked IssueFile asked"], true],
		)
		assert.isFalse(read(made, { take: 5 }).more)
	})

	it("says whether a change still stands, so Undo is offered only for one that does", () => {
		const made = busy()
		const [line] = read(made, { kind: "changes" }).did
		assert.strictEqual(line?._tag, "Changed")
		if (line?._tag === "Changed") {
			assert.strictEqual(line.line.home?.title, "Sort the invoices")
			made.undo(line.line.seq, ada(EIGHT + 6 * HOUR), "u1")
		}
		assert.deepStrictEqual(read(made, { kind: "changes" }).did.map(short), [
			"changed status (put back)",
		])
	})

	it("shows a coding session an issue started, whoever gave it, as the bot's run", () => {
		const made = board()
		made.projects.create({ id: "p1", title: "Site" }, ada(6), "p1")
		made.projects.edit("p1", "repo", null, "https://github.com/acme/web", ada(7), "p1r")
		made.issues.file({ id: "i2", title: "Fix login", status: "todo", project: "p1" }, ada(8), "i2")
		made.issues.edit("i2", "delegate", null, MAX, person(BEN, EIGHT), "give")
		const [ran] = read(made, { kind: "runs" }).did
		assert.deepInclude(ran, {
			_tag: "Ran",
			cause: "issue",
			title: "Fix login",
			state: "started",
			place: { _tag: "Session", id: `code_d${EIGHT}_2` },
		})
	})

	it("shows the work another bot handed it, as its own run and not the other's", () => {
		const made = board()
		const owl = `agent_${"b".repeat(32)}`
		made.hosted.make({ id: owl, name: "Owl", emoji: "🦉", instructions: "" }, ada(2), null)
		made.hosted.made(owl, { agent: "agent_host_2", vault: "vlt_2", keyDigest: "d2" }, 3)
		made.handoffs.start("chat_h1", owl, ADA, "Max", "Draft the notes", EIGHT)
		assert.deepStrictEqual(read(made, { kind: "runs" }).did.map(short), ["ran handoff started"])
		assert.deepStrictEqual(read(made, { kind: "runs", bot: BotId.make(owl) }).did, [])
	})

	it("says a question nobody answered in time has run out, and leaves out what it asked a teammate", () => {
		const made = board()
		ask(made, "approval_1", EIGHT)
		ask(made, "approval_2", EIGHT + 1, BEN)
		assert.deepStrictEqual(
			read(made, { kind: "asked" }, EIGHT + APPROVAL_LASTS + 2).did.map(short),
			["asked IssueFile expired"],
		)
	})

	it("puts all of a person's bots on one line of time, by kind and by day, and no teammate's", () => {
		const made = board()
		const owl = `agent_${"b".repeat(32)}`
		const bens = `agent_${"c".repeat(32)}`
		for (const [id, name, who] of [
			[owl, "Owl", ADA],
			[bens, "Bens", BEN],
		] as const) {
			made.hosted.make({ id, name, emoji: "🦉", instructions: "" }, person(who, 2), null)
		}
		made.refusals.note("IssueArchive", "NotFound", max(EIGHT))
		made.refusals.note("DocWrite", "NotFound", { ...max(EIGHT + 1), by: owl })
		made.refusals.note("DocWrite", "NotFound", { ...max(EIGHT + 2, BEN), by: bens })
		made.refusals.note("DocWrite", "NotFound", { ...max(EIGHT + DAY), by: owl })
		ask(made, "approval_1", EIGHT + 3)
		const all = (asked: Partial<TimelineAsked> = {}) =>
			made.timeline.of({ take: 50, ...asked }, ada(EIGHT + 2 * DAY))
		assert.deepStrictEqual(
			all({ kind: "refused", span: { from: EIGHT, until: EIGHT + DAY } }).did.map((did) => [
				did.bot,
				short(did),
			]),
			[
				[owl, "refused DocWrite NotFound"],
				[MAX, "refused IssueArchive NotFound"],
			],
		)
		assert.deepStrictEqual(
			all().did.map(({ at }) => at),
			[EIGHT + DAY, EIGHT + 3, EIGHT + 1, EIGHT],
		)
		assert.deepStrictEqual(
			all().bots.map(({ name }) => name),
			["Max", "Owl"],
		)
		// a bot of theirs has no such list, and one of another's is none of theirs
		assert.throws(
			() => made.timeline.of({ take: 5 }, max(EIGHT)),
			"no such bot, or it's someone else's",
		)
	})

	it("is its person's alone to read", () => {
		const made = busy()
		for (const who of [person(BEN, EIGHT), max(EIGHT)]) {
			try {
				made.timeline.of({ bot: BotId.make(MAX), take: 5 }, who)
				assert.fail("it was read")
			} catch (error) {
				assert.isTrue(isRefused(error) && error.tag === "NotFound", String(error))
			}
		}
	})
})
