import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { RecordBoard } from "../src/ui/uicontext/components/RecordBoard.ts"
import type { BoardCard } from "../src/ui/uicontext/components/RecordBoard.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// KIR-1080: a row's card with a person drew the avatar alone on a first line, so two cards side by
// side began at different heights. A card with no key leads with its title, the person beside it.

const cards: ReadonlyArray<BoardCard> = [
	{ id: "r1", href: "/r1", title: "Globex", person: { _tag: "One", id: "d@x.co", name: "Dee" } },
	{ id: "r2", href: "/r2", title: "Acme" },
	{
		id: "i1",
		href: "/i1",
		overline: "KIR-1",
		title: "Ship it",
		person: { _tag: "NoOne", label: "No one" },
	},
]

const Board = Html.component({
	name: "Board",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				RecordBoard(h, {
					key: "board",
					props: {
						ownKeys: undefined,
						label: "Leads",
						columns: [{ value: "new", label: "New", cards, more: false }],
					},
				}),
		}),
})

/** The cards whose first line reads the given words. */
const firstLine = (words: string) =>
	Locator.make(`the card whose first line reads "${words}"`, (root) =>
		Locator.elements(root).filter(
			(node) =>
				node.attrs?.["data-board-card"] !== undefined &&
				node.children?.[0] !== undefined &&
				Locator.textOf(node.children[0]).trim() === words,
		),
	)

describe("a card on a board", () => {
	it("leads with its title when it has no key, a person or not; a key leads where there is one", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Board, {})
			yield* page.expect(firstLine("Globex")).toHaveCount(1)
			yield* page.expect(firstLine("Acme")).toHaveCount(1)
			yield* page.expect(firstLine("KIR-1")).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
