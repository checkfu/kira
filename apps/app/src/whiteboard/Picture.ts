import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import type { SceneHistory } from "../ui/uicontext/components/canvas/History.ts"
import type { Shape } from "../ui/uicontext/components/canvas/Scene.ts"

// The picture the image tool is about to place: none, one chosen and still being kept with the
// whiteboard (drawn from where the browser holds it), or one kept (drawn from its address).
// One state, and every move between its values here.

const Sized = { src: Schema.String, w: Schema.Finite, h: Schema.Finite }

export const Picture = UiSchema.TaggedEnum({
	None: {},
	/** `src` is the browser's own copy: the board is not told of a shape drawn from it */
	Keeping: Sized,
	/** `src` is where the whiteboard keeps it */
	Kept: Sized,
})
export type Picture = typeof Picture.Type

/** A picture's size on the board: its own, brought down to fit a comfortable box. */
export const fitted = (size: { readonly w: number; readonly h: number }) => {
	const by = Math.min(1, 640 / size.w, 480 / size.h)
	return { w: Math.max(1, Math.round(size.w * by)), h: Math.max(1, Math.round(size.h * by)) }
}

/** A picture was chosen and opened: it is ready to place while it is being kept. */
export const chosen = (uri: string, size: { readonly w: number; readonly h: number }): Picture =>
	Picture.Keeping({ src: uri, ...fitted(size) })

/** The picture held at `preview` was kept at `src`: one still waiting to be placed takes it. */
export const kept = (picture: Picture, preview: string, src: string): Picture =>
	Picture.match(picture, {
		None: () => picture,
		Keeping: (held) =>
			held.src === preview ? Picture.Kept({ src, w: held.w, h: held.h }) : picture,
		Kept: () => picture,
	})

/** The picture held at `preview` could not be kept: one still waiting to be placed is dropped. */
export const refused = (picture: Picture, preview: string): Picture =>
	Picture.match(picture, {
		None: () => picture,
		Keeping: (held) => (held.src === preview ? Picture.None() : picture),
		Kept: () => picture,
	})

/** Whether the picture waiting to be placed is the one held at `preview`. */
export const waitsOn = (picture: Picture, preview: string): boolean =>
	picture._tag === "Keeping" && picture.src === preview

/** What the canvas's image tool places: nothing, or the picture, marked while it is being kept. */
export const forCanvas = (picture: Picture) =>
	Picture.match(picture, {
		None: () => null,
		Keeping: ({ src, w, h }) => ({ src, w, h, uploading: true }),
		Kept: ({ src, w, h }) => ({ src, w, h }),
	})

/** A scene with its undo steps, as the canvas keeps them. */
interface Steps {
	readonly shapes: ReadonlyArray<Shape>
	readonly selection: ReadonlyArray<string>
	readonly history: SceneHistory
}

type Step = SceneHistory["past"][number]

/** Whether two scenes draw the same shapes: steps share every shape they did not change. */
const sameScene = (one: ReadonlyArray<Shape>, other: ReadonlyArray<Shape>) =>
	one.length === other.length && one.every((shape, index) => shape === other[index])

/**
 * The scene and its undo steps without the picture held at `preview`, which could not be kept.
 * It never reached the board, so it goes from every step back and on as well as from the scene:
 * a step that drew it again would show a picture that can't be saved and nobody else sees. A
 * step left the same as the scene after it (the one that only placed the picture) goes too, so
 * no press of undo changes nothing.
 */
export const unplaced = <S extends Steps>(state: S, preview: string): S => {
	const without = (step: Step): Step => {
		const shapes = step.shapes.filter(
			(shape) => !(shape.uploading === true && shape.src === preview),
		)
		return shapes.length === step.shapes.length
			? step
			: {
					shapes,
					selection: step.selection.filter((id) => shapes.some((shape) => shape.id === id)),
				}
	}
	const now = without({ shapes: state.shapes, selection: state.selection })
	// back, oldest first: each step is kept if the scene after it differs
	const past = state.history.past
		.map(without)
		.filter((step, index, steps) => !sameScene(step.shapes, (steps[index + 1] ?? now).shapes))
	// on, nearest first: each step is kept if the scene before it differs
	const future = state.history.future
		.map(without)
		.filter((step, index, steps) => !sameScene(step.shapes, (steps[index - 1] ?? now).shapes))
	return {
		...state,
		shapes: now.shapes,
		selection: now.selection,
		history: {
			past,
			future,
			// a burst whose step went with the picture is over: the next edit is a step of its own
			group: past.length === state.history.past.length ? state.history.group : null,
		},
	}
}
