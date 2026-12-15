import { SAID_LIMIT } from "@kira/board/LiveLine"
import { Option, Schema } from "effect"
import type { Pointed } from "../PulseLine.ts"
import type { CanvasPeer } from "../ui/uicontext/components/canvas/Viewport.core.ts"
import { Box } from "../ui/uicontext/components/canvas/Geometry.ts"

// What the pages on one whiteboard tell each other while they have it open: where each points, what
// it has picked, the part of the board it shows, and whether it draws with the laser. The workspace
// passes it on and keeps nothing (PulseLine.ts).

/** A place on the board, in its own measure. */
export const Spot = Schema.Struct({ x: Schema.Finite, y: Schema.Finite })
export type Spot = typeof Spot.Type

/** What a page says. Beside the pointer each part may be missing: an older page says no more. */
const Said = Schema.Struct({
	/** null while the pointer is off the board */
	x: Schema.NullOr(Schema.Finite),
	y: Schema.NullOr(Schema.Finite),
	/** the part of the board on its screen: x, y, width, height */
	view: Schema.optional(Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite])),
	laser: Schema.optional(Schema.Boolean),
	picked: Schema.optional(Schema.Array(Schema.String)),
})
type Said = typeof Said.Type

const readSaid = Schema.decodeUnknownOption(Schema.NullOr(Said))

/** This page's own part of it; what is picked the page holds already. */
export const Mine = Schema.Struct({
	at: Schema.NullOr(Spot),
	laser: Schema.Boolean,
	view: Schema.NullOr(Box),
})
export type Mine = typeof Mine.Type
export const NOWHERE: Mine = { at: null, laser: false, view: null }

/** What this page tells the others. Of a long selection, as many shapes as one message holds. */
export const sayingOf = (mine: Mine, picked: ReadonlyArray<string>): Said => {
	const view = mine.view
	const base: Said = {
		x: mine.at?.x ?? null,
		y: mine.at?.y ?? null,
		...(view !== null && {
			view: [
				Math.round(view.x),
				Math.round(view.y),
				Math.round(view.w),
				Math.round(view.h),
			] as const,
		}),
		...(mine.laser && { laser: true }),
	}
	let saying: Said = { ...base, picked: [] }
	for (const id of picked) {
		const next: Said = { ...base, picked: [...(saying.picked ?? []), id] }
		if (JSON.stringify({ at: next }).length > SAID_LIMIT) {
			break
		}
		saying = next
	}
	return saying
}

/** Another page on the board, as it last said. */
export const Other = Schema.Struct({
	from: Schema.String,
	tab: Schema.Finite,
	at: Schema.NullOr(Spot),
	view: Schema.optional(Schema.NullOr(Box)),
	picked: Schema.optional(Schema.Array(Schema.String)),
	/** its laser's line: drawn while held, then fading where it was let go */
	laser: Schema.optional(
		Schema.NullOr(
			Schema.Struct({
				held: Schema.Boolean,
				points: Schema.Array(Schema.Tuple([Schema.Finite, Schema.Finite])),
			}),
		),
	),
})
export type Other = typeof Other.Type

/** A laser's line keeps this many places: about a second and a half of them. */
const LASER_KEEPS = 36

const laserAfter = (before: Other["laser"], said: Said): Other["laser"] => {
	if (said.laser === true && said.x !== null && said.y !== null) {
		const drawn = before?.held === true ? before.points : []
		return { held: true, points: [...drawn, [said.x, said.y] as const].slice(-LASER_KEEPS) }
	}
	return before === undefined || before === null ? null : { ...before, held: false }
}

/** The others once one more has been heard from, the one heard last at the end. */
export const heard = (others: ReadonlyArray<Other>, { from, tab, at }: Pointed): Array<Other> => {
	const isIt = (other: Other) => other.from === from && other.tab === tab
	const rest = others.filter((other) => !isIt(other))
	const said = Option.getOrNull(readSaid(at))
	if (said === null) {
		return rest
	}
	const before = others.find(isIt)
	const [x, y, w, h] = said.view ?? []
	return [
		...rest,
		{
			from,
			tab,
			at: said.x === null || said.y === null ? null : { x: said.x, y: said.y },
			view:
				x === undefined || y === undefined || w === undefined || h === undefined
					? null
					: { x, y, w, h },
			picked: said.picked ?? [],
			laser: laserAfter(before?.laser, said),
		},
	]
}

/** An other page as the canvas draws it. */
export const peerOf = (other: Other, name: string, color: string): CanvasPeer => ({
	id: `${other.from}:${other.tab}`,
	name,
	color,
	cursor: other.at,
	selection: other.picked ?? [],
	...(other.laser !== undefined && other.laser !== null && { laser: other.laser }),
})

/**
 * What to keep in view while following someone: the part of the board on their screen, in the tab
 * last heard from; where they point, from a page that does not say what it shows.
 */
export const followed = (others: ReadonlyArray<Other>, person: string | null) => {
	const theirs = others.filter((other) => other.from === person).at(-1)
	if (theirs?.view !== undefined && theirs.view !== null) {
		const { x, y, w, h } = theirs.view
		return { x: x + w / 2, y: y + h / 2, w, h }
	}
	return theirs?.at ?? null
}
