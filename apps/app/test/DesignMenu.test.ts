import { assert, describe, it } from "vitest"
import { actionOf, pressOf } from "../src/design/Keys.ts"
import { layerEntries, layerPicked } from "../src/design/LayerMenu.ts"
import type { OnLayers } from "../src/design/LayerMenu.ts"
import { pastedHtml } from "../src/design/Pictures.ts"
import type { Layer } from "../src/design/StageTypes.ts"

// The design's right-click menu: what each item sends, and which apply.

const card: Layer = {
	id: "card",
	kind: "frame",
	page: "p",
	parent: null,
	place: "i",
	name: "Card",
	content: "",
	deleted: false,
	hidden: false,
	locked: false,
	component: false,
	opening: false,
	master: null,
	around: false,
	textStyle: null,
	link: null,
	styles: {},
}

const on = (selected: Layer | undefined, more: Partial<OnLayers> = {}): OnLayers => ({
	selected,
	count: 1,
	look: false,
	drawn: true,
	...more,
})

const items = (menu: OnLayers) =>
	layerEntries(menu).flatMap((entry) =>
		entry._tag === "Submenu" ? entry.entries : entry._tag === "Item" ? [entry] : [],
	)
const labels = (menu: OnLayers) =>
	items(menu).flatMap((entry) => (entry._tag === "Item" ? [entry.label] : []))
const picked = (value: string, menu: OnLayers) =>
	layerPicked({ _tag: "RequestedPick", value }, menu)

describe("the design's right-click menu", () => {
	it("sends the key an item shows, and that key does what the item says", () => {
		for (const menu of [on(undefined), on(card, { look: true })]) {
			for (const label of labels(menu)) {
				const sent = picked(label, menu)
				if (sent?._tag === "PressedStageKey") {
					assert.isDefined(actionOf(sent), label)
				}
			}
		}
		for (const action of [
			"copyStyles",
			"pasteStyles",
			"wrap",
			"addFlex",
			"removeFlex",
			"ungroup",
			"toggleHidden",
			"toggleLocked",
			"forward",
			"back",
			"delete",
			"selectAll",
			"zoomIn",
			"zoomOut",
			"zoomReset",
			"fitAll",
		] as const) {
			assert.strictEqual(actionOf(pressOf(action)), action)
		}
	})

	it("names no two items the same, whatever is picked", () => {
		for (const layer of [
			card,
			{ ...card, component: true },
			{ ...card, master: "other" },
			{ ...card, kind: "image" as const, content: "/api/files/abc" },
		]) {
			const all = labels(on(layer))
			assert.strictEqual(new Set(all).size, all.length)
		}
	})

	it("says under a dimmed Make component why a layer that is no frame cannot be one", () => {
		const text: Layer = { ...card, id: "t", kind: "text" }
		const dimmed = items(on(text)).find(
			(entry) => entry._tag === "Item" && entry.label === "Make component",
		)
		assert.strictEqual(dimmed?._tag === "Item" ? dimmed.disabled : undefined, true)
		assert.strictEqual(
			dimmed?._tag === "Item" ? dimmed.description : undefined,
			"Only a frame can be a component: put it in a frame first.",
		)
		const live = items(on(card)).find(
			(entry) => entry._tag === "Item" && entry.label === "Make component",
		)
		assert.isUndefined(live?._tag === "Item" ? live.description : "x")
	})

	it("offers Reset instance and Reset slots on an instance only while it has something to give back", () => {
		const instance: Layer = { ...card, id: "i1", master: "other" }
		assert.notInclude(labels(on(instance, { layers: [instance] })), "Reset instance")
		assert.notInclude(labels(on(instance, { layers: [instance] })), "Reset slots")
		const changed: Layer = { ...instance, parts: { title: { content: "Hi" } } }
		const slotted: Layer = { ...card, id: "child", parent: "i1~body" }
		const menu = on(changed, { layers: [changed, slotted] })
		assert.includeMembers(labels(menu), ["Reset instance", "Reset slots"])
		assert.deepStrictEqual(picked("Reset instance", menu), { _tag: "ClickedResetInstance" })
		assert.deepStrictEqual(picked("Reset slots", menu), { _tag: "ClickedResetSlots", path: null })
	})

	it("offers what fits the layer, and dims what does nothing to it", () => {
		const instance = labels(on({ ...card, master: "other" }))
		assert.includeMembers(instance, [
			"Create instance",
			"Detach instance",
			"Push changes to component",
			"Go to component",
		])
		assert.notInclude(instance, "Make component")
		assert.notInclude(instance, "Detach")
		// the component item shows the key that does it, and that key is ⌥⌘K
		const component = items(on(card)).find(
			(entry) => entry._tag === "Item" && entry.label === "Make component",
		)
		const shown = component?._tag === "Item" ? component.shortcut : undefined
		assert.strictEqual(shown, "mod+alt+k")
		assert.deepStrictEqual(picked("Make component", on(card)), {
			_tag: "PressedStageKey",
			...pressOf("toggleComponent"),
		})
		assert.include(labels(on({ ...card, hidden: true, locked: true })), "Show")
		// its picture is kept here; one at another address is not opened from the menu
		const image = { ...card, kind: "image" as const }
		assert.include(labels(on({ ...image, content: "/api/files/abc" })), "Open image in new tab")
		assert.notInclude(labels(on({ ...image, content: "" })), "Open image in new tab")
		assert.strictEqual(picked("SVG", on(card))?._tag, "ClickedCopyCode")
		assert.isUndefined(picked("SVG", on(card, { drawn: false })))
		assert.strictEqual(picked("SVG", on({ ...card, kind: "vector" }))?._tag, "ClickedCopyCode")
		assert.isUndefined(picked("PNG", on(card, { drawn: false })))
		assert.isUndefined(picked("Delete", on({ ...card, locked: true })))
	})

	it("disables reordering a locked layer and leaves Unlock available", () => {
		const locked = on({ ...card, locked: true })
		for (const label of ["Bring to front", "Send to back", "Bring forward", "Send backward"]) {
			assert.isUndefined(picked(label, locked), label)
			assert.isDefined(picked(label, on(card)), label)
		}
		assert.isDefined(picked("Unlock", locked))
	})

	it("reads a paste as the paste key does", () => {
		assert.strictEqual(pastedHtml({ plain: " <div></div>", rich: "<b>x</b>" }), " <div></div>")
		assert.strictEqual(pastedHtml({ plain: "x", rich: "<b>x</b>" }), "<b>x</b>")
		assert.strictEqual(pastedHtml({ plain: "a < b", rich: "" }), "<p>a &lt; b</p>")
		assert.strictEqual(pastedHtml({ plain: " ", rich: "" }), "")
		const code = 'export const A = () => <p className="p-2">Hi</p>'
		assert.strictEqual(pastedHtml({ plain: code, rich: "<pre>export</pre>" }), code)
	})
})

