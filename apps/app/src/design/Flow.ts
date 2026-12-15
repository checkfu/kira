import { placeBetween } from "@kira/board/Body"
import type { CanvasChange } from "@kira/board/Designs"
import { ownerOf } from "@kira/board/Instances"
import { Schema } from "effect"
import { loosened } from "./Constraints.ts"
import type { Layer } from "./Stage.ts"

// A frame that lays its layers out holds each in one of two ways: in the flow, where its order says
// where it is, or at an absolute position, where its left and top do. Layers join the flow at the
// place nearest to where they are put, and go in and out of it without moving on the screen.

type Change = typeof CanvasChange.Type
type Styles = Readonly<Record<string, string>>

const LAID_OUT = new Set(["flex", "inline-flex", "grid", "inline-grid"])

/** Whether a frame lays its layers out, rather than leaving each where it was put. */
export const laysOut = (styles: Styles): boolean => LAID_OUT.has(styles["display"] ?? "")

/** Whether a layer is out of its frame's flow, placed by its left and top. */
export const isAbsolute = (styles: Styles): boolean =>
	styles["position"] === "absolute" || styles["position"] === "fixed"

/** A place in a frame's flow: before or after one of its layers, or with none its first. */
export const Slot = Schema.Struct({
	beside: Schema.NullOr(Schema.String),
	where: Schema.Literals(["before", "after"]),
})
export type Slot = typeof Slot.Type

/**
 * Where a layer is in its frame, for it to leave the flow or join it: its left and top as an
 * absolute position, its size, whether the frame gives it that size, and the nearest place in the
 * flow. `slot` is null where the frame lays nothing out.
 */
export const Spot = Schema.Struct({
	layer: Schema.String,
	left: Schema.Finite,
	top: Schema.Finite,
	width: Schema.Finite,
	height: Schema.Finite,
	wide: Schema.Boolean,
	tall: Schema.Boolean,
	slot: Schema.NullOr(Slot),
	/** how large the frame is inside its border: what its layers' offsets are from */
	room: Schema.optional(Schema.Struct({ width: Schema.Finite, height: Schema.Finite })),
	/** the same within its padding: what a size in percent is a share of, for a layer in its flow */
	inner: Schema.optional(Schema.Struct({ width: Schema.Finite, height: Schema.Finite })),
})
export type Spot = typeof Spot.Type

// ---- What the stage finds --------------------------------------------------------------------

interface Boxed {
	readonly left: number
	readonly top: number
	readonly width: number
	readonly height: number
}

/** How far a point is from a box: nothing inside it. */
const away = (box: Boxed, at: { readonly x: number; readonly y: number }) =>
	Math.hypot(
		Math.max(box.left - at.x, 0, at.x - box.left - box.width),
		Math.max(box.top - at.y, 0, at.y - box.top - box.height),
	)

/**
 * The place in a flow nearest to a point: beside the nearest layer, on the side of its middle the
 * point is on. That holds for one row or column, for one that wraps and for a grid.
 */
export const slotAt = (
	flow: ReadonlyArray<{ readonly layer: string; readonly box: Boxed }>,
	at: { readonly x: number; readonly y: number },
	way: { readonly across: boolean; readonly reversed: boolean },
): Slot => {
	const [first, ...rest] = flow
	if (first === undefined) {
		return { beside: null, where: "after" }
	}
	const near = rest.reduce(
		(best, each) => (away(each.box, at) < away(best.box, at) ? each : best),
		first,
	)
	const { box } = near
	const ahead = way.across ? at.x < box.left + box.width / 2 : at.y < box.top + box.height / 2
	return { beside: near.layer, where: ahead === way.reversed ? "after" : "before" }
}

const wayOf = (style: CSSStyleDeclaration) => ({
	across: style.display.includes("grid") || style.flexDirection.startsWith("row"),
	reversed: style.display.includes("flex") && style.flexDirection.endsWith("-reverse"),
})

