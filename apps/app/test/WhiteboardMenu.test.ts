import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import {
	CanvasViewportMessage,
	reduce,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type {
	CanvasViewportModel,
	CanvasViewportProps,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { menuEntries, menuMessage } from "../src/whiteboard/BoardMenu.ts"
import type { OnMenu } from "../src/whiteboard/BoardMenu.ts"
import { FIRST } from "../src/whiteboard/Choices.ts"
import { world } from "./world.ts"

// The board's right-click menu: for what is picked, or for the board when nothing is.

const box = (id: string, x: number): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent: null,
	x,
	y: 0,
	w: 80,
	h: 40,
})

const TwoBoxes = Html.component({
	name: "TwoBoxes",
	model: Schema.Struct({ shown: Schema.NullOr(Schema.String) }),
	message: Schema.TaggedStruct("Showed", {}),
	props: Schema.Struct({ locked: Schema.Boolean }),
}).make({
	init: () => ({ shown: null }),
	update: ($) => $.evolve({ shown: "a:1" }),
	view: (h, m) =>
		h.div.children(
			h.button
				.attrs({ type: "button" })
				.on("click", { _tag: "Showed" as const })
				.children("Pick a"),
			Board(h, {
				key: "board",
				props: {
					id: "w",
					label: "Two boxes",
					shapes: [box("a", 0), box("b", 200)],
					mark: 1,
					sending: false,
					peers: [],
					pins: [],
					shown: m.shown,
					locked: h.props.locked,
					prefix: "t",
				},
			}),
		),
})

const board = Locator.attr("data-board-canvas", "")
const rightClick = { clientX: 40, clientY: 40, button: 2 }
const item = (name: RegExp) => HtmlLocator.role("menuitem", { name })
const off = (name: RegExp) => item(name).pipe(Locator.and(Locator.attr("aria-disabled", "true")))
const undo = HtmlLocator.role("button", { name: "Undo" })

const on = (more: Partial<OnMenu> = {}): OnMenu => ({
	shapes: [box("a", 0), box("b", 200)],
	selection: [],
	locked: false,
	look: false,
	choices: FIRST,
	...more,
})

const labels = (more: Partial<OnMenu>) =>
	menuEntries(on(more)).flatMap((each) => ("label" in each ? [each.label] : []))

const isOff = (label: string, more: Partial<OnMenu>) =>
	menuEntries(on(more))
		.flatMap((each) => (each._tag === "Submenu" ? each.entries : [each]))
		.some((each) => each._tag === "Item" && each.label === label && each.disabled === true)

const picked = (value: string) =>
	menuMessage({ _tag: "RequestedPick", value }, on({ selection: ["a"] }))

