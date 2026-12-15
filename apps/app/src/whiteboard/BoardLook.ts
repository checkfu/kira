import { LOOK_SIDE } from "@kira/board/Looks"
import type { BoardLook } from "@kira/board/Looks"
import { Option, Schema } from "effect"
import { sceneToSvg } from "../ui/uicontext/components/canvas/Export.ts"
import { Shape } from "../ui/uicontext/components/canvas/Scene.ts"
import { inBoardFonts } from "./BoardFonts.ts"
import { named, sheetOf } from "./Sheets.ts"

// A whiteboard drawn for an agent to see (see @kira/board/Looks): the picture a person saves of
// the board, of the shapes the server sent with the question, so a step just made is in it.

const drawable = Schema.decodeUnknownOption(Shape)

/** The drawing asked for, its size, and the scale that keeps it within a look; null with nothing to draw. */
export const boardLook = (asked: BoardLook) => {
	const shapes = inBoardFonts(asked.shapes.flatMap((shape) => Option.toArray(drawable(shape))))
	const out = sceneToSvg(
		shapes,
		{ sketch: true, background: sheetOf(named(asked.background)), padding: 24 },
		asked.ids.length === 0 ? undefined : asked.ids,
	)
	return out === null
		? null
		: { ...out, scale: Math.min(asked.scale, LOOK_SIDE / Math.max(out.w, out.h)) }
}
