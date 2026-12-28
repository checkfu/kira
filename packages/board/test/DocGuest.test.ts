import { Option } from "effect"
import type { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { keysShown } from "../src/DocGuest.ts"
import type { NewPublicLink } from "../src/PublicLinks.ts"
import type { Actor } from "../src/Values.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What someone outside the workspace is given of a doc: its words, pictures and charts as they were
// when a member shared it, and nothing that leads further in.

const ADA = "ada@example.com"
const at = (file: string) => `/f/${file}`
const chart = (asked: Readonly<Record<string, Schema.Json>>) =>
	`\`\`\`kira-chart\n${JSON.stringify(asked)}\n\`\`\``
const STATUS = chart({ title: "By status", view: "lake_issues", group: "status" })
const digest = (id: string) => id.slice(-1).repeat(64)

const rex = (outside: boolean, when: number): Actor => ({
	by: "agent_rex",
	kind: "agent",
	for: ADA,
	door: "mcp",
	at: when,
	...(outside ? { outside: true } : {}),
})

const start = (text: string, by: Actor = person(ADA, 5)) => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.issues.file({ id: "i1", title: "Secret plan" }, person(ADA, 2), "k1")
	board.docs.create({ id: "doc_a", title: "Status", text }, by, "k2")
	const link = (id: string, given: Partial<NewPublicLink> = {}): NewPublicLink => ({
		id,
		digest: digest(id),
		item: { kind: "doc", id: "doc_a" },
		version: null,
		expiresAt: null,
		site: "https://kira.example",
		confirmed: null,
		keys: null,
		...given,
	})
	const share = (id: string, given: Partial<NewPublicLink> = {}, when = 10) => {
		board.publicLinks.make(link(id, given), person(ADA, when))
	}
	const seen = (id: string, now = 20) =>
		Option.getOrUndefined(board.publicLinks.view(digest(id), now, at))?.body ?? "nothing"
	return { sql, board, share, seen }
}

