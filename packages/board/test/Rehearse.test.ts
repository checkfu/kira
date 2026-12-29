import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { backupLines } from "../src/BackupLines.ts"
import { makeBoard } from "../src/Board.ts"
import { REFUSALS } from "../src/Refused.ts"
import { rehearse } from "../src/Rehearse.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const MAX = `agent_${"a".repeat(32)}`
const TASK = `task_${"1".repeat(32)}`
const ada = (at: number) => person(ADA, at)

/** A small made-up workspace, and its raw database. */
const workspace = () => {
	const sql = memory()
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", ada(1))
	made.projects.create({ id: "p", title: "Launch" }, ada(2), "p")
	made.issues.file({ id: "a", title: "Write the plan", project: "p" }, ada(3), "a")
	made.issues.file({ id: "b", title: "Ship it" }, ada(4), "b")
	made.issues.edit("b", "archived", false, true, ada(5), "b2")
	made.messages.post({ id: "m", homeType: "issue", home: "a", body: "On it" }, ada(6), "m")
	made.docs.create({ id: "d", title: "Notes", text: "Hello" }, ada(7), "d")
	made.docs.create({ id: "f", kind: "design", title: "Home" }, ada(8), "f")
	made.docs.create({ id: "w", kind: "whiteboard", title: "Flow" }, ada(9), "w")
	made.whiteboards.change(
		"w",
		[{ _tag: "Create", shapes: [{ id: "s", kind: "rect", x: 0, y: 0, w: 10, h: 10 }] }],
		ada(10),
		"w1",
	)
	// a doc on a table's row, and one under it: read with the row, and left out of the lists on purpose
	made.tables.create({ id: "t", title: "Leads" }, ada(10), "t")
	made.tables.addField("t", { id: "name", name: "Name", kind: "text" }, ada(10), "tf")
	made.tables.addRow({ id: "r", table: "t", cells: { name: "One" } }, ada(10), "r")
	made.docs.create({ id: "rd", title: "Call", home: "row:r" }, ada(10), "rd")
	made.docs.create({ id: "ru", title: "More", home: "doc:rd" }, ada(10), "ru")
	// a bot's memory: a doc the lists leave out on purpose, and each get still reads
	made.bots.connect(CLAUDE, "Claude", ada(11))
	made.docs.remember(CLAUDE, "Claude", 12)
	// a bot that lives in kira, whose task stopped by itself: its person's inbox holds the notice
	made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(13), null)
	made.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 14)
	made.tasks.add(
		{ id: TASK, bot: MAX, prompt: "What's due?", cron: "0 9 * * *", timezone: "UTC" },
		ada(15),
	)
	sql.run("UPDATE bot_tasks SET cron = '0 9 31 2 *' WHERE id = ?", TASK)
	made.tasks.due(2 * 24 * 60 * 60 * 1000)
	// a coding session that did not start for an issue: its person's inbox holds a notice on the
	// issue whose cause is a coding session's, not a line of history
	made.notices.fromCodeSession(
		{
			person: ADA,
			issue: "a",
			session: MAX,
			reason: "status",
			said: "No session started for Max: the issue is in no project with a repository.",
			key: "a-delegate:no-repo",
		},
		16,
	)
	// SEEN on a real board: an automation that is not archived was called left out, because the
	// list was asked for the archived ones alone
	made.automations.create({ id: "auto", title: "Triage" }, ada(17), "auto")
	made.dashboards.create({ id: "dash", title: "Work" }, ada(17), "dash")
	// a table at the top and one archived: the list of tables is read on both sides
	made.tables.create({ id: "t", title: "Vendors" }, ada(18), "t")
	made.tables.create({ id: "t_old", title: "Old vendors" }, ada(19), "t_old")
	made.tables.edit("t_old", "archived", false, true, ada(20), "t_old2")
	// SEEN on a real board: a table's rows that are not archived were called left out, because
	// the rows were asked for on the archived side alone. One row of each side.
	made.tables.addRow({ id: "r", table: "t", cells: {} }, ada(21), "r")
	made.tables.addRow({ id: "r_old", table: "t", cells: {} }, ada(22), "r_old")
	made.tables.editRow("r_old", "archived", false, true, ada(23), "r_old2")
	// SEEN on a real board: a retracted message was called a failed read; it reads as gone by design
	made.messages.post(
		{ id: "m_gone", homeType: "issue", home: "a", body: "Oops" },
		ada(24),
		"m_gone",
	)
	made.messages.edit("m_gone", "archived", false, true, ada(25), "m_gone2")
	return { sql, made }
}

