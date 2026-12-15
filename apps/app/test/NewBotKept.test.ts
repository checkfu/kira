import { Api } from "@kira/board/Api"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "@kira/board/Handlers"
import { Effect, Layer } from "effect"
import { FetchHttpClient, Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import { Router } from "effect/ui"
import { HtmlLocator, TestHtmlHost } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { KiraClient } from "../src/kira/Client.ts"
import { AppRoute } from "../src/routes.ts"
import { servicesOver } from "../src/services.ts"
import { BackOr, FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { NOT_SAVED_YET } from "../src/UnsavedText.ts"
import { BEA } from "./world.ts"
import type { Board } from "./boardApp.ts"
import { opened, seeded, serverOver, standInBrowser } from "./boardApp.ts"

// SEEN by the tester: a bot made ("Tri": a name, a face, Make bot), the next Make a bot opened with
// what the last one was told still in "What it should do", and said "Not saved yet". Those words
// are kept in the tab while no bot is made from them; once one is, they are let go before its
// page opens (this page goes, and with it the box that would let them go). A refused make keeps
// them, to try again.

/** This tab's session storage, as a browser keeps it: what moving between pages leaves in place. */
const kept = new Map<string, string>()
const sessionStorageHere = {
	getItem: (key: string) => kept.get(key) ?? null,
	setItem: (key: string, value: string) => {
		kept.set(key, value)
	},
	removeItem: (key: string) => {
		kept.delete(key)
	},
	clear: () => {
		kept.clear()
	},
	key: (index: number) => [...kept.keys()][index] ?? null,
	get length() {
		return kept.size
	},
}

beforeEach(() => {
	standInBrowser()
	kept.clear()
	vi.stubGlobal("sessionStorage", sessionStorageHere)
})
afterEach(() => {
	vi.unstubAllGlobals()
})

/** The whole app over a board, its workspace with an agents' host or without one. */
const app = (at: string, board: Board, hosted: boolean) =>
	servicesOver(
		Layer.effect(KiraClient, RpcTest.makeClient(Api)).pipe(
			Layer.provide(
				served(Effect.sync(() => handlers(board, PLAIN_HEADERS, undefined, undefined, hosted))),
			),
			Layer.provideMerge(
				Layer.succeed(RpcClient.CurrentHeaders, Headers.fromInput({ [ACTOR_HEADER]: BEA })),
			),
		),
	).pipe(
		Layer.provide(Layer.succeed(FetchHttpClient.Fetch, serverOver(board))),
		Layer.provideMerge(FollowLink.layer),
		Layer.provideMerge(BackOr.layer),
		Layer.provideMerge(Router.memory({ routes: AppRoute, url: at })),
		Layer.provideMerge(TestHtmlHost.layer()),
		Layer.provideMerge(TestHost.layer({ logSize: 100_000 })),
	)

/** Longer than words rest before they are kept (KeptDraft), on the clock the whole app runs on. */
const rested = Effect.andThen(
	Effect.promise(
		() =>
			new Promise((done) => {
				setTimeout(done, 400)
			}),
	),
	TestHost.settle,
)

const TOLD = "Answer in one short line."
const dialog = HtmlLocator.role("dialog", { name: "Make a bot" })
const newBot = Locator.inside(
	Locator.tag("header"),
	HtmlLocator.role("button", { name: "New bot" }),
)
const todo = HtmlLocator.role("textbox", { name: "What it should do" })
/** what a bot is made without, until More is pressed */
const more = Locator.inside(dialog, HtmlLocator.role("button", { name: "More" }))
/** What a new bot should do, kept for Bea. */
const KEPT_AT = `composer-draft:${BEA}:unsaved:new-bot-instructions`

describe("What a new bot should do, typed in Make a bot", () => {
	it("is let go once the bot is made: the next Make a bot opens blank", async () => {
		const board = seeded()
		const at = await Effect.gen(function* () {
			const page = yield* opened
			const router = yield* Router.Router
			yield* page.click(newBot)
			yield* page.type(HtmlLocator.role("textbox", { name: /Name/u }), "Tri")
			yield* page.click(HtmlLocator.role("radio", { name: "Green square" }))
			yield* page.click(more)
			yield* page.type(todo, TOLD)
			// kept once the typing rests
			yield* rested
			assert.isTrue(kept.has(KEPT_AT), "typed and not made: kept for a reload")
			yield* page.click(Locator.inside(dialog, HtmlLocator.role("button", { name: "Make bot" })))
			yield* TestHost.settle
			const landed = router.location().url
			assert.isFalse(kept.has(KEPT_AT), "made from: let go")
			yield* router.push(AppRoute.BotsYours())
			yield* TestHost.settle
			yield* page.click(newBot)
			yield* rested
			yield* page.click(more)
			yield* page.expect(todo).toHaveValue("")
			yield* page.expect(Locator.inside(dialog, Locator.text(NOT_SAVED_YET))).toBeAbsent()
			return landed
		}).pipe(Effect.scoped, Effect.provide(app("/bots/yours", board, true)), Effect.runPromise)
		// made, and opened on its page
		assert.match(at, /^\/bots?\//u)
		assert.notStrictEqual(at, "/bots/yours")
	})
})
