import type { Camera } from "../ui/uicontext/components/canvas/Camera.ts"
import { ownerOf } from "@kira/board/Instances"
import { DRAWN_APART } from "@kira/board/Canvas"
import { allBeside } from "./Layers.ts"
import { arranged } from "./Stage.ts"
import type { Layer } from "./StageTypes.ts"

// Going through the layers by the keyboard: into what is picked, out to what holds it, along to the
// one beside it, and from frame to frame on the page. Each answers what is picked next. Layers
// hidden or locked are passed by, as a press on the canvas passes them by.

const standing = (layers: ReadonlyArray<Layer>) => layers.filter((each) => !each.deleted)
const open = (layers: ReadonlyArray<Layer>) =>
	layers.flatMap((each) => (each.hidden || each.locked ? [] : [each.id]))

/** A layer and those that hold it, from it out to the one on the page. */
export const around = (layers: ReadonlyArray<Layer>, layer: Layer): ReadonlyArray<Layer> => {
	const found: Array<Layer> = []
	let each: Layer | undefined = layer
	while (each !== undefined && !found.includes(each)) {
		found.push(each)
		const above: string | null = each.parent
		each = layers.find((one) => one.id === above)
	}
	return found
}

/** Whether a frame can take a layer: one on the canvas that draws its own layers, not in the layer. */
export const canTake = (layers: ReadonlyArray<Layer>, frame: string, layer: string): boolean => {
	// a drawn frame is the opening of the instance that draws it: the slot takes what is offered
	if (frame.includes(DRAWN_APART)) {
		const instance = layers.find((each) => each.id === ownerOf(frame))
		const path = frame.slice((instance?.id ?? "").length + DRAWN_APART.length)
		// each step is the id of a layer of the component, and one that is an instance goes on into
		// its own component, as the drawing does
		const opening = path.split(DRAWN_APART).reduce((at: Layer | undefined, step) => {
			const inside = at === undefined ? undefined : layers.find((each) => each.id === at.master)
			const from = inside ?? at
			return from === undefined
				? undefined
				: layers.find((each) => each.parent === from.id && each.id === step)
		}, instance)
		return (
			instance !== undefined &&
			opening !== undefined &&
			opening.kind === "frame" &&
			opening.opening === true &&
			!instance.locked &&
			!around(layers, instance).some((each) => each.id === layer)
		)
	}
	const found = layers.find((each) => each.id === frame)
	return (
		found !== undefined &&
		found.kind === "frame" &&
		found.master === null &&
		!found.locked &&
		!found.deleted &&
		!around(layers, found).some((each) => each.id === layer)
	)
}

/** One along from a place in a list, around its ends; the first (or last) when it has no place. */
const along = (ids: ReadonlyArray<string>, at: number, way: 1 | -1): string | undefined =>
	at === -1 ? ids.at(way === 1 ? 0 : -1) : ids[(at + way + ids.length) % ids.length]

/** The layers straight inside those picked, in their order. */
export const within = (
	layers: ReadonlyArray<Layer>,
	picked: ReadonlyArray<Layer>,
): ReadonlyArray<string> =>
	picked.flatMap((each) =>
		each.deleted ? [] : open(arranged(standing(layers), each.page ?? undefined).inside(each.id)),
	)

/** The nearest frame around the selected layer that the canvas can pick. */
export const outside = (
	layers: ReadonlyArray<Layer>,
	selected: Layer | undefined,
): string | null => {
	const parents = selected === undefined ? [] : around(layers, selected).slice(1)
	return open(standing(parents))[0] ?? null
}

/** The layer before or after the one picked, among those beside it. */
export const beside = (
	layers: ReadonlyArray<Layer>,
	selected: Layer,
	way: 1 | -1,
): string | undefined => {
	const all = allBeside(layers, selected, selected.page ?? undefined)
	return along(all, all.indexOf(selected.id), way)
}

/** Those beside what is picked that are not picked themselves. */
export const others = (
	layers: ReadonlyArray<Layer>,
	selected: Layer | undefined,
	picked: ReadonlyArray<string>,
	page: string | undefined,
): ReadonlyArray<string> =>
	allBeside(layers, selected, page).filter((each) => !picked.includes(each))

/**
 * What is picked once the box is let go: what it enclosed, or with shift that beside what was
 * picked. A frame that holds one of them is let go of: it and a layer in it are not moved together.
 */
export const sweptWith = (
	layers: ReadonlyArray<Layer>,
	was: ReadonlyArray<string>,
	swept: ReadonlyArray<string>,
	adds: boolean,
): ReadonlyArray<string> => {
	if (!adds) {
		return swept
	}
	const holders = new Set(
		layers
			.filter((each) => swept.includes(each.id))
			.flatMap((each) => around(layers, each).flatMap((one) => (one === each ? [] : [one.id]))),
	)
	return [...new Set([...was.filter((each) => !holders.has(each)), ...swept])]
}

/** The frame on the page before or after the one picked, or the one that holds what is picked. */
export const nextFrame = (
	layers: ReadonlyArray<Layer>,
	selected: Layer | undefined,
	page: string | undefined,
	way: 1 | -1,
): string | undefined => {
	const frames = open(arranged(standing(layers), page).tops.filter((each) => each.kind === "frame"))
	const top = selected === undefined ? undefined : around(layers, selected).at(-1)
	return along(frames, top === undefined ? -1 : frames.indexOf(top.id), way)
}

/** The space kept between a layer brought into view and the stage's edge. */
const EDGE = 48

/** How far to go along one way for all of it to show. */
const shift = (start: number, size: number, room: number) =>
	start >= 0 && start + size <= room
		? 0
		: size + EDGE * 2 > room
			? start - EDGE
			: start + size / 2 - room / 2

/**
 * Where to look for a layer to be seen, at the same zoom: where it already is when all of it shows,
 * else with its middle in the middle, or its start at the edge when it is larger than the stage.
 * The box is where it is drawn, in the stage's own pixels.
 */
export const inView = (
	camera: Camera,
	view: { readonly width: number; readonly height: number },
	box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): Camera => {
	const dx = shift(box.x, box.width, view.width)
	const dy = shift(box.y, box.height, view.height)
	return { ...camera, x: camera.x + dx / camera.zoom, y: camera.y + dy / camera.zoom }
}
