import type { CanvasViewportModel, CanvasViewportProps } from "./Viewport.core.ts"

// The one line under a whiteboard's tools: what the tool in hand, or what is being done with it, can
// do that nothing on screen shows. A plain function of what the canvas holds, so it can't fall behind.

const finishing = "Click on last point or press Escape or Enter to finish"

const END_HINT = "Hold Cmd or Ctrl to keep the end off shapes, Alt to fix it where you let go"

/** The line for what is being done now, or null where nothing needs saying. */
export const hintOf = (
	props: Pick<CanvasViewportProps, "tool" | "shapes" | "selection" | "drawStyle">,
	model: Pick<CanvasViewportModel, "gesture" | "editing">,
): string | null => {
	const g = model.gesture
	const kindOf = (id: string | undefined) => props.shapes.find((s) => s.id === id)?.kind
	if (model.editing !== null) {
		return kindOf(model.editing) === "frame"
			? "Press Escape or Enter to finish editing"
			: "Press Escape or Ctrl/Cmd+Enter to finish editing"
	}
	switch (g._tag) {
		case "Pointing":
			return finishing
		// a picture keeps its proportions until Shift lets them go
		case "Resizing":
			return g.ids.length === 1 && kindOf(g.ids[0]) === "image"
				? "Hold Shift to change the proportions, Alt to size from the middle"
				: "Hold Shift to keep proportions, Alt to size from the middle"
		case "Ending":
			return END_HINT
		case "Creating":
			if (g.kind === "arrow" || g.kind === "line") {
				return END_HINT
			}
			break
		case "Cropping":
			return "Drag a side to crop, or the picture to move it; Escape or Enter to finish"
		case "Rotating":
			return "Hold Shift to turn by 15 degrees at a time"
		default:
			break
	}
	switch (props.tool) {
		case "arrow":
		case "line":
			// an elbow has its two ends and no points between
			return props.drawStyle?.route === "elbow"
				? "Drag from one end to the other"
				: "Click to start multiple points, drag for single line"
		case "rect":
		case "ellipse":
		case "diamond":
			return "Hold Shift to keep proportions, Alt to draw from the middle"
		case "pen":
			return "Click and drag, release when you're finished"
		case "laser":
			return "Drag to point something out: everyone here sees the line, and it is not kept"
		case "text":
			return "Tip: you can also add text by double-clicking anywhere with the selection tool"
		case "select":
			return props.selection.length > 0
				? "Hold Alt and drag to duplicate"
				: "To move the board, hold the mouse wheel or Space while dragging, or use the Hand tool"
		default:
			return null
	}
}
