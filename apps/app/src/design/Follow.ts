import { SAID_LIMIT } from "@kira/board/LiveLine"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Camera, clampZoom, fitBounds } from "../ui/uicontext/components/canvas/Camera.ts"
import { workingIn } from "./AtWork.ts"
import type { AtWork } from "./AtWork.ts"
import { pageShown } from "./Layers.ts"
import type { Box, Layer } from "./StageTypes.ts"
import type { Placed } from "./Layers.ts"
import type { CanvasPoint, TabPoint } from "./DesignPageMessages.ts"

// Following someone: the page shown and the part of it in view are theirs, and go where they go,
// until this person moves the view themselves or presses Escape. Each page tells the others what it
// shows beside where it points (`view`); the workspace passes it on and keeps nothing. A bot at work
// is followed the same way, from frame to frame, until it is done.

/**
 * Whom this page follows, and where they last led it. They are followed for as long as the view is
 * where they led it: whatever else moves it, a pan, a zoom or another page opened, was this person.
 * A bot sees no view: it leads to the frame it works in, whole, and `frame` is the last it led to.
 */
export const Following = UiSchema.TaggedEnum({
	Person: { person: Schema.String, page: Schema.NullOr(Schema.String), camera: Camera },
	Bot: {
		bot: Schema.String,
		frame: Schema.NullOr(Schema.String),
		page: Schema.NullOr(Schema.String),
		camera: Camera,
	},
})
export type Following = typeof Following.Type

/** Where this page is: the page shown, and its view of it. */
export interface Here {
	readonly page: string | null
	readonly camera: Camera
}

/** Who is followed now; null when no one is, or this person has moved the view since. */
export const followedNow = (
	following: Following | null | undefined,
	here: Here,
): Following | null =>
	following !== null &&
	following !== undefined &&
	following.page === here.page &&
	following.camera.x === here.camera.x &&
	following.camera.y === here.camera.y &&
	following.camera.zoom === here.camera.zoom
		? following
		: null

/** Whom the page goes on following, of who is here and which bots are at work. */
export const stillHere = (
	following: Following | null | undefined,
	people: ReadonlyArray<string>,
	working: ReadonlyArray<{ readonly bot: string }>,
): Following | null =>
	following === null || following === undefined
		? null
		: Following.match(following, {
				Person: (each) => (people.includes(each.person) ? following : null),
				Bot: (each) => (working.some(({ bot }) => bot === each.bot) ? following : null),
			})

/** The space kept around a frame a bot leads to, in the stage's pixels. */
const AROUND = 48

/**
 * Where a bot leads once the frame it is in is measured, in the stage's own pixels: to all of that
 * frame, when it is another than the last or has outgrown the view. Undefined while the view has it.
 */
export const ledToFrame = (
	following: Extract<Following, { readonly _tag: "Bot" }>,
	{ frame, box }: { readonly frame: string; readonly box: Box },
	stage: Stage,
): Camera | undefined => {
	const { camera } = following
	const inView =
		box.x >= 0 &&
		box.y >= 0 &&
		box.x + box.width <= stage.width &&
		box.y + box.height <= stage.height
	if (following.frame === frame && inView) {
		return undefined
	}
	const to = fitBounds(
		{
			x: box.x / camera.zoom + camera.x,
			y: box.y / camera.zoom + camera.y,
			w: box.width / camera.zoom,
			h: box.height / camera.zoom,
		},
		{ w: stage.width, h: stage.height },
		{ padding: AROUND, maxZoom: 1 },
	)
	// a frame too large for the smallest zoom stays past the edges: it is not fitted again and again
	const moved = Math.max(Math.abs(to.x - camera.x), Math.abs(to.y - camera.y)) * to.zoom
	return following.frame === frame && to.zoom === camera.zoom && moved < 2 ? undefined : to
}

interface Stage {
	readonly width: number
	readonly height: number
}

const tenth = (n: number) => Math.round(n * 10) / 10

/** The part of the page a stage shows, as it is told: its left, top, width and height. */
export const viewSaid = (
	camera: Camera,
	stage: Stage | null,
): readonly [number, number, number, number] | undefined =>
	stage === null
		? undefined
		: [
				tenth(camera.x),
				tenth(camera.y),
				tenth(stage.width / camera.zoom),
				tenth(stage.height / camera.zoom),
			]

type Heard = typeof TabPoint.Type

/**
 * Where someone leads a stage of this size: the page they show, with all of what they see of it in
 * view, about the same middle. Of their tabs, the one last heard from. Undefined before it has said.
 */
export const ledTo = (
	points: ReadonlyArray<Heard>,
	person: string,
	stage: Stage | null,
): { readonly page: string; readonly camera: Camera } | undefined => {
	const theirs = points.filter((point) => point.from === person).at(-1)
	if (theirs?.view === undefined || stage === null) {
		return undefined
	}
	const [x, y, width, height] = theirs.view
	if (width <= 0 || height <= 0) {
		return undefined
	}
	const zoom = clampZoom(Math.min(stage.width / width, stage.height / height))
	return {
		page: theirs.page,
		camera: {
			x: x + width / 2 - stage.width / 2 / zoom,
			y: y + height / 2 - stage.height / 2 / zoom,
			zoom,
		},
	}
}

/**
 * Whether whoever is followed is on a page this one has read and does not show: a page they have
 * just added can be heard of before it is read here, and is gone to once it is.
 */
export const isBehind = (
	model: {
		readonly following?: Following | null | undefined
		readonly page: string | null
		readonly camera: Camera
		readonly points: ReadonlyArray<Heard>
		readonly view: Stage | null
		readonly atWork?: ReadonlyArray<AtWork> | undefined
	},
	pages: ReadonlyArray<Placed>,
	layers: ReadonlyArray<Layer>,
): boolean => {
	const here = { page: pageShown(pages, model.page)?.id ?? null, camera: model.camera }
	const leader = followedNow(model.following, here)
	const page =
		leader === null
			? undefined
			: Following.match(leader, {
					Person: ({ person }) => ledTo(model.points, person, model.view)?.page,
					Bot: ({ bot }) => {
						const working = model.atWork?.find((each) => each.bot === bot)
						return working === undefined
							? undefined
							: (workingIn(working, layers)?.page ?? undefined)
					},
				})
	return page !== here.page && pages.some((each) => each.id === page)
}

/**
 * The others' points once one more has been heard, the one heard last at the end. What a page shows
 * it leaves out when the rest is too long to say: what it last said of it stands, on the same page.
 */
export const pointsHeard = (
	points: ReadonlyArray<Heard>,
	{ from, tab }: { readonly from: string; readonly tab: number },
	point: typeof CanvasPoint.Type | null,
): Array<Heard> => {
	const isIt = (each: Heard) => each.from === from && each.tab === tab
	const rest = points.filter((each) => !isIt(each))
	if (point === null) {
		return rest
	}
	const before = points.find(isIt)
	const view = point.view ?? (before?.page === point.page ? before.view : undefined)
	return [...rest, { from, tab, ...point, ...(view === undefined ? {} : { view }) }]
}

/**
 * A point as it is told, within what one message may hold. Too long, it goes without what it shows,
 * then without its gesture, and last without its words; where it points always goes.
 */
export const fitting = (point: typeof CanvasPoint.Type): typeof CanvasPoint.Type => {
	const { view: _view, ...noView } = point
	const { words: _words, ...bare } = { ...noView, gesture: null }
	return (
		[point, noView, { ...point, gesture: null }, { ...noView, gesture: null }].find(
			(each) => JSON.stringify({ at: each }).length <= SAID_LIMIT,
		) ?? bare
	)
}
