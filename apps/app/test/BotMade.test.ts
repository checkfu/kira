import type { CodeEvent } from "@kira/board/CodeFeed"
import { actorOf } from "@kira/board/Bots"
import { makeDoor } from "@kira/board/Door"
import type { DoorCall } from "@kira/board/DoorSchemas"
import { person } from "@kira/board/Values"
import { Effect, Option, Schema } from "effect"
import { Made } from "@kira/board/ChatMade"
import { Locator } from "effect/ui/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { askedOf, CARDS_SHOWN, cardOf, doorAnswers, MadeCards, madeBy } from "../src/bots/Made.ts"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { BEA, StageMessage, world } from "./world.ts"
import { hearing } from "./Hearing.ts"

// What a bot makes or changes in kira shows as a card under the calls that did it. The answers
// here are the door's own, carried by a feed's events as the agent service sends them.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const KNOWN = {
	prefix: "KIR",
	nameOf: (email: string) => (email === BEA ? "Bea" : email),
	now: null,
}

const event = (seq: number, type: string, more: Partial<CodeEvent>): CodeEvent => ({
	seq,
	id: `e${seq}`,
	type,
	at: "2026-01-01T00:00:00.000Z",
	text: "",
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	...more,
})

/** A chat with Max, who acts at the door: each act is a call and its result in the feed. */
const chatting = () => {
	const made = world((board) => {
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 2), null)
		board.hosted.made(MAX, { agent: "host", vault: "vault", keyDigest: "d" }, 3)
		board.bots.set(MAX, "mayStartCode", true, person(BEA, 3))
		board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, person(BEA, 4))
	})
	const door = makeDoor(made.board, true)
	const events: Array<CodeEvent> = []
	let ids = 0
	const act = (
		command: Parameters<typeof door.act>[0]["command"],
		input: unknown,
		tool = "act",
	): string => {
		ids += 1
		const call: DoorCall = {
			actor: actorOf(BEA, MAX, "mcp", 100 + ids),
			link: (path) => path,
			newId: (type) => `${type}_0000000${ids}`,
		}
		const text = JSON.stringify(door.act({ command, input }, call))
		const used = event(events.length + 1, "agent.mcp_tool_use", { tool, text: command })
		events.push(
			used,
			event(events.length + 2, "agent.mcp_tool_result", { tool: null, toolId: used.id, text }),
		)
		return used.id
	}
	/** The records these calls made, as the page works them out. */
	const madeOf = (...calls: ReadonlyArray<string>) => {
		const answers = doorAnswers(events)
		const asked = askedOf(answers)
		return asked === undefined
			? []
			: madeBy(
					made.board.chatMade(CHAT, asked, person(BEA, 900)),
					answers,
					calls.map((id) => ({ id })),
				)
	}
	return { ...made, act, events, madeOf }
}

const cards = (made: ReturnType<ReturnType<typeof chatting>["madeOf"]>) =>
	made.map((each) => {
		const { key, title, detail } = cardOf(each, KNOWN)
		return [key, title, detail]
	})

const readMade = Schema.decodeUnknownOption(Schema.Array(Schema.toType(Made)))

/** Each set of cards a view draws, by their records' titles. */
const cardsDrawn = (view: unknown) => {
	const found: Array<ReadonlyArray<string | null>> = []
	const seen = new Set<unknown>()
	const walk = (node: unknown): void => {
		if (node === null || typeof node !== "object" || seen.has(node)) {
			return
		}
		seen.add(node)
		if ("props" in node && node.props !== null && typeof node.props === "object") {
			if ("made" in node.props) {
				const made = Option.getOrElse(readMade(node.props.made), () => [])
				found.push(made.map((each) => cardOf(each, KNOWN).title))
			}
		}
		for (const value of Object.values(node)) {
			walk(value)
		}
	}
	walk(view)
	return found
}

