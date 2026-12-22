import { Option, Schema } from "effect"
import { childrenIndex, DRAWN_APART, swappedIn, TAKEN } from "./Canvas.ts"
import type { Canvas, Layer, PartOverride, Writable } from "./Canvas.ts"
import type { Run } from "./Runs.ts"

// How an instance is drawn: as its component's layers, copied into it.
//
// An instance keeps no layers of its own. It is drawn with the component's styles under its
// own, so it follows the component until it sets a property itself, and with the component's
// layers copied in, each under an id made of the instance's and its own (`frame~label`). What
// the instance changes of a layer its component draws (a `PartOverride`, held by path) is drawn
// over the layer's own, and what its component's instances draw is drawn the same way, as deep
// as INSTANCE_DEPTH; the engine refuses one that would draw itself.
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
	readonly hidden: boolean
	readonly component: boolean
	readonly opening?: boolean | undefined
	readonly master: string | null
	readonly parts?: Parts | undefined
	readonly given?: Given | undefined
	readonly props?: ReadonlyArray<PropDefLike> | undefined
	readonly styles: Styles
}

/** How deep instances inside components are drawn. */
const INSTANCE_DEPTH = 8

/** The most layers one draw makes of a canvas: past it, the drawing would never end. */
export const DRAWN_MOST = 20_000

/** The id a component's layer is drawn under inside an instance. */
export const drawnId = (instance: string, layer: string): string =>
	`${instance}${DRAWN_APART}${layer}`

/** The layer kept on the canvas that a drawn id stands for: the outermost instance it is drawn in. */
export const ownerOf = (id: string): string => id.split(DRAWN_APART)[0] ?? id

/** The path of a component's layer inside an instance: the drawn id without the instance. */
export const pathOf = (id: string, instance: string): string =>
	id.startsWith(`${instance}${DRAWN_APART}`) ? id.slice(instance.length + DRAWN_APART.length) : id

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
 * What an instance's changes are held as: the board keeps maps, the wire says records, and a
 * drawing reads both. One change's own styles and values are held the same two ways.
 */
export type Parts = ReadonlyMap<string, PartOverride> | Readonly<Record<string, PartOverrideLike>>
export type Given = ReadonlyMap<string, string> | Readonly<Record<string, string>>
type PropDefLike = {
	readonly _tag?: "Text" | "Toggle" | "Choice" | "Swap" | "Picture" | undefined
	readonly id: string
	readonly name: string
	readonly layer?: string | undefined
	readonly layers?: ReadonlyArray<string> | undefined
	readonly shown?: boolean | undefined
	readonly options?:
		| ReadonlyArray<{
				readonly id: string
				readonly name: string
				readonly parts: Readonly<Record<string, PartOverrideLike>>
		  }>
		| undefined
	readonly default?: string | undefined
	readonly among?: ReadonlyArray<string> | undefined
}

type PartOverrideLike = {
	styles?: ReadonlyMap<string, string> | Readonly<Record<string, string>> | undefined
	content?: string | undefined
	runs?: ReadonlyArray<Run> | undefined
	hidden?: boolean | undefined
	master?: string | undefined
	given?: ReadonlyMap<string, string> | Readonly<Record<string, string>> | undefined
}

/** The change an instance holds at a path, by the path, from a map or a record. */
const changeAt = (parts: Parts | undefined, path: string): PartOverrideLike | undefined => {
	if (parts === undefined) {
		return undefined
	}
	if (Symbol.iterator in parts) {
		return parts.get(path)
	}
	return parts[path]
}

/** A change's own styles as entries, from a map or a record. */
const stylesOf = (change: PartOverrideLike | undefined): ReadonlyArray<readonly [string, string]> =>
	change?.styles === undefined
		? []
		: Symbol.iterator in change.styles
			? [...change.styles]
			: Object.entries(change.styles)

/** A change's own values as entries, from a map or a record. */
const givenOf = (change: PartOverrideLike | undefined): ReadonlyArray<readonly [string, string]> =>
	change?.given === undefined
		? []
		: Symbol.iterator in change.given
			? [...change.given]
			: Object.entries(change.given)