describe("the board's menu", () => {
	it("is about the board with nothing picked, and about the shapes picked", () => {
		assert.deepStrictEqual(labels({}), [
			"Paste",
			"Copy as PNG",
			"Copy as SVG",
			"Select all",
			"Unlock all",
			"Show hidden",
			"Show grid",
			"Snap to objects",
		])
		assert.deepStrictEqual(labels({ selection: ["a"] }), [
			"Cut",
			"Copy",
			"Paste",
			"Copy as PNG",
			"Copy as SVG",
			"Copy styles",
			"Paste styles",
			"Group",
			"Ungroup",
			"Put in a frame",
			"Arrange",
			"Edit line",
			"Add to library",
			"Add link",
			"Copy link to shape",
			"Duplicate",
			"Lock",
			"Hide",
			"Delete",
		])
	})

	it("dims what does nothing here, and keeps its place", () => {
		assert.isTrue(isOff("Group", { selection: ["a"] }))
		assert.isFalse(isOff("Group", { selection: ["a", "b"] }))
		assert.isTrue(isOff("Align left", { selection: ["a"] }))
		assert.isFalse(isOff("Align left", { selection: ["a", "b"] }))
		assert.isTrue(isOff("Space evenly across", { selection: ["a", "b"] }))
		assert.isTrue(isOff("Paste styles", { selection: ["a"] }))
		assert.isFalse(isOff("Paste styles", { selection: ["a"], look: true }))
		assert.isTrue(isOff("Unlock all", {}))
		assert.isTrue(isOff("Copy as PNG", { shapes: [] }))
		// an archived board can be copied from, and not changed
		for (const label of ["Paste", "Select all"]) {
			assert.isTrue(isOff(label, { locked: true }), label)
		}
		assert.isFalse(isOff("Copy as PNG", { locked: true }))
	})

	it("sends what each item's key sends", () => {
		for (const [label, command] of [
			["Duplicate", "duplicate"],
			["Delete", "delete"],
			["Put in a frame", "frame"],
			["Flip horizontal", "flip-x"],
			["Bring to front", "front"],
			["Hide", "hide"],
		] as const) {
			assert.deepInclude(picked(label), { event: { _tag: "RequestedCommand", command } }, label)
		}
		assert.deepInclude(picked("Cut"), { event: { _tag: "RequestedCut", ids: ["a"] } })
		// a dimmed one sends nothing
		assert.isUndefined(picked("Group"))
	})

	// SEEN in a browser: Flip, picked under Arrange, left the menu open over the board, and the next
	// right click only closed it
	it("closes when what is picked is under another item", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TwoBoxes, { locked: false })
			yield* page.fire(board, "contextmenu", rightClick)
			yield* TestHost.settle
			yield* page.click(item(/^Select all/u))
			yield* TestHost.settle
			yield* page.fire(board, "contextmenu", rightClick)
			yield* TestHost.settle
			yield* page.fire(item(/^Arrange/u), "keydown", { key: "ArrowRight" })
			yield* TestHost.settle
			yield* page.click(item(/^Flip horizontal/u))
			yield* TestHost.settle
			yield* page.expect(undo.pipe(Locator.and(Locator.attr("disabled")))).toBeAbsent()
			yield* page.expect(item(/^Duplicate/u)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens on a right click, for the board and then for what is picked, and does what it says", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TwoBoxes, { locked: false })
			yield* page.fire(board, "contextmenu", rightClick)
			yield* TestHost.settle
			yield* page.expect(item(/^Select all/u)).toExist()
			yield* page.expect(off(/^Unlock all/u)).toExist()
			yield* page.expect(item(/^Duplicate/u)).toBeAbsent()
			yield* page.click(item(/^Select all/u))
			yield* TestHost.settle
			// both are picked now: the same click offers what is done to shapes
			yield* page.fire(board, "contextmenu", rightClick)
			yield* TestHost.settle
			yield* page.expect(off(/^Group/u)).toBeAbsent()
			yield* page.expect(undo).toHaveAttribute("disabled", "")
			yield* page.click(item(/^Duplicate/u))
			yield* TestHost.settle
			yield* page.expect(undo.pipe(Locator.and(Locator.attr("disabled")))).toBeAbsent()
			yield* page.expect(item(/^Duplicate/u)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("stays shut while a tool draws: a finger held still is a stroke's", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TwoBoxes, { locked: false })
			yield* page.click(HtmlLocator.role("button", { name: /^Draw/u }))
			yield* page.fire(board, "contextmenu", rightClick)
			yield* TestHost.settle
			yield* page.expect(item(/^Select all/u)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// --- the canvas's own part ------------------------------------------------------------------------

const props: CanvasViewportProps = {
	label: "Board",
	shapes: [box("a", 0), box("b", 200)],
	selection: [],
	tool: "select",
	sketch: true,
}
const rested: CanvasViewportModel = {
	camera: { x: 0, y: 0, zoom: 1 },
	size: { w: 800, h: 600 },
	gesture: { _tag: "Idle" },
	hover: null,
	pointer: null,
	space: false,
	alt: false,
	scope: null,
	editing: null,
	draft: "",
	holdDraft: false,
	revealed: null,
	pendingReveal: null,
	trail: [],
	nonce: "t",
	counter: 0,
}

describe("the canvas under the menu", () => {
	it("picks the shape a finger is held on, and stops the move its press began", () => {
		const press = CanvasViewportMessage.PressedPointer({
			// on its edge: an empty box is not held by its middle
			x: 1,
			y: 10,
			button: 0,
			clicks: 1,
			target: "a",
			handle: null,
			label: false,
			shift: false,
			alt: false,
			mod: false,
		})
		const pressed = reduce(props, rested, press).model
		assert.strictEqual(pressed.gesture._tag, "Moving")
		const held = reduce(
			props,
			pressed,
			CanvasViewportMessage.OpenedMenu({ target: "a", mod: false, held: true }),
		)
		assert.strictEqual(held.model.gesture._tag, "Idle")
		assert.deepStrictEqual(
			held.events.map((each) => each._tag),
			["RequestedSelect", "RequestedMenu"],
		)
		// with a tool that draws, the press goes on
		const drawing = { ...props, tool: "pen" as const }
		const stroke = reduce(drawing, rested, press).model
		const kept = reduce(
			drawing,
			stroke,
			CanvasViewportMessage.OpenedMenu({ target: "a", mod: false, held: true }),
		)
		assert.strictEqual(kept.model.gesture._tag, stroke.gesture._tag)
		assert.deepStrictEqual(kept.events, [])
	})

	it("puts down what the menu's Paste read, where Mod+V would", () => {
		const own = reduce(props, rested, CanvasViewportMessage.AskedPaste({ what: { _tag: "Own" } }))
		assert.deepStrictEqual(
			own.events.map((each) => each._tag),
			["RequestedPaste"],
		)
		const words = reduce(
			props,
			rested,
			CanvasViewportMessage.AskedPaste({ what: { _tag: "Text", text: "Hello" } }),
		)
		const typed = reduce(props, rested, CanvasViewportMessage.PastedText({ text: "Hello" }))
		assert.deepStrictEqual(words.events, typed.events)
		// a board that can only be looked at takes nothing
		const locked = reduce(
			{ ...props, can: [] },
			rested,
			CanvasViewportMessage.AskedPaste({ what: { _tag: "Own" } }),
		)
		assert.deepStrictEqual(locked.events, [])
	})
})
