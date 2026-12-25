import { assert, describe, it } from "vitest"
import { inboxItems, rowOf } from "../src/InboxRows.ts"
import type { InboxNotice } from "@kira/board/Notices"
import type { Approval } from "@kira/board/Approvals"

// The one array the list shows, whatever kinds it holds: held approvals that wait on this person's
// yes (and nobody else's), the conversations of their bots that wait, and notices — all together,
// oldest first, by when each row's latest cause came.

const notice = (over: Partial<InboxNotice>): InboxNotice => ({
	kind: "notice",
	id: 1,
	subjectType: "issue",
	subject: "t",
	title: "Fix the login",
	number: 12,
	state: "unread",
	reason: "mention",
	count: 1,
	by: "ada@example.com",
	via: null,
	at: 1000,
	excerpt: null,
	message: null,
	path: null,
	subjectKind: null,
	latest: "mention",
	reasons: ["mention"],
	snoozedUntil: null,
	asks: false,
	...over,
})

const row = (over: {
	readonly id: string
	readonly at: string
	readonly fixed?: boolean
	readonly needsYou?: boolean
	readonly title?: string
}) => ({
	id: over.id,
	title: over.title ?? "A row",
	summary: "Waiting",
	href: `/x/${over.id}`,
	at: over.at,
	read: false,
	...(over.fixed === undefined ? {} : { fixed: over.fixed }),
	...(over.needsYou === undefined ? {} : { needsYou: over.needsYou }),
})

describe("the rows the inbox holds", () => {
	it("name an agent that did it by its own name, after its person", () => {
		const agent = `agent_${"d".repeat(32)}`
		const actors = [
			{ email: "dee@example.com", name: "Driver" },
			{ email: agent, name: "Driver", via: "Driver scratch agent" },
		]
		const item = rowOf(
			notice({
				reason: "suggested",
				latest: "suggested",
				reasons: ["suggested"],
				by: "dee@example.com",
				via: agent,
			}),
			"KIR",
			actors,
			[],
		)
		assert.strictEqual(item.summary, "Driver via Driver scratch agent suggested changes")
	})

	it("come in one array, oldest first, whatever kind each is", () => {
		const items = inboxItems({
			notices: [notice({ id: 2, at: 3000, subject: "u" }), notice({ id: 1, at: 2000 })],
			waiting: [],
			asks: [row({ id: "bot-ask:c1", at: new Date(1500).toISOString() })],
			me: "bea@example.com",
			actors: [],
			prefix: "KIR",
			rows: [],
			channels: [],
		})
		assert.deepStrictEqual(
			items.map((each) => each.id),
			["bot-ask:c1", "1", "2"],
		)
	})

	it("hold only the held approvals that wait on this person's yes", () => {
		const approvals = (id: string, who: string, askedAt: number): Approval => ({
			id,
			bot: `agent_${"b".repeat(32)}`,
			for: who,
			client: null,
			day: "2026-12-16",
			command: "TableRemoveColumn",
			why: "It takes a column off.",
			shown: "Table: Leads\nTakes: the column Size",
			askedIn: null,
			state: "asked",
			askedAt,
			answeredBy: null,
			answeredAt: null,
			result: null,
		})
		const items = inboxItems({
			notices: [],
			waiting: [
				{
					id: "g1",
					approvals: [
						approvals("a1", "bea@example.com", 5000),
						approvals("a2", "ada@example.com", 5100),
					],
				},
				{
					id: "g2",
					approvals: [approvals("a3", "ada@example.com", 6000)],
				},
			] as Parameters<typeof inboxItems>[0]["waiting"],
			asks: [],
			me: "bea@example.com",
			actors: [],
			prefix: "KIR",
			rows: [],
			channels: [],
		})
		// the group holds one that waits on Bea, so it is hers to answer; the other waits on Ada alone
		assert.deepStrictEqual(
			items.map((each) => each.id),
			["approval:g1"],
		)
		assert.isTrue(items[0]?.fixed)
		assert.isTrue(items[0]?.needsYou)
	})

	it("say a question stands until it is answered, and no other row does", () => {
		const question = rowOf(
			notice({ id: 3, reason: "suggested", latest: "suggested", asks: true }),
			"KIR",
			[],
			[],
		)
		assert.isTrue(question.fixed)
		assert.isTrue(question.needsYou)
		const plain = rowOf(notice({ id: 4, reason: "assigned", latest: "assigned" }), "KIR", [], [])
		assert.notEqual(plain.fixed, true)
		assert.notEqual(plain.needsYou, true)
	})
})
