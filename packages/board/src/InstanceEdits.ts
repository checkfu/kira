import { childrenIndex, DRAWN_APART, TAKEN } from "./Canvas.ts"
import type { Canvas, Layer, Op, PartOverride, PropDef } from "./Canvas.ts"
import { sameRuns } from "./Runs.ts"
import type { Run } from "./Runs.ts"
import { sameGiven, sameParts } from "./CanvasStore.ts"
import { drawnOf, ownerOf, pathOf, withWords, wordsOf } from "./Instances.ts"

// The edits a person or an agent makes to an instance and what its component draws, as the
// canvas's ops. Pure: the caller runs them as one edit, all or nothing. The design page and the
// door share these, so what a change means never depends on who asks.
//
// A part is a layer drawn inside an instance: its id is the instance's, the drawn-apart mark and
// the path of the component's layer (`inst~frame~label`, its path `frame~label`). A change to it
// is the instance's own, so the component still flows everywhere else.

type Change = Op

/**
 * The properties that say where a layer sits, not what it is: an instance keeps them when what
 * it changes of its component is put back (Reset instance), and they are never pushed to the
 * component, since where an instance stands is the instance's own.
 */
export const PLACEMENT: ReadonlySet<string> = new Set([
	"position",
	"left",
	"top",
	"right",
	"bottom",
	"inset",
	"z-index",
	"margin",
	"margin-top",
	"margin-right",
	"margin-bottom",
	"margin-left",
	"flex",
	"flex-grow",
	"flex-shrink",
	"flex-basis",
	"align-self",
	"justify-self",
	"order",
	"grid-column",
	"grid-column-start",
	"grid-column-end",
	"grid-row",
	"grid-row-start",
	"grid-row-end",
	"grid-area",
])

/** One style on a kept layer, or on a part drawn in an instance. */
export const restyled = (id: string, prop: string, value: string | null): ReadonlyArray<Change> =>
	id === ownerOf(id)
		? [{ _tag: "SetStyle", id: `style:${id}:${prop}`, layer: id, prop, value }]
		: [
				{
					_tag: "SetPartStyle",
					id: `part-style:${id}:${prop}`,
					layer: ownerOf(id),
					part: pathOf(id, ownerOf(id)),
					prop,
					value,
				},
			]

/**
 * The edits that give a text its words: its own if kept, the instance's change to it if drawn.
 * Words the instance held the old way (in its content) leave in the same edit, so one place
 * says what the instance holds.
 */
export const reworded = (
	canvas: Canvas,
	id: string,
	words: string,
	runs?: ReadonlyArray<Run>,
): ReadonlyArray<Change> => {
	if (id === ownerOf(id)) {
		return [
			{
				_tag: "SetLayer",
				id: `content:${id}`,
				layer: id,
				slot: "content",
				value: words,
				...(runs !== undefined && { runs }),
			},
		]
	}
	const instance = ownerOf(id)
	const path = pathOf(id, instance)
	const ops: Array<Change> = [
		{
			_tag: "SetPartLayer",
			id: `part-content:${id}`,
			layer: instance,
			part: path,
			slot: "content",
			value: words,
			...(runs !== undefined && { runs }),
		},
	]
	const held = canvas.layers.get(instance)
	const text = path.split(DRAWN_APART).at(-1) ?? path
	if (held !== undefined && wordsOf(held.content).has(text)) {
		ops.push({
			_tag: "SetLayer",
			id: `content:${instance}:${text}`,
			layer: instance,
			slot: "content",
			value: withWords(held.content, text, null),
		})
	}
	return ops
}

/** A layer kept or drawn, shown or hidden again. */
export const hiddenSet = (id: string, hidden: boolean): ReadonlyArray<Change> =>
	id === ownerOf(id)
		? [
				{
					_tag: "SetLayer",
					id: `hidden:${id}`,
					layer: id,
					slot: "hidden",
					value: hidden ? "1" : "",
				},
			]
		: [
				{
					_tag: "SetPartLayer",
					id: `part-hidden:${id}`,
					layer: ownerOf(id),
					part: pathOf(id, ownerOf(id)),
					slot: "hidden",
					value: hidden ? "1" : "",
				},
			]

