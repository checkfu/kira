import { Function } from "effect"
import type { Layer } from "./StageTypes.ts"

// What a layer is called wherever it is shown: Layers, the canvas's label over a frame, Present,
// comments and the layer search all say the same.

/** A kind as a word, as the canvas's label above a nameless frame says it: Frame, Image. */
const kindWord = (kind: string) => `${kind.charAt(0).toUpperCase()}${kind.slice(1)}`

/** Whether a layer is called by its kind: it has no name, and no words to be called by. */
const namedByKind = (layer: Layer) =>
	layer.name === "" && !(layer.kind === "text" && layer.content !== "")

/** Siblings are arranged back to front before the list is reversed, folded or searched. */
const numbersOf = Function.memoize((beside: ReadonlyArray<Layer>) => {
	const counts = new Map<string, number>()
	const numbers = new Map<string, number>()
	for (const layer of beside) {
		if (namedByKind(layer)) {
			const next = (counts.get(layer.kind) ?? 0) + 1
			counts.set(layer.kind, next)
			numbers.set(layer.id, next)
		}
	}
	return numbers
})

/**
 * What a row calls its layer: its name, a nameless text's words, or its kind as a word, numbered
 * among the layers beside it called by the same word, as the canvas names a frame it makes: Frame,
 * Frame 2 (KIR-1405). `beside` is the layers it is listed with, back to front, itself among them.
 */
export const labelOf = (layer: Layer, beside: ReadonlyArray<Layer> = []) => {
	if (!namedByKind(layer)) {
		return layer.name === "" ? layer.content.replaceAll(/\s*\n\s*/gu, " ") : layer.name
	}
	const at = beside.length < 2 ? 1 : (numbersOf(beside).get(layer.id) ?? 1)
	return at > 1 ? `${kindWord(layer.kind)} ${at}` : kindWord(layer.kind)
}
