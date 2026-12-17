import type { Layer } from "../src/design/StageTypes.ts"

const FRAME: Layer = {
	id: "frame",
	kind: "frame",
	page: null,
	parent: null,
	place: "a",
	name: "Frame",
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

/** A whole layer for a test that cares about only some of it: an empty frame but for what is given. */
export const layerOf = (id: string, more: Partial<Layer> = {}): Layer => ({ ...FRAME, ...more, id })