/** Every change an instance holds for one part, as the ops that take each back. */
const partOff = (
	instance: string,
	path: string,
	change: PartOverride,
	stem: string,
): Array<Change> => {
	const ops: Array<Change> = []
	for (const prop of change.styles?.keys() ?? []) {
		ops.push({
			_tag: "SetPartStyle",
			id: `${stem}off:${instance}:${path}:${prop}`,
			layer: instance,
			part: path,
			prop,
			value: null,
		})
	}
	if (change.content !== undefined) {
		ops.push({
			_tag: "SetPartLayer",
			id: `${stem}off:${instance}:${path}:content`,
			layer: instance,
			part: path,
			slot: "content",
			value: null,
		})
	}
	if (change.hidden !== undefined) {
		ops.push({
			_tag: "SetPartLayer",
			id: `${stem}off:${instance}:${path}:hidden`,
			layer: instance,
			part: path,
			slot: "hidden",
			value: null,
		})
	}
	if (change.master !== undefined) {
		ops.push({
			_tag: "SetPartLayer",
			id: `${stem}off:${instance}:${path}:master`,
			layer: instance,
			part: path,
			slot: "master",
			value: null,
		})
	}
	return ops
}

/** The instance with one part's change taken back: nothing at that path any more. */
export const resetPart = (
	canvas: Canvas,
	instance: string,
	part: string,
	stem: string,
): ReadonlyArray<Change> => {
	const change = canvas.layers.get(instance)?.parts.get(part)
	return change === undefined ? [] : partOff(instance, part, change, stem)
}

/**
 * The instance's own layers in one slot (or all of its slots) are taken out, so the slot's
 * default content shows again. Kept in the design under the instance's drawn ids, they go as
 * deletes, and undo brings them back.
 */
export const resetSlots = (
	canvas: Canvas,
	instance: string,
	slot: string | undefined,
	stem: string,
): ReadonlyArray<Change> => {
	const held = canvas.layers.get(instance)
	if (held === undefined || held.master === null) {
		return []
	}
	const ops: Array<Change> = []
	for (const layer of canvas.layers.values()) {
		if (
			layer.deleted ||
			layer.parent === null ||
			!layer.parent.includes(DRAWN_APART) ||
			!layer.parent.startsWith(`${instance}${DRAWN_APART}`)
		) {
			continue
		}
		const path = layer.parent.slice(instance.length + DRAWN_APART.length)
		if (slot !== undefined && path !== slot) {
			continue
		}
		ops.push({
			_tag: "SetLayer",
			id: `${stem}reset-slot:${instance}:${path}:${layer.id}`,
			layer: layer.id,
			slot: "deleted",
			value: "1",
		})
	}
	return ops
}

/** The instance with nothing it changed of its component's layers, and none of its own words. */
export const resetInstance = (
	canvas: Canvas,
	instance: string,
	stem: string,
): ReadonlyArray<Change> => {
	const held = canvas.layers.get(instance)
	if (held === undefined || held.master === null) {
		return []
	}
	const ops: Array<Change> = []
	for (const [path, change] of held.parts) {
		ops.push(...partOff(instance, path, change, stem))
	}
	// its own look stays but for where it sits: that is the instance's, not the component's
	for (const prop of held.styles.keys()) {
		if (!PLACEMENT.has(prop)) {
			ops.push({
				_tag: "SetStyle",
				id: `${stem}reset:${instance}:${prop}`,
				layer: instance,
				prop,
				value: null,
			})
		}
	}
	// words held the old way are nothing of its own any more
	if (wordsOf(held.content).size > 0) {
		ops.push({
			_tag: "SetLayer",
			id: `${stem}reset:${instance}:content`,
			layer: instance,
			slot: "content",
			value: "",
		})
	}
	return ops
}

