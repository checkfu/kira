import { refusedValue } from "./StyleValues.ts"
import { Schema } from "effect"
import { placeBetween } from "./Body.ts"
import {
	ComponentSource,
	DRAWN_APART,
	fontsOf,
	layersIn,
	pagesOf,
	motionsOf,
	textStylesOf,
	tokensOf,
} from "./Canvas.ts"
import { copiedOverrides, hiddenSet, reworded, restyled } from "./InstanceEdits.ts"
import type { Canvas, Home, Layer, Op, PropDef } from "./Canvas.ts"
import { readStyles, readWords } from "./CanvasHtml.ts"
import { Control, controlText } from "./Control.ts"
import { drawnOf, ownerOf } from "./Instances.ts"
import { refusal } from "./Refused.ts"

/**
 * What an agent's writes to a design are, as the canvas's ops: the changes to one layer, and a
 * copy of one with all that is in it. Pure: the caller runs them as one edit, all or none.
 *
 * Every op is named from `stem`, which is the call's own, so a call sent again does nothing twice.
 */

/** What may be changed of a layer. */
/** What an instance changes of one layer its component draws; null takes the change back. */
export const PartChange = Schema.Struct({
	styles: Schema.optional(Schema.Record(Schema.String, Schema.NullOr(Schema.String))),
	text: Schema.optional(Schema.NullOr(Schema.String)),
	hidden: Schema.optional(Schema.NullOr(Schema.Boolean)),
	instanceOf: Schema.optional(Schema.NullOr(Schema.String)),
})

