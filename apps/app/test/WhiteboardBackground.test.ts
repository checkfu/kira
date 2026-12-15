import { WhiteboardChange } from "@kira/board/Whiteboards"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { inDark, SHEET } from "../src/ui/uicontext/components/canvas/Color.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { Track } from "../src/ui/uicontext/components/canvas/Viewport.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { boardLook } from "../src/whiteboard/BoardLook.ts"
import { drawingOf, PLAIN } from "../src/whiteboard/BoardPictures.ts"
import { named, SHEETS, sheetOf } from "../src/whiteboard/Sheets.ts"
import { world } from "./world.ts"

// What a whiteboard is drawn on: picked in its menu, the same for everyone, and in every picture.

const box = {
	id: "a",
	kind: "rect",
	name: "a",
	parent: null,
	x: 0,
	y: 0,
	w: 100,
	h: 100,
} satisfies Shape

const StageMessage = UiSchema.TaggedEnum({
	Said: { changes: Schema.Array(Schema.Json) },
	/** the board read again, as someone else left it */
	Read: { mark: Schema.Finite, background: Schema.optional(Schema.String) },
})

/** The board's page: keeps what it said, and gives it what is read. */
const Stage = Html.component({
	name: "BackgroundStage",
	model: Schema.Struct({
		said: Schema.Array(Schema.Json),
		mark: Schema.Finite,
		background: Schema.optional(Schema.String),
	}),
	message: StageMessage,
}).make({
	init: () => ({ said: [], mark: 1 }),
	update: ($, message) =>
		StageMessage.match(message, {
			Said: ({ changes }) => $.evolve({ said: [...$.model.said, ...changes] }),
			Read: ({ mark, background }) => $.evolve({ mark, background }),
		}),
	view: (h, model) =>
		h.div.children(
			h.button.on("click", StageMessage.Read({ mark: 2, background: "rose" })).children("Read"),
			h.button.on("click", StageMessage.Read({ mark: 3, background: "plaid" })).children("Newer"),
			Board(h, {
				key: "board",
				props: {
					id: "w",
					label: "Board",
					shapes: [box],
					mark: model.mark,
					background: model.background,
					sending: false,
					peers: [],
					pins: [],
					shown: null,
					locked: false,
					prefix: "t",
				},
				onEmit: (event) =>
					event._tag === "Changed" ? StageMessage.Said({ changes: event.changes }) : undefined,
			}),
		),
})

const button = (name: string) => HtmlLocator.role("button", { name })

describe("a whiteboard's background", () => {
	it("is picked in the menu, said as a step the board takes, and follows what others pick", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.mounted(Track, { _tag: "MeasuredViewport", w: 900, h: 600 })
			yield* TestHost.settle
			const picked = (label: string) =>
				page
					.expect(HtmlLocator.role("menuitemradio", { name: label }))
					.toHaveAttribute("aria-checked", "true")
			yield* page.click(button("Board menu"))
			yield* page.fire(HtmlLocator.role("menuitem", { name: "Canvas background" }), "keydown", {
				key: "ArrowRight",
			})
			yield* TestHost.settle
			yield* picked("Plain")
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Blue" }))
			yield* TestHost.settle
			const said = page.root.model()?.said ?? []
			assert.deepStrictEqual(
				yield* Schema.decodeUnknownEffect(Schema.Array(WhiteboardChange))(said),
				[{ _tag: "Background", background: "blue" }],
			)
			yield* picked("Blue")
			yield* page.click(button("Read"))
			yield* TestHost.settle
			yield* picked("Rose")
			// a name from a newer build is drawn as the plain sheet
			yield* page.click(button("Newer"))
			yield* TestHost.settle
			yield* picked("Plain")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is behind every picture of the board, turned over in the dark, and behind none without one", () => {
		const blue = sheetOf("blue")
		const drawn = (look: Partial<typeof PLAIN>) =>
			drawingOf([box], [], { ...PLAIN, ...look }, blue)?.svg ?? ""
		assert.include(drawn({}), `fill="${blue}"/>`)
		assert.include(drawn({ dark: true }), `fill="${inDark(blue)}"/>`)
		assert.notInclude(drawn({ background: false }), blue)
		assert.include(
			boardLook({ _tag: "Board", shapes: [box], ids: [], scale: 1, background: "blue" })?.svg ?? "",
			`fill="${blue}"/>`,
		)
		// the plain sheet in the dark is the dark board
		assert.strictEqual(inDark(SHEET.light), SHEET.dark)
		assert.strictEqual(new Set(SHEETS.map(({ color }) => inDark(color))).size, SHEETS.length)
		assert.isNull(named("plaid"))
	})
})
