import { answerCanvas, canvasState } from "../src/ui/uicontext/components/canvas/Editor.ts"
import type { CanvasState } from "../src/ui/uicontext/components/canvas/Editor.ts"
import { indexScene, settle } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { previewOf, reduce } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type {
	CanvasTool,
	CanvasViewportMessage,
	CanvasViewportModel,
	CanvasViewportProps,
	DrawStyle,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"

// A whiteboard's canvas worked as a person works it, with no browser: presses, drags, keys and
// words go in, and the shapes on the board come out.

export const keys = { shift: false, alt: false, mod: false }

/** A whiteboard worked by its messages, with `selection` picked and `style` over what it draws with. */
export const worked = (
	shapes: ReadonlyArray<Shape>,
	tool: CanvasTool = "select",
	selection: ReadonlyArray<string> = ["t"],
	style: Partial<DrawStyle> = {},
	more: Partial<CanvasViewportProps> = {},
) => {
	let state: CanvasState = { ...canvasState(settle(shapes)), selection }
	let model: CanvasViewportModel = {
		camera: { x: 0, y: 0, zoom: 1 },
		size: { w: 1000, h: 800 },
		gesture: { _tag: "Idle" },
		hover: null,
		pointer: null,
		space: false,
		alt: false,
		scope: null,
		editing: null,
		draft: "",
		holdDraft: false,
		revealed: null,
		pendingReveal: null,
		trail: [],
		nonce: "t",
		counter: 0,
	}
	const props = (): CanvasViewportProps => ({
		label: "Board",
		shapes: state.shapes,
		selection: state.selection,
		tool,
		sketch: true,
		snap: false,
		idPrefix: "t",
		drawStyle: {
			stroke: "#1E1E1E",
			fill: null,
			strokeWidth: 2,
			dash: "solid",
			fontSize: 20,
			sticky: "#FFEC99",
			route: "straight",
			...style,
		},
		...more,
	})
	const send = (message: CanvasViewportMessage) => {
		const result = reduce(props(), model, message)
		model = result.model
		for (const event of result.events) {
			state = answerCanvas(state, event, "t")
		}
	}
	const first = () => {
		const [shape] = state.shapes
		if (shape === undefined) {
			throw new Error("the board is empty")
		}
		return shape
	}
	return {
		send,
		undo: () => {
			state = answerCanvas(state, { _tag: "RequestedUndo" }, "t")
		},
		shapes: () => state.shapes,
		first,
		/** The key pressed. */
		press: (key: string) => send({ _tag: "PressedKey", key, repeat: false, ...keys }),
		/** What a key asks the app for. */
		events: (key: string, held: typeof keys = keys) =>
			reduce(props(), model, { _tag: "PressedKey", key, repeat: false, ...held }).events,
		/** A press and a release at each place in turn. */
		click: (at: readonly [number, number], held: typeof keys = keys) => {
			const here = { x: at[0], y: at[1] }
			send({ _tag: "MovedPointer", by: "mouse", ...here, ...held })
			send({
				_tag: "PressedPointer",
				by: "mouse",
				...here,
				button: 0,
				clicks: 1,
				...held,
			})
			send({ _tag: "ReleasedPointer", ...here, ...held })
		},
		gesture: () => model.gesture,
		editing: () => model.editing,
		camera: () => model.camera,
		hover: () => model.hover,
		selection: () => state.selection,
		/** Two presses at one place, the second the double one. */
		doubled: (at: readonly [number, number], held: typeof keys = keys) => {
			const here = { x: at[0], y: at[1] }
			for (const clicks of [1, 2]) {
				send({
					_tag: "PressedPointer",
					by: "mouse",
					...here,
					button: 0,
					clicks,
					...held,
				})
				send({ _tag: "ReleasedPointer", ...here, ...held })
			}
		},
		/** Presses a handle of what is picked and lets go at another place; gives what was shown just before. */
		pull: (
			from: readonly [number, number],
			to: readonly [number, number],
			held: typeof keys = keys,
		) => {
			send({
				_tag: "PressedPointer",
				by: "mouse",
				x: from[0],
				y: from[1],
				button: 0,
				clicks: 1,
				...held,
			})
			const at = { x: to[0], y: to[1] }
			send({ _tag: "MovedPointer", by: "mouse", ...at, ...held })
			const shown = previewOf(props(), indexScene(state.shapes), model.gesture)
			send({ _tag: "ReleasedPointer", ...at, ...held })
			return shown
		},
		type: (words: string) => {
			send({ _tag: "UpdatedDraft", text: words })
			send({ _tag: "FinishedDraft" })
		},
	}
}