/** Whose changes are in scope while a drawing walks down through instances: theirs, under what. */
interface Scope {
	/** the drawn id of the instance the changes belong to, with the apart mark */
	readonly from: string
	readonly parts: Parts
}

/**
 * Every change in scope for a layer at a path: the instance in it first, the instances around
 * it over them, so what the outer one says of the same property is what is drawn.
 */
const mergedPart = (scopes: ReadonlyArray<Scope>, path: string): PartOverride | undefined => {
	let styles: Record<string, string> | undefined
	let content: string | undefined
	let runs: ReadonlyArray<Run> | undefined
	let hidden: boolean | undefined
	let master: string | undefined
	let given: ReadonlyMap<string, string> | undefined
	for (const { from, parts } of scopes) {
		const one = path.startsWith(from) ? changeAt(parts, path.slice(from.length)) : undefined
		if (one === undefined) {
			continue
		}
		styles =
			one.styles === undefined && styles === undefined
				? undefined
				: { ...(styles ?? {}), ...Object.fromEntries(stylesOf(one)) }
		if (one.content !== undefined) {
			content = one.content
		}
		if (one.runs !== undefined) {
			runs = one.runs
		}
		if (one.hidden !== undefined) {
			hidden = one.hidden
		}
		if (one.master !== undefined) {
			master = one.master
		}
		if (one.given !== undefined) {
			given = new Map([...(given ?? []), ...givenOf(one)])
		}
	}
	if (
		styles === undefined &&
		content === undefined &&
		runs === undefined &&
		hidden === undefined &&
		master === undefined &&
		given === undefined
	) {
		return undefined
	}
	const made: Writable<PartOverride> = {}
	if (styles !== undefined) {
		made.styles = new Map(Object.entries(styles))
	}
	if (content !== undefined) {
		made.content = content
	}
	if (runs !== undefined) {
		made.runs = runs
	}
	if (hidden !== undefined) {
		made.hidden = hidden
	}
	if (master !== undefined) {
		made.master = master
	}
	if (given !== undefined) {
		made.given = given
	}
	return made
}

/** The component a layer at a path is drawn as, once every instance's swap in scope is over it. */
const drawnMaster = (
	scopes: ReadonlyArray<Scope>,
	path: string,
	base: string | null,
): string | null => {
	let master = base
	for (const { from, parts } of scopes) {
		const swap = path.startsWith(from)
			? changeAt(parts, path.slice(from.length))?.master
			: undefined
		if (swap !== undefined) {
			master = swap
		}
	}
	return master
}

/**
 * The layers as they are drawn: each instance with its component's styles under its own, and
 * the component's layers copied into it, each under the changes its instance holds for its
 * path. `over` lays a layer's own styles over what it is drawn as; `withPart` lays one part's
 * changes over the layer's own, a `TAKEN` value taking what was there away.
 */
