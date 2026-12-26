import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DesignPage } from "../src/design/DesignPage.ts"
import { Track } from "../src/design/StageTrack.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { LookingProvider } from "../src/Looking.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { item, layerRow, read, region, seeded } from "./designFile.ts"
import { BEA, StageMessage } from "./world.ts"

const ADA = "ada@example.com"

/** The design's page as the shell draws it, inside what says whether its reader may only look. */
const Shell = Html.component({
	name: "DesignShell",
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
					view: () =>
						Toaster(h, {
							children: [
								LiveIssues(h, { key: "live" }),
								LookingProvider(h, {
									key: "looking",
									view: () => DesignPage(h, { key: "page", props: { id: "f" } }),
								}),
							],
						}),
				}),
		}),
})

/** A design with a card on it, read by Bea in this role. */
const readBy = (role: "member" | "viewer") => {
	const made = seeded()
	made.board.people.invite(ADA, person(BEA, 10))
	made.board.people.join(ADA, "Ada", person(ADA, 10))
	made.board.people.setRole(ADA, "owner", person(BEA, 11))
	made.board.people.setRole(BEA, role, person(ADA, 12))
	return made
}

// that a viewer has none of its tools is held with the other pages', in Looking.test.ts
describe("a design's page, by who reads it", () => {
	for (const role of ["member", "viewer"] as const) {
		it(`${role}: reads a layer and takes it out, and ${role === "member" ? "may" : "may not"} bring one in`, async () => {
			const { board, layer } = readBy(role)
			const before = read(board)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Shell, {})
				yield* TestHost.settle
				yield* page.expect(Locator.text("This design is archived.", { exact: false })).toBeAbsent()
				yield* page.click(layerRow("Card"))
				yield* page.expect(region("Export")).toExist()
				if (role === "viewer") {
					// SEEN: it was sent, and came back as "Couldn't undo"
					yield* page.press("z", { code: "KeyZ", meta: true })
					yield* TestHost.settle
					yield* page.expect(Locator.text("Couldn't undo")).toBeAbsent()
				}
				yield* page.click(HtmlLocator.role("button", { name: "File" }))
				const brings = page.expect(item(/^Import HTML/u))
				yield* role === "member" ? brings.toExist() : brings.toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(read(board), before)
		})

		it(`${role}: is told a design is archived, and ${role === "member" ? "may" : "may not"} restore it`, async () => {
			const { board, layer } = readBy(role)
			board.docs.edit("f", "archived", false, true, person(ADA, 13), "away")
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Shell, {})
				yield* TestHost.settle
				yield* page.expect(Locator.text("This design is archived.", { exact: false })).toExist()
				const restore = page.expect(HtmlLocator.role("button", { name: "Restore" }))
				yield* role === "member" ? restore.toExist() : restore.toBeAbsent()
				const wayBack = page.expect(Locator.text("Restore it", { exact: false }))
				yield* role === "member" ? wayBack.toExist() : wayBack.toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})
	}
})

/** What puts the tool in hand to use on the canvas: Enter, or a click. */
const USES = [
	[
		"Enter",
		{
			_tag: "PressedStageKey",
			key: "Enter",
			code: "Enter",
			mod: false,
			shift: false,
			alt: false,
		},
	],
	["a click", { _tag: "Drew", box: { x: 500, y: 300, width: 0, height: 0 }, over: null }],
] as const

describe("a tool in hand when its holder is made a viewer", () => {
	for (const [how, use] of USES) {
		for (const letter of ["r", "t", "f"]) {
			it(`${letter}, then ${how}: adds nothing, keeps what is picked, and is put down`, async () => {
				const { board, layer, pulse } = readBy("member")
				const before = read(board)
				const canvas = HtmlLocator.role("application", { name: "Canvas" })
				await Effect.gen(function* () {
					const page = yield* HtmlPlay.make(Shell, {})
					yield* TestHost.settle
					yield* page.click(layerRow("Card"))
					yield* page.press(letter)
					yield* page.expect(canvas).toHaveAttribute("data-armed", /./u)
					board.people.setRole(BEA, "viewer", person(ADA, 13))
					yield* pulse
					yield* TestHost.settle
					// the page reads a moment after the pulse moves
					yield* TestClock.adjust("2 seconds")
					yield* TestHost.settle
					yield* page.expect(canvas).toHaveAttribute("data-archived", "")
					yield* page.mounted(Track, use)
					yield* TestHost.settle
					yield* page.expect(canvas).toHaveAttribute("data-selected", "card")
					yield* page.expect(canvas).toHaveAttribute("data-armed", false)
				}).pipe(
					Effect.scoped,
					Effect.provide(Layer.merge(layer, TestClock.layer())),
					Effect.runPromise,
				)
				assert.deepStrictEqual(read(board), before)
			})
		}
	}
})
