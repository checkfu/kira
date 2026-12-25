import { placesBetween } from "./Body.ts"
import {
	apply,
	DRAWN_APART,
	layersIn,
	motionsOf as motionsInCanvas,
	TEXT_STYLE_PARTS,
	TEXT_STYLE_PROPS,
	tokensOf as tokensInCanvas,
} from "./Canvas.ts"
import type { Canvas, Home, Op, PropDef } from "./Canvas.ts"
import type { Drawn } from "./CanvasHtml.ts"
import { flagged, partOps, stepsTo } from "./DrawnInstances.ts"
import { drawnMoving, motionsBrought } from "./DrawnMotions.ts"
import type { Moved } from "./DrawnMotions.ts"
import { drawnWith, renamer, tokensBrought } from "./DrawnTokens.ts"
import { withWords } from "./Instances.ts"
import { refusal } from "./Refused.ts"
import type { Themed } from "./ThemeCss.ts"

interface DrawnOps {
	readonly ops: ReadonlyArray<Op>
	/** the layers added straight in a home */
	readonly tops: ReadonlyArray<string>
}

/** What an instance is given for its component's props, each said by its id or its name. */
const givenOps = (
	layer: string,
	defs: ReadonlyArray<PropDef>,
	given: Readonly<Record<string, string>> = {},
): ReadonlyArray<Op> =>
	Object.entries(given).flatMap(([named, value]): ReadonlyArray<Op> => {
		const prop = defs.find((each) => each.id === named || each.name === named)
		return prop === undefined
			? []
			: [
					{
						_tag: "SetGiven",
						id: `given:${layer}:${prop.id}`,
						layer,
						part: "",
						prop: prop.id,
						value,
					},
				]
	})

const nameOf = (home: Home) => ("page" in home ? `page ${home.page}` : `in ${home.parent}`)

/** Layers in one frame with nothing else in it, each with its place there. */
const placed = (inside: ReadonlyArray<Drawn>): ReadonlyArray<readonly [Drawn, string]> => {
	const places = placesBetween("", null, inside.length)
	return inside.map((each, at) => [each, places[at] ?? ""])
}

/**
 * Drawn layers (CanvasHtml) as the ops that add them, each at the end of its home. Pure: the board
 * runs them as one edit, and a file opened from another app sends them a part at a time. Every op
 * and layer is named from `stem`, so the same drawing sent again adds nothing. Layers come first,
 * then what is a component, then what is an instance of one, so any first part of them is a canvas.
 */