export const drawnLayers = <S, L extends Drawable<S>>(
	layers: ReadonlyArray<L>,
	over: (under: S, over: S) => S,
	withPart: (under: S, change: Readonly<Record<string, string>> | undefined) => S,
	// the most layers one draw makes: past it the draw lays nothing more down, and the canvas
	// is refused as it is edited (Canvas.ts), so no read sees a drawing that does not end
	most = DRAWN_MOST,
): ReadonlyArray<L> => {
	const byId = new Map(layers.map((layer) => [layer.id, layer]))
	const inside = childrenIndex(layers)
	const live = (id: string | null) => {
		const layer = id === null ? undefined : byId.get(id)
		// a component taken off is no master: what drew as it draws plain (Canvas.ts refuses a
		// new instance of one), so its instances are drawn as empty frames
		return layer === undefined || layer.deleted || !layer.component ? undefined : layer
	}
	const drawn: Array<L> = []
	// past the most, the walk goes on and lays nothing more down
	const put = (layer: L): void => {
		if (drawn.length < most) {
			drawn.push(layer)
		}
	}
	/** The instance's prop values as a scope: between the component's own and its changes. */
	const optionScope = (component: L, instance: L) => {
		const root: Record<string, string> = {}
		const parts = new Map<string, Writable<PartOverride>>()
		const at = (path: string): Writable<PartOverride> => {
			const held = parts.get(path) ?? {}
			parts.set(path, held)
			return held
		}
		const value = (id: string): string | undefined => {
			const given = instance.given
			if (given === undefined) {
				return undefined
			}
			return Symbol.iterator in given ? given.get(id) : given[id]
		}
		for (const prop of component.props ?? []) {
			const said = value(prop.id)
			switch (prop._tag) {
				case "Choice": {
					const options = prop.options ?? []
					const chosen =
						options.find((option) => option.id === said) ??
						options.find((option) => option.id === prop.default)
					if (chosen === undefined) {
						break
					}
					for (const [path, change] of Object.entries(chosen.parts)) {
						if (path === "") {
							for (const [p, one] of stylesOf(change)) {
								root[p] = one
							}
						}
						const held = at(path)
						const ones = stylesOf(change)
						if (ones.length > 0) {
							held.styles = new Map([...(held.styles ?? []), ...ones])
						}
						if (change.content !== undefined) {
							held.content = change.content
						}
						if (change.runs !== undefined) {
							held.runs = change.runs
						}
						if (change.hidden !== undefined) {
							held.hidden = change.hidden
						}
						if (change.master !== undefined) {
							held.master = change.master
						}
						if (change.given !== undefined) {
							held.given = new Map([...(held.given ?? []), ...givenOf(change)])
						}
					}
					break
				}
				case "Toggle": {
					const shown = said === "1" ? true : said === "" ? false : (prop.shown ?? true)
					for (const layer of prop.layers ?? []) {
						at(layer).hidden = !shown
					}
					break
				}
				case "Text":
				case "Picture": {
					if (said !== undefined && said !== "" && prop.layer !== undefined) {
						at(prop.layer).content = said
					}
					break
				}
				case "Swap": {
					if (said !== undefined && said !== "" && prop.layer !== undefined) {
						at(prop.layer).master = said
					}
					break
				}
				default:
					break
			}
		}
		return {
			scope: {
				from: `${instance.id}${DRAWN_APART}`,
				parts: new Map([...parts].map(([path, change]) => [path, change as PartOverride])),
			},
			root,
		}
	}
	// the component's layers go into the instance, named after it, each under its changes
	const walk = (
		instance: L,
		frame: L,
		under: string,
		scopes: ReadonlyArray<Scope>,
		depth: number,
		through: ReadonlySet<string>,
	): void => {
		const words = wordsOf(instance.content)
		for (const layer of inside.get(frame.id) ?? []) {
			const here = `${under}${DRAWN_APART}${layer.id}`
			const part = mergedPart(scopes, here)
			const own = words.get(layer.id)
			const master = live(drawnMaster(scopes, here, layer.master))
			// an opening holds the instance's own layers when there are any, and its own
			// otherwise; the drawn frame says it is a slot either way
			if (layer.opening === true) {
				const slotted = (inside.get(here) ?? []).filter((child) => !child.deleted)
				const drawnOpen: L = {
					...layer,
					id: here,
					parent: under,
					page: null,
					component: false,
					opening: true,
					hidden: part?.hidden ?? layer.hidden,
					styles: withPart(layer.styles, Object.fromEntries(stylesOf(part))),
				}
				put(drawnOpen)
				if (slotted.length > 0) {
					// the instance's own layers, kept as they are: they may hold instances of
					// their own, drawn the same way under them
					for (const child of slotted) {
						const heldMaster = child.master === null ? undefined : live(child.master)
						if (heldMaster !== undefined && depth < INSTANCE_DEPTH && !through.has(heldMaster.id)) {
							// an instance in a slot draws as an instance on a page does: its component
							// under it, and the values its instance holds
							const chosen = optionScope(heldMaster, child)
							const held: L = {
								...child,
								parent: here,
								page: null,
								styles: over(
									over(heldMaster.styles, withPart(heldMaster.styles, chosen.root)),
									child.styles,
								),
							}
							put(held)
							walk(
								held,
								heldMaster,
								child.id,
								[
									chosen.scope,
									{ from: `${child.id}${DRAWN_APART}`, parts: child.parts ?? new Map() },
									...scopes,
								],
								depth + 1,
								new Set(through).add(heldMaster.id),
							)
							continue
						}
						const held: L = {
							...child,
							parent: here,
							page: null,
						}
						put(held)
						if (heldMaster === undefined) {
							walk(instance, child, child.id, scopes, depth, through)
						}
					}
				} else {
					walk(instance, layer, here, scopes, depth, through)
				}
				continue
			}
			// an instance in the component: its values are its own and its outer instance's for it,
			// and they choose how it draws, as an instance on a page is
			const heldGiven = new Map([
				...(layer.given === undefined
					? []
					: Symbol.iterator in layer.given
						? layer.given
						: Object.entries(layer.given)),
				...givenOf(part),
			])
			const chosen =
				master === undefined
					? undefined
					: optionScope(master, { ...layer, id: here, given: heldGiven })
			const each: L = {
				...layer,
				id: here,
				parent: under,
				page: null,
				component: false,
				hidden: part?.hidden ?? layer.hidden,
				...(part?.content !== undefined
					? {
							content: part.content,
							...(part.runs !== undefined ? { runs: part.runs } : { runs: undefined }),
						}
					: own !== undefined
						? { content: own, runs: undefined }
						: {}),
				styles: withPart(
					master === undefined
						? layer.styles
						: over(over(master.styles, withPart(master.styles, chosen?.root ?? {})), layer.styles),
					Object.fromEntries(stylesOf(part)),
				),
				...(master !== undefined ? { given: heldGiven } : {}),
			}
			put(each)
			if (master === undefined) {
				walk(instance, layer, here, scopes, depth, through)
			} else if (depth < INSTANCE_DEPTH && !through.has(master.id)) {
				// an instance in the component is drawn the same way, its master's layers into it
				walk(
					each,
					master,
					here,
					[
						...(chosen === undefined ? [] : [chosen.scope]),
						{ from: `${here}${DRAWN_APART}`, parts: layer.parts ?? new Map() },
						...scopes,
					],
					depth + 1,
					new Set(through).add(master.id),
				)
			}
		}
	}
	const fill = (instance: L, depth: number, through: ReadonlySet<string>): void => {
		const component = live(instance.master)
		if (component === undefined || depth > INSTANCE_DEPTH || through.has(component.id)) {
			return
		}
		walk(
			instance,
			component,
			instance.id,
			[
				optionScope(component, instance).scope,
				{ from: `${instance.id}${DRAWN_APART}`, parts: instance.parts ?? new Map() },
			],
			depth,
			new Set(through).add(component.id),
		)
	}
	// slot content of an instance, and what is in it, is drawn where its opening is drawn (in
	// `walk`): left out here, so no layer of a slot is drawn twice, at any depth
	const seenInSlot = new Set<string>()
	const inSlot = (layer: L): boolean => {
		if (seenInSlot.has(layer.id)) {
			return true
		}
		for (let at = layer.parent; at !== null; at = byId.get(at)?.parent ?? null) {
			if (at.includes(DRAWN_APART)) {
				seenInSlot.add(layer.id)
				return true
			}
		}
		return false
	}
	for (const layer of layers) {
		if (inSlot(layer)) {
			continue
		}
		const component = layer.deleted ? undefined : live(layer.master)
		if (component === undefined) {
			put(layer)
			continue
		}
		const chosen = optionScope(component, layer)
		const instance: L = {
			...layer,
			styles: over(
				withPart(component.styles, { ...chosen.root, "color-scheme": TAKEN }),
				layer.styles,
			),
		}
		put(instance)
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
			(under, change) => {
				const drawn =
					change === undefined ? new Map(under) : new Map([...under, ...Object.entries(change)])
				for (const [prop, value] of drawn) {
					if (value === TAKEN) {
						drawn.delete(prop)
					}
				}
				return drawn
			},
		).map((layer) => [layer.id, layer]),
	),
})
/** How a canvas draws, as `drawnCanvas` draws it: one function, so a count is the same draw. */
const asDrawn = (layers: ReadonlyArray<Layer>, most?: number): ReadonlyArray<Layer> =>
	drawnLayers<ReadonlyMap<string, string>, Layer>(
		layers,
		(component, own) => new Map([...component, ...own]),
		(under, change) => {
			const drawn =
				change === undefined ? new Map(under) : new Map([...under, ...Object.entries(change)])
			for (const [prop, value] of drawn) {
				if (value === TAKEN) {
					drawn.delete(prop)
				}
			}
			return drawn
		},
		most,
	)