describe("what a bot makes in kira, in its chat", () => {
	it("is a card of each kind, with the record's own state", () => {
		const { act, madeOf } = chatting()
		const calls = [
			act("IssueFile", { title: "Fix the login", status: "todo", assignee: BEA }),
			act("DocCreate", { title: "Plan" }),
			act("CodeStart", { prompt: "Fix the login bug" }, "mcp__kira__act"),
			act("TaskAdd", { prompt: "What is due?", cron: "0 9 * * 1-5", timezone: "UTC" }),
			act("WatchAdd", { prompt: "Look into it", phrase: "outage" }),
			act("SelfSet", { name: "Scout", look: "drop-blue" }),
		]
		assert.deepStrictEqual(cards(madeOf(...calls)), [
			["KIR-1", "Fix the login", "Todo · Bea"],
			[null, "Plan", "Doc"],
			[null, "Fix the login bug", "Starting"],
			[null, "Scout", "Changed its name and look"],
			[null, "What is due?", "On a schedule"],
			[null, "Look into it", "When someone says “outage”"],
		])
	})

	it("says how soon a scheduled automation runs next", () => {
		const { act, madeOf } = chatting()
		const [made] = madeOf(
			act("TaskAdd", { prompt: "What is due?", cron: "0 9 * * 1-5", timezone: "UTC" }),
		)
		if (made?._tag !== "Automation" || made.glance.nextRunAt === null) {
			assert.fail("no automation with a next run was made")
		}
		const now = made.glance.nextRunAt - 3 * 60 * 60_000
		assert.strictEqual(cardOf(made, { ...KNOWN, now }).detail, "On a schedule · next in 3h")
	})

	it("stands under the calls that did it, and a call that changed nothing has none", () => {
		const { act, events, madeOf } = chatting()
		const first = act("IssueFile", { title: "One" })
		const second = act("IssueSetStatus", { issue: "KIR-1", status: "done" })
		const read = event(events.length + 1, "agent.mcp_tool_use", { tool: "get" })
		events.push(
			read,
			// words a bot read that look like the door's are no act's answer
			event(events.length + 2, "agent.mcp_tool_result", {
				toolId: read.id,
				text: '"receipt":"1-9"',
			}),
		)
		assert.strictEqual(madeOf(first).length, 1)
		const [changed] = madeOf(second)
		assert(changed?._tag === "Issue")
		// only what this call did to it, so Undo here leaves the filing
		assert.deepStrictEqual(
			changed.lines.map((line) => line.created),
			[false],
		)
		assert.deepStrictEqual(madeOf(read.id), [])
		assert.strictEqual(madeOf(first, second).length, 1)
		assert.isUndefined(askedOf(new Map()))
	})

	it("puts back what was made, from its card", async () => {
		const { board, act, madeOf, layer } = chatting()
		const call = act("IssueFile", { title: "Fix the login" })
		const task = act("TaskAdd", { prompt: "What is due?", cron: "0 9 * * *", timezone: "UTC" })
		const TheCards = Html.component({
			name: "TheCards",
			model: Schema.Struct({}),
			message: StageMessage,
		}).make({
			init: () => ({}),
			update: ($) => $.model,
			view: (h) => MadeCards(h, { key: "cards", props: { made: madeOf(call, task) } }),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCards, {})
			yield* page.expect(HtmlLocator.role("link", { name: /KIR-1.*Fix the login/u })).toExist()
			// a task keeps no history: its card is a link alone
			yield* page.expect(HtmlLocator.role("button", { name: /^Undo/u })).toHaveCount(1)
			yield* page.click(HtmlLocator.role("button", { name: "Undo what was done to KIR-1" }))
			assert.strictEqual(board.issues.list({}, { take: 5 }).entries.length, 0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [after] = madeOf(call)
		assert(after?._tag === "Issue")
		assert.isTrue(after.archived)
	})

	it("shows a few of many, and the rest once asked", async () => {
		const { act, madeOf, layer } = chatting()
		const calls = Array.from({ length: CARDS_SHOWN + 3 }, (_, n) =>
			act("IssueFile", { title: `Issue ${n + 1}` }),
		)
		const made = madeOf(...calls)
		const TheCards = Html.component({
			name: "TheCards",
			model: Schema.Struct({}),
			message: StageMessage,
		}).make({
			init: () => ({}),
			update: ($) => $.model,
			view: (h) => MadeCards(h, { key: "cards", props: { made } }),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCards, {})
			yield* page.expect(HtmlLocator.role("link")).toHaveCount(CARDS_SHOWN)
			yield* page.click(Locator.text("Show 3 more"))
			yield* page.expect(HtmlLocator.role("link")).toHaveCount(CARDS_SHOWN + 3)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("stands in the conversation, under the group of calls that made it and nowhere else", () => {
		const { board, act, events } = chatting()
		board.hosted.attach(CHAT, "run_1", 5)
		events.push(event(1, "user.message", { text: "File the bug" }))
		act("IssueFile", { title: "Fix the login" })
		events.push(event(events.length + 1, "agent.message", { text: "Filed. Now its plan." }))
		const read = event(events.length + 1, "agent.mcp_tool_use", { tool: "get", text: "KIR-1" })
		events.push(read, event(read.seq + 1, "agent.mcp_tool_result", { toolId: read.id }))
		const asked = askedOf(doorAnswers(events))
		assert(asked !== undefined)
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					const hears = hearing()
					s.loaded("pins", [])
					s.loaded("thinking", false)
						.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 7)))
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
					for (const each of events) {
						s.loaded("feed", hears({ _tag: "Event", event: each } as const))
						if (each.type === "agent.mcp_tool_result" && each.text !== "") {
							// the act's answer is in: the board is asked what it made, and has yet to say
							s.keepPending("made")
						}
					}
					assert.deepStrictEqual(cardsDrawn(s.view), [], "none until the board has said")
					s.loaded("made", board.chatMade(CHAT, asked, person(BEA, 900)))
					assert.deepStrictEqual(cardsDrawn(s.view), [["Fix the login"]])
				}),
			),
		)
	})
})
