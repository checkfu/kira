import { Schema } from "effect"
import { center, Point, rotatePoint, round } from "@kira/board/SketchGeometry"
import type { Box } from "@kira/board/SketchGeometry"
import { HandleName } from "./Scene.ts"
import type { Crop, Shape } from "./Scene.ts"

// Cropping a picture: its box shows a part of it, and the whole of it is kept. The part is said as
// fractions of the picture, so a cropped picture is sized like any other, and nothing here needs to
// know how large its file is. A picture never cropped shows all of it.

const WHOLE: Crop = { x: 0, y: 0, w: 1, h: 1 }

/** The least a crop leaves of a picture, in world units. */
const LEAST = 10

/** What is dragged in a picture being cropped: a side or a corner of what shows, or the picture under it. */
export const CropDrag = /* @__PURE__ */ Schema.Struct({
	what: Schema.Union([HandleName, Schema.Literal("picture")]),
	start: Point,
	current: Point,
})
export type CropDrag = typeof CropDrag.Type

/** Where the whole of a picture would be, its box showing the part that it does. Turned about the middle of that box. */
export const wholeOf = (s: Shape): Box => {
	const part = s.crop ?? WHOLE
	const w = s.w / part.w,
		h = s.h / part.h
	return { x: s.x - part.x * w, y: s.y - part.y * h, w, h }
}

const within = (v: number, least: number, most: number) => Math.max(least, Math.min(most, v))

/** A picture's box and crop as a drag leaves them: never past the picture's edges, nor to nothing. */
export const croppedBy = (
	s: Shape,
	drag: CropDrag,
): Pick<Shape, "x" | "y" | "w" | "h"> & { readonly crop: Crop } => {
	const part = s.crop ?? WHOLE
	const whole = wholeOf(s)
	const turn = s.rotation ?? 0
	const middle = center(s)
	// along the picture's own sides, however it is turned
	const by = rotatePoint(
		{ x: drag.current.x - drag.start.x, y: drag.current.y - drag.start.y },
		{ x: 0, y: 0 },
		-turn,
	)
	if (drag.what === "picture") {
		return {
			x: s.x,
			y: s.y,
			w: s.w,
			h: s.h,
			crop: {
				...part,
				x: round(within(part.x - by.x / whole.w, 0, 1 - part.w), 5),
				y: round(within(part.y - by.y / whole.h, 0, 1 - part.h), 5),
			},
		}
	}
	let left = s.x,
		top = s.y,
		right = s.x + s.w,
		bottom = s.y + s.h
	const leastW = Math.min(LEAST, s.w),
		leastH = Math.min(LEAST, s.h)
	if (drag.what.includes("w")) {
		left = within(left + by.x, whole.x, right - leastW)
	}
	if (drag.what.includes("e")) {
		right = within(right + by.x, left + leastW, whole.x + whole.w)
	}
	if (drag.what.includes("n")) {
		top = within(top + by.y, whole.y, bottom - leastH)
	}
	if (drag.what.includes("s")) {
		bottom = within(bottom + by.y, top + leastH, whole.y + whole.h)
	}
	const w = right - left,
		h = bottom - top
	// a box is turned about its own middle, which moved: put where what still shows stays where it was
	const at = rotatePoint({ x: left + w / 2, y: top + h / 2 }, middle, turn)
	return {
		x: round(at.x - w / 2),
		y: round(at.y - h / 2),
		w: round(w),
		h: round(h),
		crop: {
			x: round((left - whole.x) / whole.w, 5),
			y: round((top - whole.y) / whole.h, 5),
			w: round(w / whole.w, 5),
			h: round(h / whole.h, 5),
		},
	}
}

/** Whether a world point is on a picture's box, turned as it is. */
export const onPicture = (s: Shape, p: Point): boolean => {
	const at = rotatePoint(p, center(s), -(s.rotation ?? 0))
	return at.x >= s.x && at.x <= s.x + s.w && at.y >= s.y && at.y <= s.y + s.h
}
