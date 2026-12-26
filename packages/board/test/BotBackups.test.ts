import { assert, describe, it } from "vitest"
import { BACK_AFTER, backupsAfter } from "../src/BotBackups.ts"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { backupNote, isCarryOn, modelGaveOut, WENT_OVER } from "../src/CarryOn.ts"
import { makeDoor } from "../src/Door.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// The models a bot goes over to when its own gives out (BotBackups.ts), and which failures count.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000001"
const T0 = Date.UTC(2026, 11, 15, 8, 0)

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BOB, person(ADA, 1))
	board.people.join(BOB, "Bob", person(BOB, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "M", instructions: "" }, person(ADA, 2), null)
	board.hosted.made(MAX, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, person(ADA, 4))
	board.hosted.attach(CHAT, "sesn_1", 5)
	return board
}

const refusedAs = (work: () => void): string => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
	return "none"
}

describe("a bot's backup models", () => {
	it("are a line of history its person can put back, and the agent is told nothing", () => {
		const board = setUp()
		board.hosted.edit(MAX, { backups: ["house/b", "house/c"] }, person(ADA, T0))
		assert.deepStrictEqual(board.hosted.get(MAX)?.backups, ["house/b", "house/c"])
		assert.isFalse(board.hosted.get(MAX)?.behind)
		const [line] = board.history("hosted_bot", MAX)
		assert.strictEqual(line?.field, "backups")
		board.undo(line?.seq ?? 0, person(ADA, T0 + 1), "undo-1")
		assert.deepStrictEqual(board.hosted.get(MAX)?.backups, [])
	})

	it("are three at most, each once, and its person's alone to change", () => {
		const board = setUp()
		const set = (backups: ReadonlyArray<string>, by = ADA) =>
			refusedAs(() => board.hosted.edit(MAX, { backups }, person(by, T0)))
		assert.strictEqual(set(["a", "b", "c", "d"]), "BadInput")
		assert.strictEqual(set(["a", "a"]), "BadInput")
		board.hosted.edit(MAX, { shared: true }, person(ADA, T0))
		assert.strictEqual(set(["a"], BOB), "NotYours")
		assert.strictEqual(set(["a"]), "none")
	})

	it("are set by the bot itself, which waits for a yes when one costs more", () => {
		const board = setUp()
		const door = makeDoor(board, true)
		let ids = 0
		const set = (backups: ReadonlyArray<string>) =>
			door.act(
				{ command: "SelfSet", input: { backups }, key: `k${(ids += 1)}` },
				{
					actor: actorOf(ADA, MAX, "mcp", T0),
					link: (path) => path,
					newId: (type) => `${type}_01door${"0".repeat(8)}${(ids += 1)}`,
					models: new Map([
						["house/usual", 10],
						["house/fast", 2],
						["house/large", 40],
					]),
				},
			)
		assert.include(set(["house/fast"]).done, "house/fast")
		assert.strictEqual(
			refusedAs(() => set(["house/gone"])),
			"BadInput",
		)
		assert.strictEqual(
			refusedAs(() => set(["house/fast", "house/large"])),
			"NeedsApproval",
		)
		assert.deepStrictEqual(board.hosted.get(MAX)?.backups, ["house/fast"])
		const [asked] = board.approvals.open(T0)
		assert.include(asked?.shown ?? "", "Backup models: house/fast, house/large")
		assert.include(asked?.shown ?? "", "Costs more")
		door.answer(asked?.id ?? "", true, person(ADA, T0 + 1))
		assert.deepStrictEqual(board.hosted.get(MAX)?.backups, ["house/fast", "house/large"])
	})

	it("are tried in order, each after the one before gave out", () => {
		assert.deepStrictEqual(backupsAfter(["b", "c"], "a"), ["b", "c"])
		assert.deepStrictEqual(backupsAfter(["b", "c"], "b"), ["c"])
		assert.deepStrictEqual(backupsAfter(["b", "c"], "c"), [])
		assert.deepStrictEqual(backupsAfter(["a", "c"], "a"), ["c"])
	})

	it("are none at the bot's limit, or while the agent service has not heard of it", () => {
		const board = setUp()
		board.hosted.edit(MAX, { backups: ["house/b"] }, person(ADA, T0))
		assert.deepStrictEqual(board.botBackups.forSession(CHAT, T0), {
			backups: ["house/b"],
			limited: false,
		})
		board.hosted.edit(MAX, { limit: 5_000_000 }, person(ADA, T0 + 1))
		assert.deepStrictEqual(board.botBackups.forSession(CHAT, T0).backups, [])
		const whose = { bot: MAX, agent: "agent_1" }
		board.botBudgets.kept(whose, { budget: "bdg_1", limit: 5_000_000, spent: 10 }, T0 + 2)
		assert.deepStrictEqual(board.botBackups.forSession(CHAT, T0 + 3), {
			backups: ["house/b"],
			limited: true,
		})
		board.botBudgets.kept(whose, { budget: "bdg_1", limit: 5_000_000, spent: 5_000_000 }, T0 + 4)
		assert.deepStrictEqual(board.botBackups.forSession(CHAT, T0 + 5).backups, [])
	})
})

