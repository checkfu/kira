import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { changeWords, comparedText, PAGE_FAILS_MOST } from "../src/WatchedPages.ts"
import { memory } from "./sqlite.ts"
import { toldTo } from "./Told.ts"

// A page a bot watches: read by kira with no model, and a change on it is what starts the bot.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const WATCH = `watch_${"1".repeat(32)}`
const T0 = Date.UTC(2026, 11, 14, 8, 0)
const HOUR = 3_600_000
const PRICING = "https://example.com/pricing"

const setUp = () => {
	const sql = memory()
	const b = makeBoard(sql)
	b.people.join(ADA, "Ada", person(ADA, 1))
	b.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	b.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	const add = (pick?: string) =>
		b.watches.add(
			{
				id: WATCH,
				bot: MAX,
				prompt: "Tell me the new price.",
				kind: "page",
				page: { url: PRICING, every: 60, ...(pick === undefined ? {} : { pick }) },
			},
			person(ADA, T0),
		)
	const watch = () => b.watches.of(MAX, ADA)[0]
	return { b, sql, add, watch }
}
const priced = (price: string) =>
	`<html><head><title>Now ${price}</title><script>var n = ${price.length}</script></head><body><h1>Pro</h1><p>${price} <b>per&nbsp;month</b></p></body></html>`

const refusedTag = (work: () => void): string => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
	return "not refused"
}

