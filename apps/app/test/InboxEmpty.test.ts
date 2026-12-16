import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// One list, so one pair of empty words: what isn't here, and where chat's counts live instead.

const TheInbox = Html.component({
	name: "TheInbox",
	props: Schema.Struct({}),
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
							children: [InboxNotices(h, { key: "inbox", props: { open: null } })],
						}),
				}),
		}),
})

const MAX = `agent_${"d".repeat(32)}`
const NOTHING = Locator.text("Nothing is waiting on you")
const WHY = Locator.text(
	"Questions for you, work given to you, and anything of yours that stopped show here. Chat has its own counts.",
)
/** The list's own words, said when the page passes none. */
const CAUGHT_UP = Locator.text("You're all caught up.")
const HELD = HtmlLocator.role("link", { name: /Archive an issue: KIR-1/u })

/** Bea's workspace with no notice; with `waiting`, a bot's command held for her yes. */
const seeded = (waiting: boolean) =>
	world((board) => {
		if (!waiting) {
			return
		}
		board.approvals.ask(
			{
				id: "appr_1",
				bot: MAX,
				for: BEA,
				day: new Date().toISOString().slice(0, 10),
				why: "It archives an issue.",
				held: { command: "IssueArchive", input: JSON.stringify({ issue: "KIR-1" }), key: "k1" },
				shown: "IssueArchive\nissue: KIR-1",
			},
			Date.now(),
		)
	})

describe("the inbox's empty words", () => {
	it("say what the one list is for, and that chat has its own counts", async () => {
		const { layer } = seeded(false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(NOTHING).toExist()
			yield* page.expect(WHY).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("wait for what the list holds to be read: while a held command waits, there is no empty state", async () => {
		const { layer } = seeded(true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(HELD).toExist()
			yield* page.expect(NOTHING).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("are the page's own when it passes none beside the list", async () => {
		const { layer } = seeded(false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(CAUGHT_UP).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