/** The layers a frame's flow holds, as drawn; `but` is left out, being what is put there. */
const flowOf = (frame: Element, but?: Element) =>
	[...frame.querySelectorAll("[data-kind][data-layer]")].flatMap((each) => {
		const layer = each.getAttribute("data-layer") ?? ""
		return each === but ||
			layer !== ownerOf(layer) ||
			each.parentElement?.closest("[data-layer]") !== frame ||
			isAbsolute({ position: getComputedStyle(each).position })
			? []
			: [{ layer, box: each.getBoundingClientRect() }]
	})

/** Where in a frame's flow a point of the window falls; null for a frame that lays nothing out. */
export const slotIn = (
	frame: Element,
	at: { readonly x: number; readonly y: number },
	but?: Element,
): Slot | null => {
	const style = getComputedStyle(frame)
	return laysOut({ display: style.display }) ? slotAt(flowOf(frame, but), at, wayOf(style)) : null
}

/** The line drawn where a slot is, in the stage's pixels; the whole frame when it holds nothing. */
export const slotMark = (frame: Element, slot: Slot, stage: DOMRect) => {
	const way = wayOf(getComputedStyle(frame))
	const beside = flowOf(frame).find((each) => each.layer === slot.beside)
	const box = beside?.box ?? frame.getBoundingClientRect()
	const x = Math.round(box.left - stage.left)
	const y = Math.round(box.top - stage.top)
	const width = Math.round(box.width)
	const height = Math.round(box.height)
	if (beside === undefined) {
		return { x, y, width, height }
	}
	const ahead = (slot.where === "before") !== way.reversed
	return way.across
		? { x: ahead ? x - 1 : x + width - 1, y, width: 2, height }
		: { x, y: ahead ? y - 1 : y + height - 1, width, height: 2 }
}

const stretches = (own: string, frame: string) =>
	["normal", "stretch"].includes(own === "auto" ? frame : own)

const inPixels = (said: string) => Number.parseFloat(said) || 0

/** One way of a `translate`, in pixels: a share of it is of the element's own size. */
const movedBy = (said: string, size: number) => {
	const read = Number.parseFloat(said) || 0
	return said.endsWith("%") ? (read / 100) * size : read
}

/** How far an element is moved by its own `translate`, which its offsets leave out. */
const translated = (style: CSSStyleDeclaration, width: number, height: number) => {
	const [x = "0", y = "0"] = (style.translate ?? "").split(" ")
	return { x: movedBy(x, width), y: movedBy(y, height) }
}

/** Where a layer is in the frame that holds it; null for one on the page itself. */
export const spotOf = (layer: HTMLElement, joins = true): Spot | null => {
	const frame = layer.parentElement?.closest<HTMLElement>("[data-kind][data-layer]") ?? null
	if (frame === null) {
		return null
	}
	const own = getComputedStyle(layer)
	const around = getComputedStyle(frame)
	// from inside the frame's border: its own offsets count only once it is their origin
	const within =
		layer.offsetParent === frame
			? { x: 0, y: 0 }
			: { x: frame.offsetLeft + frame.clientLeft, y: frame.offsetTop + frame.clientTop }
	const grid = around.display.includes("grid")
	const row = around.display.includes("flex") && around.flexDirection.startsWith("row")
	const column = around.display.includes("flex") && !row
	const grows = own.flexGrow !== "0"
	const across = stretches(own.justifySelf, around.justifyItems)
	const along = stretches(own.alignSelf, around.alignItems)
	const rect = layer.getBoundingClientRect()
	const by = translated(own, layer.offsetWidth, layer.offsetHeight)
	return {
		layer: layer.getAttribute("data-layer") ?? "",
		left: layer.offsetLeft + by.x - within.x - (Number.parseFloat(own.marginLeft) || 0),
		top: layer.offsetTop + by.y - within.y - (Number.parseFloat(own.marginTop) || 0),
		room: { width: frame.clientWidth, height: frame.clientHeight },
		inner: {
			width: frame.clientWidth - inPixels(around.paddingLeft) - inPixels(around.paddingRight),
			height: frame.clientHeight - inPixels(around.paddingTop) - inPixels(around.paddingBottom),
		},
		width: layer.offsetWidth,
		height: layer.offsetHeight,
		wide: grid ? across : row ? grows : column ? along : own.display !== "inline",
		tall: grid ? along : row ? along : column && grows,
		slot: joins
			? slotIn(frame, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, layer)
			: null,
	}
}

