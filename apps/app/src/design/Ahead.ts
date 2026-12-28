import type { Canvas as EngineCanvas } from "@kira/board/Canvas"
import { apply, motionsOf, tokensOf } from "@kira/board/Canvas"
import type { CanvasChange, CanvasEdited } from "@kira/board/Designs"
import { engineLayer, toldLayer } from "@kira/board/Designs"

type Change = typeof CanvasChange.Type

// A canvas as an edit just sent will leave it, before the board has answered. A control writes a
// property whole, worked out from what the layer holds: without this, a second press before the
// answer was worked out from the old value, and took the first one back.

const engineOf = (canvas: CanvasEdited): EngineCanvas => ({
	pages: new Map(canvas.pages.map((page) => [page.id, page])),
	layers: new Map(canvas.layers.map((layer) => [layer.id, engineLayer(layer)])),
	tokens: new Map(canvas.tokens.map((token) => [token.name, token])),
	fonts: new Map(canvas.fonts.map((font) => [font.family, font])),
	textStyles: new Map(canvas.textStyles.map((style) => [style.name, style])),
	motions: new Map(canvas.motions.map((motion) => [motion.name, motion])),
	seen: new Set(),
})

/**
 * The canvas with the styles and the parts of layers these changes set, by the engine's own
 * rules: what it refuses is left as it was. The board says which files a design may show, so a
 * picture is taken here and refused there. Layers added, moved or deleted wait for the board.
 */
export const ahead = (canvas: CanvasEdited, changes: ReadonlyArray<Change>): CanvasEdited => {
	const set = changes.filter(
		(each) =>
			each._tag === "SetStyle" ||
			each._tag === "SetLayer" ||
			each._tag === "SetMotion" ||
			each._tag === "RenameMode" ||
			(each._tag === "SetToken" && each.strict === true),
	)
	if (set.length === 0) {
		return canvas
	}
	const before = engineOf(canvas)
	const after = set.reduce(
		(held, change, index) => apply(held, { ...change, id: `ahead:${index}` }, () => true).canvas,
		before,
	)
	return {
		...canvas,
		motions: motionsOf(after),
		tokens: after.tokens === before.tokens ? canvas.tokens : tokensOf(after),
		layers: canvas.layers.map((layer) => {
			const now = after.layers.get(layer.id)
			return now === undefined || now === before.layers.get(layer.id) ? layer : toldLayer(now)
		}),
	}
}
