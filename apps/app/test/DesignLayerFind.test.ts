import { assert, describe, it } from "vitest"
import { foundLayers } from "../src/design/SidePanel.ts"
import type { Layer } from "../src/design/StageTypes.ts"

// Finding a layer by its name: the page's layers as a list, whatever frame they are in.

const layer = (id: string, kind: string, name: string, content = ""): Layer => ({
	id,
	kind,
	page: "p",
	parent: null,
	place: "i",
	name,
	content,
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
})

const header = layer("header", "frame", "Header")
const logo = layer("logo", "image", "Logo")
const title = layer("title", "text", "", "Welcome back")
const footer = layer("footer", "frame", "Footer")
const links = layer("links", "text", "Header links")
const inside = (frame: string) =>
	frame === "header" ? [logo, title] : frame === "footer" ? [links] : []
const tops = [header, footer]

describe("finding a layer by its name", () => {
	it("lists nothing for no words", () => {
		assert.deepStrictEqual(foundLayers(tops, inside, ""), [])
		assert.deepStrictEqual(foundLayers(tops, inside, "   "), [])
	})

	it("lists the layers with the words in their names, in any frame, whatever the case", () => {
		assert.deepStrictEqual(
			foundLayers(tops, inside, "HEADER").map((each) => each.id),
			["links", "header"],
		)
		assert.deepStrictEqual(
			foundLayers(tops, inside, "logo").map((each) => each.id),
			["logo"],
		)
	})

	it("takes a text with no name of its own by its words", () => {
		assert.deepStrictEqual(
			foundLayers(tops, inside, "welcome").map((each) => each.id),
			["title"],
		)
	})

	it("takes a text with a name by its words too", () => {
		const renamed = layer("greeting", "text", "Greeting", "Good morning, Ada")
		assert.deepStrictEqual(
			foundLayers([renamed], () => [], "ada").map((each) => each.id),
			["greeting"],
		)
	})

	it("lists nothing when no name has them", () => {
		assert.deepStrictEqual(foundLayers(tops, inside, "zebra"), [])
	})
})