describe("a page a bot watches", () => {
	it("reads the words alone where a letter grows when it is made small", () => {
		// "İ" is one letter, and two once in lower case
		const page = (nonce: string) =>
			`<h1>İSTANBUL İLÇELERİ</h1><SCRIPT>var n = "${nonce}"</SCRIPT><p class="x">20 ₺</p>`
		assert.strictEqual(comparedText(page("a"), true, null), "İSTANBUL İLÇELERİ\n20 ₺")
		assert.strictEqual(comparedText(page("b"), true, null), comparedText(page("a"), true, null))
	})

	it("starts nothing when it says the same twice, and one run when it says something new", () => {
		const { b, add, watch } = setUp()
		add()
		assert.deepStrictEqual(b.watches.pagesDue(5), [
			{ watch: WATCH, url: PRICING, due: T0, refused: undefined },
		])
		b.watches.pageRead(WATCH, priced("$20"), true, T0)
		b.watches.pageRead(WATCH, priced("$20"), true, T0 + HOUR)
		assert.isNull(b.watches.due(T0 + HOUR))
		assert.strictEqual(watch()?.page?.checkedAt, T0 + HOUR)
		assert.isNull(watch()?.page?.changedAt)
		assert.strictEqual(b.watches.pagesDue(5)[0]?.due, T0 + 2 * HOUR)

		b.watches.pageRead(WATCH, priced("$25"), true, T0 + 2 * HOUR)
		assert.strictEqual(watch()?.page?.changedAt, T0 + 2 * HOUR)
		assert.isNotNull(b.watches.due(T0 + 2 * HOUR))
		b.watches.wake(T0 + 2 * HOUR)
		assert.strictEqual(watch()?.runs, 1)
		// the change was started on: the same page again is nothing more
		b.watches.pageRead(WATCH, priced("$25"), true, T0 + 3 * HOUR)
		b.watches.wake(T0 + 3 * HOUR)
		assert.strictEqual(watch()?.runs, 1)
	})

	it("keeps the first reading after a resume when the request is repeated after reopening", () => {
		const { b, sql, add } = setUp()
		add()
		b.watches.pageRead(WATCH, priced("$10"), true, T0)
		b.watches.pause(WATCH, true, person(ADA, T0 + 1))
		b.watches.pause(WATCH, false, person(ADA, T0 + HOUR))
		b.watches.pageRead(WATCH, priced("$20"), true, T0 + HOUR)
		assert.isNull(b.watches.due(T0 + HOUR))

		const { watches } = makeBoard(sql)
		const resumed = watches.pause(WATCH, false, person(ADA, T0 + HOUR + 1))
		assert.strictEqual(resumed.page?.checkedAt, T0 + HOUR)
		assert.strictEqual(watches.pagesDue(1)[0]?.due, T0 + 2 * HOUR)
		watches.pageRead(WATCH, priced("$25"), true, T0 + 2 * HOUR)
		assert.lengthOf(watches.wake(T0 + 2 * HOUR), 1)
		assert.isNull(watches.due(T0 + 2 * HOUR))
	})

	it("is not to be read once its person blocks its website, though it was watched before", () => {
		const { b, add } = setUp()
		add()
		const says = (to: "ask" | "block" | null) => {
			b.hosted.edit(MAX, { sites: [{ host: "example.com", says: to }] }, person(ADA, T0))
			return b.watches.pagesDue(5).map(({ refused }) => refused)
		}
		assert.deepStrictEqual(says("block"), ["its website is blocked for this bot"])
		// its person said yes to this watch, or set it themselves
		assert.deepStrictEqual(says("ask"), [undefined])
		assert.deepStrictEqual(says(null), [undefined])
	})

	it("looks only at the lines that say what was picked", () => {
		const { b, add } = setUp()
		add("Per Month")
		b.watches.pageRead(WATCH, `${priced("$20")}<p>10:01</p>`, true, T0)
		b.watches.pageRead(WATCH, `${priced("$20")}<p>10:02</p>`, true, T0 + HOUR)
		assert.isNull(b.watches.due(T0 + HOUR))
		b.watches.pageRead(WATCH, `${priced("$21")}<p>10:03</p>`, true, T0 + 2 * HOUR)
		assert.isNotNull(b.watches.due(T0 + 2 * HOUR))
	})

	it("says when a reading found nothing to compare, as a filter no line meets does", () => {
		const { b, add, watch } = setUp()
		add("per mnoth")
		assert.isFalse(watch()?.page?.blank)
		b.watches.pageRead(WATCH, priced("$20"), true, T0)
		assert.isTrue(watch()?.page?.blank)
		b.watches.pageRead(WATCH, "<p>$20 per mnoth</p>", true, T0 + HOUR)
		assert.isFalse(watch()?.page?.blank)
	})

	it("is paused after a few failures in a row, its person told once, and begins afresh when resumed", () => {
		const { b, sql, add, watch } = setUp()
		add()
		b.watches.pageRead(WATCH, priced("$20"), true, T0)
		for (let n = 1; n < PAGE_FAILS_MOST; n += 1) {
			b.watches.pageUnread(WATCH, "the site answered 500", T0 + n * HOUR)
		}
		assert.isFalse(watch()?.paused)
		assert.strictEqual(watch()?.page?.fault, "the site answered 500")
		// one that is read again begins the count again
		b.watches.pageRead(WATCH, priced("$20"), true, T0 + 5 * HOUR)
		for (let n = 0; n < PAGE_FAILS_MOST; n += 1) {
			b.watches.pageUnread(WATCH, "the site answered 500", T0 + (6 + n) * HOUR)
		}
		assert.isTrue(watch()?.paused)
		assert.deepStrictEqual(b.watches.pagesDue(5), [])
		const told = toldTo(sql, ADA, "bot").filter((said) => said.includes("I stopped watching"))
		assert.strictEqual(told.length, 1)
		assert.include(told[0], PRICING)
		assert.include(told[0], "the site answered 500")

		b.watches.pause(WATCH, false, person(ADA, T0 + 20 * HOUR))
		assert.strictEqual(b.watches.pagesDue(5)[0]?.due, T0 + 20 * HOUR)
		b.watches.pageRead(WATCH, priced("$99"), true, T0 + 20 * HOUR)
		assert.isNull(b.watches.due(T0 + 20 * HOUR), "what changed while it was paused starts nothing")
	})

	it("is read at once when its person asks, and never at an address that is not the public web's", () => {
		const { b, add } = setUp()
		add()
		b.watches.pageRead(WATCH, priced("$20"), true, T0)
		b.watches.check(WATCH, person(ADA, T0 + 5))
		assert.strictEqual(b.watches.pagesDue(5)[0]?.due, T0 + 5)
		for (const url of ["http://example.com/", "https://127.0.0.1/", "https://db.internal/", "x"]) {
			assert.strictEqual(
				refusedTag(() =>
					b.watches.add(
						{ id: `${WATCH}2`, bot: MAX, prompt: "x", kind: "page", page: { url, every: 60 } },
						person(ADA, T0),
					),
				),
				"BadInput",
				url,
			)
		}
		b.watches.remove(WATCH, person(ADA, T0 + 6))
		assert.deepStrictEqual(b.watches.pagesDue(5), [])
	})

	it("is set by the bot at once, and waits for a yes when the bot has read words from outside", () => {
		const { b, watch } = setUp()
		const door = makeDoor(b)
		const call: DoorCall = {
			actor: actorOf(ADA, MAX, "mcp", T0),
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_${"1".repeat(12)}`,
		}
		const act = {
			command: "WatchAdd" as const,
			input: { when: "page", page: PRICING, every: 30, pick: "Pro plan", prompt: "Tell me." },
		}
		const marked: DoorCall = { ...call, actor: { ...call.actor, outside: true } }
		assert.strictEqual(
			refusedTag(() => door.act(act, marked)),
			"NeedsApproval",
		)
		assert.isUndefined(watch())
		// an address kira would not read, or one read too often, is refused and nobody is asked
		for (const wrong of [{ page: "https://10.0.0.1/" }, { every: 1 }]) {
			for (const from of [call, marked]) {
				assert.strictEqual(
					refusedTag(() => door.act({ ...act, input: { ...act.input, ...wrong } }, from)),
					"BadInput",
				)
			}
		}
		const [asked] = b.approvals.list(T0, 5)
		assert.include(asked?.shown, `Page: ${PRICING}`)
		assert.include(asked?.shown, "Only: Its lines that say “Pro plan”")

		// its person's list of websites holds for a page kira is to read for it too
		const site = (says: "ask" | "block" | null) =>
			b.hosted.edit(MAX, { sites: [{ host: new URL(PRICING).hostname, says }] }, person(ADA, T0))
		for (const [says, tag] of [
			["ask", "NeedsApproval"],
			["block", "NotAllowedHere"],
		] as const) {
			site(says)
			assert.strictEqual(
				refusedTag(() => door.act(act, call)),
				tag,
			)
		}
		assert.isUndefined(watch())
		site(null)
		assert.include(door.act(act, call).done, `when ${PRICING} changes`)
		assert.strictEqual(watch()?.page?.every, 30)
	})
})

describe("the words of a page", () => {
	it("are its lines, without its scripts, its markup or its title", () => {
		assert.strictEqual(comparedText(priced("$20"), true, null), "Pro\n$20 per month")
		assert.strictEqual(
			comparedText("<p>a < b &amp; c</p><!-- x --><style>p{}</style><p>d", true, null),
			"a < b & c\nd",
		)
		assert.strictEqual(comparedText("<script>while (a < b) {}", true, null), "")
		assert.strictEqual(comparedText("one\n\n  two ", false, null), "one\ntwo")
	})

	it("say what is new and what is gone", () => {
		const words = changeWords(PRICING, "Pro\n$20", "Pro\n$25")
		assert.include(words, "New on it:\n> $25")
		assert.include(words, "No longer on it:\n> $20")
	})
})
