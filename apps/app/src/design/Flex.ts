import type { CanvasChange } from "@kira/board/Designs"
import { placesBetween } from "@kira/board/Body"
import { isAbsolute, outOfFlow, placedAt, sized, unplaced } from "./Flow.ts"
import type { Holding, Spot } from "./Flow.ts"
import { grouped, sizingOf } from "./Layers.ts"
import { mainAxisOf } from "./FixedSize.ts"
import { constraintOf } from "./Constraints.ts"
import type { Layer } from "./StageTypes.ts"

// Making a frame lay its layers out, and undoing it: each keeps the look. Turned on, the direction,
// the gaps and the padding are read from where the layers sit. Turned off, each layer stays where
// the layout had put it. And a frame put around what is picked, laying it out or leaving it be.

type Change = typeof CanvasChange.Type
type Styles = Readonly<Record<string, string>>

/** How near two edges are to be one line: what rounding leaves between them. */
const NEAR = 1

interface Run {
	readonly start: number
	readonly size: number
}
const end = (run: Run) => run.start + run.size
const across = (spot: Spot): Run => ({ start: spot.left, size: spot.width })
const down = (spot: Spot): Run => ({ start: spot.top, size: spot.height })

const spread = (values: ReadonlyArray<number>) =>
	values.length === 0 ? 0 : Math.max(...values) - Math.min(...values)

const median = (values: ReadonlyArray<number>): number => {
	const sorted = values.toSorted((a, b) => a - b)
	return sorted[Math.floor(sorted.length / 2)] ?? 0
}

/** Whether none of these overlaps the next: they could be one row, or one column. */
const inLine = (runs: ReadonlyArray<Run>) => {
	const sorted = runs.toSorted((a, b) => a.start - b.start)
	return sorted.every((each, index) => {
		const next = sorted[index + 1]
		return next === undefined || end(each) <= next.start + NEAR
	})
}

/** A row or a column: the one these sit in; where they sit in both or neither, the longer way. */
const directionOf = (spots: ReadonlyArray<Spot>): "row" | "column" => {
	const row = inLine(spots.map(across))
	const column = inLine(spots.map(down))
	if (row !== column) {
		return row ? "row" : "column"
	}
	const middles = (way: (spot: Spot) => Run) =>
		spread(spots.map((each) => way(each).start + way(each).size / 2))
	return middles(across) > middles(down) ? "row" : "column"
}

/** Where they line up across the direction: the start, the middle or the end they share. */
const alignOf = (runs: ReadonlyArray<Run>, given: boolean) =>
	given
		? "stretch"
		: spread(runs.map((each) => each.start)) <= NEAR
			? "flex-start"
			: spread(runs.map((each) => each.start + each.size / 2)) <= NEAR
				? "center"
				: spread(runs.map(end)) <= NEAR
					? "flex-end"
					: "flex-start"

/** The layout these layers look to be in already, and their order in it. */
export const layoutOf = (spots: ReadonlyArray<Spot>) => {
	const direction = directionOf(spots)
	const [main, cross] = direction === "row" ? ([across, down] as const) : ([down, across] as const)
	const order = spots.toSorted((a, b) => main(a).start - main(b).start)
	const gaps = order.slice(1).flatMap((each, index) => {
		const before = order[index]
		return before === undefined ? [] : [main(each).start - end(main(before))]
	})
	const gap = `${Math.max(0, Math.round(order.length < 2 ? 8 : median(gaps)))}px`
	const given = spots.some((each) => (direction === "row" ? each.tall : each.wide))
	return {
		order: order.map((each) => each.layer),
		styles: {
			display: "flex",
			"flex-direction": direction,
			"row-gap": gap,
			"column-gap": gap,
			"align-items": alignOf(order.map(cross), given),
			"justify-content": "flex-start",
		},
	}
}

const set = (
	layer: string,
	styles: Readonly<Record<string, string | null>>,
): ReadonlyArray<Change> =>
	Object.entries(styles).map(([prop, value]) => ({ _tag: "SetStyle", layer, prop, value }))