/**
 * What a picked frame holds, for it to start or stop laying its layers out: its size, with its
 * border and without, and where each layer is in it.
 */
export const Holding = Schema.Struct({
	frame: Schema.String,
	width: Schema.Finite,
	height: Schema.Finite,
	inner: Schema.Struct({ width: Schema.Finite, height: Schema.Finite }),
	spots: Schema.Array(Spot),
})
export type Holding = typeof Holding.Type

export const holdingOf = (frame: HTMLElement): Holding => ({
	frame: frame.getAttribute("data-layer") ?? "",
	width: frame.offsetWidth,
	height: frame.offsetHeight,
	inner: { width: frame.clientWidth, height: frame.clientHeight },
	spots: [...frame.querySelectorAll<HTMLElement>("[data-kind][data-layer]")].flatMap((each) => {
		const id = each.getAttribute("data-layer") ?? ""
		const own =
			id === ownerOf(id) &&
			each.parentElement?.closest("[data-layer]") === frame &&
			"offsetWidth" in each
		const spot = own ? spotOf(each, false) : null
		return spot === null ? [] : [spot]
	}),
})

/** The corner a frame's absolute layers are placed from, and how large a pixel of it is drawn. */
const cornerOf = (frame: HTMLElement) => {
	const rect = frame.getBoundingClientRect()
	const scale = frame.offsetWidth === 0 ? 1 : rect.width / frame.offsetWidth
	return {
		x: rect.left + frame.clientLeft * scale,
		y: rect.top + frame.clientTop * scale,
		scale,
	}
}

/**
 * The frame a carried layer would go into at a point: the innermost there that is not the layer or
 * in it. A plain shape is not one, so a layer put over a rectangle stays over it.
 */
export const frameUnder = (
	at: { readonly clientX: number; readonly clientY: number },
	carried: Element | null,
): HTMLElement | null => {
	for (const each of document.elementsFromPoint(at.clientX, at.clientY)) {
		if (carried?.contains(each) === true) {
			continue
		}
		let frame = each.closest<HTMLElement>(FRAME)
		while (frame !== null && !takes(frame)) {
			frame = frame.parentElement?.closest<HTMLElement>(FRAME) ?? null
		}
		if (frame !== null) {
			return frame
		}
	}
	return null
}
const FRAME = '[data-plane] [data-kind="frame"][data-layer]:not([data-locked])'
const takes = (frame: Element) =>
	(frame.parentElement?.closest("[data-layer]") ?? null) === null ||
	laysOut({ display: getComputedStyle(frame).display }) ||
	frame.querySelector("[data-kind][data-layer]") !== null

/** Whether a frame leaves every layer where it was put: it lays none out, and none is in its flow. */
export const isFreeform = (frame: Element): boolean =>
	!laysOut({ display: getComputedStyle(frame).display }) && flowOf(frame).length === 0

/**
 * A layer carried into another frame: which, how far the frame it was in starts from there in that
 * frame's own pixels, and its place in the flow there; with none it is at an absolute position.
 */
export const Into = Schema.Struct({
	frame: Schema.String,
	dx: Schema.Finite,
	dy: Schema.Finite,
	slot: Schema.NullOr(Slot),
})
export type Into = typeof Into.Type

export const intoOf = (from: HTMLElement, frame: HTMLElement, slot: Slot | null): Into => {
	const old = cornerOf(from)
	const now = cornerOf(frame)
	return {
		frame: frame.getAttribute("data-layer") ?? "",
		dx: (old.x - now.x) / now.scale,
		dy: (old.y - now.y) / now.scale,
		slot,
	}
}