/** What one instance change says, as it is written into a copy's parts. */
const changeOps = (
	instance: string,
	part: string,
	change: PartOverride,
	stem: string,
): Array<Change> => {
	const ops: Array<Change> = []
	for (const [prop, value] of change.styles ?? []) {
		ops.push({
			_tag: "SetPartStyle",
			id: `${stem}part:${instance}:${part}:${prop}`,
			layer: instance,
			part,
			prop,
			value,
		})
	}
	if (change.content !== undefined) {
		ops.push({
			_tag: "SetPartLayer",
			id: `${stem}part:${instance}:${part}:content`,
			layer: instance,
			part,
			slot: "content",
			value: change.content,
			...(change.runs !== undefined && { runs: change.runs }),
		})
	}
	if (change.hidden !== undefined) {
		ops.push({
			_tag: "SetPartLayer",
			id: `${stem}part:${instance}:${part}:hidden`,
			layer: instance,
			part,
			slot: "hidden",
			value: change.hidden ? "1" : "",
		})
	}
	if (change.master !== undefined) {
		ops.push({
			_tag: "SetPartLayer",
			id: `${stem}part:${instance}:${part}:master`,
			layer: instance,
			part,
			slot: "master",
			value: change.master,
		})
	}
	for (const [prop, value] of change.given ?? []) {
		ops.push({
			_tag: "SetGiven",
			id: `${stem}part:${instance}:${part}:given:${prop}`,
			layer: instance,
			part,
			prop,
			value,
		})
	}
	return ops
}

/** Copy the instance's own settings after the new layer is linked to its master. */
export const copiedOverrides = (source: Layer, id: string): ReadonlyArray<Change> => [
	...[...source.given].flatMap(([prop, value]) => givenSet(id, prop, value, "")),
	...[...source.parts].flatMap(([path, change]) => changeOps(id, path, change, "")),
]

/**
 * The edit that makes an instance a plain frame that looks exactly as it did: what its component
 * draws is kept as layers of its own, with the instance's changes drawn in. An instance inside it
 * stays an instance, with what the outer one changed of it as its own. `stem` names the new
 * layers: it must be new to the file.
 */
export const detached = (canvas: Canvas, instance: string, stem: string): ReadonlyArray<Change> => {
	const held = canvas.layers.get(instance)
	if (held === undefined || held.master === null) {
		return []
	}
	const drawn = drawnOf(canvas, instance)
	const all = [...drawn.layers.values()]
	const insideOf = childrenIndex(all)
	const ops: Array<Change> = []
	const made = new Map<string, string>([[instance, instance]])
	let count = 0
	const copy = (at: string): void => {
		for (const layer of insideOf.get(at) ?? []) {
			if (!layer.id.includes(DRAWN_APART) && layer.parent?.includes(DRAWN_APART) === true) {
				// layers the instance held in a slot are in the file already: they move into the
				// frame that was the slot, whole, and are not copied
				ops.push({
					_tag: "MoveLayer",
					id: `${stem}move:${layer.id}`,
					layer: layer.id,
					home: { parent: made.get(layer.parent ?? "") ?? instance },
					place: layer.place,
				})
				continue
			}
			const id = `${stem}${count}`
			count += 1
			made.set(layer.id, id)
			ops.push({
				_tag: "AddLayer",
				id: `${stem}add:${id}`,
				layer: id,
				kind: layer.kind,
				home: { parent: made.get(layer.parent ?? "") ?? instance },
				place: layer.place,
				name: layer.name,
				content: layer.content,
				...(layer.runs !== undefined && { runs: layer.runs }),
				styles: Object.fromEntries(layer.styles),
			})
			if (layer.hidden) {
				ops.push({
					_tag: "SetLayer",
					id: `${stem}hidden:${id}`,
					layer: id,
					slot: "hidden",
					value: "1",
				})
			}
			if (layer.master === null) {
				copy(layer.id)
				continue
			}
			// an instance inside stays one, and is not copied into: it draws its component by
			// itself. What the outer instance changed of it is its own now, by the path under it
			// (the drawn id without the instance), and its values for its props came drawn.
			ops.push({
				_tag: "SetLayer",
				id: `${stem}master:${id}`,
				layer: id,
				slot: "master",
				value: layer.master,
			})
			for (const [prop, value] of layer.given ?? []) {
				ops.push({
					_tag: "SetGiven",
					id: `${stem}given:${id}:${prop}`,
					layer: id,
					part: "",
					prop,
					value,
				})
			}
			const under = pathOf(layer.id, instance)
			for (const [path, change] of held.parts) {
				if (path.startsWith(`${under}${DRAWN_APART}`)) {
					ops.push(...changeOps(id, path.slice(under.length + DRAWN_APART.length), change, stem))
				}
			}
			// layers the instance held in this instance's slots follow it to its new id
			for (const slotted of all) {
				if (
					!slotted.id.includes(DRAWN_APART) &&
					slotted.parent?.startsWith(`${layer.id}${DRAWN_APART}`) === true
				) {
					ops.push({
						_tag: "MoveLayer",
						id: `${stem}move:${slotted.id}`,
						layer: slotted.id,
						home: { parent: `${id}${slotted.parent.slice(layer.id.length)}` },
						place: slotted.place,
					})
				}
			}
		}
	}
	copy(instance)
	// the instance itself: nothing it changes of its component any more, then no component
	const plain: Array<Change> = []
	for (const [path, change] of held.parts) {
		plain.push(...partOff(instance, path, change, stem))
	}
	plain.push({
		_tag: "SetLayer",
		id: `${stem}master:${instance}`,
		layer: instance,
		slot: "master",
		value: "",
	})
	if (wordsOf(held.content).size > 0) {
		plain.push({
			_tag: "SetLayer",
			id: `${stem}content:${instance}`,
			layer: instance,
			slot: "content",
			value: "",
		})
	}
	// its look on the canvas that the component's gave it, it now holds itself
	const asDrawn = all.find((each) => each.id === instance)
	if (asDrawn !== undefined) {
		for (const [prop, value] of asDrawn.styles) {
			if (!held.styles.has(prop)) {
				plain.push({
					_tag: "SetStyle",
					id: `${stem}style:${instance}:${prop}`,
					layer: instance,
					prop,
					value,
				})
			}
		}
	}
	return [...plain, ...ops]
}

