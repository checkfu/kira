import type { Cause } from "@kira/board/Automations"
import { describe, expect, it } from "vitest"
import { startedSaid } from "../src/RunStarted.ts"

// What started a run, in words, from the body its steps are filled from. SEEN: each body below is cut
// from one a real board made.

const NOW = 1_797_360_000_000
const HOUR = 3_600_000
const BOT = `agent_${"c".repeat(32)}`
const actors = [
	{ email: "ada@example.com", name: "Ada" },
	{ email: BOT, name: "Ada", via: "Pile check" },
]
const said = (cause: Cause, body: unknown) =>
	startedSaid({ cause, createdAt: NOW - 2 * HOUR }, JSON.stringify(body), actors, NOW)
const event = (type: string, field: string): Cause => ({ kind: "event", type, record: "r1", field })
const by = { by: "ada@example.com", by_kind: "person", by_name: "ada" }

describe("what started a run", () => {
	it("is an issue by its key and title, linked, with who changed it and when", () => {
		expect(
			said(event("issue", "assignee"), {
				type: "issue",
				number: 3,
				key: "KIR-3",
				title: "Third issue",
				link: "/issue/KIR-3",
				...by,
			}),
		).toEqual({
			what: "Issue",
			name: "KIR-3 Third issue",
			href: "/issue/KIR-3",
			quote: null,
			happened: "An issue's assignee changed",
			from: null,
			by: "by Ada · 2h ago",
		})
	})

	it("is a doc whose day came, which nobody did", () => {
		expect(
			said(
				{ kind: "date", type: "doc", record: "doc_1", field: "day" },
				{ type: "doc", kind: "doc", title: "Check: date trigger", link: "/doc/doc_1" },
			),
		).toMatchObject({
			what: "Doc",
			name: "Check: date trigger",
			href: "/doc/doc_1",
			by: "2h ago",
		})
	})

	it("names a design, a row and a message by what each is", () => {
		expect(
			said(event("doc", "created"), { type: "doc", kind: "design", title: "", link: "/design/d1" }),
		).toMatchObject({ what: "Design", name: "Untitled", href: "/design/d1" })
		expect(
			said(event("row", "created"), {
				type: "row",
				table: "Orders",
				cells: { Amount: 150, Order: "Big order" },
				link: "/row/row_1",
			}),
		).toMatchObject({ what: "Row in Orders", name: "Big order", href: "/row/row_1" })
		expect(
			said(event("message", "created"), {
				type: "message",
				channel: "support",
				body: `@${BOT} a refund please`,
				link: "/chat/channel_1",
			}),
		).toMatchObject({
			what: "Message in #support",
			name: "@Pile check a refund please",
			href: "/chat/channel_1",
		})
	})

	it("is the bot that was named, with what was said", () => {
		expect(
			said(event("bot", "mentioned"), {
				type: "bot",
				name: "Pile check",
				channel: null,
				body: `@${BOT} hello`,
				link: "/chat/channel_1",
				...by,
			}),
		).toMatchObject({ what: "Bot", name: "Pile check", quote: "@Pile check hello" })
	})

	it("opens the run that started it, and doesn't say that run's person did", () => {
		expect(
			said(
				{ kind: "run", run: "auto_1.5" },
				{ type: "issue", key: "KIR-67", title: "Dated", link: "/issue/KIR-67", ...by },
			),
		).toMatchObject({ happened: "Another run", from: "/automation/auto_1/run/5", by: "2h ago" })
	})

	it("links only to a page of this app, and to a pull request where its code host shows it", () => {
		const pull = { type: "pull_request", repo: "acme/shop", number: 7 }
		expect(
			said(event("pull_request", "opened"), { ...pull, link: "https://example.com/pull/7" }),
		).toMatchObject({ name: "acme/shop #7", href: "https://example.com/pull/7" })
		expect(
			said(event("pull_request", "opened"), { ...pull, link: "javascript:alert(1)" })?.href,
		).toBeNull()
		expect(
			said(event("issue", "created"), { type: "issue", title: "A", link: "https://example.com" })
				?.href,
		).toBeNull()
	})

	it("leaves a webhook's body as it came, even one that says it is an issue", () => {
		expect(said({ kind: "webhook" }, { type: "issue", title: "Not ours" })).toBeNull()
		expect(said({ kind: "run", run: "auto_1.5" }, { amount: 500 })).toBeNull()
	})
})
