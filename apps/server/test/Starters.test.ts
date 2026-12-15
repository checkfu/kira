import { localSafe } from "@kira/board/AutomationLocal"
import { makeBoard } from "@kira/board/Board"
import type { Board } from "@kira/board/Board"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import type * as Schema from "effect/Schema"
import { TestClock } from "effect/testing"
import { DatabaseSync } from "node:sqlite"
import { recipeDefinition, RECIPES } from "../../app/src/AutomationRecipes.ts"
import type { Recipe } from "../../app/src/AutomationRecipes.ts"
import { makeLocalRunner } from "../src/AutomationLocalRunner.ts"

// Every starter a new automation can begin from, as its gallery fills it in: saved, turned on, and
// started by the thing it says it waits for. One of Kira's own actions then runs here to its end,
// with what it was to do done; one that asks a bot is put as the agent service is sent it.

const ADA = "ada@example.com"
const BEA = "bea@example.com"
const BOT = `agent_${"c".repeat(32)}`
const HEAD = "a".repeat(40)
const HOUR = 60 * 60_000
const START = Date.UTC(2026, 11, 14, 8)
const ada = (at: number) => person(ADA, START + at)
const FILLED = { channel: "launch", label: "lbl_bug", person: BEA, priority: "high" }

const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => work(),
	}
}

/** A workspace with what the starters speak of, and this one on. */
const turnedOn = (recipe: Recipe) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.people.invite(BEA, ada(1))
	board.people.join(BEA, "Bea", person(BEA, START + 1))
	board.bots.connect(BOT, "Claude", ada(2))
	board.channels.create({ id: "chn_1", title: "launch" }, ada(2), "c1")
	board.labels.create({ id: "lbl_bug", name: "Bug" }, ada(2), "l1")
	board.projects.create({ id: "p1", title: "Web" }, ada(2), "p1")
	board.projects.edit("p1", "repo", null, "https://github.com/acme/web", ada(2), "p1r")
	board.projects.edit("p1", "lead", null, BEA, ada(2), "p1l")
	board.issues.file({ id: "i1", title: "One", project: "p1", status: "in_progress" }, ada(3), "i1")
	board.issues.file({ id: "i2", title: "Part", parent: "i1", status: "todo" }, ada(3), "i2")
	board.automations.create({ id: "a1", title: recipe.name }, ada(4), "a1")
	const definition = recipeDefinition(recipe, BOT, "UTC", FILLED)
	const saved = board.automations.saveDraft("a1", 0, definition, ada(5), "d1")
	assert.deepStrictEqual(saved.problems, [], recipe.name)
	board.automations.turnOn("a1", 1, saved.digest, {}, ada(6), "on")
	assert.isTrue(board.automations.get("a1")?.on, recipe.name)
	return { board, definition }
}

const urgent = (board: Board) => {
	board.slas.keep({ id: "s1", project: null, conditions: [], to: "done", hours: 4 }, ada(10), "sla")
	board.issues.file({ id: "late", title: "Down", assignee: BEA }, ada(20), "late")
}
const done = (board: Board, issue: string) => {
	const was = board.issues.get(issue)?.status ?? "todo"
	board.issues.edit(issue, "status", was, "done", ada(20), `done:${issue}`)
}
const failing = (board: Board, at: number) =>
	board.errors.seen([
		{
			source: "api",
			release: `v${at}`,
			name: "TypeError",
			message: "no",
			text: "",
			stack: "at a (a.js:1:1)",
			at: START + at,
		},
	])

/** What was said in a thread, or on a channel. */
const said = (on: "issue" | "project" | "channel", id: string) => (board: Board) =>
	board.messages.thread(on, id).map((message) => message.body)

interface Happens {
	readonly comes: (board: Board) => void
	/** what is there after, and what it should be */
	readonly leaves?: (board: Board) => Schema.Json | undefined
	readonly as?: Schema.Json
}

