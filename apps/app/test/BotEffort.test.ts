import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotEffort } from "../src/bots/Effort.ts"
import { HostHookOf } from "../src/settings/HostHook.ts"
import { BEA, world } from "./world.ts"

const MAX = `agent_${"d".repeat(32)}`

const max = () =>
	world((board) => {
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
	})

const picker = HtmlLocator.role("combobox", { name: "How hard it thinks" })

describe("how hard a bot thinks", () => {
	it("is picked on its page, and says what it means once set", async () => {
		const { layer, board } = max()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotEffort, { bot: MAX, effort: null })
			yield* page.expect(picker).toHaveValue("default")
			yield* page.change(picker, "high")
			assert.strictEqual(board.hosted.get(MAX)?.effort, "high")

			const again = yield* HtmlPlay.make(BotEffort, { bot: MAX, effort: "high" })
			yield* again.expect(picker).toHaveValue("high")
			yield* again
				.expect(Locator.text("More thinking takes longer and costs more.", { exact: false }))
				.toExist()
			yield* again.change(picker, "default")
			assert.isNull(board.hosted.get(MAX)?.effort)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is said to be one level where the agent service has no more", async () => {
		const older = HostHookOf.toLayer(
			Effect.succeed(() =>
				Effect.succeed({
					state: "off" as const,
					registeredAt: null,
					heardAt: null,
					lacks: [],
					machines: null,
					budgets: null,
					efforts: false,
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotEffort, { bot: MAX, effort: null })
			yield* page.expect(Locator.text("This agent service has one thinking level.")).toExist()
			yield* page.expect(picker).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([max().layer, older]), Effect.runPromise)
	})
})
