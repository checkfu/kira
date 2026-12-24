import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, expect, it } from "vitest"
import { DocsSidebar } from "../src/DocsSidebar.ts"
import { NowProvider } from "../src/Now.ts"
import { SHELL_FRAME } from "../src/ShellFrame.ts"
import { AppShell, HearFrameButtons } from "../src/ui/uicontext/components/AppShell.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { WhiteboardSaver } from "../src/whiteboard/Saver.ts"
import { WhiteboardPage } from "../src/whiteboard/WhiteboardPage.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A whiteboard has nothing of its own for the sidebar, so the column keeps the list of whiteboards,
// as Issues and Docs keep theirs, with the same control to put it away.

const Framed = Html.component({
	name: "Framed",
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
								AppShell(h, {
									key: "shell",
									props: { ownKeys: undefined, label: "Whiteboards", ...SHELL_FRAME },
									onEmit: {},
									slots: {
										rail: h.div.children(
											h.a.attrs({ href: "/", "aria-label": "Home" }).children("H"),
										),
										sidebar: DocsSidebar(h, {
											key: "whiteboards",
											props: { kind: "whiteboard", current: "w" },
										}),
										main: WhiteboardSaver(h, {
											key: "saver",
											open: "w",
											children: WhiteboardPage(h, { key: "page", props: { id: "w" } }),
										}),
									},
								}),
							],
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		board.docs.create({ id: "w", kind: "whiteboard", title: "Launch sketch" }, person(BEA, 2), "k1")
	})

const hide = HtmlLocator.role("button", { name: "Hide whiteboards" })
const show = HtmlLocator.role("button", { name: "Show whiteboards" })
const edge = Locator.attr("aria-label", "Resize whiteboards")

describe("a whiteboard in the one sidebar", () => {
	it("keeps the list in the column, with the control that hides it in its header", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Framed, {})
			yield* page.expect(edge).toExist()
			yield* page.expect(hide).toExist()
			expect(page.root.get(hide).attrs?.["aria-expanded"]).toBe("true")
			// put away by the control, and back by ⌘B
			yield* page.mounted(HearFrameButtons, { _tag: "ClickedSidebarToggle", place: "page" })
			yield* page.expect(edge).toBeAbsent()
			yield* page.expect(show).toExist()
			yield* page.press("b", { code: "KeyB", meta: true })
			yield* page.expect(edge).toExist()
			yield* page.expect(hide).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