export const drawnOps = (
	held: Canvas,
	drawn: ReadonlyArray<Drawn>,
	/** where the one at that place among them goes */
	homeAt: (at: number) => Home,
	stem: string,
	{
		replacing,
		theme = [],
		moved = [],
	}: {
		/** what this home holds is taken off first */
		readonly replacing?: Home | undefined
		/** the tokens it is drawn with, made where the canvas has none such */
		readonly theme?: ReadonlyArray<Themed>
		/** and the motions it plays, the same way */
		readonly moved?: ReadonlyArray<Moved>
	} = {},
): DrawnOps => {
	let made = 0
	const ops: Array<Op> =
		replacing !== undefined
			? layersIn(held, replacing)
					// what this same call drew before is not what it replaces
					.filter((layer) => !layer.id.startsWith(stem))
					.map((layer): Op => ({
						_tag: "SetLayer",
						id: `${stem}off:${layer.id}`,
						layer: layer.id,
						slot: "deleted",
						value: "1",
					}))
			: []
	// drawn on what is left: a component taken off has no new instances
	const canvas = ops.reduce((before, op) => apply(before, op).canvas, held)
	const { made: tokens, named } = tokensBrought(tokensInCanvas(canvas), theme)
	ops.push(
		...tokens.map(({ name, value, dark, modes, description }): Op => ({
			_tag: "SetToken",
			id: `${stem}token:${name}`,
			token: name,
			value,
			...(dark !== undefined && { dark }),
			...(modes !== undefined && { modes }),
			...(description !== undefined && { description }),
		})),
	)
	const css = renamer(named)
	const motions = motionsBrought(
		motionsInCanvas(canvas),
		moved.map(({ name, steps }) => ({
			name,
			steps: steps.map(({ at, styles }) => ({
				at,
				styles: Object.fromEntries(
					Object.entries(styles).map(([prop, value]) => [prop, css(value)]),
				),
			})),
		})),
	)
	ops.push(
		...motions.made.map(({ name, steps }): Op => ({
			_tag: "SetMotion",
			id: `${stem}motion:${name}`,
			motion: name,
			steps,
		})),
	)
	// a component of this drawing is made whole before what is an instance of it says so
	const own = new Map<string, Drawn>()
	const finding = (layer: Drawn): void => {
		if (layer.component !== undefined && !own.has(layer.component)) {
			own.set(layer.component, layer)
		}
		layer.inside.forEach(finding)
	}
	const layers = drawnMoving(drawnWith(drawn, named), motions.named)
	layers.forEach(finding)
	/** the ids the layers of this drawing are given, by the layer */
	const ids = new Map<Drawn, string>()
	/** what is a component */
	const flags: Array<() => void> = []
	/** what each component takes, and where its instances hold layers, once it is one */
	const setups: Array<() => void> = []
	const later: Array<() => void> = []
	/** what instances change, once every instance there is one */
	const changes: Array<() => void> = []
	/** what instances hold, once every instance says what it draws */
	const holding: Array<() => void> = []
	const masterNamed = (of: string): string => {
		const drawnHere = own.get(of)
		return (drawnHere === undefined ? undefined : ids.get(drawnHere)) ?? of
	}
	/**
	 * Where a part is, by the ids the drawing wrote or the layers' names, as the ids they are given.
	 * What is under an instance made one of another component is a part of that one.
	 */
	const partIn = (
		component: Drawn,
		path: string,
		overrides: Readonly<Record<string, { readonly master?: string | undefined }>>,
	): string => {
		let from: Drawn | undefined = component
		let written = ""
		return path
			.split(DRAWN_APART)
			.flatMap((step) => {
				written = written === "" ? step : `${written}${DRAWN_APART}${step}`
				const way: ReadonlyArray<Drawn> | undefined =
					from === undefined ? undefined : stepsTo(from, step)
				const found = way?.at(-1)
				from =
					found?.instance === undefined
						? found
						: own.get(overrides[written]?.master ?? found.instance.of)
				return way === undefined ? [step] : way.map((each) => ids.get(each) ?? step)
			})
			.join(DRAWN_APART)
	}
	/** What a component takes, its layers by the ids they are given. */
	const propsIn = (component: Drawn): ReadonlyArray<PropDef> =>
		(component.defs ?? []).map((def) => {
			switch (def._tag) {
				case "Toggle":
					return { ...def, layers: def.layers.map((path) => partIn(component, path, {})) }
				case "Choice":
					return {
						...def,
						options: def.options.map((option) => ({
							...option,
							parts: Object.fromEntries(
								Object.entries(option.parts).map(([path, change]) => [
									path === "" ? "" : partIn(component, path, {}),
									change,
								]),
							),
						})),
					}
				default:
					return { ...def, layer: partIn(component, def.layer, {}) }
			}
		})
	const add = (layer: Drawn, into: Home, place: string, component?: Drawn): string => {
		made += 1
		const name = `${stem}${made}`
		ids.set(layer, name)
		if (layer.hidden === true) {
			later.push(() => ops.push(flagged(name, "hidden")))
		}
		const drawnAs = layer.instance === undefined ? undefined : own.get(layer.instance.of)
		if (layer.instance !== undefined && drawnAs !== undefined) {
			const { overrides, given, slots } = layer.instance
			ops.push({
				_tag: "AddLayer",
				id: `add:${name}`,
				layer: name,
				kind: "frame",
				home: into,
				place,
				name: layer.name,
				content: "",
				styles: Object.fromEntries([
					// where the component stands on its page is not where this does
					...["left", "top", "right", "bottom"].flatMap((side) =>
						drawnAs.styles.has(side) ? [[side, "auto"] as const] : [],
					),
					...[...layer.styles].filter(([prop, value]) => drawnAs.styles.get(prop) !== value),
				]),
			})
			later.push(() => {
				const master = ids.get(drawnAs)
				if (master === undefined) {
					return
				}
				ops.push({
					_tag: "SetLayer",
					id: `master:${name}`,
					layer: name,
					slot: "master",
					value: master,
				})
				changes.push(() =>
					ops.push(
						...partOps(
							name,
							Object.entries(overrides ?? {}).map(([path, change]) => [
								partIn(drawnAs, path, overrides ?? {}),
								{
									...change,
									...(change.master !== undefined && {
										master: masterNamed(change.master),
									}),
								},
							]),
						),
					),
				)
				const defs = drawnAs.defs ?? []
				if (defs.length === 0 && given !== undefined && Object.keys(given).length > 0) {
					throw refusal(
						"BadInput",
						`${layer.instance?.of ?? ""} is made in this drawing and has no props yet: say what an instance changes with data-overrides, by the layer's name.`,
					)
				}
				ops.push(...givenOps(name, defs, given))
				for (const { slot, inside } of slots ?? []) {
					holding.push(() => {
						const frame = `${name}${DRAWN_APART}${partIn(drawnAs, slot, {})}`
						for (const [kid, place] of placed(inside)) {
							add(kid, { parent: frame }, place)
						}
					})
				}
			})
			return name
		}
		const master = layer.instance === undefined ? undefined : canvas.layers.get(layer.instance.of)
		if (layer.instance !== undefined && master?.component === true && !master.deleted) {
			const instance = layer.instance
			const overrides = instance.overrides ?? {}
			// an instance of a component this design has is one again: its own styles are those
			// it was drawn with that the component's differ from. Its words are the changes
			// the HTML carries for its texts; those it carries the old way (drawn inside it,
			// said by no change) go where they were read from
			ops.push(
				{
					_tag: "AddLayer",
					id: `add:${name}`,
					layer: name,
					kind: "frame",
					home: into,
					place,
					name: layer.name,
					content: [...instance.words].reduce(
						(content, [text, words]) =>
							overrides[text]?.content !== undefined || canvas.layers.get(text)?.content === words
								? content
								: withWords(content, text, words),
						"",
					),
					styles: Object.fromEntries(
						[...layer.styles].filter(([prop, value]) => master.styles.get(prop) !== value),
					),
				},
				{
					_tag: "SetLayer",
					id: `master:${name}`,
					layer: name,
					slot: "master",
					value: master.id,
				},
				// what the HTML says it changed of what its component draws, each its own op
				...partOps(name, Object.entries(overrides)),
				// what the HTML gave the component's props, by the prop's id or its name
				...givenOps(name, master.props ?? [], instance.given),
			)
			// what it drew into the component's slots goes at the drawn paths those frames have
			const openings = layersIn(canvas, { parent: master.id }).filter(
				(each) => each.opening && !each.deleted,
			)
			const addSlot = (kid: Drawn, drawnParent: string, place: string): void => {
				made += 1
				const kidName = `${stem}${made}`
				ops.push({
					_tag: "AddLayer",
					id: `slot:${kidName}`,
					layer: kidName,
					kind: kid.kind,
					home: { parent: drawnParent },
					place,
					name: kid.name,
					content: kid.content,
					...(kid.runs !== undefined && { runs: kid.runs }),
					styles: Object.fromEntries(kid.styles),
				})
				for (const [each, at] of placed(kid.inside)) {
					addSlot(each, `${drawnParent}${DRAWN_APART}${kidName}`, at)
				}
			}
			for (const group of layer.instance.slots ?? []) {
				const frame = openings.find((each) => each.name === group.slot) ?? openings[0]
				if (frame === undefined) {
					continue
				}
				for (const [kid, at] of placed(group.inside)) {
					addSlot(kid, `${name}~${frame.id}`, at)
				}
			}
			return name
		}
		ops.push({
			_tag: "AddLayer",
			id: `add:${name}`,
			layer: name,
			kind: layer.kind,
			home: into,
			place,
			name: layer.name,
			content: layer.content,
			...(layer.runs !== undefined && { runs: layer.runs }),
			...(layer.around === true && { around: true }),
			styles: Object.fromEntries(layer.styles),
		})
		if (layer.component !== undefined && own.get(layer.component) === layer) {
			flags.unshift(() => ops.push(flagged(name, "component")))
			if (layer.defs !== undefined) {
				setups.push(() =>
					ops.push({
						_tag: "SetLayer",
						id: `props:${name}`,
						layer: name,
						slot: "props",
						value: JSON.stringify(propsIn(layer)),
					}),
				)
			}
		} else if (layer.opening === true && component !== undefined) {
			setups.push(() => ops.push(flagged(name, "opening")))
		}
		// a text drawn with a style this design has uses it again, while its type is that style's
		const style = layer.textStyle === undefined ? undefined : canvas.textStyles.get(layer.textStyle)
		if (
			style !== undefined &&
			!style.deleted &&
			TEXT_STYLE_PARTS.every((part) => layer.styles.get(TEXT_STYLE_PROPS[part]) === style[part])
		) {
			ops.push({
				_tag: "SetLayer",
				id: `text-style:${name}`,
				layer: name,
				slot: "textStyle",
				value: style.name,
			})
		}
		// a layer drawn with a link to a frame this design has on a page links there again
		const target = layer.link === undefined ? undefined : canvas.layers.get(layer.link)
		if (
			target !== undefined &&
			!target.deleted &&
			target.kind === "frame" &&
			target.parent === null
		) {
			ops.push({
				_tag: "SetLayer",
				id: `link:${name}`,
				layer: name,
				slot: "link",
				value: target.id,
			})
		}
		for (const [each, at] of placed(layer.inside)) {
			add(each, { parent: name }, at, own.get(layer.component ?? "") ?? component)
		}
		return name
	}
	const going = layers.map((layer, at) => ({ layer, home: homeAt(at) }))
	/** the places for what is drawn in each home, after what it holds */
	const free = new Map(
		[...new Map(going.map(({ home }) => [nameOf(home), home]))].map(([name, home]) => [
			name,
			placesBetween(
				layersIn(canvas, home).at(-1)?.place ?? "",
				null,
				going.filter((each) => nameOf(each.home) === name).length,
			).values(),
		]),
	)
	const tops = going.map(({ layer, home }) =>
		add(layer, home, free.get(nameOf(home))?.next().value ?? ""),
	)
	// what an instance holds may be instances itself, that hold more
	for (;;) {
		const now = [flags, setups, later, changes].flatMap((each) => each.splice(0))
		if (now.length === 0 && holding.length === 0) {
			break
		}
		now.forEach((each) => each())
		holding.splice(0, changes.length > 0 ? 0 : holding.length).forEach((each) => each())
	}
	return { ops, tops }
}
