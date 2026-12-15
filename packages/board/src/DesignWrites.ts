import { Schema } from "effect"
import { placeBetween } from "./Body.ts"
import { layersIn } from "./Canvas.ts"
import type { Canvas, Home, Layer, Op } from "./Canvas.ts"
import { readStyles, readWords } from "./CanvasHtml.ts"
import { refusal } from "./Refused.ts"

/**
 * What an agent's writes to a design are, as the canvas's ops: the changes to one layer, and a
 * copy of one with all that is in it. Pure: the caller runs them as one edit, all or none.
 *
 * Every op is named from `stem`, which is the call's own, so a call sent again does nothing twice.
 */

/** What may be changed of a layer. */
const PARTS = {
	styles: Schema.optional(Schema.Record(Schema.String, Schema.NullOr(Schema.String))),
	text: Schema.optional(
		Schema.String.annotate({
			description:
				'A text\'s words, all of them. Part of them is drawn differently with <span style="..."> (color, font-family, font-size, font-weight, font-style, letter-spacing, line-height, text-transform, text-decoration, -webkit-text-stroke-width and -color), <b>, <i>, <u> or <s>, and <br> breaks a line; without any of those tags the words are taken as they are written',
		}),
	),
	name: Schema.optional(Schema.String),
	hidden: Schema.optional(
		Schema.Boolean.annotate({
			description: "Hidden: kept, and written with the hidden attribute, but not drawn",
		}),
	),
	locked: Schema.optional(
		Schema.Boolean.annotate({
			description:
				"Locked: people cannot pick or move it on the canvas, only from the list of layers",
		}),
	),
	component: Schema.optional(
		Schema.Boolean.annotate({
			description: "A component: a frame made to be used again, as instances of it",
		}),
	),
	instanceOf: Schema.optional(
		Schema.NullOr(Schema.String).annotate({
			description:
				"Makes this frame, which must hold no layers, an instance of the component with this data-layer id; null makes it a plain frame again",
		}),
	),
	textStyle: Schema.optional(
		Schema.NullOr(Schema.String).annotate({
			description:
				"Makes this text use the design's text style of this name (its type becomes the style's, and follows it); null stops using one, keeping its type",
		}),
	),
	linkTo: Schema.optional(
		Schema.NullOr(Schema.String).annotate({
			description:
				"When the design is presented, a click on this layer shows the frame with this data-layer id, which must sit straight on a page; null takes the link off",
		}),
	),
}

/** One layer, and what to change of it. */
export const LayerChange = Schema.Struct({ layer: Schema.String, ...PARTS })
export type LayerChange = typeof LayerChange.Type

/** The fields of a change of one layer, its id left out where several are given instead. */
export const ONE_CHANGE = { layer: Schema.optional(Schema.String), ...PARTS }

/** The most layers one change names. */
export const CHANGED_LAYERS = 100

const flag = (value: boolean | undefined) => (value === undefined ? undefined : value ? "1" : "")

/** A part that null takes off: the canvas writes that as no words. */
const orNone = (value: string | null | undefined) => (value === null ? "" : value)