/**
 * The edit that takes layers off a design. A component going with them leaves no instance drawing
 * nothing: each of its instances that stays is detached first, in the same edit, so it keeps what
 * it drew. `stem` names the new layers: it must be new to the file.
 */
export const removed = (canvas: Canvas, layers: ReadonlyArray<string>, stem: string) => {
	const gone = new Set(layers)
	const goes = (layer: Layer): boolean => {
		for (let at: Layer | undefined = layer; at !== undefined;) {
			if (gone.has(at.id)) {
				return true
			}
			at = at.parent === null ? undefined : canvas.layers.get(at.parent)
		}
		return false
	}
	const live = [...canvas.layers.values()].filter((layer) => !layer.deleted)
	const components = new Set(
		live.flatMap((layer) => (layer.component && goes(layer) ? [layer.id] : [])),
	)
	const detachedIds: ReadonlyArray<string> = live.flatMap((layer) =>
		layer.master !== null && components.has(layer.master) && !goes(layer) ? [layer.id] : [],
	)
	const ops: ReadonlyArray<Change> = [
		...detachedIds.flatMap((id, at) => detached(canvas, id, `${stem}d${at}-`)),
		...layers.map((layer): Change => ({
			_tag: "SetLayer",
			id: `${stem}remove:${layer}`,
			layer,
			slot: "deleted",
			value: "1",
		})),
	]
	return { ops, detached: detachedIds }
}

/**
 * The edit that makes the component take what one instance changed: each change is written where
 * the component holds it (a part of a nested instance, on that instance), the instance's own
 * look but for where it stands goes on the component, and the instance's changes are taken back.
 * Other instances follow, but for what they change themselves. Prop values and what an instance
 * holds in its own layers are not the component's to take. `stem` names the ops: it must be new
 * to the file.
 */