/** What lays a frame out, all of it, to be taken off when it lays out nothing. */
const LAYOUT = [
	"flex-direction",
	"flex-wrap",
	"row-gap",
	"column-gap",
	"align-items",
	"align-content",
	"justify-content",
	"justify-items",
	"grid-template-columns",
	"grid-template-rows",
	"grid-auto-flow",
	"padding-top",
	"padding-right",
	"padding-bottom",
	"padding-left",
]

/** The places of these in their order, each only when it is not there already. */
const inOrder = (
	held: ReadonlyArray<Layer>,
	order: ReadonlyArray<string>,
	parent: string,
): ReadonlyArray<Change> => {
	// one the stage does not draw goes after those it does
	const all = [...order, ...held.flatMap(({ id }) => (order.includes(id) ? [] : [id]))]
	if (all.every((id, index) => held[index]?.id === id)) {
		return []
	}
	const places = placesBetween("", null, all.length)
	return all.map((layer, index) => ({
		_tag: "MoveLayer" as const,
		layer,
		home: { parent },
		place: places[index] ?? "",
	}))
}

const room = (from: number) => `${Math.max(0, Math.floor(from))}px`

/** A layer joins a frame's flow, as large along it as it is fixed at however little room there is. */
const joined = (layer: Layer, frame: Layer): ReadonlyArray<Change> => [
	...unplaced(layer),
	...(sizingOf(layer, frame, mainAxisOf(frame)) === "fixed"
		? set(layer.id, { "flex-shrink": "0" })
		: []),
]

/**
 * The room around layers, as their frame's padding. They start at its start, so the room after them
 * is no more than the room before: all that is left of a tall page would be padding otherwise, and
 * the next layer would have to go in what is not there. Across the way they run it stays whole for
 * those lined up by their middles or ends, which would move with it.
 */
const paddingAround = (inner: Holding["inner"], spots: ReadonlyArray<Spot>, styles: Styles) => {
	const left = Math.min(...spots.map((each) => each.left))
	const top = Math.min(...spots.map((each) => each.top))
	const right = inner.width - Math.max(...spots.map((each) => end(across(each))))
	const bottom = inner.height - Math.max(...spots.map((each) => end(down(each))))
	const row = styles["flex-direction"] === "row"
	const starts = styles["align-items"] === "flex-start"
	return {
		"padding-top": room(top),
		"padding-right": room(row || starts ? Math.min(left, right) : right),
		"padding-bottom": room(!row || starts ? Math.min(top, bottom) : bottom),
		"padding-left": room(left),
	}
}

/**
 * A frame starts to lay out what it holds, keeping the look: the padding is the room around its
 * layers, rounded down, so nothing has less room than it had.
 */
export const addFlex = (
	frame: Layer,
	all: ReadonlyArray<Layer>,
	measured: Holding | null,
): ReadonlyArray<Change> => {
	// a locked one stays as it is
	const held = all.filter((each) => !each.locked)
	const spots =
		measured?.frame === frame.id
			? measured.spots.filter((spot) => held.some((each) => each.id === spot.layer))
			: []
	const { order, styles } = layoutOf(spots)
	const padding =
		measured === null || spots.length === 0 ? {} : paddingAround(measured.inner, spots, styles)
	const laid = { ...frame, styles: { ...frame.styles, ...styles } }
	return [
		...set(frame.id, { ...styles, ...padding, "box-sizing": "border-box" }),
		...inOrder(held, order, frame.id),
		...held.flatMap((layer) => joined(layer, laid)),
	]
}

/** A frame stops laying out what it holds: each stays where it is, and the frame as large as it is. */
export const removeFlex = (
	frame: Layer,
	held: ReadonlyArray<Layer>,
	measured: Holding | null,
): ReadonlyArray<Change> => {
	const own = measured?.frame === frame.id ? measured : null
	return [
		...outOfFlow(held, own?.spots ?? []),
		...set(frame.id, {
			display: "block",
			...Object.fromEntries(
				LAYOUT.flatMap((prop) => (frame.styles[prop] === undefined ? [] : [[prop, null]])),
			),
			// it was as large as what it held, and now holds nothing that gives it a size
			...(own === null ? {} : sized(frame.styles, own)),
			...((frame.styles["position"] ?? "static") === "static" ? { position: "relative" } : {}),
		}),
	]
}

