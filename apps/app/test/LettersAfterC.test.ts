import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import { Router } from "effect/ui"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { app } from "../src/app.ts"
import { KiraClient } from "../src/kira/Client.ts"
import { AppRoute } from "../src/routes.ts"
import { servicesOver } from "../src/services.ts"
import { closed } from "../src/ui/uicontext/components/app/closed.ts"
import { BackOr, FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { BEA } from "./world.ts"

// SEEN by a tester: the Filter menu open, Escape, then C and a title typed at once. C did not open
// New issue, the title's letters ran as the list's keys (a peek opened), and a later "c" opened the
// dialog: the issue was filed as "heck". Issues titled "heck, add a blue…" and "alled Flow…" on a
// stage are the same loss without a menu: between C and the title taking focus, keys go to the
// page. Played in the whole app, as the browser has it: here the dialog's own focus (a frame after
// it opens, in the browser) never comes, so the window between C and the field stays open, and
// every letter typed after C shows where it would go.

/** Bea's board: two issues on the list, so the list's keys have rows to move over. */
const seeded = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.issues.file({ id: "issue_a", title: "Ship it", status: "todo" }, person(BEA, 2), "k-a")
	board.issues.file({ id: "issue_b", title: "Fix it", status: "todo" }, person(BEA, 3), "k-b")
	return board
}

/** Bea's board with one issue still in Triage, where 3 marks it a duplicate. */
const withTriage = () => {
	const board = seeded()
	board.issues.file({ id: "issue_t", title: "Odd crash", status: "triage" }, person(BEA, 4), "k-t")
	return board
}

const BOT = `agent_${"b".repeat(32)}`
const CHAT = `chat_${"c".repeat(32)}`

/** Bea's board with her bot Rex and one chat with it. */
const withChat = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.hosted.make({ id: BOT, name: "Rex", emoji: "🦖", instructions: "" }, person(BEA, 2), null)
	board.hosted.made(BOT, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 3)
	board.hosted.startChat({ id: CHAT, bot: BOT, text: "Find a slot" }, person(BEA, 4))
	return board
}

/** The board over the RPC protocol in memory, reached as Bea: the one edge replaced. */
const clientOver = (board: ReturnType<typeof makeBoard>) =>
	Layer.effect(KiraClient, RpcTest.makeClient(Api)).pipe(
		Layer.provide(Api.toLayer(Effect.sync(() => handlers(board, PLAIN_HEADERS)))),
		Layer.provideMerge(
			Layer.succeed(RpcClient.CurrentHeaders, Headers.fromInput({ [ACTOR_HEADER]: BEA })),
		),
	)

/** The app's services as `entry.ts` gives them, over the board, opened at `url`. */
const appLayer = (board: ReturnType<typeof makeBoard>, url = "/") =>
	servicesOver(clientOver(board)).pipe(
		Layer.provideMerge(FollowLink.layer),
		Layer.provideMerge(BackOr.layer),
		Layer.provideMerge(Router.memory({ routes: AppRoute, url })),
		Layer.provideMerge(TestHost.layer({ logSize: 100_000 })),
	)

/** A WebSocket that never opens: the live line is down, so the page asks the board instead. */
class ClosedSocket extends EventTarget {
	readonly readyState = 3
	send() {}
	close() {}
}

const titleField = HtmlLocator.role("textbox", { name: "Issue title" })
const filterButton = HtmlLocator.role("button", { name: "Filter" })

describe("C, then a title typed at once", () => {
	beforeEach(() => {
		vi.stubGlobal("location", new URL("http://localhost/"))
		vi.stubGlobal("WebSocket", ClosedSocket)
		vi.stubGlobal("window", new EventTarget())
	})
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it("puts every letter in the title: none runs as the page's keys", async () => {
		const { ran, inTitle, popupId, finalFocus } = await Effect.gen(function* () {
			const props = yield* Router.props(AppRoute)
			const page = yield* closed(HtmlPlay.make(app.App, props))
			yield* TestHost.settle
			const { log } = yield* TestHost.TestHost
			// a row of the list has focus, as after j: its keys are j, k, x and Space (the peek)
			yield* page.press("j")
			// the Filter menu, opened (its button names the menu it opens) and closed by Escape
			yield* page.click(filterButton)
			const popupId = page.root.get(filterButton).attrs?.["data-menu-trigger"]
			yield* page.keydown(HtmlLocator.role("searchbox"), "Escape")
			const finalFocus = page.root.get(filterButton).attrs?.["data-final-focus"]
			// focus back on the list's row, then C and the title, with no pause between
			yield* page.press("j")
			yield* page.press("c")
			const before = log.entries().length
			for (const key of ["C", "h", "e", "c", "k", " ", "x", "j", "k"]) {
				yield* page.press(key)
				// a letter typed into the title sends nothing here: the field takes it as text
				yield* Effect.exit(page.expectIgnored())
			}
			const inTitle = (yield* Effect.exit(page.expect(titleField).toBeFocused()))._tag === "Success"
			const ran = log
				.entries()
				.slice(before)
				.flatMap((entry) =>
					entry._tag === "Update"
						? [`${entry.path}: ${String((entry.message as { _tag?: string })._tag)}`]
						: [],
				)
			return { ran, inTitle, popupId, finalFocus }
		}).pipe(Effect.scoped, Effect.provide(appLayer(seeded())), Effect.runPromise)
		// the letters went to the title, which takes them as text: no key of the page or the list ran
		assert.deepStrictEqual(ran, [])
		assert.isTrue(inTitle, "the title has focus from the turn C opened it")
		// and as the Filter menu closes, focus comes back to its button, so C is heard at once
		assert.isString(popupId)
		assert.strictEqual(finalFocus, popupId)
	}, 60_000)
})