const PARTS = {
	styles: Schema.optional(Schema.Record(Schema.String, Schema.NullOr(Schema.String))),
	text: Schema.optional(
		Schema.String.annotate({
			description:
				'A text\'s words, all of them. Part of them is drawn differently with <span style="..."> (color, font-family, font-size, font-weight, font-style, letter-spacing, line-height, text-transform, text-decoration, -webkit-text-stroke-width and -color), <b>, <i>, <u> or <s>, and <br> breaks a line; without any of those tags the words are taken as they are written',
		}),
	),
	control: Schema.optional(
		Control.annotate({
			description:
				"What a control is and holds, all of it: a text field, a text area, a checkbox, a radio button, a switch, a select or a slider (Range). Only of a layer that is a control",
		}),
	),
	name: Schema.optional(Schema.String),
	hidden: Schema.optional(
		Schema.Boolean.annotate({
			description: "Hidden: kept, and written with the hidden attribute, but not drawn",
		}),
	),
	slot: Schema.optional(
		Schema.Boolean.annotate({
			description:
				"A slot: a frame inside a component that instances of it may hold their own layers in",
		}),
	),
	given: Schema.optional(
		Schema.Record(Schema.String, Schema.NullOr(Schema.String)).annotate({
			description:
				"On an instance: its values for the component's props, by the prop's name; null gives the default back",
		}),
	),
	source: Schema.optional(
		Schema.NullOr(ComponentSource).annotate({
			description: "On a component: where it lives in code (the file and exported name)",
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
	parts: Schema.optional(
		Schema.Record(Schema.String, PartChange).annotate({
			description:
				"What this instance (a frame with data-instance-of) changes of the layers its component draws, by the drawn path: frame~label. A style set to null, or text, hidden or instanceOf null, takes that change back",
		}),
	),
	instanceOf: Schema.optional(
		Schema.NullOr(Schema.String).annotate({
			description:
				"Makes this frame, which must hold no layers, an instance of the component with this data-layer id; null makes it an empty plain frame (to keep what an instance shows, copy the frame and change the copy instead)",
		}),
	),
	prop: Schema.optional(
		Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40)).annotate({
			description:
				"On a text inside a component: makes its words a text prop of that component, by this name, for instances to set with given",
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

/** A choice's option as the overview names it, or by its id: the id it is kept by. */
const optionNamed = (prop: Extract<PropDef, { _tag: "Choice" }>, value: string): string =>
	prop.options.find((option) => option.name === value)?.id ?? value

/** The component a layer is in, itself or the nearest frame around it that is one. */
export const componentHolding = (canvas: Canvas, layer: string): Layer | undefined => {
	const seen = new Set<string>()
	for (
		let at = canvas.layers.get(layer);
		at !== undefined;
		at = canvas.layers.get(at.parent ?? "")
	) {
		if (at.component) {
			return at
		}
		if (seen.has(at.id)) {
			return undefined
		}
		seen.add(at.id)
	}
	return undefined
}

/** A text of a component made a text prop of it, by a name no prop of it has yet. */
const textPropOps = (
	canvas: Canvas | undefined,
	layer: string,
	name: string,
	stem: string,
): ReadonlyArray<Op> => {
	const text = canvas?.layers.get(layer)
	if (canvas === undefined || text === undefined || text.kind !== "text") {
		throw refusal(
			"BadInput",
			`The layer ${layer} is no text: only a text's words become a text prop.`,
		)
	}
	const component = componentHolding(canvas, layer)
	if (component === undefined || component.id === layer) {
		throw refusal(
			"BadInput",
			`The text ${layer} is in no component: make the frame around it one first (component: true).`,
		)
	}
	if (component.props.some((each) => each.name === name)) {
		throw refusal(
			"BadInput",
			`The component ${component.id} has a prop named ${name} already: give another name.`,
		)
	}
	const made: PropDef = { _tag: "Text", id: `prop-${stem}${layer}`, name, layer }
	return [
		{
			_tag: "SetLayer",
			id: `${stem}props:${component.id}`,
			layer: component.id,
			slot: "props",
			value: JSON.stringify([...component.props, made]),
		},
	]
}

/**
 * One layer's change as ops. Refused when a style is not allowed, or it changes nothing. A layer
 * named by a drawn id (`inst~frame~label`) is a part of an instance: its styles, words and
 * hiding become that instance's changes to what its component draws (InstanceEdits), with the
 * canvas read for the words the instance held the old way.
 */
export const changeOps = (
	change: LayerChange,
	stem: string,
	canvas?: Canvas,
): ReadonlyArray<Op> => {
	const { layer } = change
	if (change.control !== undefined) {
		const kind =
			canvas === undefined ? undefined : drawnOf(canvas, ownerOf(layer)).layers.get(layer)?.kind
		if (kind !== undefined && kind !== "control") {
			throw refusal(
				"BadInput",
				`The layer ${layer} is a ${kind} and no control: draw an input, a textarea or a select in its place.`,
			)
		}
	}
	if (layer.includes(DRAWN_APART)) {
		const ops: Array<Op> = []
		for (const [prop, value] of Object.entries(change.styles ?? {})) {
			ops.push(...restyled(layer, prop, value).map((op) => ({ ...op, id: `${stem}${op.id}` })))
		}
		if (change.text !== undefined) {
			if (canvas === undefined) {
				throw refusal(
					"BadInput",
					`The layer ${layer} is drawn in an instance: say the instance's data-layer id to change its words.`,
				)
			}
			const words = readWords(change.text)
			if (words.left.length > 0) {
				throw refusal(
					"BadInput",
					`Not allowed on the layer ${layer}, so nothing was changed: ${words.left.join("; ")}.`,
				)
			}
			ops.push(
				...reworded(canvas, layer, words.content, words.runs).map((op) => ({
					...op,
					id: `${stem}${op.id}`,
				})),
			)
		}
		if (change.control !== undefined) {
			if (canvas === undefined) {
				throw refusal("BadInput", `The layer ${layer} is drawn in an instance.`)
			}
			ops.push(
				...reworded(canvas, layer, controlText(change.control)).map((op) => ({
					...op,
					id: `${stem}${op.id}`,
				})),
			)
		}
		if (change.hidden !== undefined) {
			ops.push(...hiddenSet(layer, change.hidden).map((op) => ({ ...op, id: `${stem}${op.id}` })))
		}
		if (change.parts !== undefined) {
			throw refusal(
				"BadInput",
				`The layer ${layer} is drawn in an instance: parts changes go on the instance itself (its data-layer id), not on a part.`,
			)
		}
		const kept = [
			"name",
			"component",
			"instanceOf",
			"textStyle",
			"linkTo",
			"locked",
			"prop",
		] as const
		for (const field of kept) {
			if (change[field] !== undefined) {
				throw refusal(
					"BadInput",
					`The layer ${layer} is drawn in an instance: ${field} is the component's, not this instance's. Detach the instance to rearrange it.`,
				)
			}
		}
		if (ops.length === 0) {
			throw refusal(
				"BadInput",
				"Give styles, text, control or hidden to change of a layer drawn in an instance.",
			)
		}
		return ops
	}
	const partOps: Array<Op> = []
	for (const [path, part] of Object.entries(change.parts ?? {})) {
		for (const [prop, value] of Object.entries(part.styles ?? {})) {
			partOps.push({
				_tag: "SetPartStyle",
				id: `${stem}part:${path}:${prop}`,
				layer,
				part: path,
				prop,
				value,
			})
		}
		if (part.text !== undefined) {
			if (part.text === null) {
				partOps.push({
					_tag: "SetPartLayer",
					id: `${stem}part:${path}:content`,
					layer,
					part: path,
					slot: "content",
					value: null,
				})
			} else {
				const words = readWords(part.text)
				if (words.left.length > 0) {
					throw refusal(
						"BadInput",
						`Not allowed on the part ${path} of ${layer}, so nothing was changed: ${words.left.join("; ")}.`,
					)
				}
				partOps.push({
					_tag: "SetPartLayer",
					id: `${stem}part:${path}:content`,
					layer,
					part: path,
					slot: "content",
					value: words.content,
					...(words.runs !== undefined && { runs: words.runs }),
				})
			}
		}
		if (part.hidden !== undefined) {
			partOps.push({
				_tag: "SetPartLayer",
				id: `${stem}part:${path}:hidden`,
				layer,
				part: path,
				slot: "hidden",
				value: part.hidden === null ? null : part.hidden ? "1" : "",
			})
		}
		if (part.instanceOf !== undefined) {
			partOps.push({
				_tag: "SetPartLayer",
				id: `${stem}part:${path}:master`,
				layer,
				part: path,
				slot: "master",
				value: part.instanceOf,
			})
		}
	}
	const styles = Object.entries(change.styles ?? {})
	const read = readStyles(
		styles.flatMap(([prop, value]) => (value === null ? [] : [`${prop}: ${value}`])).join("; "),
	)
	const words = change.text === undefined ? undefined : readWords(change.text)
	const left = [...read.left, ...(words?.left ?? [])]
	if (left.length > 0) {
		// a value left out for what it is says what its property takes
		const takes = [
			...new Set(
				styles.flatMap(([prop, value]) =>
					value === null ? [] : (refusedValue(prop, value) ?? []),
				),
			),
		]
		throw refusal(
			"BadInput",
			`Not allowed on the layer ${layer}, so nothing was changed: ${left.join("; ")}.${takes.map((words) => ` ${words}`).join("")}`,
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
	// the instance's values for its component's props, named by the prop's name (or its id)
	const givenOps = Object.entries(change.given ?? {}).map(([name, value]): Op => {
		const master = canvas?.layers.get(layer)?.master
		const defs =
			master === undefined || master === null ? [] : (canvas?.layers.get(master)?.props ?? [])
		const prop = defs.find((def) => def.name === name) ?? defs.find((def) => def.id === name)
		if (prop === undefined) {
			throw refusal(
				"BadInput",
				`The layer ${layer} is no instance of a component with a prop named ${name}${defs.length === 0 ? "" : `: its props are ${defs.map((def) => def.name).join(", ")}`}.`,
			)
		}
		return {
			_tag: "SetGiven",
			id: `${stem}given:${prop.id}`,
			layer,
			part: "",
			prop: prop.id,
			value: prop._tag === "Choice" && value !== null ? optionNamed(prop, value) : value,
		}
	})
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
		...slot(
			"control",
			"content",
			change.control === undefined ? undefined : controlText(change.control),
		),
		...slot("name", "name", change.name),
		...[...read.styles].map(([prop, value]) => style(prop, prop, value)),
		// after its styles: type of its own would take the text off the style it is given
		...slot("text-style", "textStyle", orNone(change.textStyle)),
		...slot("link", "link", orNone(change.linkTo)),
		...slot("master", "master", orNone(change.instanceOf)),
		...slot("hidden", "hidden", flag(change.hidden)),
		...slot("opening", "opening", flag(change.slot)),
		...slot("locked", "locked", flag(change.locked)),
		...slot("component", "component", flag(change.component)),
		...slot(
			"source",
			"source",
			change.source === undefined
				? undefined
				: change.source === null
					? ""
					: JSON.stringify(change.source),
		),
		...givenOps,
		...partOps,
		...(change.prop === undefined ? [] : textPropOps(canvas, layer, change.prop, stem)),
	]
	if (ops.length === 0) {
		throw refusal(
			"BadInput",
			"Give styles, text, a control, a name, hidden, locked, component, instanceOf, parts, given, prop, source, textStyle or linkTo to change.",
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
	/** Whether the copy is put inside a component: only there may a layer be a slot. */
	const inComponent = (() => {
		let at = home.parent === undefined ? undefined : canvas.layers.get(home.parent)
		for (let steps = 0; at !== undefined && steps <= canvas.layers.size; steps += 1) {
			if (at.component) {
				return true
			}
			at = at.parent === null ? undefined : canvas.layers.get(at.parent)
		}
		return false
	})()
	/** The layers an instance holds in its slots: kept under its drawn ids. */
	const slotContent = (instance: Layer): ReadonlyArray<Layer & { parent: string }> =>
		[...canvas.layers.values()].filter(
			(each): each is Layer & { parent: string } =>
				!each.deleted &&
				each.parent !== null &&
				each.parent.includes(DRAWN_APART) &&
				each.parent.startsWith(`${instance.id}${DRAWN_APART}`),
		)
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
		if (layer.exportSettings) {
			set("exportSettings", layer.exportSettings)
		}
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
		// a slot is a frame of a component: a copy is a plain frame, so its slots are too, unless
		// it is put inside a component
		if (layer.opening && inComponent) {
			set("opening", "1")
		}
		for (const slot of ["hidden", "locked"] as const) {
			if (layer[slot]) {
				set(slot, "1")
			}
		}
		// a slot's content is kept in the design under the instance's drawn id: it moves with
		// the copy, re-parented to the copy's drawn ids
		if (layer.master !== null) {
			for (const child of slotContent(layer)) {
				// the drawn path its parent names: frame~name, under the instance
				const path = child.parent.slice(layer.id.length + DRAWN_APART.length)
				const id2 = `${stem}${copies.size + 1}`
				copies.set(child.id, id2)
				ops.push({
					_tag: "AddLayer",
					id: `add:${id2}`,
					layer: id2,
					kind: child.kind,
					home: { parent: `${id}${DRAWN_APART}${path}` },
					place: child.place,
					name: child.name,
					content: child.content,
					...(child.runs !== undefined && { runs: child.runs }),
					styles: Object.fromEntries(child.styles),
				})
			}
		}
		ops.push(...copiedOverrides(layer, id))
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

/**
 * The ops that make a canvas of a copy of another: its pages (the copy's own first page where the
 * first has one like it), its tokens, text styles and fonts, and every layer it shows, each under
 * the id it has there, since an id is only the file's own and a link, an instance and a frame hold
 * each other by it. What is put away is not copied. Named from `stem`, as the rest are.
 */
export const wholeCanvasOps = (from: Canvas, into: Canvas, stem: string): ReadonlyArray<Op> => {
	const ops: Array<Op> = []
	const pages = pagesOf(from)
	const kept = new Set(pages.map(({ id }) => id))
	for (const token of tokensOf(from)) {
		ops.push({
			_tag: "SetToken",
			id: `${stem}token:${token.name}`,
			token: token.name,
			value: token.value,
			...(token.dark !== undefined && { dark: token.dark }),
			...(token.modes !== undefined && { modes: token.modes }),
			...(token.description === undefined ? {} : { description: token.description }),
		})
	}
	for (const style of textStylesOf(from)) {
		ops.push({
			_tag: "SetTextStyle",
			id: `${stem}style:${style.name}`,
			style: style.name,
			value: {
				fontFamily: style.fontFamily,
				fontSize: style.fontSize,
				fontWeight: style.fontWeight,
				lineHeight: style.lineHeight,
				letterSpacing: style.letterSpacing,
			},
		})
	}
	for (const { name, steps } of motionsOf(from)) {
		ops.push({ _tag: "SetMotion", id: `${stem}motion:${name}`, motion: name, steps })
	}
	for (const font of fontsOf(from)) {
		ops.push({
			_tag: "SetFont",
			id: `${stem}font:${font.family}`,
			family: font.family,
			file: font.file,
			...(font.faces === undefined ? {} : { faces: font.faces }),
		})
	}
	// a page of the copy that the first has none like is put away
	for (const page of pagesOf(into)) {
		if (!kept.has(page.id)) {
			ops.push({
				_tag: "SetPage",
				id: `${stem}gone:${page.id}`,
				page: page.id,
				slot: "deleted",
				value: "1",
			})
		}
	}
	for (const page of pages) {
		const there = into.pages.get(page.id)
		if (there === undefined) {
			ops.push({
				_tag: "AddPage",
				id: `${stem}page:${page.id}`,
				page: page.id,
				name: page.name,
				place: page.place,
			})
		} else {
			for (const slot of ["name", "place"] as const) {
				ops.push({
					_tag: "SetPage",
					id: `${stem}${slot}:${page.id}`,
					page: page.id,
					slot,
					value: page[slot],
				})
			}
			if (there.deleted) {
				ops.push({
					_tag: "SetPage",
					id: `${stem}back:${page.id}`,
					page: page.id,
					slot: "deleted",
					value: "",
				})
			}
		}
		for (const slot of ["background", "guides"] as const) {
			const value = page[slot]
			if (value !== undefined) {
				ops.push({ _tag: "SetPage", id: `${stem}${slot}:${page.id}`, page: page.id, slot, value })
			}
		}
	}
	// the layers, a frame before what is in it; then what holds them to each other, once all are there
	const shown: Array<Layer> = []
	const walk = (layer: Layer, home: Home): void => {
		shown.push(layer)
		ops.push({
			_tag: "AddLayer",
			id: `${stem}add:${layer.id}`,
			layer: layer.id,
			kind: layer.kind,
			home,
			place: layer.place,
			name: layer.name,
			content: layer.content,
			...(layer.runs !== undefined && { runs: layer.runs }),
			styles: Object.fromEntries(layer.styles),
		})
		for (const each of layersIn(from, { parent: layer.id })) {
			walk(each, { parent: layer.id })
		}
	}
	for (const page of pages) {
		for (const top of layersIn(from, { page: page.id })) {
			walk(top, { page: page.id })
		}
	}
	const here = new Set(shown.map(({ id }) => id))
	const set = (layer: Layer, slot: Extract<Op, { _tag: "SetLayer" }>["slot"], value: string) =>
		ops.push({ _tag: "SetLayer", id: `${stem}${slot}:${layer.id}`, layer: layer.id, slot, value })
	for (const layer of shown) {
		if (layer.component) {
			set(layer, "component", "1")
		}
		if (layer.opening) {
			set(layer, "opening", "1")
		}
		// a component's inputs and where it lives in code go before any instance's value for
		// one, which is refused while the component lacks it
		if (layer.props.length > 0) {
			set(layer, "props", JSON.stringify(layer.props))
		}
		if (layer.source !== null) {
			set(layer, "source", JSON.stringify(layer.source))
		}
	}
	for (const layer of shown) {
		if (layer.master !== null && here.has(layer.master)) {
			set(layer, "master", layer.master)
		}
		if (layer.textStyle !== null) {
			set(layer, "textStyle", layer.textStyle)
		}
		if (layer.link !== null && here.has(layer.link)) {
			set(layer, "link", layer.link)
		}
		for (const slot of ["hidden", "locked"] as const) {
			if (layer[slot]) {
				set(layer, slot, "1")
			}
		}
		if (layer.exportSettings) {
			set(layer, "exportSettings", layer.exportSettings)
		}
		if (layer.guides !== null) {
			set(layer, "guides", layer.guides)
		}
	}
	// slot content: kept in the design under the instance's drawn ids, added once the
	// instance and its openings are there
	const slotted = [...from.layers.values()].filter(
		(each): each is Layer & { parent: string } =>
			each.parent !== null && each.parent.includes(DRAWN_APART),
	)
	for (const layer of slotted) {
		ops.push({
			_tag: "AddLayer",
			id: `${stem}slot:${layer.id}`,
			layer: layer.id,
			kind: layer.kind,
			home: { parent: layer.parent },
			place: layer.place,
			name: layer.name,
			content: layer.content,
			...(layer.runs !== undefined && { runs: layer.runs }),
			styles: Object.fromEntries(layer.styles),
		})
	}
	// an instance's changes to what its component draws, once every master is set
	for (const layer of shown) {
		for (const [path, change] of layer.parts) {
			for (const [prop, value] of change.styles ?? []) {
				ops.push({
					_tag: "SetPartStyle",
					id: `${stem}part:${layer.id}:${path}:${prop}`,
					layer: layer.id,
					part: path,
					prop,
					value,
				})
			}
			if (change.content !== undefined) {
				ops.push({
					_tag: "SetPartLayer",
					id: `${stem}part:${layer.id}:${path}:content`,
					layer: layer.id,
					part: path,
					slot: "content",
					value: change.content,
					...(change.runs !== undefined && { runs: change.runs }),
				})
			}
			if (change.hidden !== undefined) {
				ops.push({
					_tag: "SetPartLayer",
					id: `${stem}part:${layer.id}:${path}:hidden`,
					layer: layer.id,
					part: path,
					slot: "hidden",
					value: change.hidden ? "1" : "",
				})
			}
			if (change.master !== undefined && here.has(change.master)) {
				ops.push({
					_tag: "SetPartLayer",
					id: `${stem}part:${layer.id}:${path}:master`,
					layer: layer.id,
					part: path,
					slot: "master",
					value: change.master,
				})
			}
			// a part's own values for its component's props
			for (const [prop, value] of change.given ?? []) {
				ops.push({
					_tag: "SetGiven",
					id: `${stem}part:${layer.id}:${path}:given:${prop}`,
					layer: layer.id,
					part: path,
					prop,
					value,
				})
			}
		}
	}
	// an instance's values for its component's props, once every component's inputs are there
	for (const layer of shown) {
		for (const [prop, value] of layer.given) {
			ops.push({
				_tag: "SetGiven",
				id: `${stem}given:${layer.id}:${prop}`,
				layer: layer.id,
				part: "",
				prop,
				value,
			})
		}
	}
	return ops
}
