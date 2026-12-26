import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { rows } from "../src/Sql.ts"
import type { Bind, Sql } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What is asked after every change, by every page or at every webhook reads the rows it is of, however
// much the workspace holds: a database bills each row read, and one long read holds up everybody.

const ADA = "ada@example.com"
const NOW = 1_800_000_000_000
const Step = Schema.Struct({ detail: Schema.String })

/** The tables that grow for as long as a workspace is used. */
const GROWS = [
	"changes",
	"messages",
	"issues",
	"code_sessions",
	"said",
	"notices",
	"notice_causes",
	"bot_mentions",
	"bot_group_turns",
	"bot_conversation_runs",
	"code_changes",
]
/** An index of only the few rows a question is about: read whole, it is still short. */
const SHORT = [
	"code_sessions_going",
	"code_sessions_shown",
	"bot_group_turns_waiting",
	"code_changes_open",
]

/** A board that keeps each statement asked of it with what it was asked with. */
const watched = () => {
	const sql = memory()
	let asked: Array<{ readonly query: string; readonly binds: ReadonlyArray<Bind> }> = []
	const spy: Sql = {
		all: (query, ...binds) => {
			asked.push({ query, binds })
			return sql.all(query, ...binds)
		},
		run: (query, ...binds) => sql.run(query, ...binds),
		atomically: (work) => sql.atomically(work),
	}
	const board = makeBoard(spy)
	/** The steps of the plans of all that `ask` asks. */
	const stepsOf = (ask: () => void): ReadonlyArray<string> => {
		asked = []
		ask()
		return asked.flatMap(({ query, binds }) =>
			rows(sql, Step, `EXPLAIN QUERY PLAN ${query}`, ...binds).map(({ detail }) => detail),
		)
	}
	return { board, stepsOf }
}

/** The steps that read a growing table whole, by its own name or the name a query gives it. */
const whole = (steps: ReadonlyArray<string>, names: ReadonlyArray<string>) =>
	steps.filter(
		(step) =>
			names.some((name) => step === `SCAN ${name}` || step.startsWith(`SCAN ${name} `)) &&
			!SHORT.some((index) => step.endsWith(` ${index}`)),
	)