export const pushed = (canvas: Canvas, instance: string, stem: string): ReadonlyArray<Change> => {
	const held = canvas.layers.get(instance)
	if (held === undefined || held.master === null) {
		return []
	}
	const component = canvas.layers.get(held.master)
	if (component === undefined || component.deleted || !component.component) {
		return []
	}
	const inside = childrenIndex(canvas.layers.values())
	const ops: Array<Change> = []
	const changeOf = (path: string, change: PartOverride): void => {
		const steps = path.split(DRAWN_APART)
		const [head, ...rest] = steps
		const layer = (inside.get(component.id) ?? []).find((each) => each.id === head)
		if (layer === undefined) {
			return
		}
		if (layer.master !== null) {
			// a nested instance of the component: the change is that instance's own, on it
			for (const [prop, value] of change.styles ?? []) {
				ops.push({
					_tag: "SetPartStyle",
					id: `${stem}part:${path}:${prop}`,
					layer: layer.id,
					part: rest.join(DRAWN_APART),
					prop,
					value,
				})
			}
			if (change.content !== undefined) {
				ops.push({
					_tag: "SetPartLayer",
					id: `${stem}part:${path}:content`,
					layer: layer.id,
					part: rest.join(DRAWN_APART),
					slot: "content",
					value: change.content,
					...(change.runs !== undefined && { runs: change.runs }),
				})
			}
			if (change.hidden !== undefined) {
				ops.push({
					_tag: "SetPartLayer",
					id: `${stem}part:${path}:hidden`,
					layer: layer.id,
					part: rest.join(DRAWN_APART),
					slot: "hidden",
					value: change.hidden ? "1" : "",
				})
			}
			if (change.master !== undefined) {
				ops.push({
					_tag: "SetPartLayer",
					id: `${stem}part:${path}:master`,
					layer: layer.id,
					part: rest.join(DRAWN_APART),
					slot: "master",
					value: change.master,
				})
			}
			return
		}
		if (rest.length === 0) {
			// a layer of the component itself: the change is the layer's own
			for (const [prop, value] of change.styles ?? []) {
				ops.push({
					_tag: "SetStyle",
					id: `${stem}${path}:${prop}`,
					layer: path,
					prop,
					value,
				})
			}
			if (change.content !== undefined) {
				ops.push({
					_tag: "SetLayer",
					id: `${stem}${path}:content`,
					layer: path,
					slot: "content",
					value: change.content,
					...(change.runs !== undefined && { runs: change.runs }),
				})
			}
			if (change.hidden !== undefined) {
				ops.push({
					_tag: "SetLayer",
					id: `${stem}${path}:hidden`,
					layer: path,
					slot: "hidden",
					value: change.hidden ? "1" : "",
				})
			}
			if (change.master !== undefined) {
				ops.push({
					_tag: "SetLayer",
					id: `${stem}${path}:master`,
					layer: path,
					slot: "master",
					value: change.master,
				})
			}
			return
		}
		// a frame of the component holds the rest
		const onto = (at: string, rest: ReadonlyArray<string>): void => {
			const [step, ...further] = rest
			const layer = (inside.get(at) ?? []).find((each) => each.id === step)
			if (layer === undefined) {
				return
			}
			if (layer.master !== null) {
				for (const each of changeOps(layer.id, further.join(DRAWN_APART), change, stem)) {
					ops.push({ ...each, id: `${stem}part:${path}:${each.id}` })
				}
				return
			}
			if (further.length === 0) {
				for (const each of changeOps(layer.id, "", change, stem)) {
					ops.push({ ...each, id: `${stem}${layer.id}:${each.id}` })
				}
				return
			}
			onto(layer.id, further)
		}
		onto(layer.id, rest)
	}
	for (const [path, change] of held.parts) {
		changeOf(path, change)
	}
	// its own look but for where it stands is what the component's look is now, and the
	// instance holds none of it any more
	for (const [prop, value] of held.styles) {
		if (!PLACEMENT.has(prop)) {
			ops.push(
				{
					_tag: "SetStyle",
					id: `${stem}root:${prop}`,
					layer: component.id,
					prop,
					value,
				},
				{
					_tag: "SetStyle",
					id: `${stem}own:${prop}`,
					layer: instance,
					prop,
					value: null,
				},
			)
		}
	}
	// words the instance held the old way are its own words for the component's text
	const words = wordsOf(held.content)
	for (const [text, said] of words) {
		ops.push({
			_tag: "SetLayer",
			id: `${stem}words:${text}`,
			layer: text,
			slot: "content",
			value: said,
		})
	}
	if (words.size > 0) {
		ops.push({
			_tag: "SetLayer",
			id: `${stem}content`,
			layer: instance,
			slot: "content",
			value: "",
		})
	}
	// last, nothing it changed of its component any more
	for (const [path, change] of held.parts) {
		ops.push(...partOff(instance, path, change, stem))
	}
	return ops
}

