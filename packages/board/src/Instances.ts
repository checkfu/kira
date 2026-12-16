import { Option, Schema } from "effect"
import { DRAWN_APART } from "./Canvas.ts"
import type { Canvas, Layer } from "./Canvas.ts"
import type { Run } from "./Runs.ts"

// How an instance is drawn: as its component's layers, copied into it.
//
// An instance keeps no layers of its own. It is drawn with the component's styles under its
// own, so it follows the component until it sets a property itself, and with the component's
// layers copied in, each under an id made of the instance's and its own. A text takes the
// instance's words for it when the instance has some. An instance inside a component is drawn
// the same way, as deep as INSTANCE_DEPTH; the engine refuses one that would draw itself.
//
// The board writes HTML from what this draws, and a screen draws its canvas from it, so the two
// always agree on what an instance looks like.

/** What drawing needs of a layer: the board's layers and a screen's both have it. */
interface Drawable<Styles> {
	readonly id: string
	readonly kind: string
	readonly parent: string | null
	readonly page: string | null
	readonly content: string
	/** how parts of a text's words are drawn: an instance's own words for it are drawn plain */
	readonly runs?: ReadonlyArray<Run> | undefined
	readonly deleted: boolean
	readonly component: boolean
	readonly master: string | null
	readonly styles: Styles
}

/** How deep instances inside components are drawn. */
const INSTANCE_DEPTH = 8

/** The id a component's layer is drawn under inside an instance. */
export const drawnId = (instance: string, layer: string): string =>
	`${instance}${DRAWN_APART}${layer}`

/** The layer kept on the canvas that a drawn id stands for: the outermost instance it is drawn in. */
export const ownerOf = (id: string): string => id.split(DRAWN_APART)[0] ?? id

const readWords = Schema.decodeOption(
	Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
)

/** An instance's own words for its component's texts, by the text's id. Content that is not that is no words. */
export const wordsOf = (content: string): ReadonlyMap<string, string> => {
	if (!content.startsWith("{")) {
		return new Map()
	}
	const read = Option.getOrElse(readWords(content), () => ({}))
	return new Map(
		Object.entries(read).flatMap(([text, words]) =>
			typeof words === "string" ? [[text, words] as const] : [],
		),
	)
}

/** An instance's content with its own words for a text, or without them when `words` is null. */
export const withWords = (content: string, text: string, words: string | null): string => {
	const all = new Map(wordsOf(content))
	if (words === null) {
		all.delete(text)
	} else {
		all.set(text, words)
	}
	return all.size === 0 ? "" : JSON.stringify(Object.fromEntries(all))
}

/**
 * The layers as they are drawn: each instance with its component's styles under its own, and
 * the component's layers copied into it. `over` lays an instance's styles over its component's.
 */
export const drawnLayers = <S, L extends Drawable<S>>(
	layers: ReadonlyArray<L>,
	over: (component: S, own: S) => S,
): ReadonlyArray<L> => {
	const byId = new Map(layers.map((layer) => [layer.id, layer]))
	const inside = new Map<string, Array<L>>()
	for (const layer of layers) {
		if (layer.parent !== null && !layer.deleted) {
			inside.set(layer.parent, [...(inside.get(layer.parent) ?? []), layer])
		}
	}
	const live = (id: string | null) => {
		const layer = id === null ? undefined : byId.get(id)
		// a component taken off is no master: what drew as it draws plain (Canvas.ts refuses a
		// new instance of one), so its instances are drawn as empty frames
		return layer === undefined || layer.deleted || !layer.component ? undefined : layer
	}
	const drawn: Array<L> = []
	// `instance` as it is drawn; its component's layers go into it, named after it
	const fill = (instance: L, depth: number, through: ReadonlySet<string>): void => {
		const component = live(instance.master)
		if (component === undefined || depth > INSTANCE_DEPTH || through.has(component.id)) {
			return
		}
		const words = wordsOf(instance.content)
		const now = new Set(through).add(component.id)
		const copy = (from: string, into: string): void => {
			for (const layer of inside.get(from) ?? []) {
				const own = layer.kind === "text" ? words.get(layer.id) : undefined
				const master = live(layer.master)
				const each: L = {
					...layer,
					id: drawnId(into, layer.id),
					parent: into,
					page: null,
					component: false,
					...(own !== undefined && { content: own, runs: undefined }),
					styles: master === undefined ? layer.styles : over(master.styles, layer.styles),
				}
				drawn.push(each)
				if (layer.master === null) {
					copy(layer.id, each.id)
				} else {
					fill(each, depth + 1, now)
				}
			}
		}
		copy(component.id, instance.id)
	}
	for (const layer of layers) {
		const component = layer.deleted ? undefined : live(layer.master)
		if (component === undefined) {
			drawn.push(layer)
			continue
		}
		const instance: L = { ...layer, styles: over(component.styles, layer.styles) }
		drawn.push(instance)
		fill(instance, 1, new Set())
	}
	return drawn
}

/** A canvas as it is drawn: its instances filled with their components' layers. */
export const drawnCanvas = (canvas: Canvas): Canvas => ({
	...canvas,
	layers: new Map(
		drawnLayers<ReadonlyMap<string, string>, Layer>(
			[...canvas.layers.values()],
			(component, own) => new Map([...component, ...own]),
		).map((layer) => [layer.id, layer]),
	),
})
