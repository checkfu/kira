import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { RpcTest } from "effect/rpc"
import { LINES_A_PAGE } from "../src/Activity.ts"
import { Api } from "../src/Api.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { MESSAGES_A_PAGE } from "../src/Messages.ts"
import type { Edge } from "../src/Messages.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A history and a thread are kept for good, so an issue's page reads them a page at a time: a busy
// issue costs what a quiet one does.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MINUTE = 60_000
const LONG = "A long description. ".repeat(500)

const AS_ADA = { headers: { [ACTOR_HEADER]: ADA } }

const clientOf = (board: Board) =>
	Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
		Effect.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS)))),
	)

const setUp = (sql = memory()) => {
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.projects.create({ id: "p", title: "Launch" }, person(ADA, 1), "p")
	board.issues.file({ id: "t", title: "Fix", description: "Start." }, person(ADA, 2), "file")
	return board
}

/** An issue whose description two people rewrote in turn: a line each time. */
const rewritten = (board: ReturnType<typeof setUp>, times: number) => {
	let was = "Start."
	for (let at = 0; at < times; at += 1) {
		const now = `${LONG}${at}`
		board.issues.edit(
			"t",
			"description",
			was,
			now,
			person(at % 2 === 0 ? ADA : BEN, (at + 1) * 60 * MINUTE),
			`d${at}`,
		)
		was = now
	}
}

describe("what happened to an issue", () => {
	it.effect(
		"is answered as its newest lines, bounded however busy it was, and the rest on request",
		() =>
			Effect.gen(function* () {
				const board = setUp()
				rewritten(board, 299)
				const whole = board.activity("issue", "t")
				assert.lengthOf(whole, 300)
				const api = yield* clientOf(board)
				const got = yield* api.IssueGet({ number: 1 }, AS_ADA)
				assert.deepStrictEqual(
					got.history.map((line) => line.seq),
					whole.slice(-LINES_A_PAGE).map((line) => line.seq),
				)
				assert.strictEqual(got.earlier, whole.at(-LINES_A_PAGE)?.seq)
				// the texts are long in every line, and the answer still small: the issue's own words once
				assert.isTrue(got.history.every((line) => line.cut))
				assert.isAbove(JSON.stringify(whole).length, 5_000_000)
				assert.isBelow(JSON.stringify(got).length, 250_000)

				const read: Array<number> = []
				let before: number | null = got.earlier
				while (before !== null) {
					const page = yield* api.ActivityPage({ type: "issue", id: "t", before }, AS_ADA)
					assert.isAtMost(page.history.length, LINES_A_PAGE)
					read.unshift(...page.history.map((line) => line.seq))
					before = page.earlier
				}
				assert.deepStrictEqual(
					[...read, ...got.history.map((line) => line.seq)],
					whole.map((line) => line.seq),
				)
				assert.isFalse(
					(yield* api.ActivityPage({ type: "issue", id: "t", before: 9 }, AS_ADA)).history[0]?.cut,
				)
			}),
	)

	it("is all of it, with nothing before, where there is no more than a page", () => {
		const board = setUp()
		rewritten(board, LINES_A_PAGE - 1)
		const page = board.activityPage("issue", "t", null)
		assert.lengthOf(page.history, LINES_A_PAGE)
		assert.strictEqual(page.earlier, null)
	})

	it("shows what an import brought in as one line, as the whole does, on whichever page it falls", () => {
		const board = setUp()
		const brought = { ...person(ADA, 5), door: "import" as const }
		board.issues.import({ id: "i", title: "Old", status: "todo", filedAt: 3 }, brought, "i")
		board.issues.edit("i", "status", "todo", "done", { ...brought, at: 6 }, "i1")
		board.issues.edit("i", "status", "done", "todo", person(ADA, 7), "i2")
		assert.deepStrictEqual(
			board.activityPage("issue", "i", null).history.map((line) => line.seq),
			board.activity("issue", "i").map((line) => line.seq),
		)
		assert.lengthOf(board.activityPage("issue", "i", null).history, 2)
	})

	it("names a milestone as it was called at each line, though it was named on an earlier page", () => {
		const board = setUp()
		board.milestones.create({ id: "m", project: "p", name: "Beta" }, person(ADA, 3), "m")
		for (let at = 0; at < LINES_A_PAGE + 5; at += 1) {
			board.projects.edit(
				"p",
				"title",
				at === 0 ? "Launch" : `L${at}`,
				`L${at + 1}`,
				person(ADA, 10 + at),
				`l${at}`,
			)
		}
		board.milestones.edit("m", "target", null, 20_261_231, person(ADA, 100), "m1")
		board.milestones.edit("m", "name", "Beta", "Gold", person(ADA, 101), "m2")
		const { history, earlier } = board.activityPage("project", "p", null, "with milestones")
		assert.isNotNull(earlier)
		assert.deepStrictEqual(
			history.flatMap((line) => (line.type === "milestone" ? [line.called] : [])),
			["Beta", "Gold"],
		)
	})
})

