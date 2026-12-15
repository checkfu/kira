import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { serverNameOf } from "@kira/board/Connections"
import { appNameOf, askWords, BotAsks, BotAsksOf } from "../src/bots/Asks.ts"
import { AnswerBotAsk } from "../src/BrowserPane.ts"
import { StageMessage, world } from "./world.ts"

// What a bot's run waits on a yes for, in its conversation: allowed once, or denied with a reason.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const Stage = Html.component({
	name: "AsksStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => BotAsks(h, { key: "asks", props: { id: CHAT, bot: MAX } }),
})

const server = (asks: ReadonlyArray<{ id: string; tool: string; input: string }>) => {
	const given: Array<{ ask: string; allow: boolean; why: string | null }> = []
	const layer = Layer.mergeAll(
		BotAsksOf.toLayer(Effect.succeed(() => Effect.succeed({ asks }))),
		AnswerBotAsk.toLayer(
			Effect.succeed(({ ask, allow, why }) =>
				Effect.sync(() => void given.push({ ask, allow, why })),
			),
		),
	)
	return { layer: Layer.provideMerge(layer, world().layer), given }
}

describe("what a bot's run waits on a yes for", () => {
	it("is said in words, with what it would run, and allowed once", async () => {
		const { layer, given } = server([
			{ id: "ask_1", tool: "bash", input: '{"command":"rm -rf build"}' },
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("It wants to run a command")).toExist()
			yield* page.expect(Locator.text("rm -rf build")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Allow once" }))
			yield* TestHost.settle
			assert.deepStrictEqual(given, [{ ask: "ask_1", allow: true, why: null }])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is denied with the reason its person wrote, and never offers Always allow here", async () => {
		const { layer, given } = server([{ id: "ask_1", tool: "write", input: '{"path":"notes.md"}' }])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: /Always allow/u })).toBeAbsent()
			yield* page.type(
				HtmlLocator.label("Why not, told to the bot with a Deny"),
				"Not in that folder",
			)
			yield* page.click(HtmlLocator.role("button", { name: "Deny" }))
			yield* TestHost.settle
			assert.deepStrictEqual(given, [{ ask: "ask_1", allow: false, why: "Not in that folder" }])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("leaves the browser take-over to its own card", async () => {
		const { layer } = server([{ id: "ask_h", tool: "request_browser_handoff", input: "{}" }])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "Allow once" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a held call of a connected app", () => {
	const connection = {
		id: "connection_0123456789abcdef0123456789abcdef",
		server: "https://mcp.example.com/v1",
	}
	it("is said by the app's name and the tool's, with where it goes taken from the connection", () => {
		const server = serverNameOf(connection)
		assert.strictEqual(appNameOf(connection.server), "mcp.example.com")
		assert.deepStrictEqual(askWords({ tool: "send_message", server }, [connection]), {
			title: "It wants to use mcp.example.com: send_message",
			goesTo: connection.server,
		})
		// the host's own tool, or a server Kira has no connection for: said as before, and no address
		assert.deepStrictEqual(askWords({ tool: "bash" }, [connection]), {
			title: "It wants to run a command",
			goesTo: null,
		})
		assert.strictEqual(
			askWords({ tool: "x", server: "app_000000000000" }, [connection]).goesTo,
			null,
		)
	})
})
