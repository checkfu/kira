import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { framesOf, motionRenamed, playingOf, stepAdded, stepMoved } from "../src/design/Motions.ts"
import { Track } from "../src/design/StageTrack.ts"
import { File, plain, read, seeded } from "./designFile.ts"

// A layer's motion in the inspector. That it moves when it is played, and is still otherwise, takes
// a browser: tools/paths.ts.

const button = (name: string) => HtmlLocator.role("button", { name })

describe("a motion in the inspector", () => {
	it("starts from a preset, which is the design's from then on, and its steps are set", async () => {
		const { layer, board } = seeded()
		const held = () => read(board).find((each) => each.id === "card")?.styles ?? {}
		const steps = (name: string) => {
			const motion = board.designs.canvas("f").motions.get(name)
			return motion === undefined || motion.deleted ? undefined : motion.steps
		}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "card", shift: false })
			yield* page.click(button("Add animation"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Spin" }))
			assert.include(held(), {
				"animation-name": "spin",
				"animation-duration": "1s",
				"animation-iteration-count": "infinite",
			})
			assert.deepStrictEqual(steps("spin"), [{ at: 100, styles: { rotate: "360deg" } }])
			yield* page.change(HtmlLocator.label("rotate at 100%"), "180deg")
			yield* page.click(button("Add a step"))
			yield* page.change(HtmlLocator.label("Add a style at 0%"), "opacity: 0.5")
			assert.deepStrictEqual(steps("spin"), [
				{ at: 0, styles: { opacity: "0.5" } },
				{ at: 100, styles: { rotate: "180deg" } },
			])
			// one that can't be read is said, and the step keeps what it had
			yield* page.change(HtmlLocator.label("rotate at 100%"), "fast")
			yield* page.expect(HtmlLocator.role("alert")).toHaveText(/A rotation is an angle/u)
			assert.strictEqual(steps("spin")?.[1]?.styles["rotate"], "180deg")
			for (const [at, why] of [
				["100", /There is a step at 100% already/u],
				["soon", /as a percent/u],
			] as const) {
				yield* page.change(HtmlLocator.label("Step 1 at"), at)
				yield* page.expect(HtmlLocator.role("alert")).toHaveText(why)
				yield* page.expect(HtmlLocator.label("Step 1 at")).toHaveValue("0")
			}
			yield* page.change(HtmlLocator.label("Add a style at 0%"), "opacity")
			yield* page.expect(HtmlLocator.role("alert")).toHaveText(/its name and its value/u)
			assert.deepStrictEqual(steps("spin")?.[0], { at: 0, styles: { opacity: "0.5" } })
			yield* page.change(HtmlLocator.label("Motion name"), "Half turn")
			yield* page.expect(HtmlLocator.role("alert")).toHaveText(/small letters/u)
			yield* page.expect(HtmlLocator.label("Motion name")).toHaveValue("spin")
			yield* page.change(HtmlLocator.label("Motion name"), "half-turn")
			assert.strictEqual(held()["animation-name"], "half-turn")
			assert.isUndefined(steps("spin"))
			assert.lengthOf(steps("half-turn") ?? [], 2)
			yield* page.click(button("Play"))
			// another preset is played its own way, not as the last one was
			yield* page.click(button("Change motion"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Shake" }))
			assert.deepStrictEqual(
				Object.entries(held()).filter(([prop]) => prop.startsWith("animation-")),
				[
					["animation-name", "shake"],
					["animation-duration", "400ms"],
				],
			)
			yield* page.click(button("Remove animation"))
			assert.isFalse(Object.keys(held()).some((prop) => prop.startsWith("animation-")))
			// kept for another layer, though none plays it now
			assert.lengthOf(steps("half-turn") ?? [], 2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("adds a step where there is most room, and keeps two from one place", () => {
		const ends = [
			{ at: 0, styles: {} },
			{ at: 100, styles: {} },
		]
		assert.deepStrictEqual(
			stepAdded(ends).map(({ at }) => at),
			[0, 50, 100],
		)
		assert.deepStrictEqual(
			stepAdded([{ at: 0, styles: {} }]).map(({ at }) => at),
			[0, 100],
		)
		assert.strictEqual(stepMoved(ends, 0, "100"), "There is a step at 100% already.")
		assert.deepStrictEqual(stepMoved(ends, 1, "120"), ends)
	})

	it("is renamed in every state and list that plays it", () => {
		const changes = motionRenamed(
			{
				motions: [{ name: "spin", steps: [], deleted: false }],
				layers: [
					{
						...plain("a", "frame", null, "i"),
						styles: { "hover:animation-name": "fade-in, spin" },
					},
					{ ...plain("b", "frame", null, "j"), styles: { "animation-name": "fade-in" } },
				],
			},
			"spin",
			"turn",
		)
		assert.deepStrictEqual(changes, [
			{ _tag: "SetMotion", motion: "turn", steps: [] },
			{ _tag: "SetStyle", layer: "a", prop: "hover:animation-name", value: "fade-in, turn" },
			{ _tag: "SetMotion", motion: "spin", steps: null },
		])
	})
})

describe("a motion played on the canvas", () => {
	it("is once through, eased from step to step, with its tokens written out", () => {
		const [playing] = playingOf(
			{
				"animation-name": "spin",
				"animation-duration": "0.4s",
				"animation-timing-function": "var(--ease-soft)",
				"animation-iteration-count": "infinite",
			},
			[
				{
					name: "spin",
					steps: [{ at: 100, styles: { "background-color": "red" } }],
					deleted: false,
				},
			],
			[{ name: "ease-soft", value: "cubic-bezier(0.2, 0, 0, 1)" }],
		)
		assert.include(playing, { duration: 400, delay: 0, easing: "cubic-bezier(0.2, 0, 0, 1)" })
		assert.deepStrictEqual(playing === undefined ? [] : framesOf(playing), [
			{ offset: 0, easing: "cubic-bezier(0.2, 0, 0, 1)" },
			{ offset: 1, easing: "cubic-bezier(0.2, 0, 0, 1)", backgroundColor: "red" },
		])
	})
})