describe("activity through the door", () => {
	const call: DoorCall = {
		actor: person(ADA, 10_000, "mcp"),
		link: (path) => path,
		newId: (type) => type,
	}

	it("reads at most one extra change in either direction and keeps long descriptions whole", () => {
		const sql = memory()
		let changes = 0
		const board = setUp({
			...sql,
			all: (query, ...binds) => {
				const rows = sql.all(query, ...binds)
				changes += rows.filter(
					(row) => typeof row === "object" && row !== null && "seq" in row && "was" in row,
				).length
				return rows
			},
		})
		rewritten(board, 250)
		const { activity } = makeDoor(board)
		const read = (after?: number) => {
			changes = 0
			const page = activity({ issue: "KIR-1", after, take: 1 }, call)
			assert.lengthOf(page.lines, 1)
			assert.isAtMost(changes, 2)
			return page
		}
		const latest = read()
		assert.isFalse(latest.more)
		assert.strictEqual(latest.lines[0]?.from, `${LONG}248`)
		assert.strictEqual(latest.lines[0]?.to, `${LONG}249`)
		const first = read(0)
		assert.isTrue(first.more)
		assert.strictEqual(first.lines[0]?.did, "filed the issue")
		assert.strictEqual(read(first.position).lines[0]?.to, `${LONG}0`)
	})

	it("collapses imports across pages and keeps each link's name and outside flag at both ends", () => {
		const board = setUp()
		const brought = person(ADA, 3, "import")
		board.issues.import({ id: "i", title: "Old", status: "todo", filedAt: 2 }, brought, "i")
		board.issues.edit("i", "status", "todo", "done", brought, "done")
		const link = {
			sourceType: "issue",
			source: "i",
			kind: "refs",
			targetType: "project",
			target: "p",
		} as const
		board.links.link(link, { ...person(ADA, 4), outside: true }, "join")
		board.links.unlink(link, person(ADA, 5), "leave")
		const { activity } = makeDoor(board)
		const first = activity({ issue: "KIR-2", after: 0, take: 1 }, call)
		assert.isTrue(first.more)
		assert.strictEqual(first.lines[0]?.did, "filed the issue")
		const issue = activity({ issue: "KIR-2", after: first.position, take: 2 }, call)
		const project = activity({ project: "Launch", take: 2 }, call)
		for (const [page, name] of [
			[issue, "Launch"],
			[project, "KIR-2"],
		] as const) {
			assert.isFalse(page.more)
			assert.deepStrictEqual(
				page.lines.map((line) => [line.did, line.outside]),
				[
					[`linked: relates ${name}`, true],
					[`unlinked: relates ${name}`, false],
				],
			)
		}
		assert.strictEqual(issue.position, project.position)
	})
})

