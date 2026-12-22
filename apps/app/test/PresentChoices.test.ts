import { applyAll, empty } from "@kira/board/Canvas"
import { drawnOf } from "@kira/board/Instances"
import { assert, it } from "vitest"
import { aloneHtml } from "../src/design/Layers.ts"
import { tryChoices } from "../src/design/PresentChoices.ts"

const look = {
	_tag: "Choice",
	id: "tone",
	name: "Tone",
	default: "light",
	options: [
		{ id: "light", name: "Light", parts: {} },
		{ id: "dark", name: "Dark", parts: { "": { styles: { "background-color": "#18181b" } } } },
	],
}
const canvas = applyAll(empty, [
	{ id: "1", _tag: "AddPage", page: "p", name: "Home", place: "a" },
	{ id: "2", _tag: "AddLayer", layer: "control", kind: "frame", home: { page: "p" }, place: "a" },
	{ id: "3", _tag: "SetLayer", layer: "control", slot: "component", value: "1" },
	{ id: "4", _tag: "SetLayer", layer: "control", slot: "props", value: JSON.stringify([look]) },
	{ id: "5", _tag: "AddLayer", layer: "screen", kind: "frame", home: { page: "p" }, place: "b" },
	{
		id: "6",
		_tag: "AddLayer",
		layer: "first",
		kind: "frame",
		home: { parent: "screen" },
		place: "a",
	},
	{
		id: "7",
		_tag: "AddLayer",
		layer: "second",
		kind: "frame",
		home: { parent: "screen" },
		place: "b",
	},
	{ id: "8", _tag: "SetLayer", layer: "first", slot: "master", value: "control" },
	{ id: "9", _tag: "SetLayer", layer: "second", slot: "master", value: "control" },
]).canvas
it("previews one instance and drops a choice that changed on the board", () => {
	const before = aloneHtml(canvas, "screen")
	const { choices } = tryChoices(canvas, "screen")
	assert.lengthOf(choices, 2)
	const chosen = choices[0]?.trial
	assert.isDefined(chosen)
	if (!chosen) {
		throw new Error("No choice")
	}
	const trial = { ...chosen, value: chosen.other, other: chosen.value }
	const preview = tryChoices(canvas, "screen", trial)
	const drawn = drawnOf(preview.canvas, "screen")
	assert.equal(drawn.layers.get("first")?.styles.get("background-color"), "#18181b")
	assert.isUndefined(drawn.layers.get("second")?.styles.get("background-color"))
	assert.equal(aloneHtml(canvas, "screen"), before)
	const revised = applyAll(canvas, [
		{
			id: "10",
			_tag: "SetLayer",
			layer: "control",
			slot: "props",
			value: JSON.stringify([
				{ ...look, options: look.options.map((o) => (o.id === "dark" ? { ...o, id: "dim" } : o)) },
			]),
		},
	]).canvas
	assert.isUndefined(tryChoices(revised, "screen", trial).active)
	assert.equal(tryChoices(revised, "screen", trial).canvas, revised)
})
