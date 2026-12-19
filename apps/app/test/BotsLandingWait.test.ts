import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { afterEach, beforeEach, describe, it, vi } from "vitest"
import { makeBoard } from "@kira/board/Board"
import { Landing } from "../src/bots/Landing.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { appLayer, standInBrowser } from "./boardApp.ts"

describe("the Bots landing while its reads are on their way", () => {
	beforeEach(standInBrowser)
	afterEach(() => vi.unstubAllGlobals())
	it("draws the conversation in outline, never a word that is gone a moment later", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Landing, {})
			yield* page.expect(HtmlLocator.role("status")).toHaveText("Opening your last conversation")
			yield* page.expect(Locator.text("Opening…")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer("/bots", { board: makeBoard(memory()) })),
			Effect.runPromise,
		)
	})
})