describe("a doc shared with someone outside", () => {
	it("loads no picture from another site: it is a link that names the site", () => {
		const { share, seen } = start(
			[
				"![A chart](https://charts.example/a.png?words=private)",
				"![](https://plain.example/b.png)",
				"![Ours](https://kira.example/api/logo/private.elsewhere.example)",
			].join("\n\n"),
		)
		share("link_a")
		const body = seen("link_a")
		assert.notInclude(body, "<img")
		assert.include(body, 'href="https://charts.example/a.png?words=private"')
		assert.include(body, "A chart (charts.example)")
		assert.include(body, "Picture (plain.example)")
		assert.notInclude(body, "elsewhere.example")
	})

	it("is its words, and no way further in", () => {
		const { share, seen } = start(
			[
				"# Plan <script>alert(1)</script>",
				"See [the issue](/issue/KIR-1/secret), [the app](https://kira.example/docs) and [the news](https://news.example/a).",
				"Ask @ada@example.com or @agent_0123456789abcdef0123456789abcdef.",
				"[a file](/api/files/file_1)",
				"3. three\n4. four",
				"| a | b |\n| --- | --- |\n| 1 | **2** |",
			].join("\n\n"),
		)
		share("link_a")
		const body = seen("link_a")
		assert.include(body, "Plan &lt;script&gt;")
		assert.notInclude(body, "<script")
		for (const kept of ["the issue", "the app", "a file", "3.", "4.", "<strong>2</strong>"]) {
			assert.include(body, kept)
		}
		assert.include(body, 'href="https://news.example/a"')
		for (const left of ["/issue/", "kira.example", "/api/files", "@example.com", "agent_"]) {
			assert.notInclude(body, left)
		}
		assert.include(body, "@someone")
	})

	it("stays as it was shared until a member brings it up to date", () => {
		const { board, share, seen } = start(`First.\n\n${STATUS}`)
		share("link_a")
		const before = seen("link_a")
		assert.include(before, "Backlog")
		assert.include(before, "First.")
		board.issues.file({ id: "i2", title: "Two" }, person(ADA, 11), "k3")
		const { body } = board.docs.get("doc_a")!
		board.docs.save("doc_a", body, `Second.\n\n${STATUS}`, person(ADA, 12), "k4")
		assert.strictEqual(seen("link_a"), before)
		const mark = () => Option.getOrUndefined(board.publicLinks.mark(digest("a"), 13))
		const first = mark()
		assert.isDefined(first)
		board.publicLinks.refresh(
			"link_a",
			{ site: null, confirmed: null, keys: null },
			person(ADA, 13),
		)
		assert.include(seen("link_a"), "Second.")
		assert.notStrictEqual(mark(), first)
		assert.strictEqual(board.publicLinks.list(14)[0]?.keptAt, 13)
		// turned off, it can't be brought back so
		board.publicLinks.revoke("link_a", person(ADA, 15))
		assert.throws(
			() =>
				board.publicLinks.refresh(
					"link_a",
					{ site: null, confirmed: null, keys: null },
					person(ADA, 16),
				),
			"That isn't here.",
		)
	})

	it("uses the sharing member's today for due date filters", () => {
		const { board, share, seen } = start(
			chart({
				title: "Due today",
				view: "lake_issues",
				bucket: "day",
				when: "due",
				filters: [{ column: "due", op: "since", value: 1 }],
				shape: "table",
			}),
		)
		for (const due of [20_260_705, 20_260_706]) {
			board.issues.file({ id: `i${due}`, title: "Task", due }, person(ADA, 6), `file-${due}`)
		}
		const when = Date.UTC(2026, 6, 6, 2)
		share("link_a", { chartTime: { offset: -240 } }, when)
		const local = seen("link_a", when)
		assert.include(local, "2026-07-05")
		assert.notInclude(local, "2026-07-06")
		board.publicLinks.refresh(
			"link_a",
			{ site: null, confirmed: null, keys: null },
			person(ADA, when + 1),
		)
		const utc = seen("link_a", when + 1)
		assert.include(utc, "2026-07-06")
		assert.notInclude(utc, "2026-07-05")
	})

	it("names nobody in a chart, and says a chart that can't be asked is not shown", () => {
		const { board, share, seen } = start(
			[
				chart({ title: "Whose", view: "lake_issues", group: "assignee" }),
				chart({ title: "Wrong", view: "lake_issues", group: "nope" }),
			].join("\n\n"),
		)
		board.issues.edit("i1", "assignee", null, ADA, person(ADA, 6), "k5")
		share("link_a")
		const body = seen("link_a")
		assert.include(body, "Person 1")
		assert.notInclude(body, ADA)
		assert.notInclude(body, "nope")
		assert.include(body, "A chart is not shown here.")
	})

	it("shows charts a bot chose after reading words from outside only once a member let them", () => {
		const { board, share, seen } = start(`Words.\n\n${STATUS}`, rex(true, 5))
		share("link_a")
		assert.notInclude(seen("link_a"), "By status")
		assert.include(seen("link_a"), "A chart is not shown here.")
		const { body } = board.docs.get("doc_a")!
		share("link_b", { confirmed: body })
		assert.include(seen("link_b"), "By status")
		// what was let is the text that was looked at, and no later one
		board.docs.save("doc_a", body, `Other.\n\n${STATUS}`, rex(true, 12), "k4")
		assert.throws(() => {
			share("link_c", { confirmed: body }, 13)
		}, /changed/iu)
		// a bot that had read nothing from outside needs no one's yes
		const plain = start(STATUS, rex(false, 5))
		plain.share("link_a")
		assert.include(plain.seen("link_a"), "By status")
	})

	it("goes out with what looks like a key only once a member let that very text", () => {
		const key = "sk_test_madeup0123456789"
		const holds = "what looks like a key or a password"
		const { board, share, seen } = start(`Plain.\n\nPayments: **${key}**`)
		const body = () => board.docs.get("doc_a")!.body
		assert.throws(() => share("link_a"), holds)
		// letting its charts be seen is not letting its keys be
		assert.throws(() => share("link_a", { confirmed: body() }), holds)
		assert.strictEqual(seen("link_a"), "nothing")
		const looked = body()
		share("link_a", { keys: looked })
		assert.include(seen("link_a"), key)
		board.docs.save("doc_a", looked, `Later: ${key}`, person(ADA, 12), "k4")
		const refresh = (keys: string | null) => () =>
			board.publicLinks.refresh("link_a", { site: null, confirmed: null, keys }, person(ADA, 13))
		assert.throws(refresh(null), holds)
		assert.throws(refresh(looked), "changed since you looked at the key")
		assert.include(seen("link_a"), "Plain.")
		refresh(body())()
		assert.include(seen("link_a"), "Later:")
		// with the key taken out, nothing is asked
		board.docs.save("doc_a", body(), "Clean.", person(ADA, 14), "k5")
		refresh(null)()
		assert.include(seen("link_a"), "Clean.")
	})

	it("finds what looks like a key wherever a guest would read it, and nowhere else", () => {
		const site = "https://kira.example"
		const id = "doc_01kd5x9m3q7w2e8r4t6y1z5a9b"
		const found = (text: string, title = "Status") => keysShown({ title, text }, site)
		const key = "ghp_madeup0123456789abcd"
		for (const text of [
			`Use ${key} here`,
			`- [ ] Use ${key} here`,
			`\`\`\`sh\nls\nexport TOKEN=${key}\n\`\`\``,
			`| Name | Value |\n| --- | --- |\n| Key | ${key} |`,
			`[the board](https://ada:madeup1@board.example/x)`,
		]) {
			const lines = found(text)
			assert.lengthOf(lines, 1, text)
			assert.notInclude(lines.join(), "madeup", text)
		}
		assert.deepStrictEqual(found("Plain.", `Key ${key}`), ["Key …"])
		// what is no guest's to see, and this workspace's own pages
		assert.deepStrictEqual(
			found(
				`[Ours](/doc/${id}) and ${site}/doc/${id}.\n\n![](/api/files/file_01kd5x9m3q7w2e8r4t6y1z5a9b)\n\nAsk @agent_0123456789abcdef0123456789abcdef.`,
			),
			[],
		)
	})

	it("opens nothing once the doc is put away, and reads only the pictures it shows", () => {
		const { board, share, seen } = start(
			"![Shown](/api/files/file_1)\n\n[Other](/api/files/file_2)",
		)
		share("link_a")
		assert.include(seen("link_a"), '<img src="/f/file_1" alt="Shown">')
		assert.isTrue(Option.isNone(board.publicLinks.file(digest("link_a"), "file_2", 20)))
		board.docs.edit("doc_a", "archived", false, true, person(ADA, 15), "k6")
		assert.strictEqual(seen("link_a"), "nothing")
	})
})
