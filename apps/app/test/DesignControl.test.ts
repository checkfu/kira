import { controlIn, controlText, FIRST_CONTROLS } from "@kira/board/Control"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { optionNamed, ranged } from "../src/design/InspectorControl.ts"
import { linkAt, takesKey } from "../src/design/Present.ts"
import { Track } from "../src/design/StageTrack.ts"
import { File, read, seeded } from "./designFile.ts"
import { BEA } from "./world.ts"

// A control on a design's canvas, and a control where the design is presented. That it can be typed
// in there takes a browser: tools/paths.ts.

const withField = () => {
	const made = seeded()
	made.board.designs.edit(
		"f",
		0,
		[
			{
				id: "o3",
				_tag: "AddLayer",
				layer: "email",
				kind: "control",
				home: { parent: "card" },
				place: "j",
				name: "Email",
				content: controlText({
					...FIRST_CONTROLS.Field.control,
					type: "password",
					placeholder: "Your email",
				}),
				styles: { width: "200px", "placeholder:color": "#999999" },
			},
			...Object.values(FIRST_CONTROLS).map(({ name, control }, at) => ({
				id: `each${at}`,
				_tag: "AddLayer" as const,
				layer: control._tag,
				kind: "control" as const,
				home: { parent: "card" },
				place: `k${at + 1}`,
				name,
				content: controlText(control),
			})),
		],
		person(BEA, 5),
	)
	return made
}

const layerNamed = (id: string) => Locator.attr("data-layer", id)
const at = (localName: string, link: string | null = null) => ({
	localName,
	getAttribute: () => link,
})

describe("a control on the canvas", () => {
	it("is a layer to pick, with an element in it that nothing reaches", async () => {
		const { layer } = withField()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const inside = Locator.inside(layerNamed("email"), Locator.tag("input"))
			yield* page.expect(inside).toHaveAttribute("inert", "")
			yield* page.expect(inside).toHaveAttribute("value", "Your email")
			// a placeholder is words to read, and never dots
			yield* page.expect(inside).toHaveAttribute("type", "text")
			for (const { control } of Object.values(FIRST_CONTROLS)) {
				yield* page
					.expect(Locator.inside(layerNamed(control._tag), Locator.attr("inert", "")))
					.toExist()
			}
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "email", shift: false })
			yield* page
				.expect(HtmlLocator.role("application", { name: "Canvas" }))
				.toHaveAttribute("data-selected", "email")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a control's settings", () => {
	it("are set in the inspector, and a new one is added from the tool strip", async () => {
		const { layer, board } = withField()
		const held = (id: string) =>
			controlIn(read(board).find((each) => each.id === id)?.content ?? "")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "email", shift: false })
			yield* page.change(HtmlLocator.label("Placeholder"), "Work email")
			assert.include(held("email"), { placeholder: "Work email", type: "password" })
			yield* page.change(HtmlLocator.label("Type"), "email")
			assert.include(held("email"), { placeholder: "Work email", type: "email" })
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "Select", shift: false })
			yield* page.change(HtmlLocator.label("Option 1"), "Second")
			assert.deepInclude(held("Select"), {
				options: ["Second 2", "Second", "Third"],
				value: "Second 2",
			})
			yield* page.click(HtmlLocator.role("button", { name: "Remove option 1" }))
			assert.deepInclude(held("Select"), { options: ["Second", "Third"], value: "Second" })
			yield* page.click(HtmlLocator.role("button", { name: "Add option" }))
			assert.deepInclude(held("Select"), { options: ["Second", "Third", "Option"] })
			// taken in hand from the menu, and added at once when picked again
			const before = read(board).length
			for (const _ of ["in hand", "added"]) {
				yield* page.click(HtmlLocator.role("button", { name: "Add control" }))
				yield* page.click(HtmlLocator.role("menuitem", { name: "Checkbox" }))
			}
			assert.lengthOf(read(board), before + 1)
			assert.include(controlIn(read(board).at(-1)?.content ?? ""), { _tag: "Check" })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keep a slider's value within its ends, and options apart", () => {
		assert.deepStrictEqual(ranged({ min: 0, max: 10, value: 5 }, "min", 20), {
			min: 20,
			max: 21,
			value: 20,
		})
		assert.deepStrictEqual(ranged({ min: 0, max: 10, value: 5 }, "value", 50), {
			min: 0,
			max: 10,
			value: 10,
		})
		assert.strictEqual(optionNamed(["A", "A 2"], "A"), "A 3")
	})
})

describe("a control where the design is presented", () => {
	it("takes its own keys and presses, and leaves Escape", () => {
		const field = [at("input"), at("div", "next")]
		assert.isTrue(takesKey(field, "ArrowRight"))
		assert.isTrue(takesKey(field, " "))
		assert.isFalse(takesKey(field, "Escape"))
		assert.isTrue(takesKey([at("button")], " "))
		assert.isFalse(takesKey([at("button")], "ArrowRight"))
		assert.isFalse(takesKey([at("div")], " "))
		assert.strictEqual(linkAt(field), undefined)
		assert.strictEqual(linkAt([at("input", "own"), at("div", "next")]), "own")
	})
})