// SEEN by a tester: a click in a chat's messages gave their scroller focus (it can take it, to be
// scrolled by keys), and " cat" typed next opened New issue, titled "at". Letters typed while focus
// rests on a region that isn't a control run no page key.
describe("a letter typed in a chat's messages", () => {
	beforeEach(() => {
		vi.stubGlobal("location", new URL("http://localhost/"))
		vi.stubGlobal("WebSocket", ClosedSocket)
		vi.stubGlobal("window", new EventTarget())
	})
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it("runs no page key: C there does not start a new issue", async () => {
		const { ran, dialogs } = await Effect.gen(function* () {
			const props = yield* Router.props(AppRoute)
			const page = yield* closed(HtmlPlay.make(app.App, props))
			yield* TestHost.settle
			const { log } = yield* TestHost.TestHost
			// the messages' scroller, as a click there leaves it
			yield* page.focus(HtmlLocator.role("region", { name: "Chat with Rex" }))
			const before = log.entries().length
			for (const key of [" ", "c", "a", "t"]) {
				yield* page.press(key)
				yield* Effect.exit(page.expectIgnored())
			}
			const ran = log
				.entries()
				.slice(before)
				.flatMap((entry) =>
					entry._tag === "Update"
						? [String((entry.message as { _tag?: string })._tag)].filter(
								(tag) => tag !== "KeptLetter",
							)
						: [],
				)
			const dialogs = (yield* Effect.exit(page.expect(titleField).toBeFocused()))._tag
			return { ran, dialogs }
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer(withChat(), `/bots/chats/${CHAT}`)),
			Effect.runPromise,
		)
		// nothing ran: no New issue opened, no other page key
		assert.deepStrictEqual(ran, [])
		assert.strictEqual(dialogs, "Failure", "no New issue dialog took focus")
	}, 60_000)
})

/** The field whose accessible name is `name`, as a picker's search names itself: "Change status…". */
const named = (name: string) =>
	Locator.make(`the field "${name}"`, (root) =>
		Locator.elements(root).filter(
			(node) => node.tag === "input" && node.attrs?.["aria-label"] === name,
		),
	)

/**
 * A key that opens a field, then letters at once, with no pause: every one goes to the field. The
 * field has focus from the step that pressed the key, and the letters run no key of the page or a
 * list (C would start a new issue, j, k and x would move or pick a row).
 */
const opensItsField = (
	what: string,
	url: string,
	board: () => ReturnType<typeof makeBoard>,
	before: ReadonlyArray<string>,
	key: readonly [string, { readonly meta?: boolean; readonly shift?: boolean }?],
	field: Locator.Locator,
) =>
	it(
		what,
		async () => {
			const { ran, focused } = await Effect.gen(function* () {
				const props = yield* Router.props(AppRoute)
				const page = yield* closed(HtmlPlay.make(app.App, props))
				yield* TestHost.settle
				const { log } = yield* TestHost.TestHost
				for (const each of before) yield* page.press(each)
				yield* page.press(key[0], key[1])
				const start = log.entries().length
				for (const letter of ["c", "j", "x", "k"]) {
					yield* page.press(letter)
					yield* Effect.exit(page.expectIgnored())
				}
				// what ran besides the field's own handling of its keys (a menu's search hears them itself)
				const ran = log
					.entries()
					.slice(start)
					.flatMap((entry) =>
						entry._tag === "Update"
							? [
									`${entry.path.split("/").at(-1)}: ${String((entry.message as { _tag?: string })._tag)}`,
								]
							: [],
					)
					.filter((update) => !update.endsWith(": PressedInputKey"))
				const focused = (yield* Effect.exit(page.expect(field).toBeFocused()))._tag === "Success"
				return { ran, focused }
			}).pipe(Effect.scoped, Effect.provide(appLayer(board(), url)), Effect.runPromise)
			assert.deepStrictEqual(ran, [])
			assert.isTrue(focused, "the field has focus from the turn its key opened it")
		},
		60_000,
	)

// SEEN: the first letters typed after a key that opens a field were lost, or ran as the page's
// keys, as with C (above). Each key that opens a field focuses it in its own update (`focusOpened`).
describe("a key that opens a field", () => {
	beforeEach(() => {
		vi.stubGlobal("location", new URL("http://localhost/"))
		vi.stubGlobal("WebSocket", ClosedSocket)
		vi.stubGlobal("window", new EventTarget())
	})
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	opensItsField("⌘K: Search's field", "/", seeded, [], ["k", { meta: true }], named("Search"))
	opensItsField(
		"S on an issue: its status picker's search",
		"/issue/KIR-1",
		seeded,
		[],
		["s"],
		named("Change status…"),
	)
	opensItsField(
		"3 on an issue in Triage: the duplicate picker's search",
		"/issue/KIR-3",
		withTriage,
		[],
		["3"],
		named("Change duplicate of…"),
	)
	opensItsField(
		"S on a list's row: its status menu's search",
		"/",
		seeded,
		["j"],
		["s"],
		named("Set status…"),
	)
})
