import { Schema } from "effect"
import { UiSchema } from "effect/ui"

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
