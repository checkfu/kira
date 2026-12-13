import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CodeSessionPage } from "../src/CodeSessionPage.ts"
import { placeWords } from "../src/SessionTerminal.ts"
import { NowProvider } from "../src/Now.ts"
import { machineHref } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import type { Board } from "@kira/board/Board"
import { BEA, StageMessage, world } from "./world.ts"

// A session on a person's machine, on the same page as one on the agents' host: the same
// header, byline and words for how it stands, with its terminal where the conversation is.
// Its machine has no line here, so no terminal is drawn: what is read is the frame round it.

const STUDIO = `machine_${"a".repeat(32)}`
const ADA = "ada@example.com"

const Page = Html.component({
	name: "Page",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () => CodeSessionPage(h, { key: "page", props: { id: "code_one" } }),
				}),
		}),
})

const onStudio = (owner: string, then: (board: Board) => void = () => undefined) =>
	world((board) => {
		const who = person(owner, 2)
		if (owner !== BEA) {
			board.people.invite(owner, person(BEA, 1))
			board.people.join(owner, "Ada", person(owner, 1))
		}
		board.machines.connect({ id: STUDIO, name: "Studio" }, who)
		board.code.start(
			{ id: "code_one", title: "Fix the login bug", machine: STUDIO, harness: "codex" },
			who,
			"s1",
		)
		then(board)
	})

describe("A session on a machine, on the session page", () => {
	it("has the page's own header: its title, how it stands in the page's words, its tool and where it runs", async () => {
		const { layer } = onStudio(BEA)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix the login bug" })).toExist()
			// before its terminal it is starting, as the list says of it
			yield* page.expect(Locator.text(", starting")).toExist()
			yield* page.expect(Locator.text("Codex")).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Runs on Studio, offline" }))
				.toHaveAttribute("href", machineHref(STUDIO))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says it starts when its machine is back, and offers no box to type in and no end: it is typed in and ended on its machine", async () => {
		const { layer } = onStudio(BEA)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(Locator.text("Studio is offline. This session starts when it is back"))
				.toExist()
			yield* page.expect(HtmlLocator.role("textbox")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "End session" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Try again" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says why its machine could not start it, as a failed start is said on the host", async () => {
		const { layer } = onStudio(BEA, (board) => {
			board.code.told("code_one", "ended", person(BEA, 3), 3, "tool_missing")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text(", didn't start")).toExist()
			yield* page
				.expect(
					Locator.text("Codex is not installed on Studio, or the connector there cannot find it."),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("in its terminal, says whose it is to type in: its person's, and a watcher's to watch", async () => {
		const mine = onStudio(BEA, (board) => {
			board.code.placed("code_one", "t1", person(BEA, 3), "p1")
			board.code.told("code_one", "waiting", person(BEA, 4), 4)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			// the same words a waiting session on the host has, and the list's: it is hers
			yield* page.expect(Locator.text(", needs you")).toExist()
			yield* page.expect(Locator.text("Type in the terminal to steer it.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(mine.layer), Effect.runPromise)
		const theirs = onStudio(ADA, (board) => {
			board.code.placed("code_one", "t1", person(ADA, 3), "p1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(Locator.text("Only ada types in this terminal. You are watching."))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(theirs.layer), Effect.runPromise)
	})

	it("says where its work is kept once it is over, and that an untouched worktree was removed", async () => {
		const kept = onStudio(BEA, (board) => {
			board.code.placed("code_one", "t1", person(BEA, 3), "p1")
			board.code.housed(
				"code_one",
				{
					_tag: "Worktree",
					path: "/Users/bea/.config/kira/worktrees/shop-code_one",
					branch: "kira/code_one",
					base: "0123456789abcdef0123456789abcdef01234567",
				},
				person(BEA, 3),
			)
			board.code.told("code_one", "ended", person(BEA, 4), 4)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(
					Locator.text(
						"Its work is kept on Studio, on branch kira/code_one, in /Users/bea/.config/kira/worktrees/shop-code_one",
					),
				)
				.toExist()
			yield* page
				.expect(Locator.text("Its work is kept on its machine, on branch kira/code_one."))
				.toExist()
			yield* page
				.expect(Locator.text("What it changed is in its folder on its machine."))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(kept.layer), Effect.runPromise)
		const cleared = onStudio(BEA, (board) => {
			board.code.placed("code_one", "t1", person(BEA, 3), "p1")
			board.code.told("code_one", "ended", person(BEA, 4), 4)
			board.code.housed("code_one", { _tag: "Cleared", branch: "kira/code_one" }, person(BEA, 5))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(
					Locator.text(
						"It changed nothing, so its worktree and its branch kira/code_one were removed from Studio.",
					),
				)
				.toExist()
			yield* page.expect(Locator.text("having changed nothing.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(cleared.layer), Effect.runPromise)
	})

	it("says where it works for each place its machine may say, going and over", () => {
		const worktree = {
			_tag: "Worktree",
			path: "/w/shop-s",
			branch: "kira/s",
			base: "0123456789abcdef",
		} as const
		const rows = [
			[null, false, null],
			[null, true, null],
			[
				{ _tag: "Folder", path: "/notes" },
				false,
				"It works in /notes on Studio, beside anything else at work in that folder.",
			],
			[
				{ _tag: "Folder", path: "/notes" },
				true,
				"It worked in /notes on Studio. What it changed is there.",
			],
			[worktree, false, "It works on branch kira/s, in a worktree of its own on Studio: /w/shop-s"],
			[worktree, true, "Its work is kept on Studio, on branch kira/s, in /w/shop-s"],
			[
				{ _tag: "Cleared", branch: "kira/s" },
				true,
				"It changed nothing, so its worktree and its branch kira/s were removed from Studio.",
			],
		] as const
		for (const [place, over, words] of rows) {
			assert.strictEqual(placeWords(place, "Studio", over), words)
		}
	})

	it("once its terminal is over, reads ended and offers a new session, as one on the host does", async () => {
		const { layer } = onStudio(BEA, (board) => {
			board.code.placed("code_one", "t1", person(BEA, 3), "p1")
			board.code.told("code_one", "ended", person(BEA, 4), 4)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text(", ended")).toExist()
			yield* page.expect(HtmlLocator.role("status", { name: "Ended" })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Start a new session" })).toExist()
			// and does not say Kira kept what it said: a terminal's screen is its machine's
			yield* page.expect(Locator.text("What it said and changed stays here")).toBeAbsent()
			yield* page.expect(Locator.text("What it changed is in its folder on its machine.")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Mark reviewed" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