/** One layer's change as ops. Refused when a style is not allowed, or it changes nothing. */
export const changeOps = (change: LayerChange, stem: string): ReadonlyArray<Op> => {
	const { layer } = change
	const styles = Object.entries(change.styles ?? {})
	const read = readStyles(
		styles.flatMap(([prop, value]) => (value === null ? [] : [`${prop}: ${value}`])).join("; "),
	)
	const words = change.text === undefined ? undefined : readWords(change.text)
	const left = [...read.left, ...(words?.left ?? [])]
	if (left.length > 0) {
		throw refusal(
			"BadInput",
			`Not allowed on the layer ${layer}, so nothing was changed: ${left.join("; ")}.`,
		)
	}
	const style = (id: string, prop: string, value: string | null): Op => ({
		_tag: "SetStyle",
		id: `${stem}${id}`,
		layer,
		prop,
		value,
	})
	const slot = (
		id: string,
		name: Extract<Op, { _tag: "SetLayer" }>["slot"],
		value: string | undefined,
	): ReadonlyArray<Op> =>
		value === undefined ? [] : [{ _tag: "SetLayer", id: `${stem}${id}`, layer, slot: name, value }]
	const ops = [
		...styles.flatMap(([prop, value]) =>
			value === null ? [style(`off:${prop}`, prop, null)] : [],
		),
		...(words === undefined
			? []
			: [
					{
						_tag: "SetLayer" as const,
						id: `${stem}text`,
						layer,
						slot: "content" as const,
						value: words.content,
						...(words.runs !== undefined && { runs: words.runs }),
					},
				]),
		...slot("name", "name", change.name),
		...[...read.styles].map(([prop, value]) => style(prop, prop, value)),
		// after its styles: type of its own would take the text off the style it is given
		...slot("text-style", "textStyle", orNone(change.textStyle)),
		...slot("link", "link", orNone(change.linkTo)),
		...slot("master", "master", orNone(change.instanceOf)),
		...slot("hidden", "hidden", flag(change.hidden)),
		...slot("locked", "locked", flag(change.locked)),
		...slot("component", "component", flag(change.component)),
	]
	if (ops.length === 0) {
		throw refusal(
			"BadInput",
			"Give styles, text, a name, hidden, locked, component, instanceOf, textStyle or linkTo to change.",
		)
	}
	return ops
}

/** The ops that copy a layer and what is in it, and which layer each copy is of. */
export interface Copied {
	readonly ops: ReadonlyArray<Op>
	/** the id of each layer copied, with the id of its copy */
	readonly copies: ReadonlyMap<string, string>
}

/**
 * A layer copied whole to a home, at a place: its words, look, name, links, text styles, and
 * what is hidden or locked. An instance is copied as one more instance, with its own words; a
 * component as a plain frame, as a person's Duplicate does, so there stays one to change.
 */
export const copyOps = (
	canvas: Canvas,
	source: Layer,
	home: Home,
	place: string,
	stem: string,
): Copied => {
	const copies = new Map<string, string>()
	const ops: Array<Op> = []
	const copy = (layer: Layer, into: Home, at: string): void => {
		const id = `${stem}${copies.size + 1}`
		copies.set(layer.id, id)
		ops.push({
			_tag: "AddLayer",
			id: `add:${id}`,
			layer: id,
			kind: layer.kind,
			home: into,
			place: at,
			name: layer.name,
			content: layer.content,
			...(layer.runs !== undefined && { runs: layer.runs }),
			styles: Object.fromEntries(layer.styles),
		})
		const set = (slot: Extract<Op, { _tag: "SetLayer" }>["slot"], value: string) =>
			ops.push({ _tag: "SetLayer", id: `${slot}:${id}`, layer: id, slot, value })
		const used = layer.textStyle === null ? undefined : canvas.textStyles.get(layer.textStyle)
		if (used !== undefined && !used.deleted) {
			set("textStyle", used.name)
		}
		const linked = layer.link === null ? undefined : canvas.layers.get(layer.link)
		if (linked !== undefined && !linked.deleted && linked.parent === null) {
			set("link", linked.id)
		}
		if (layer.master !== null && canvas.layers.get(layer.master)?.component === true) {
			set("master", layer.master)
		}
		for (const slot of ["hidden", "locked"] as const) {
			if (layer[slot]) {
				set(slot, "1")
			}
		}
		for (const each of layersIn(canvas, { parent: layer.id })) {
			copy(each, { parent: id }, each.place)
		}
	}
	copy(source, home, place)
	return { ops, copies }
}

/** The place just after one of a list kept in order, or, with none, at its end. */
export const placeAfter = (
	ordered: ReadonlyArray<{ readonly id: string; readonly place: string }>,
	after?: string,
): string => {
	const at = after === undefined ? ordered.length - 1 : ordered.findIndex(({ id }) => id === after)
	return placeBetween(ordered[at]?.place ?? "", ordered[at + 1]?.place ?? null)
}