/** Where a layer in a flow is once carried so far and let go over a frame, out of any flow. */
export const freedAt = (
	layer: HTMLElement,
	frame: HTMLElement,
	by: { readonly x: number; readonly y: number },
): Spot | null => {
	const spot = spotOf(layer)
	const rect = layer.getBoundingClientRect()
	const corner = cornerOf(frame)
	return spot === null
		? null
		: {
				...spot,
				left: (rect.left + by.x - corner.x) / corner.scale,
				top: (rect.top + by.y - corner.y) / corner.scale,
				slot: null,
			}
}

// ---- What the page does with it --------------------------------------------------------------

interface Placed {
	readonly id: string
	readonly place: string
}

/** The place among a frame's layers a slot is; after the last when the layer beside it is gone. */
export const placeIn = (held: ReadonlyArray<Placed>, slot: Slot): string => {
	const at = held.findIndex((each) => each.id === slot.beside)
	if (at === -1) {
		return slot.beside === null && held.length > 0
			? placeBetween("", held[0]?.place ?? null)
			: placeBetween(held.at(-1)?.place ?? "", null)
	}
	return slot.where === "before"
		? placeBetween(held[at - 1]?.place ?? "", held[at]?.place ?? null)
		: placeBetween(held[at]?.place ?? "", held[at + 1]?.place ?? null)
}

const set = (layer: string, prop: string, value: string | null): Change => ({
	_tag: "SetStyle",
	layer,
	prop,
	value,
})

/** A size the frame gave is kept as the layer's own, and one that was a share of the frame. */
const kept = (own: string | undefined, given: boolean, size: number) =>
	(own ?? "").endsWith("%") || (given && !/^[\d.]/u.test(own ?? "")) ? `${size}px` : null

/** The sizes a layer had from its frame, as its own. */
export const sized = (
	styles: Styles,
	size: {
		readonly width: number
		readonly height: number
		readonly wide?: boolean
		readonly tall?: boolean
	},
) => {
	const width = kept(styles["width"], size.wide ?? true, size.width)
	const height = kept(styles["height"], size.tall ?? true, size.height)
	return { ...(width === null ? {} : { width }), ...(height === null ? {} : { height }) }
}

/** What kept a layer to more than its frame's top left corner, taken off it, as large as it is. */
const loose = (layer: Layer, size?: { readonly width: number; readonly height: number }) => {
	const across = loosened(layer.styles, "x", size?.width ?? null)
	const down = loosened({ ...layer.styles, ...across }, "y", size?.height ?? null)
	return { ...across, ...down }
}

/** Those styles as changes: "" takes one off. */
const dressed = (layer: string, styles: Readonly<Record<string, string>>): ReadonlyArray<Change> =>
	Object.entries(styles).map(([prop, value]) => set(layer, prop, value === "" ? null : value))

/** A layer at an absolute position, as large as it is now. */
export const placedAt = (layer: Layer, spot: Spot): ReadonlyArray<Change> =>
	dressed(layer.id, {
		...(isAbsolute(layer.styles) ? loose(layer, spot) : {}),
		position: "absolute",
		left: `${Math.round(spot.left)}px`,
		top: `${Math.round(spot.top)}px`,
		...sized(layer.styles, spot),
	})

/** The layers leave their frames' flow, each staying where it is and as large as it is. */
export const outOfFlow = (
	layers: ReadonlyArray<Layer>,
	spots: ReadonlyArray<Spot>,
): ReadonlyArray<Change> =>
	layers.flatMap((layer) => {
		const spot = spots.find((each) => each.layer === layer.id)
		return layer.locked || isAbsolute(layer.styles)
			? []
			: spot === undefined
				? [set(layer.id, "position", "absolute")]
				: placedAt(layer, spot)
	})

