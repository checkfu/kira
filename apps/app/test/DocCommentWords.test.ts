import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"
import { Composer, FocusDraft } from "../src/ui/uicontext/components/Composer.ts"

// Words chosen in a doc to comment on: the comment box takes the cursor, scrolled into view, each
// time other words are chosen. SEEN: Comment on selected words left the caret in the text and the
// box out of sight below the doc.

const scene = (
	work: (s: Effect.Success<ReturnType<typeof HtmlScene.make<typeof Composer>>>) => void,
) =>
	Effect.runSync(
		Effect.scoped(Effect.map(HtmlScene.make(Composer, { label: "Write in the thread" }), work)),
	)

describe("a comment box under words chosen to comment on", () => {
	it("is asked for, in view, when words are chosen, and again for other words", () => {
		scene((s) => {
			s.expectMount(FocusDraft({ focus: false }))
				.props((props) => ({ ...props, reveal: "1:one click from Settings" }))
				.expectMount(FocusDraft({ focus: false, reveal: "1:one click from Settings" }))
				.props((props) => ({ ...props, reveal: "2:keeps labels" }))
				.expectMount(FocusDraft({ focus: false, reveal: "2:keeps labels" }))
		})
	})
})

/** A doc's comments part as its page draws it once words were chosen to comment on. */
const Chosen = Html.component({
	name: "Chosen",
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
						ToastProvider(h, {
							props: {},
							view: () =>
								ThreadPanel(h, {
									key: "thread",
									props: {
										homeType: "doc",
										home: "doc_a",
										archived: false,
										spot: { quote: "one click from Settings", at: 1 },
									},
								}),
						}),
				}),
		}),
})

describe("a doc's comments, with words chosen", () => {
	it("hands the words to the box, which shows their quote", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Two lines.\n" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Chosen, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("one click from Settings")).toExist()
			const { host } = yield* TestHost.TestHost
			assert.deepInclude(
				host
					.mounts()
					.filter((mount) => mount.mount.name === "Composer.FocusDraft")
					.map((mount) => mount.mount.args),
				{ focus: false, reveal: "1:one click from Settings|0" },
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