/**
 * A frame put around the layers picked, where they are: laying them out as they look to be
 * already, or leaving each where it is. Nothing when no layer of them can go in one, or when the
 * stage has not measured what has to keep its place.
 */
export const wrapped = (
	layers: ReadonlyArray<Layer>,
	picked: ReadonlyArray<string>,
	spots: ReadonlyArray<Spot>,
	how: { readonly id: string; readonly flex: boolean },
): ReadonlyArray<Change> => {
	const group = grouped(layers, picked)
	if (group === undefined) {
		return []
	}
	const members = group.members.flatMap(
		({ layer }) => layers.find((each) => each.id === layer) ?? [],
	)
	const found = members.flatMap((each) => spots.find((spot) => spot.layer === each.id) ?? [])
	const measured = found.length === members.length
	if (!measured && !how.flex) {
		return []
	}
	const onPage = "page" in group.home
	// among layers placed one by one it is placed too; in a flow it takes the place of the first
	const free = onPage || members.every((each) => isAbsolute(each.styles))
	const left = Math.round(Math.min(...found.map((each) => each.left)))
	const top = Math.round(Math.min(...found.map((each) => each.top)))
	const width = Math.round(Math.max(...found.map((each) => end(across(each)))) - left)
	const height = Math.round(Math.max(...found.map((each) => end(down(each)))) - top)
	const at: Styles =
		free && measured
			? { ...(onPage ? {} : { position: "absolute" }), left: `${left}px`, top: `${top}px` }
			: {}
	const layout = measured
		? layoutOf(found)
		: {
				order: members.map((each) => each.id),
				styles: {
					display: "flex",
					"flex-direction": group.direction,
					"row-gap": "8px",
					"column-gap": "8px",
				},
			}
	const styles: Styles = how.flex
		? layout.styles
		: {
				display: "block",
				...(free ? {} : { position: "relative", "flex-shrink": "0" }),
				width: `${width}px`,
				height: `${height}px`,
			}
	const order = how.flex ? layout.order : members.map((each) => each.id)
	const places = placesBetween("", null, order.length)
	return [
		{
			_tag: "AddLayer",
			layer: how.id,
			kind: "frame",
			home: group.home,
			place: group.place,
			name: "Frame",
			styles: { ...styles, ...at, "box-sizing": "border-box" },
		},
		...order.map((layer, index) => ({
			_tag: "MoveLayer" as const,
			layer,
			home: { parent: how.id },
			place: places[index] ?? "",
		})),
		...members.flatMap((each) => {
			const spot = found.find((one) => one.layer === each.id)
			return how.flex || spot === undefined
				? unplaced(each)
				: placedAt(each, { ...spot, left: spot.left - left, top: spot.top - top })
		}),
	]
}

/**
 * What a frame held at absolute positions, once the frame is taken away: each from where the frame
 * was, so it stays where it is. Those in its flow go into the flow it was in, and need nothing.
 */
export const keptPlaces = (
	frame: Layer,
	held: ReadonlyArray<Layer>,
	spots: ReadonlyArray<Spot>,
	/** where each of them is in the frame */
	within: ReadonlyArray<Spot> = [],
): ReadonlyArray<Change> => {
	const at = spots.find((each) => each.layer === frame.id)
	if (at === undefined || frame.locked) {
		return []
	}
	return held.flatMap((each) => {
		const spot = within.find((one) => one.layer === each.id)
		// what it kept to was this frame's, which goes: it is placed by its left and top again
		const kept = (["x", "y"] as const).some((axis) => constraintOf(each.styles, axis) !== "start")
		if (isAbsolute(each.styles) && kept && spot !== undefined) {
			return placedAt(each, { ...spot, left: spot.left + at.left, top: spot.top + at.top })
		}
		return isAbsolute(each.styles)
			? (
					[
						["left", at.left],
						["top", at.top],
					] as const
				).flatMap(([prop, by]) => {
					const px = /^(-?\d+(?:\.\d+)?)px$/u.exec(each.styles[prop] ?? "")
					return px === null ? [] : set(each.id, { [prop]: `${Math.round(Number(px[1]) + by)}px` })
				})
			: []
	})
}