describe("a conversation on a backup", () => {
	it("goes back to the model it first left, an hour after the last move", () => {
		const { botBackups } = setUp()
		assert.isNull(botBackups.nextBack())
		botBackups.moves(CHAT, 7, { was: "a", model: "b" }, T0)
		botBackups.moves(CHAT, 9, { was: "b", model: "c" }, T0 + 1000)
		assert.deepStrictEqual(botBackups.moveFor(CHAT, 7), { was: "a", model: "b" })
		assert.strictEqual(botBackups.nextBack(), T0 + 1000 + BACK_AFTER)
		assert.deepStrictEqual(botBackups.toGoBack(T0 + BACK_AFTER, 5), [])
		assert.deepStrictEqual(botBackups.toGoBack(T0 + 1000 + BACK_AFTER, 5), [
			{ session: CHAT, run: "sesn_1", was: "a" },
		])
		botBackups.wentBack(CHAT)
		assert.isNull(botBackups.nextBack())
	})
})

describe("a model that gave out", () => {
	it("is down, silent, over its rate or quota, or retired", () => {
		for (const [kind, said] of [
			["model_overloaded_error", "Anthropic returned 529: Overloaded"],
			["model_rate_limited_error", "OpenAI returned 429: Slow down"],
			["billing_error", "OpenAI returned 429: insufficient_quota"],
			["model_stream_idle", "Model stream was aborted after sending nothing."],
			["model_retired", "house/a is retired."],
			["model_request_failed_error", "OpenAI returned 503: Unavailable (3 attempts)"],
			["model_request_failed_error", "Anthropic returned 404: model: claude-old"],
			["model_request_failed_error", "OpenAI request failed: Connection reset."],
		] as const) {
			assert.isTrue(modelGaveOut(kind, said), said)
		}
	})

	it("is not one that refused, that was asked wrongly, or whose key was not taken", () => {
		for (const [kind, said] of [
			["model_request_failed_error", "OpenAI returned 400: Invalid tool schema"],
			[
				"model_request_failed_error",
				"OpenAI request failed: Your input exceeds the context window.",
			],
			["model_request_failed_error", "The model provider returned an error."],
			["model_request_failed_error", "Model hit length limit while emitting a tool call."],
			["model_authentication_error", "OpenAI returned 401: Bad key"],
			["model_credential_unavailable", "The key is gone."],
			["empty_model_reply", "Model provider returned an empty reply."],
			["tool_limit", "Too many"],
			["model_request_timeout", "Ten minutes"],
		] as const) {
			assert.isFalse(modelGaveOut(kind, said), said)
		}
	})

	it("is said in a line that is kira's, not a person's", () => {
		const kira = backupNote({ was: "house/claude-a", model: "house/claude-b" })
		assert.strictEqual(kira.line, "Claude A didn't answer. On Claude B for an hour")
		assert.isTrue(isCarryOn({ text: WENT_OVER, kira }))
	})
})
