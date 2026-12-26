import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { makeDoor } from "../src/Door.ts"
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
	const at = Date.UTC(2026, 11, 14, 8)
	const tomorrow = at + 86_400_000
	const through = "2026-12-14"
	const copy = `agent_${"c".repeat(32)}`
	const eve = "eve@example.com"
	const other = `agent_${"d".repeat(32)}`
	const offered = (times: ReadonlyArray<string>) => {
		const b = makeBoard(memory())
		b.people.join(ADA, "Ada", person(ADA, 1))
		b.people.invite(BOB, person(ADA, 1))
		b.people.join(BOB, "Bob", person(BOB, 1))
		b.people.invite(eve, person(ADA, 1))
		b.people.join(eve, "Eve", person(eve, 1))
		b.hosted.make(
			{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
			person(ADA, 2),
			"https://door.example",
		)
		const door = makeDoor(b)
		let n = 0
		for (const cron of times) {
			door.act(
				{
					command: "TaskAdd",
					input: { prompt: "Check launch", cron, timezone: "UTC", through, catchUp: true },
				},
				{
					actor: actorOf(ADA, MAX, "mcp", at),
					link: (path) => path,
					newId: (type) => `${type}_01test${(n += 1)}`,
				},
			)
		}
		b.hosted.edit(MAX, { offered: true }, person(ADA, at + 1))
		return b
	}
	it("keeps equal prompts and equal schedules distinct for each copy", () => {
		const times = ["0 9 * * *", "0 17 * * *", "0 17 * * *"]
		const b = offered(times)
		assert.lengthOf(b.templateParts(MAX, ADA, at + 2).tasks, 3)
		const ids = new Set<string>()
		for (const [id, recipient] of [
			[copy, BOB],
			[other, eve],
		] as const) {
			b.copyBot(MAX, id, "Europe/Paris", person(recipient, at + 2), "https://door.example")
			const all = b.automations.ofBot(id, at + 2)
			assert.lengthOf(all, 3)
			for (const each of all) {
				ids.add(each.id)
				assert.isTrue(each.on)
				assert.strictEqual(each.prompt, "Check launch")
			}
			assert.sameDeepMembers(
				all.map((each) => each.trigger),
				times.map((cron) => ({
					kind: "schedule" as const,
					cron,
					timezone: "Europe/Paris",
					through,
					catchUp: true,
					once: null,
				})),
			)
		}
		assert.strictEqual(ids.size, 6)
		assert.isNull(b.automations.nextScheduled(tomorrow))
		assert.deepStrictEqual(b.automations.tendSchedules(tomorrow), [])
	})
	it("omits ended schedules in either time zone, even after preview", () => {
		const b = offered(["0 9 * * *"])
		assert.lengthOf(b.templateParts(MAX, ADA, at + 2).tasks, 1)
		for (const [id, zone, now] of [
			[copy, "Pacific/Kiritimati", at + 3 * 3_600_000],
			[other, "Pacific/Honolulu", tomorrow],
		] as const) {
			const result = b.copyBot(MAX, id, zone, person(BOB, now), "https://door.example")
			assert.deepStrictEqual(b.automations.ofBot(id, now), [])
			assert.isTrue(result.left.some((line) => line.includes("ended")))
		}
		assert.deepStrictEqual(b.templateParts(MAX, ADA, tomorrow).tasks, [])
	})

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

	it("of one's own bot is told the same, and its tasks and watches come off", () => {
		const b = offered(["0 9 * * *"])
		b.hosted.edit(
			MAX,
			{ offered: false, purpose: "Keeps the launch", limit: 5_000_000 },
			person(ADA, at + 1),
		)
		b.watches.add(
			{
				id: `watch_${"1".repeat(32)}`,
				bot: MAX,
				prompt: "What happened?",
				phrase: "outage",
				runsIn: "chat",
			},
			person(ADA, at + 1),
		)
		const { bot } = b.copyBot(
			MAX,
			copy,
			"Europe/Paris",
			person(ADA, at + 2),
			"https://door.example",
		)
		assert.strictEqual(bot.name, "Max copy")
		assert.strictEqual(
			b.hosted.of(ADA).find((each) => each.id === copy)?.purpose,
			"Keeps the launch",
		)
		assert.strictEqual(b.botBudgets.limitOf(copy), 5_000_000)
		assert.deepStrictEqual(
			b.automations
				.ofBot(copy, at + 3)
				.map(({ on, prompt, trigger }) => [
					on,
					prompt,
					trigger?.kind === "schedule" ? trigger.timezone : null,
				]),
			[[false, "Check launch", "UTC"]],
		)
		assert.deepStrictEqual(
			b.watches.of(copy, ADA).map(({ paused, phrase, runsIn }) => [paused, phrase, runsIn]),
			[[true, "outage", "chat"]],
		)
		// the first bot is as it was
		assert.isTrue(b.automations.ofBot(MAX, at + 3)[0]?.on)
		assert.isFalse(b.watches.of(MAX, ADA)[0]?.paused)
		// a teammate's that isn't offered is not theirs to copy
		assert.throws(
			() => b.copyBot(MAX, other, "UTC", person(BOB, at + 3), "https://door.example"),
			"isn't offered as a template",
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
			const seen = (yield* client.BotTemplates(undefined, HEADERS(BOB))).filter(
				({ ready }) => !ready,
			)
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
				"purpose",
				"ready",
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