describe("combining picked frames as variants", () => {
	it("offers Combine as variants only for two plain frames picked or more", () => {
		const both = labels(on(card, { count: 2, combine: true }))
		assert.include(both, "Combine as variants")
		// one frame alone is not a combining
		assert.notInclude(labels(on(card, { count: 1, combine: true })), "Combine as variants")
		// an instance is not a variant to combine
		assert.notInclude(
			labels(on({ ...card, master: "card" }, { count: 2, combine: true })),
			"Combine as variants",
		)
		// without the flag the item is not there at all
		assert.notInclude(labels(on(card, { count: 2 })), "Combine as variants")
	})

	it("sends CombinedVariants, which combines the picked frames under one component", () => {
		assert.deepStrictEqual(picked("Combine as variants", on(card, { count: 2, combine: true })), {
			_tag: "CombinedVariants",
		})
	})
})

describe("combining picked shapes into one drawing", () => {
	const both = on(card, { count: 2, shapes: true })

	it("offers the four ways only for two shapes or drawings picked or more", () => {
		for (const label of ["Union", "Subtract", "Intersect", "Exclude"]) {
			assert.include(labels(both), label)
			assert.notInclude(labels(on(card, { count: 1, shapes: true })), label)
			assert.notInclude(labels(on(card, { count: 2 })), label)
		}
	})

	it("sends each by the key the reference uses for it", () => {
		for (const [label, action, keys] of [
			["Union", "union", "shift+alt+u"],
			["Subtract", "subtract", "shift+alt+s"],
			["Intersect", "intersect", "shift+alt+i"],
			["Exclude", "exclude", "shift+alt+e"],
		] as const) {
			const sent = picked(label, both)
			assert.strictEqual(sent?._tag === "PressedStageKey" ? actionOf(sent) : undefined, action)
			const shown = items(both).flatMap((each) =>
				each._tag === "Item" && each.label === label ? [each.shortcut] : [],
			)
			assert.deepStrictEqual(shown, [keys])
		}
	})
})