/** The instance's value for one prop of its component: null gives the default back. */
export const givenSet = (
	instance: string,
	prop: string,
	value: string | null,
	stem: string,
): ReadonlyArray<Change> => [
	{
		_tag: "SetGiven",
		id: `${stem}given:${instance}:${prop}`,
		layer: instance,
		part: "",
		prop,
		value,
	},
]

/** What an option changes of one part, as the JSON a prop definition holds it. */
interface PartJson {
	styles?: Record<string, string>
	content?: string
	runs?: ReadonlyArray<Run>
	hidden?: boolean
	/** an instance inside the frame: the values it sets for its own component's props */
	given?: Record<string, string>
}

/**
 * What `other` draws differently from `base`: the styles it sets that differ, a style it lacks
 * taken away, its words with their runs, its hiding, and the values it gives its own component's
 * props when it is an instance. The root's placement is its own and is never a difference.
 */
const differing = (base: Layer, other: Layer, root: boolean): PartJson | undefined => {
	const change: PartJson = {}
	const styles: Record<string, string> = {}
	for (const [prop, value] of other.styles) {
		if (root && PLACEMENT.has(prop)) {
			continue
		}
		if (base.styles.get(prop) !== value) {
			styles[prop] = value
		}
	}
	for (const prop of base.styles.keys()) {
		if (!(root && PLACEMENT.has(prop)) && !other.styles.has(prop)) {
			styles[prop] = TAKEN
		}
	}
	if (Object.keys(styles).length > 0) {
		change.styles = styles
	}
	if (!sameRuns(other.runs, base.runs)) {
		// a text's runs are drawn with its words only, so the words go with them
		change.content = other.content
		change.runs = other.runs ?? []
	} else if (other.content !== base.content) {
		change.content = other.content
	}
	if (other.hidden !== base.hidden) {
		change.hidden = other.hidden
	}
	if (!sameGiven(base.given, other.given)) {
		change.given = Object.fromEntries(other.given)
	}
	return Object.keys(change).length === 0 ? undefined : change
}

/**
 * The ops that make the first of the frames the component, and each of the others an instance
 * of it set to its own look: one choice prop holds, per frame, what differs from the first.
 * The structures must match at every position; the first mismatch refuses whole. `propName`
 * is the choice's name; `stem` names what is made.
 */
