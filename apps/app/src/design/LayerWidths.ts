import type { CanvasChange } from "@kira/board/Designs"
import { DRAWN_APART } from "@kira/board/Canvas"
import { inKey, readKey, SAME_IN_ALL } from "@kira/board/States"
import type { State } from "@kira/board/States"
import type { Tokened } from "@kira/board/TokenKinds"
import {
	changesWithWidth,
	changing,
	frameWidth,
	stylesAt,
	topsOf,
	USUAL_WIDTHS,
	widthNamed,
	widthOfToken,
	widthsOf,
} from "@kira/board/Widths"
import { drawn } from "./Components.ts"
import type { Layer } from "./StageTypes.ts"

// Trying a top frame at another width than its own, and what is styled there meanwhile kept for that
// width and up. The frame's own size stays as it is until it is changed itself.

type Change = typeof CanvasChange.Type
type Layers = ReadonlyArray<Layer>
type Tokens = ReadonlyArray<Tokened>

/** A frame tried at a width: over once a layer outside it is picked. */
export interface Trying {
	readonly frame: string
	readonly width: number
	/** the width styled for, as its name: from there up. Without one, a style goes where it is said now */
	readonly from?: string | undefined
}

/** What is tried, while a layer in its frame is picked. */
export const tryingOf = (
	widths: Trying | null | undefined,
	picked: string | null | undefined,
	layers: Layers,
): Trying | undefined =>
	widths === null ||
	widths === undefined ||
	picked === null ||
	picked === undefined ||
	// a part drawn in an instance is in the frame its instance is in
	topsOf(layers)(picked.split(DRAWN_APART)[0] ?? picked) !== widths.frame
		? undefined
		: widths

/** The layers with the frame tried as wide as it is tried. */
export const triedOn = (layers: Layers, trying: Trying | undefined): Layers =>
	trying === undefined
		? layers
		: layers.map((layer) =>
				layer.id === trying.frame
					? { ...layer, styles: { ...layer.styles, width: `${trying.width}px` } }
					: layer,
			)

const entriesAt = (
	layers: Layers,
	tokens: Tokens,
	as: (own: Layer["styles"], shown: Layer["styles"]) => Layer["styles"],
): Layers => {
	if (!layers.some((layer) => changing(Object.entries(layer.styles)))) {
		return layers
	}
	const topOf = topsOf(layers)
	const widths = new Map(
		layers.flatMap((layer) =>
			layer.parent === null
				? [[layer.id, frameWidth(layer.styles["width"], tokens)] as const]
				: [],
		),
	)
	return layers.map((layer) => {
		const top = topOf(layer.id)
		const shown = stylesAt(
			Object.entries(layer.styles),
			widths.get(top),
			tokens,
			top === layer.id,
		)
		return shown === undefined
			? layer
			: { ...layer, styles: as(layer.styles, Object.fromEntries(shown)) }
	})
}

/** Layers already drawn, each as it is at the width of its top frame. */
export const atWidths = (layers: Layers, tokens: Tokens): Layers =>
	entriesAt(layers, tokens, (_, shown) => shown)

/** Layers that say first what they look like at the width of their top frame, and still what changes from each. */
export const seenAt = (layers: Layers, tokens: Tokens): Layers =>
	entriesAt(layers, tokens, (own, shown) => ({ ...own, ...shown }))

/** What a property is where nothing says it: taken off from a width up, it is not what the layer says of itself. */
const AT_REST: ReadonlyMap<string, string> = new Map([
	["display", "grid"],
	["align-content", "start"],
	["position", "static"],
	["visibility", "visible"],
	["overflow-x", "visible"],
	["overflow-y", "visible"],
])

/**
 * Edits as they are kept, with a frame `trying` a width: a style goes to the width styled for, or else
 * to the one that says it now. Layers whose edits say widths themselves keep them as they are.
 */
export const keyedAt = (
	changes: ReadonlyArray<Change>,
	/** the layers as kept, the frame tried as wide as it is tried */
	layers: Layers,
	tokens: Tokens,
	trying: Trying | undefined,
): ReadonlyArray<Change> => {
	if (
		trying?.from === undefined &&
		!layers.some((layer) => changing(Object.entries(layer.styles)))
	) {
		return changes
	}
	const all = new Map(drawn(layers).map((layer) => [layer.id, layer]))
	const topOf = topsOf(all.values())
	const said = new Set(
		changes.flatMap((change) =>
			change._tag === "SetStyle" && readKey(change.prop).width !== undefined ? [change.layer] : [],
		),
	)
	return changes.map((change) => {
		const layer = change._tag === "SetStyle" ? all.get(change.layer) : undefined
		if (change._tag !== "SetStyle" || layer === undefined || said.has(change.layer)) {
			return change
		}
		const { state, prop } = readKey(change.prop)
		const top = topOf(layer.id)
		if (SAME_IN_ALL.has(prop) || !changesWithWidth(prop, top === layer.id)) {
			return change
		}
		const from = trying?.frame === top ? trying.from : undefined
		if (from !== undefined) {
			const key = inKey({ state, width: from }, prop)
			const bare = change.value === null && layer.styles[key] === undefined
			return {
				...change,
				prop: key,
				value:
					bare && layer.styles[change.prop] !== undefined
						? (AT_REST.get(prop) ?? "unset")
						: change.value,
			}
		}
		const width = frameWidth(all.get(top)?.styles["width"], tokens) ?? 0
		const now = widthsOf([Object.entries(layer.styles)], tokens).findLast(
			([each, pixels]) =>
				pixels <= width && layer.styles[inKey({ state, width: each }, prop)] !== undefined,
		)
		return now === undefined
			? change
			: { ...change, prop: inKey({ state, width: now[0] }, prop) }
	})
}

/** One property a layer changes from a width up, at rest or in a state. */
export interface WidthChange {
	readonly width: string
	readonly state: State | undefined
	readonly prop: string
	readonly value: string
}

/** What a layer changes with the width, the narrowest width first. */
export const widthChanges = (layer: Layer, tokens: Tokens): ReadonlyArray<WidthChange> => {
	const styles = Object.entries(layer.styles)
	return widthsOf([styles], tokens).flatMap(([width]) =>
		styles.flatMap(([key, value]) => {
			const read = readKey(key)
			return read.width === width ? [{ width, state: read.state, prop: read.prop, value }] : []
		}),
	)
}

/** The widths a design's styles may be for: its breakpoints, or the usual ones while it has none, and those in use. */
export const widthsOffered = (
	layers: Layers,
	tokens: Tokens,
): ReadonlyArray<readonly [width: string, pixels: number]> => {
	const own = tokens.flatMap(({ name }) => widthOfToken(name) ?? [])
	const used = widthsOf(
		layers.map((layer) => Object.entries(layer.styles)),
		tokens,
	)
	return [
		...new Map([
			...(own.length === 0 ? [...USUAL_WIDTHS.keys()] : own).flatMap((width) => {
				const pixels = widthNamed(width, tokens)
				return pixels === undefined ? [] : [[width, pixels] as const]
			}),
			...used,
		]),
	].toSorted(([, one], [, other]) => one - other)
}