/** How many layers drawing this canvas makes, counted no further than the most a draw makes. */
export const drawnCount = (canvas: Canvas): number =>
	asDrawn([...canvas.layers.values()], DRAWN_MOST).length

/**
 * The canvas as it is drawn, around one layer or a few: each with what is in it, every instance
 * as its component draws it, and nothing else. A read of one layer draws that subtree, never the
 * whole canvas. An id may be a drawn one (`use~label`): what stands under it is drawn.
 */
export const drawnOf = (canvas: Canvas, ids: string | ReadonlyArray<string>): Canvas => {
	const asked = typeof ids === "string" ? [ids] : ids
	const roots = asked.map((id) => ownerOf(id))
	const inside = childrenIndex(canvas.layers.values())
	const needed = new Map<string, Layer>()
	const above = new Set<string>()
	const take = (at: string): void => {
		if (needed.has(at)) {
			return
		}
		const layer = canvas.layers.get(at)
		if (layer === undefined) {
			return
		}
		needed.set(at, layer)
		for (const child of inside.get(at) ?? []) {
			take(child.id)
		}
		// what the layer may draw as: its component, and every swap its parts and props hold
		for (const drawn of swappedIn(canvas, layer)) {
			take(drawn)
		}
		// where a click on it goes: the target is read with it, so the link is written again
		if (layer.link !== null) {
			above.add(layer.link)
			take(layer.link)
			holds(layer.link)
		}
	}
	// what holds what was asked: a read says where a layer stands, so its frames are drawn with
	// it; over a drawn id, what the instance draws there comes with the instance
	const holds = (id: string): void => {
		for (let up = canvas.layers.get(id)?.parent ?? null; up !== null;) {
			const held = canvas.layers.get(up)
			if (held === undefined) {
				if (up.includes(DRAWN_APART)) {
					above.add(up)
					up = up.slice(0, up.lastIndexOf(DRAWN_APART))
					continue
				}
				break
			}
			above.add(up)
			take(up)
			up = held.parent
		}
	}
	for (const root of roots) {
		take(root)
		holds(root)
	}
	// the layers instances hold in their slots: kept under drawn ids, drawn with the instance
	for (const layer of canvas.layers.values()) {
		const up = layer.parent
		if (
			up !== null &&
			up.includes(DRAWN_APART) &&
			roots.some((root) => up === root || up.startsWith(`${root}${DRAWN_APART}`))
		) {
			take(layer.id)
			holds(layer.id)
		}
	}
	const drawn = new Map(
		asDrawn([...needed.values()])
			.filter((layer) => under(canvas, asked, above, layer))
			.map((layer) => [layer.id, layer]),
	)
	return { ...canvas, layers: drawn }
}

/** Whether a drawn layer stands under one of the ids asked of a draw, or holds one of them. */
const under = (
	canvas: Canvas,
	asked: ReadonlyArray<string>,
	above: ReadonlySet<string>,
	layer: Layer,
): boolean => {
	let at: string | null = layer.id
	while (at !== null) {
		const now = at
		if (above.has(now) || asked.some((id) => now === id || now.startsWith(`${id}${DRAWN_APART}`))) {
			return true
		}
		const kept = canvas.layers.get(now)
		if (kept !== undefined) {
			at = kept.parent
			continue
		}
		at = now.includes(DRAWN_APART) ? now.slice(0, now.lastIndexOf(DRAWN_APART)) : null
	}
	return false
}