describe("a record's thread", () => {
	const say = (
		board: ReturnType<typeof setUp>,
		id: string,
		at: number,
		more: { parent?: string; home?: string; homeType?: "issue" | "doc" } = {},
	) =>
		board.messages.post(
			{
				id,
				homeType: more.homeType ?? "issue",
				home: more.home ?? "t",
				body: id,
				...(more.parent === undefined
					? more.homeType === "doc"
						? { spot: { quote: "One", at: 0 } }
						: {}
					: { parent: more.parent }),
			},
			person(ADA, at),
			id,
		)
	const ids = (page: { readonly messages: ReadonlyArray<{ readonly id: string }> }) =>
		page.messages.map(({ id }) => id)

	it("is read a page of conversations at a time, each whole, one spoken in lately on the first", () => {
		const board = setUp()
		const count = MESSAGES_A_PAGE * 2 + 5
		for (let at = 0; at < count; at += 1) {
			say(board, `m${at}`, 100 + at)
		}
		say(board, "reply", 1000, { parent: "m0" })
		const read: Array<ReadonlyArray<string>> = []
		let before: Edge | null = null
		do {
			const page = board.messages.threadPage("issue", "t", before, null)
			read.push(ids(page))
			before = page.next
		} while (before !== null)
		assert.deepStrictEqual(
			read.map((page) => page.length),
			[MESSAGES_A_PAGE + 1, MESSAGES_A_PAGE, 5],
		)
		assert.deepStrictEqual(read[0]?.slice(0, 2), ["m0", `m${count - MESSAGES_A_PAGE + 1}`])
		assert.strictEqual(read[0]?.at(-1), "reply")
		assert.sameMembers(read.flat(), ids({ messages: board.messages.thread("issue", "t") }))
	})

	it("has the conversation a link names on its first page, and every open comment of a doc", () => {
		const board = setUp()
		board.docs.create({ id: "d", title: "Plan", text: "One.\n" }, person(ADA, 3), "d")
		for (let at = 0; at < MESSAGES_A_PAGE + 10; at += 1) {
			say(board, `m${at}`, 100 + at)
			say(board, `c${at}`, 100 + at, { homeType: "doc", home: "d" })
			if (at !== 2) {
				board.messages.edit(`c${at}`, "resolved", false, true, person(ADA, 200 + at), `r${at}`)
			}
		}
		say(board, "answer", 150, { parent: "m1" })
		assert.notInclude(ids(board.messages.threadPage("issue", "t", null, null)), "m0")
		assert.include(ids(board.messages.threadPage("issue", "t", null, "m0")), "m0")
		const doc = board.messages.threadPage("doc", "d", null, null)
		assert.include(ids(doc), "c2")
		assert.notInclude(ids(doc), "c1")
		assert.lengthOf(doc.messages, MESSAGES_A_PAGE + 1)
	})

	it("pages past open annotations and a named reply without repeating either conversation", () => {
		const board = setUp()
		const doc = { homeType: "doc", home: "d" } as const
		board.docs.create({ id: "d", title: "Plan", text: "One.\n" }, person(ADA, 3), "d")
		for (let i = 0; i <= MESSAGES_A_PAGE; i++) {
			say(board, `open${i}`, i + 100, doc)
		}
		say(board, "answer", 200, { ...doc, parent: "open0" })
		const open = board.messages.threadPage("doc", "d", null, null)
		assert.lengthOf(open.messages, MESSAGES_A_PAGE + 2)
		assert.strictEqual(open.next, null)

		for (let i = 0; i < MESSAGES_A_PAGE + 2; i++) {
			say(board, `done${i}`, i + 300, doc)
			board.messages.edit(`done${i}`, "resolved", false, true, person(ADA, i + 400), `r${i}`)
		}
		say(board, "named", 300, { ...doc, parent: "done0" })
		const first = board.messages.threadPage("doc", "d", null, "named")
		assert.includeMembers(ids(first), [...ids(open), "done0", "named"])
		assert.isNotNull(first.next)
		const last = board.messages.threadPage("doc", "d", first.next, "named")
		assert.deepStrictEqual(ids(last), ["done1"])
		assert.strictEqual(last.next, null)
	})
})
