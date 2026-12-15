import { Effect, Schema, Stream } from "effect"
import { Component, Mount } from "effect/ui"
import { Camera } from "../ui/uicontext/components/canvas/Camera.ts"
import { Kept } from "../Kept.ts"
import type { KeptValue } from "../Kept.ts"

// Where a person was looking on a page of a design: kept in this browser, for them alone, for each
// file and page. Nothing is written to the board as a person pans, and nobody else's view moves.

/** A file's places, each by its page. */
export const Places = Schema.Record(Schema.String, Camera)
export type Places = typeof Places.Type

const placesOf = (design: string): KeptValue<Places, Places> => ({
	key: `design-view:${design}`,
	where: "browser",
	as: Schema.fromJsonString(Places),
	otherwise: {},
})

/** How long a view rests before it is kept: a wheel turned or a drag moves it many times a second. */
const RESTS = "400 millis"

/** Reads the places kept for a file, as it opens: none where nothing was kept. */
export const ReadPlaces = Mount.make(
	"DesignView.Read",
	{ args: { design: Schema.String } },
	(_node: HTMLElement, { design }) =>
		Effect.flatMap(Effect.service(Kept), (store) => store.read(placesOf(design))),
)

/** Keeps the view a page rests in, whenever it changes: with the camera, in the mount's arguments. */
export const KeepPlace = Mount.make(
	"DesignView.Keep",
	{ args: { design: Schema.String, page: Schema.String, camera: Camera, fitted: Camera } },
	(_node: HTMLElement, _args, changes) =>
		Effect.gen(function* () {
			const store = yield* Effect.service(Kept)
			yield* Stream.runForEach(
				Stream.debounce(changes, RESTS),
				({ design, page, camera, fitted }) =>
					Effect.flatMap(store.read(placesOf(design)), (places) => {
						// where the page was brought in to is not a place of its person's: it is made again
						const { [page]: _gone, ...others } = places
						return store.keep(
							placesOf(design),
							isSame(camera, fitted) ? others : { ...others, [page]: camera },
						)
					}),
			)
			return Component.noop
		}),
)

const isSame = (a: Camera, b: Camera) => a.x === b.x && a.y === b.y && a.zoom === b.zoom

/** The places with a page's set to where it rests now: or none, where that is where it was put. */
export const withPlace = (places: Places, page: string, camera: Camera, fitted: Camera): Places => {
	const { [page]: _gone, ...others } = places
	return isSame(camera, fitted) ? others : { ...others, [page]: camera }
}

/** A box in the stage's own pixels, as the page lies under this camera: in the page's own. */
export const boardBox = (
	camera: Camera,
	box: { readonly x: number; readonly y: number; readonly width: number; readonly height?: number },
) => ({
	x: camera.x + box.x / camera.zoom,
	y: camera.y + box.y / camera.zoom,
	width: box.width / camera.zoom,
	height: (box.height ?? 0) / camera.zoom,
})

/** Whether any of what a view shows is of the page: a view of nothing is not worth coming back to. */
export const stillOnPage = (
	place: Camera,
	all: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
	view: { readonly width: number; readonly height: number },
): boolean => {
	const right = place.x + view.width / place.zoom
	const bottom = place.y + view.height / place.zoom
	return (
		place.zoom > 0 &&
		right > all.x &&
		place.x < all.x + all.width &&
		bottom > all.y &&
		place.y < all.y + all.height
	)
}