describe("what goes with a message yet to be sent", () => {
	it.effect("is said when it cannot be read, though a read takes it for plain words", () =>
		Effect.gen(function* () {
			const { sql, made } = workspace()
			made.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi" }, ada(30))
			const good = memory()
			assert.deepStrictEqual((yield* rehearse(good, made.backup(), 100)).findings, [])
			sql.run('UPDATE code_sessions SET sent_with = \'{"kira":{"kind":"unheard of"}}\'')
			assert.deepStrictEqual(
				made.hosted.unstarted(5).map((each) => each.sentWith),
				[null],
			)
			const { findings } = yield* rehearse(memory(), made.backup(), 100)
			assert.deepStrictEqual(
				findings.map((each) => [each.read, each.of]),
				[["sent with", "code_sessions chat_00000001"]],
			)
		}),
	)
})

describe("a deploy rehearsed against a backup", () => {
	it.effect(
		"reads private suggestions and check-ins as each bot's owner, even for shared bots",
		() =>
			Effect.gen(function* () {
				const { sql, made } = workspace()
				const ben = person("ben@example.com", 30)
				made.people.invite(ben.by, ada(29))
				made.people.join(ben.by, "Ben", ben)
				const rex = `agent_${"b".repeat(32)}`
				const pal = `agent_${"d".repeat(32)}`
				for (const [id, name] of [
					[rex, "Rex"],
					[pal, "Pal"],
				] as const) {
					made.hosted.make({ id, name, emoji: "🦊", instructions: "" }, ben, null)
					made.hosted.made(id, { agent: `host_${name}`, vault: `v_${name}`, keyDigest: name }, 31)
				}
				made.hosted.edit(pal, { shared: true }, ben)
				assert.throws(() => made.botSuggestions.of(pal, ada(32)), REFUSALS.NotFound)
				assert.throws(() => made.botSuggestions.checkIn(pal, ada(32)), REFUSALS.NotFound)
				made.botSuggestions.setCheckIn(MAX, true, "UTC", ada(33))
				made.botSuggestions.setCheckIn(pal, true, "UTC", ben)
				const bots = [MAX, rex, pal]
				for (const bot of bots) {
					made.botSuggestions.suggestTask(
						{
							id: bot,
							what: "Read the plan",
							cron: "0 10 * * *",
							timezone: "UTC",
							why: "It changes daily.",
						},
						{ by: bot, kind: "agent", for: bot === MAX ? ADA : ben.by, door: "mcp", at: 34 },
					)
				}
				assert.deepStrictEqual((yield* rehearse(memory(), made.backup(), 100)).findings, [])

				sql.run("UPDATE bot_suggestions SET kind = 'unknown'")
				sql.run("UPDATE main_bots SET task = 'unknown'")
				const { findings } = yield* rehearse(memory(), made.backup(), 100)
				assert.sameMembers(
					findings.map(({ read, of }) => `${read} ${of}`),
					bots.flatMap((bot) => [
						`BotSuggestions hosted_bots ${bot}`,
						`BotCheckIn hosted_bots ${bot}`,
					]),
				)
			}),
	)

	it.effect("reads a teammate's retired bots without opening their live settings", () =>
		Effect.gen(function* () {
			const sql = memory()
			const made = makeBoard(sql)
			const ben = person("ben@example.com", 3)
			made.people.join(ADA, "Ada", ada(1))
			made.people.invite(ben.by, ada(2))
			made.people.join(ben.by, "Ben", ben)
			made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ben, null)
			made.disconnectBot(MAX, ben)
			assert.deepStrictEqual((yield* rehearse(memory(), made.backup(), 100)).findings, [])
			sql.run("UPDATE hosted_bots SET emoji = ''")
			const { findings } = yield* rehearse(memory(), made.backup(), 100)
			assert.include(
				findings.map((finding) => finding.read),
				"HostedBotsRetired",
			)
		}),
	)

	it.effect(
		"rehearses the current download and rejects a missing trailer without leaving rows",
		() =>
			Effect.gen(function* () {
				const { sql, made } = workspace()
				const outgoing = backupLines(sql)
				const lines: Array<string> = []
				try {
					for (let part = outgoing.next(); part !== undefined; part = outgoing.next()) {
						lines.push(...part.trimEnd().split("\n"))
					}
				} finally {
					outgoing.close()
				}
				const target = memory()
				const failed = yield* rehearse(target, lines.slice(0, -1), 100)
				assert.strictEqual(failed.reads, 0)
				assert.strictEqual(failed.findings[0]?.read, "restore")
				assert.deepStrictEqual(
					yield* rehearse(target, lines, 100),
					yield* rehearse(memory(), made.backup(), 100),
				)
			}),
	)

	it.effect("reads everything a made-up workspace holds, and finds nothing wrong", () =>
		Effect.gen(function* () {
			const { made } = workspace()
			const { reads, findings } = yield* rehearse(memory(), made.backup(), 100)
			assert.deepStrictEqual(findings, [])
			// the memory doc is in it, and was read: only not looked for in the list of docs
			assert.isDefined(made.docs.memory(CLAUDE))
			// and the inbox that was read held the notice of a task that stopped by itself
			const copy = makeBoard(memory())
			copy.restore(made.backup())
			// the notice of an issue's session that did not start is of a cause the inbox no
			// longer keeps: its row restores, and its entry does not list
			assert.deepStrictEqual(
				copy.notices
					.inbox(ADA)
					.entries.map((entry) => `${entry.subjectType} ${entry.path} ${entry.reason}`),
				[`bot /bots/yours/${MAX} bot_said`],
			)
			// each record was read by itself, beside the lists
			assert.isAbove(reads, 60)
		}),
	)

	it.effect(
		"compares a saved canvas with the version shown and reports an unreadable comparison",
		() =>
			Effect.gen(function* () {
				const { sql, made } = workspace()
				for (const [at, value] of [
					[81, "#eee"],
					[82, "#333"],
				] as const) {
					made.designs.edit(
						"f",
						0,
						[{ _tag: "SetToken", id: "set" + at, token: "color-brand", value }],
						ada(at),
					)
				}
				assert.deepStrictEqual((yield* rehearse(memory(), made.backup(), 100)).findings, [])
				const previous = made.designs.history("f").find((version) => !version.shown)
				assert.isDefined(previous)
				sql.run(
					"UPDATE design_versions SET canvas = '{}' WHERE file = 'f' AND mark = ?",
					previous.mark,
				)
				const { findings } = yield* rehearse(memory(), made.backup(), 100)
				assert.isTrue(
					findings.some((finding) => finding.read === "DesignCompare" && finding.of === "docs f"),
				)
			}),
	)

	it.effect("names the read, the table and the id of a row this code cannot read", () =>
		Effect.gen(function* () {
			const { sql, made } = workspace()
			// a status no code knows: as a row written by code that is gone would be
			sql.run("UPDATE issues SET status = 'someday' WHERE id = 'a'")
			const { findings } = yield* rehearse(memory(), made.backup(), 100)
			const said = findings.map((finding) => `${finding.read}: ${finding.of}`)
			assert.include(said, "IssueGet: issues a (number 1)")
			assert.include(said, "door get: issues a (number 1)")
			// why names the field, and never what the row holds
			assert.isFalse(findings.some((finding) => finding.why.includes("someday")))
			// the row that reads is not blamed for the one that doesn't
			assert.notInclude(said, "IssueGet: issues b (number 2)")
			assert.isTrue(
				findings.some((finding) => finding.read === "IssueGet" && finding.why.includes("status")),
			)
		}),
	)

	it.effect("says so when the backup holds no one to read as", () =>
		Effect.gen(function* () {
			const { findings } = yield* rehearse(memory(), makeBoard(memory()).backup(), 100)
			assert.deepStrictEqual(findings, [{ read: "restore", of: "people", why: "no one is in it" }])
		}),
	)
})
