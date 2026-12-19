import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What a bot offered as a template hands a teammate: what it was told, its schedule and what it
// watches for, and nothing it holds of its person's: not its chats, nor what it wrote in memory,
// nor what it answered a task with.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const HEADERS = (who: string) => ({ headers: { [ACTOR_HEADER]: who } })

describe("a template's copy", () => {
	// KIR-771: what a bot set from its chat is an automation now: a copy carries it, as one too
	it("carries the schedules the bot set as automations, and makes them automations of the copy", () => {
		const b = makeBoard(memory())
		b.people.join(ADA, "Ada", person(ADA, 1))
		b.people.invite(BOB, person(ADA, 1))
		b.people.join(BOB, "Bob", person(BOB, 1))
		b.hosted.make(
			{ id: MAX, name: "Max", emoji: "🦊", instructions: "Keep the week tidy." },
			person(ADA, 2),
			"https://door.example",
		)
		b.hosted.edit(MAX, { offered: true }, person(ADA, 3))
		const asMax = actorOf(ADA, MAX, "mcp", 4)
		b.automations.create(
			{ id: "auto_week", title: "Summarise my week", description: "", madeByBot: MAX },
			{ ...asMax, by: ADA },
			"a:create",
		)
		b.automations.saveDraft(
			"auto_week",
			0,
			{
				trigger: { kind: "schedule", cron: "0 9 * * 1", timezone: "UTC" },
				start: "chat",
				steps: { chat: { kind: "chat", prompt: "Summarise my week", bot: MAX, next: null } },
				bot: "",
				budget: 0,
			},
			asMax,
			"a:draft",
		)
		b.automations.turnOnMadeByBot("auto_week", ADA, asMax, "a:on")
		assert.deepStrictEqual(
			b.templateParts(MAX, ADA, 10).tasks.map(({ prompt, cron }) => [prompt, cron]),
			[["Summarise my week", "0 9 * * 1"]],
		)
		const copy = `agent_${"b".repeat(32)}`
		b.copyBot(MAX, copy, "Europe/Paris", person(BOB, 20), "https://door.example")
		assert.deepStrictEqual(b.tasks.of(copy, BOB), [])
		assert.deepStrictEqual(
			b.automations.ofBot(copy, 21).map(({ prompt, on }) => [prompt, on]),
			[["Summarise my week", true]],
		)
	})

	it("carries a bot's instructions, tasks and watches, and nothing of its person's chats, memory or answers", () =>
		Effect.gen(function* () {
			const b = makeBoard(memory())
			b.people.join(ADA, "Ada", person(ADA, 1))
			b.people.invite(BOB, person(ADA, 1))
			b.people.join(BOB, "Bob", person(BOB, 1))
			b.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "Keep the week tidy." },
				person(ADA, 2),
				"https://door.example",
			)
			b.hosted.edit(MAX, { offered: true }, person(ADA, 3))
			// what is Ada's: a chat with it, a note it kept, what a task answered
			b.hosted.startChat(
				{ id: `chat_${"1".repeat(32)}`, bot: MAX, text: "My card is SECRET-CHAT" },
				person(ADA, 4),
			)
			b.docs.create(
				{ id: "doc_note", title: "What Max remembers", text: "Ada's pin is SECRET-MEMORY\n" },
				actorOf(ADA, MAX, "mcp", 5),
				"k1",
			)
			b.tasks.add(
				{
					id: `task_${"1".repeat(32)}`,
					bot: MAX,
					prompt: "Summarise my week",
					cron: "0 9 * * 1",
					timezone: "UTC",
				},
				person(ADA, 6),
			)
			const [ran = ""] = b.tasks.due(Date.UTC(2030, 0, 1))
			b.tasks.told(ran, { _tag: "Said", text: "SECRET-ANSWER" }, Date.UTC(2030, 0, 1) + 1)
			b.watches.add(
				{
					id: `watch_${"1".repeat(32)}`,
					bot: MAX,
					prompt: "Tell me what happened",
					phrase: "outage",
				},
				person(ADA, 7),
			)
			const client = yield* Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
				Effect.provide(served(Effect.sync(() => handlers(b, PLAIN_HEADERS)))),
			)
			const seen = yield* client.BotTemplates(undefined, HEADERS(BOB))
			assert.strictEqual(seen.length, 1)
			const [template] = seen
			assert.deepStrictEqual(Object.keys(template ?? {}).toSorted(), [
				"by",
				"byName",
				"emoji",
				"id",
				"instructions",
				"model",
				"name",
				"tasks",
				"watches",
			])
			assert.deepStrictEqual(template?.tasks, [
				{ prompt: "Summarise my week", cron: "0 9 * * 1", timezone: "UTC" },
			])
			assert.deepStrictEqual(template?.watches, [
				{ prompt: "Tell me what happened", phrase: "outage" },
			])
			const all = JSON.stringify(seen)
			for (const held of ["SECRET-CHAT", "SECRET-MEMORY", "SECRET-ANSWER"]) {
				assert.notInclude(all, held)
			}
		}).pipe(Effect.scoped, Effect.runPromise))
})