/** What placed a layer absolutely, taken off it; with its size, one its edges gave it is kept. */
export const unplaced = (
	layer: Layer,
	size?: { readonly width: number; readonly height: number },
): ReadonlyArray<Change> => [
	...["position", "left", "top", "right", "bottom"].flatMap((prop) =>
		layer.styles[prop] === undefined ? [] : [set(layer.id, prop, null)],
	),
	...dressed(
		layer.id,
		Object.fromEntries(
			Object.entries(isAbsolute(layer.styles) ? loose(layer, size) : {}).filter(
				([prop]) => prop !== "right" && prop !== "bottom",
			),
		),
	),
]

/** The layers join their frames' flow, each at the place nearest to where it is. */
export const intoFlow = (
	layers: ReadonlyArray<Layer>,
	spots: ReadonlyArray<Spot>,
	beside: (frame: string) => ReadonlyArray<Placed>,
): ReadonlyArray<Change> => {
	const held = new Map<string, ReadonlyArray<Placed>>()
	return layers.flatMap((layer) => {
		if (layer.locked || layer.parent === null || !isAbsolute(layer.styles)) {
			return []
		}
		const spot = spots.find((each) => each.layer === layer.id)
		const offsets = unplaced(layer, spot)
		const slot = spot?.slot ?? null
		if (slot === null) {
			return offsets
		}
		const others = (held.get(layer.parent) ?? beside(layer.parent)).filter(
			(each) => each.id !== layer.id,
		)
		const place = placeIn(others, slot)
		// the next one to the same place goes after this one
		held.set(
			layer.parent,
			[...others, { id: layer.id, place }].toSorted((a, b) => (a.place < b.place ? -1 : 1)),
		)
		return [
			...offsets,
			{ _tag: "MoveLayer", layer: layer.id, home: { parent: layer.parent }, place },
		]
	})
}

/**
 * The layers picked in a frame's flow, each moved one place earlier or later among those in it.
 * Several picked go together; one at the end stays there.
 */
export const movedAlong = (
	flow: ReadonlyArray<Layer>,
	picked: ReadonlyArray<string>,
	way: 1 | -1,
): ReadonlyArray<Change> => {
	const line = flow.map(({ id, place, locked }) => ({
		id,
		place,
		goes: !locked && picked.includes(id),
	}))
	const changes: Array<Change> = []
	const parent = flow[0]?.parent ?? null
	if (parent === null) {
		return []
	}
	// from the end they move to, so each finds the one ahead of it already moved
	for (const id of way === -1
		? line.map((each) => each.id)
		: line.map((each) => each.id).toReversed()) {
		const at = line.findIndex((each) => each.id === id)
		const own = line[at]
		const over = line[at + way]
		if (own === undefined || over === undefined || !own.goes || over.goes) {
			continue
		}
		const past = line[at + way * 2]?.place
		const place =
			way === 1 ? placeBetween(over.place, past ?? null) : placeBetween(past ?? "", over.place)
		line[at] = over
		line[at + way] = { ...own, place }
		changes.push({ _tag: "MoveLayer", layer: id, home: { parent }, place })
	}
	return changes
}

/**
 * A layer at an absolute position, carried into another frame: into its flow at the slot, or with
 * none to where it was let go, its offsets now from that frame's corner. What it kept to in the frame
 * it leaves stays behind, so its `size` is needed for one that had it from there.
 */
export const carriedInto = (
	layer: Layer,
	at: { readonly left: number; readonly top: number },
	into: Into,
	held: ReadonlyArray<Placed>,
	size?: { readonly width: number; readonly height: number },
): ReadonlyArray<Change> => {
	const others = held.filter((each) => each.id !== layer.id)
	const home = { parent: into.frame }
	return into.slot === null
		? [
				{
					_tag: "MoveLayer",
					layer: layer.id,
					home,
					place: placeBetween(others.at(-1)?.place ?? "", null),
				},
				...dressed(layer.id, {
					left: `${Math.round(at.left + into.dx)}px`,
					top: `${Math.round(at.top + into.dy)}px`,
					...loose(layer, size),
				}),
			]
		: [
				{ _tag: "MoveLayer", layer: layer.id, home, place: placeIn(others, into.slot) },
				...unplaced(layer, size),
			]
}