/** What each starter waits for, done as it really comes about; and what it then leaves behind. */
const HAPPENS = {
	"assigned-in-progress": {
		comes: (board) => void board.issues.edit("i2", "assignee", null, BEA, ada(20), "give"),
		leaves: (board) => board.issues.get("i2")?.status,
		as: "in_progress",
	},
	"sla-soon": {
		comes: (board) => {
			urgent(board)
			board.slas.tend(START + 20 + 3 * HOUR)
		},
		leaves: said("issue", "late"),
		as: [`@${BEA} three quarters of the time this issue's SLA gives it has gone.`],
	},
	"sla-breached": {
		comes: (board) => {
			urgent(board)
			board.slas.tend(START + 20 + 4 * HOUR)
		},
		leaves: said("channel", "chn_1"),
		as: ["KIR-3 is past its SLA (Done within 4 hours): Down"],
	},
	"done-in-channel": {
		comes: (board) => done(board, "i1"),
		leaves: said("channel", "chn_1"),
		as: ["KIR-1 is done: One"],
	},
	"label-assigns": {
		comes: (board) =>
			void board.issues.file({ id: "i3", title: "Bug", labels: ["lbl_bug"] }, ada(20), "i3"),
		leaves: (board) => [
			board.issues.get("i3")?.assignee ?? null,
			board.issues.get("i3")?.priority ?? null,
		],
		as: [BEA, "high"],
	},
	"urgent-in-channel": {
		comes: (board) =>
			void board.issues.file({ id: "i3", title: "Down", priority: "urgent" }, ada(20), "i3"),
		leaves: said("channel", "chn_1"),
		as: [`@${BEA} An urgent issue was filed: KIR-3 Down`],
	},
	"parent-done": { comes: (board) => done(board, "i2") },
	"sub-issues-done": { comes: (board) => done(board, "i1") },
	unblocked: { comes: (board) => done(board, "i1") },
	"project-update": {
		comes: (board) => {
			const was = board.projects.get("p1")?.status ?? "backlog"
			board.projects.edit("p1", "status", was, "completed", ada(20), "over")
		},
		leaves: said("project", "p1"),
		as: [`@${BEA} This project's status changed. Say why here.`],
	},
	"doc-in-channel": {
		comes: (board) => void board.docs.create({ id: "doc_1", title: "Plan" }, ada(20), "doc"),
		leaves: said("channel", "chn_1"),
		as: ["Ada made [a new doc](/doc/doc_1)."],
	},
	"session-in-review": {
		comes: (board) => {
			board.code.host(
				{ id: "h1", title: "Fix it", prompt: "Fix it", model: "m", project: "p1", issue: "i1" },
				ada(10),
				"h1",
			)
			board.code.attach("h1", "run_1", ada(11), "at")
			board.code.stood("h1", "working", START + 20)
			board.code.finished("h1", START + 40, "finished")
		},
		leaves: (board) => [board.issues.get("i1")?.status ?? null, ...said("issue", "i1")(board)],
		as: ["in_review", "Its coding session ended: [Fix it](/code/h1)"],
	},
	"check-failed": {
		comes: (board) => {
			board.pullRequests.seen(
				{
					repo: "acme/web",
					number: 7,
					title: "Make it work",
					url: "https://github.com/acme/web/pull/7",
					state: "open",
					body: "Fixes KIR-1",
					branch: "feature",
					head: HEAD,
				},
				START + 20,
			)
			board.pullRequests.checked(
				{
					repo: "acme/web",
					sha: HEAD,
					name: "test",
					status: "completed",
					conclusion: "failure",
					url: "https://github.com/acme/web/runs/1",
				},
				START + 30,
			)
		},
		leaves: said("issue", "i1"),
		as: ["test failed on [Make it work](https://github.com/acme/web/pull/7)."],
	},
	"error-to-fix": { comes: (board) => failing(board, 20) },
	"error-back": {
		comes: (board) => {
			const deployed = (at: number) =>
				board.deploys.seen([
					{ worker: "api", version: `v${at}`, tag: "", message: "", at: START + at },
				])
			deployed(20)
			failing(board, 20)
			const [group] = board.errors.list()
			board.errors.edit(group?.id ?? "", "state", "open", "resolved", ada(30), "ok")
			// a later release has it again
			deployed(40)
			failing(board, 40)
		},
	},
	"daily-summary": { comes: (board) => void board.automations.tendSchedules(START + 26 * HOUR) },
	"weekly-digest": {
		comes: (board) => void board.automations.tendSchedules(START + 8 * 24 * HOUR),
	},
	"webhook-issue": {
		comes: (board) =>
			void board.automations.delivered(
				"a1",
				{ _tag: "Carried", digest: "d1" },
				JSON.stringify({ title: "From outside" }),
				START + 20,
			),
	},
} satisfies { readonly [id: string]: Happens }

describe("the starters a new automation can begin from", () => {
	it("are each one of these", () => {
		assert.deepStrictEqual(Object.keys(HAPPENS).toSorted(), RECIPES.map(({ id }) => id).toSorted())
	})

	const happens = new Map<string, Happens>(Object.entries(HAPPENS))
	for (const recipe of RECIPES) {
		it.effect(`${recipe.name}: saves, turns on, and does what it says`, () =>
			Effect.gen(function* () {
				const { board, definition } = turnedOn(recipe)
				const { comes, leaves, as } = happens.get(recipe.id) ?? assert.fail(recipe.id)
				comes(board)
				const [run, ...more] = board.automations.runs("a1")
				assert.deepStrictEqual(more, [])
				assert.strictEqual(run?.state, "queued")
				if (!localSafe(definition)) {
					// a bot's: what the agent service is sent is whole, with nothing found wrong in it
					const [sending] = board.automations.work().send
					assert.isDefined(sending)
					assert.isTrue(sending !== undefined && "graph" in sending.translated)
					return
				}
				yield* TestClock.setTime(START + 5 * HOUR)
				yield* makeLocalRunner(board).pass
				const ended = board.automations.run(run?.id ?? "")
				assert.deepStrictEqual([ended?.endedHow, ended?.why], ["done", null])
				assert.deepStrictEqual(leaves?.(board), as)
			}),
		)
	}
})