export const combined = (
	canvas: Canvas,
	frames: ReadonlyArray<string>,
	propName: string,
	stem: string,
): ReadonlyArray<Change> => {
	if (frames.length < 2) {
		return []
	}
	const held = frames.map((id) => canvas.layers.get(id))
	if (held.some((one) => one === undefined || one.deleted || one.master !== null)) {
		return []
	}
	const childrenOf = (frame: string): ReadonlyArray<Layer> =>
		[...canvas.layers.values()]
			.filter((each) => !each.deleted && each.parent === frame)
			.sort((one, other) => (one.place < other.place ? -1 : 1))
	// the other frame's whole structure, matched with the first's position by position: what
	// differs at each place is held by the path the first frame's layer has there. The first
	// mismatch refuses whole.
	const matched = (
		base: Layer,
		other: Layer,
		path: string,
		into: Array<readonly [string, Layer, Layer]>,
	): boolean => {
		if (base.kind !== other.kind || (base.master ?? null) !== (other.master ?? null)) {
			return false
		}
		// an option carries what an instance inside the frame sets for its component's props, over
		// the first's. A change it makes to what its component draws, or a value the first sets
		// that it lacks, no option takes back: the frames do not match
		if (
			!sameParts(base.parts, other.parts) ||
			[...base.given].some(([prop]) => !other.given.has(prop))
		) {
			return false
		}
		into.push([path, base, other])
		const below = childrenOf(base.id)
		const beside = childrenOf(other.id)
		if (below.length !== beside.length) {
			return false
		}
		return below.every((child, at) => {
			const twin = beside[at]
			return (
				twin !== undefined &&
				matched(child, twin, path === "" ? child.id : `${path}${DRAWN_APART}${child.id}`, into)
			)
		})
	}
	const first = held[0]
	if (first === undefined) {
		return []
	}
	const pairs = frames.slice(1).map((id) => {
		const other = canvas.layers.get(id)
		const into: Array<readonly [string, Layer, Layer]> = []
		return other !== undefined && matched(first, other, "", into) ? into : undefined
	})
	if (pairs.some((one) => one === undefined)) {
		return []
	}
	const choiceId = `choice-${stem}`
	const options = frames.map((id, at) => {
		const name = canvas.layers.get(id)?.name || `Variant ${at + 1}`
		const parts: Record<string, PartJson> = {}
		for (const [path, base, other] of at === 0 ? [] : (pairs[at - 1] ?? [])) {
			const change = differing(base, other, path === "")
			if (change !== undefined) {
				parts[path] = change
			}
		}
		return { id: `${stem}opt${at}`, name, parts }
	})
	const ops: Array<Change> = [
		{
			_tag: "SetLayer",
			id: `${stem}comp`,
			layer: frames[0] ?? "",
			slot: "component",
			value: "1",
		},
		{
			_tag: "SetLayer",
			id: `${stem}props`,
			layer: frames[0] ?? "",
			slot: "props",
			value: JSON.stringify([
				{ _tag: "Choice", id: choiceId, name: propName, options, default: options[0]?.id ?? "" },
			]),
		},
	]
	frames.slice(1).forEach((id, at) => {
		// the frame's own children go: the instance holds the component's drawing instead
		for (const child of childrenOf(id)) {
			ops.push({
				_tag: "SetLayer",
				id: `${stem}gone:${child.id}`,
				layer: child.id,
				slot: "deleted",
				value: "1",
			})
		}
		// its own look is now the option's change, so the instance holds none of it but where it stands
		for (const prop of canvas.layers.get(id)?.styles.keys() ?? []) {
			if (PLACEMENT.has(prop)) {
				continue
			}
			ops.push({
				_tag: "SetStyle",
				id: `${stem}off:${id}:${prop}`,
				layer: id,
				prop,
				value: null,
			})
		}
		ops.push(
			{
				_tag: "SetLayer",
				id: `${stem}master:${id}`,
				layer: id,
				slot: "master",
				value: frames[0] ?? "",
			},
			{
				_tag: "SetGiven",
				id: `${stem}given:${id}`,
				layer: id,
				part: "",
				prop: choiceId,
				value: options[at + 1]?.id ?? "",
			},
		)
	})
	return ops
}

/** One edit of a layer of a component, made while a choice's option is being edited. */
export type VariantEdit =
	| { readonly _tag: "Style"; readonly prop: string; readonly value: string | null }
	| { readonly _tag: "Content"; readonly content: string }
	| { readonly _tag: "Hidden"; readonly hidden: boolean }

/**
 * The props of a component with the edits put into one option of one choice, each at the path
 * of its layer inside the component. Every other option, prop and part is left as it was; none
 * when the choice or its option is not there.
 */
export const variantEdited = (
	props: ReadonlyArray<PropDef>,
	choice: string,
	option: string,
	edits: ReadonlyArray<{ readonly at: string; readonly edit: VariantEdit }>,
): ReadonlyArray<PropDef> | undefined => {
	const found = props.find((each) => each._tag === "Choice" && each.id === choice)
	if (found?._tag !== "Choice" || !found.options.some((each) => each.id === option)) {
		return undefined
	}
	return props.map((prop) =>
		prop !== found
			? prop
			: {
					...found,
					options: found.options.map((each) => {
						if (each.id !== option) {
							return each
						}
						const parts = { ...each.parts }
						for (const { at, edit } of edits) {
							const was = parts[at] ?? {}
							switch (edit._tag) {
								case "Style": {
									const { [edit.prop]: _taken, ...rest } = was.styles ?? {}
									parts[at] = {
										...was,
										styles: edit.value === null ? rest : { ...rest, [edit.prop]: edit.value },
									}
									break
								}
								case "Content":
									parts[at] = { ...was, content: edit.content }
									break
								case "Hidden":
									parts[at] = { ...was, hidden: edit.hidden }
									break
							}
						}
						return { ...each, parts }
					}),
				},
	)
}