describe("a workspace that holds a lot", () => {
	const { board, stepsOf } = watched()
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.projects.create({ id: "p", title: "Launch" }, person(ADA, 2), "p")
	board.issues.file({ id: "a", title: "Plan", project: "p" }, person(ADA, 3), "a")
	board.docs.create({ id: "d", title: "Notes", text: "" }, person(ADA, 3), "d")
	board.push.turnOn(
		{
			id: "phone",
			endpoint: "https://push.example/a",
			p256dh: "p",
			auth: "a",
			label: "",
			details: false,
		},
		person(ADA, 4),
	)

	const asks: ReadonlyArray<readonly [string, () => void, ReadonlyArray<string>]> = [
		["what a change moved", () => board.moved(), []],
		// (the last day's causes are walked from the newest, to the first line older than that)
		["what a device is to be told", () => board.push.due(NOW, () => []), ["n", "c"]],
		["runs going on the host", () => board.code.live(200), []],
		["the next deadline", () => board.code.nextDeadline(), []],
		["starts that were never answered", () => board.code.unreached(NOW), []],
		["files no session takes", () => board.code.nextHeldDue(), []],
		["bytes nothing points at", () => board.files.sweep(NOW), []],
		["what archived sessions showed", () => board.code.shownGone(), []],
		["sessions on machines", () => board.code.liveOnMachines(), ["s"]],
		["limits not told", () => board.spendLimits.untold(10), []],
		["chats at work", () => board.hosted.atWork(NOW), ["s"]],
		["chats that wait", () => board.botSites.waiting(), ["s"]],
		["messages that can go", () => board.codeWaiting.chatsToSend(50), ["s"]],
		["what a limit left", () => board.botBudgets.leftOver(NOW), ["n", "s"]],
		["mentions held", () => board.botMentions.heldUntold(1), ["n"]],
		["bots named", () => board.tasks.namedDue(NOW), ["n"]],
		["issues given to bots", () => board.delegations.due(NOW), ["i", "c"]],
		["issues with a time", () => board.slas.nextDue(), []],
		["conversations to learn from", () => board.botLearning.nextDue(), ["s", "w"]],
		["messages waiting in groups", () => board.botGroups.ready(NOW), ["t"]],
		["designs to draw", () => board.designThumbs.due(), ["docs"]],
		["pull requests to read", () => board.github.nextRead(), ["c"]],
		["runs long over", () => board.conversationRuns.prune(NOW), []],
		["where a page was talked about", () => board.messages.naming("/code/x", 20, ADA), []],
		["issues that link to a page", () => board.issues.linkingTo("/doc/x"), []],
		["one doc", () => board.docs.get("d"), ["docs", "d"]],
		["the row a doc is on", () => board.docs.rowOver("d"), ["docs", "d"]],
		["docs that link to a doc", () => board.docs.linkingTo("d"), ["docs", "d"]],
		["docs that name an issue", () => board.docs.list({ mentions: 1 }), ["docs"]],
		["docs with some words", () => board.docs.list({ text: "notes" }), ["docs"]],
		["a search of docs", () => board.docs.found("notes", true), ["docs"]],
		["an issue's docs", () => board.docs.list({ issue: "a", archived: true }), ["docs", "d"]],
		["what a person starred", () => board.stars.of(ADA), ["docs", "d"]],
		["talk of projects", () => board.messages.projectThreads(), []],
		["the session that went on from one", () => board.code.wentOnIn("s"), []],
	]
	it.each(asks)("reads no whole table for %s", (_name, ask, called) => {
		assert.deepStrictEqual(whole(stepsOf(ask), [...GROWS, ...called]), [])
	})

	it("counts who was named in a channel from the reader's own notices, not from every message", () => {
		assert.deepStrictEqual(
			stepsOf(() => board.channels.list(ADA)).filter((step) =>
				step.includes("notice_causes_source"),
			),
			[],
		)
	})

	it("reads the newest issues by their number and stops, not sorting all there are", () => {
		for (const order of ["newest", "oldest"] as const) {
			const steps = stepsOf(() => board.issues.list({}, { take: 50, order }))
			assert.deepStrictEqual(
				steps.filter((step) => step.includes("FOR ORDER BY") || step.includes("issues_counts")),
				[],
			)
		}
	})

	it("counts a page's sub-issues by their parents, and reads times by those that have one", () => {
		for (const [ask, index] of [
			[() => board.issues.list({}, { take: 50 }), "issues_parent"],
			[() => board.slas.nextDue(), "issues_sla"],
			[() => board.delegations.due(NOW), "issues_delegated"],
			[() => board.code.live(200), "code_sessions_going"],
			[() => board.hosted.atWork(NOW), "code_sessions_standing"],
			[() => board.code.liveOnMachines(), "code_sessions_machine"],
		] as const) {
			assert.isTrue(
				stepsOf(ask).some((step) => step.includes(` ${index} `)),
				index,
			)
		}
	})

	it("reads a list from the index that holds its order or its count, and what was spent by when", () => {
		for (const [ask, index] of [
			[
				() => board.automations.runsListed({}, { take: 50 }, person(ADA, NOW)),
				"automation_runs_listed",
			],
			[
				() => board.projects.list({}, { take: 50 }),
				"issues_project (project=? AND archived=? AND status_rank",
			],
			[() => board.messages.find("plan", 20, ADA), "messages_newest"],
			[
				() => board.usage({ period: "month", by: "bot" }, person(ADA, NOW)),
				"automation_runs_spent",
			],
		] as const) {
			const steps = stepsOf(ask)
			assert.isTrue(
				steps.some((step) => step.includes(index)),
				`${index}: ${steps.join("; ")}`,
			)
		}
		assert.notInclude(
			stepsOf(() => board.automations.runsListed({}, { take: 50 }, person(ADA, NOW))).join("; "),
			"FOR ORDER BY",
		)
	})

	it("reads the newest doc versions without sorting the full history", () => {
		const plan = stepsOf(() => board.docs.versions("d", 50)).join("; ")
		assert.include(plan, "SEARCH doc_versions")
		assert.notInclude(plan, "TEMP B-TREE")
	})

	it("finds the next run of an automation among those that wait, not all it ever ran", () => {
		assert.deepStrictEqual(
			stepsOf(() => board.automations.work()).filter((step) =>
				step.includes("automation_runs_by_automation"),
			),
			[],
		)
	})
})
