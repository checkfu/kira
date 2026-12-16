import { assert, describe, it } from "vitest"
import { byPlace } from "../src/design/Layers.ts"
import { pageBeside, pageCopied, pageMoved } from "../src/design/Pages.ts"
import { layerOf } from "./layers.ts"

const pages = [
	{ id: "a", name: "A", place: "a" },
	{ id: "b", name: "B", place: "b" },
	{ id: "c", name: "C", place: "c" },
]

const moved = (page: string, over: string, side: "above" | "below") => {
	const change = pageMoved(pages, page, over, side)
	return change?._tag !== "SetPage"
		? undefined
		: pages
				.map((each) => (each.id === page ? { ...each, place: change.value } : each))
				.toSorted(byPlace)
				.map((each) => each.id)
				.join("")
}

describe("a design's pages", () => {
	it("go above or below the one they are let go on, and nowhere when they are there already", () => {
		assert.strictEqual(moved("c", "a", "above"), "cab")
		assert.strictEqual(moved("c", "a", "below"), "acb")
		assert.strictEqual(moved("a", "c", "below"), "bca")
		assert.isUndefined(moved("a", "b", "above"))
		assert.isUndefined(moved("b", "a", "below"))
		assert.isUndefined(moved("b", "b", "above"))
	})

	it("show the one before once deleted, and for the first the next", () => {
		assert.strictEqual(pageBeside(pages, "c"), "b")
		assert.strictEqual(pageBeside(pages, "a"), "b")
		assert.isNull(pageBeside(pages.slice(0, 1), "a"))
	})

	it("are copied with what is on them, and links between their frames go between the copies", () => {
		const layers = [
			layerOf("home", { name: "home", page: "a" }),
			layerOf("button", { name: "button", parent: "home", link: "next" }),
			layerOf("away", { name: "away", parent: "home", link: "other", place: "b" }),
			layerOf("next", { name: "next", page: "a", place: "b" }),
			layerOf("other", { name: "other", page: "b" }),
		]
		const [first] = pages
		assert.isDefined(first)
		const { page, changes } = pageCopied(
			pages,
			layers,
			first ?? { id: "", name: "", place: "" },
			"x",
		)
		const added = changes.flatMap((each) => (each._tag === "AddLayer" ? [each] : []))
		assert.deepStrictEqual(
			added.map((each) => each.name),
			["home", "button", "away", "next"],
		)
		assert.deepStrictEqual(changes[0], {
			_tag: "AddPage",
			page,
			name: "A copy",
			place: changes[0]?._tag === "AddPage" ? changes[0].place : "",
		})
		const links = changes.flatMap((each) => (each._tag === "SetLayer" ? [each.value] : []))
		assert.deepStrictEqual(links, [added.find((each) => each.name === "next")?.layer, "other"])
		// a page with no background of its own gives its copy none
		assert.isFalse(changes.some((each) => each._tag === "SetPage"))
	})

	it("are copied with their ruler guides", () => {
		const ruled = { id: "a", name: "A", place: "a", guides: '{"x":[10],"y":[]}' }
		const { page, changes } = pageCopied([ruled], [], ruled, "x")
		assert.deepStrictEqual(changes[1], {
			_tag: "SetPage",
			page,
			slot: "guides",
			value: '{"x":[10],"y":[]}',
		})
	})

	it("are copied with their background", () => {
		const painted = { id: "a", name: "A", place: "a", background: "#112233" }
		const { page, changes } = pageCopied([painted], [], painted, "x")
		assert.deepStrictEqual(
			changes.map((each) => each._tag),
			["AddPage", "SetPage"],
		)
		assert.deepStrictEqual(changes[1], {
			_tag: "SetPage",
			page,
			slot: "background",
			value: "#112233",
		})
	})
})
