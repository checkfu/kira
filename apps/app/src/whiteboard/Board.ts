import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import {
	answerCanvas,
	CanvasClipboard,
	CanvasState,
	canvasState,
	changeCanvas,
	commandCanvas,
	copyShapes,
	pasteCanvas,
} from "../ui/uicontext/components/canvas/Editor.ts"
import { sceneToSvg } from "../ui/uicontext/components/canvas/Export.ts"
import { copyExport, downloadExport } from "../ui/uicontext/components/canvas/ExportFile.ts"
import { canRedo, canUndo } from "../ui/uicontext/components/canvas/History.ts"
import {
	AlignEdge,
	alignChanges,
	ArrowHead,
	distributeChanges,
	FillStyle,
	indexScene,
	Shape,
	topmost,
} from "../ui/uicontext/components/canvas/Scene.ts"
import type { CanvasCommand } from "../ui/uicontext/components/canvas/Scene.ts"
import {
	CanvasPeer,
	CanvasTool,
	CanvasViewport,
	CanvasViewportEvents,
	DrawStyle,
} from "../ui/uicontext/components/canvas/Viewport.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { chrome } from "../ui/uicontext/components/whiteboard/chrome.ts"
import { Icon } from "../ui/uicontext/components/whiteboard/icons.ts"
import type { IconName } from "../ui/uicontext/components/whiteboard/icons.ts"
import {
	applyPick,
	boardStyle,
	styleOf,
	styleRows,
} from "../ui/uicontext/components/whiteboard/style.ts"
import { BoardStylePanel } from "../ui/uicontext/components/whiteboard/StylePanel.ts"
import type { ArrangeAction } from "../ui/uicontext/components/whiteboard/StylePanel.ts"
import { BoardToolbar, boardTools } from "../ui/uicontext/components/whiteboard/Toolbar.ts"
import { changesBetween, forBoard } from "./Sync.ts"

// A whiteboard's canvas with its bars: the tools along the top, the look of what is picked or
// about to be drawn down the left, undo and redo at the foot. It keeps the scene while it is
// worked on, with its undo steps, and says each step as the changes the board takes; the page
// sends them, and gives back the board's scene whenever nothing of this person's is on its way.

/** The tools that draw, whose look the side shows before anything is picked. */
const DRAWS: ReadonlySet<string> = new Set([
	"rect",
	"ellipse",
	"diamond",
	"arrow",
	"line",
	"pen",
	"text",
	"sticky",
])

/** A file's name from a whiteboard's title: its letters and digits, dashes between. */
export const fileName = (title: string) =>
	title
		.trim()
		.toLowerCase()
		.replaceAll(/[^\p{L}\p{N}]+/gu, "-")
		.replaceAll(/^-|-$/gu, "") || "whiteboard"

const Picture = { svg: Schema.String, w: Schema.Finite, h: Schema.Finite, scale: Schema.Finite }

/** Saves the picture as a PNG file. */
const SavePicture = Command.make(
	"whiteboard/SavePicture",
	{ args: { ...Picture, file: Schema.String }, mode: "switch" },
	(args) =>
		downloadExport({ ...args, format: "png" }).pipe(
			Effect.match({
				onSuccess: () => BoardMessage.Pictured({ how: "saved", ok: true }),
				onFailure: () => BoardMessage.Pictured({ how: "saved", ok: false }),
			}),
		),
)

/** Puts the picture on the clipboard as a PNG. */
const CopyPicture = Command.make(
	"whiteboard/CopyPicture",
	{ args: Picture, mode: "switch" },
	(args) =>
		copyExport(args).pipe(
			Effect.match({
				onSuccess: () => BoardMessage.Pictured({ how: "copied", ok: true }),
				onFailure: () => BoardMessage.Pictured({ how: "copied", ok: false }),
			}),
		),
)

/** Tools not offered yet: pictures and the pointer for presenting come with their own pieces. */
const LEFT_OUT: ReadonlyArray<CanvasTool> = ["image", "laser"]

/** What an arrange button asks, as the canvas's own command. */
const COMMANDS: Partial<Record<ArrangeAction, CanvasCommand>> = {
	back: "back",
	backward: "backward",
	forward: "forward",
	front: "front",
	duplicate: "duplicate",
	delete: "delete",
	group: "group",
	ungroup: "ungroup",
	lock: "lock",
}

/** A pick in the look's panel, as the panel says it. */
const Pick = Schema.Union([
	Schema.TaggedStruct("stroke", { color: Schema.String }),
	Schema.TaggedStruct("background", { color: Schema.NullOr(Schema.String) }),
	Schema.TaggedStruct("fillStyle", { fillStyle: FillStyle }),
	Schema.TaggedStruct("strokeWidth", { width: Schema.Finite }),
	Schema.TaggedStruct("dash", { dash: DrawStyle.fields.dash }),
	Schema.TaggedStruct("font", { font: Schema.String }),
	Schema.TaggedStruct("fontSize", { size: Schema.Finite }),
	Schema.TaggedStruct("route", { route: DrawStyle.fields.route }),
	Schema.TaggedStruct("startHead", { head: ArrowHead }),
	Schema.TaggedStruct("endHead", { head: ArrowHead }),
	Schema.TaggedStruct("sticky", { color: Schema.String }),
	Schema.TaggedStruct("opacity", { opacity: Schema.Finite }),
])

/** What an arrange button asks. */
const Arrange = Schema.Literals([
	"back",
	"backward",
	"forward",
	"front",
	"left",
	"hcenter",
	"right",
	"top",
	"vcenter",
	"bottom",
	"distribute-x",
	"distribute-y",
	"duplicate",
	"delete",
	"group",
	"ungroup",
	"lock",
	"library",
])

const BoardMessage = UiSchema.TaggedEnum({
	RequestedCanvas: { event: CanvasViewportEvents },
	PickedTool: { tool: CanvasTool },
	ToggledToolLock: {},
	PickedStyle: { pick: Pick, group: Schema.optional(Schema.String) },
	PickedArrange: { action: Arrange },
	ClickedUndo: {},
	/** a picture of the board asked for: a file, or on the clipboard */
	ClickedPicture: { how: Schema.Literals(["saved", "copied"]) },
	Pictured: { how: Schema.Literals(["saved", "copied"]), ok: Schema.Boolean },
	ClickedRedo: {},
	/** the board's scene, read again */
	Told: {},
})

export const BoardEvents = UiSchema.TaggedEnum({
	/** where this person points on the board, in its own measure; null off it */
	Pointed: { at: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })) },
	/** a picture of the board was saved or copied, or could not be */
	Pictured: { how: Schema.Literals(["saved", "copied"]), ok: Schema.Boolean },
	/** one step of this person's, as the changes that make it on the board */
	Changed: { changes: Schema.Array(Schema.Json) },
})

const styles = stylex.create({
	root: { position: "relative", flex: 1, minHeight: 0, minWidth: 0, height: "100%" },
	canvas: { position: "absolute", inset: 0, display: "flex" },
	tools: {
		position: "absolute",
		insetBlockStart: 12,
		insetInlineStart: "50%",
		transform: "translateX(-50%)",
		maxWidth: "calc(100% - 24px)",
	},
	look: {
		position: "absolute",
		insetBlockStart: 68,
		insetInlineStart: 12,
		maxHeight: "calc(100% - 140px)",
		overflow: "auto",
	},
	steps: { position: "absolute", insetBlockEnd: 12, insetInlineStart: 12 },
	picture: { position: "absolute", insetBlockStart: 12, insetInlineEnd: 12 },
})

export const Board = Html.component({
	name: "WhiteboardBoard",
	props: Schema.Struct({
		/** the whiteboard's name, for the canvas's own */
		label: Schema.String,
		/** the board's scene, bottom to top, and the count it was read at */
		shapes: Schema.Array(Shape),
		mark: Schema.Finite,
		/** changes of this person's are on their way: the board's scene waits for them */
		sending: Schema.Boolean,
		/** the others here, each where they point */
		peers: Schema.Array(CanvasPeer),
		/** it can be looked at and not changed */
		locked: Schema.Boolean,
		/** what the ids of shapes made here start with: this person's, on this page */
		prefix: Schema.String,
	}),
	model: Schema.Struct({
		canvas: CanvasState,
		/** the look new shapes take */
		style: DrawStyle,
		/** a tool stays picked after drawing with it */
		toolLocked: Schema.Boolean,
		clipboard: CanvasClipboard,
		/** the board's count this scene was last taken from */
		mark: Schema.Finite,
	}),
	message: BoardMessage,
	events: BoardEvents,
}).make({
	init: ({ props }) => ({
		canvas: canvasState(props.shapes),
		style: boardStyle,
		toolLocked: false,
		clipboard: { shapes: [], pastes: 0 },
		mark: props.mark,
	}),
	// each tool's digit, as its button says; in a text field a digit is typed
	subscriptions: ($) =>
		$.props.locked
			? []
			: [
					HtmlSubscription.shortcuts(
						boardTools.flatMap((each) =>
							each.digit === undefined || LEFT_OUT.includes(each.tool)
								? []
								: [{ key: each.digit, message: BoardMessage.PickedTool({ tool: each.tool }) }],
						),
					),
				],
	onPropsChange: (props, previous) =>
		props.mark !== previous.mark || props.sending !== previous.sending
			? BoardMessage.Told()
			: undefined,
	update: ($, message) => {
		const m = $.model
		// a step taken: kept here, and said as what changed
		const stepped = (canvas: CanvasState, more: Partial<typeof m> = {}) => {
			const changes = changesBetween(m.canvas.shapes, canvas.shapes)
			const next = $.evolve({ ...more, canvas })
			return changes.length === 0
				? next
				: next.emit(BoardEvents.Changed({ changes: [...forBoard(changes)] }))
		}
		const prefix = `${$.props.prefix}-${m.canvas.made}`
		return BoardMessage.match(message, {
			// what is picked, or the whole board when nothing is; on white, as ink is drawn for
			ClickedPicture: ({ how }) => {
				const { shapes, selection } = $.model.canvas
				const out = sceneToSvg(
					shapes,
					{ sketch: true, background: "#FFFFFF", padding: 24 },
					selection.length === 0 ? undefined : selection,
				)
				if (out === null) {
					return $.model
				}
				const picture = { svg: out.svg, w: out.w, h: out.h, scale: 2 }
				return $.set($.model).run(
					how === "saved"
						? SavePicture.make({ ...picture, file: `${fileName($.props.label)}.png` })
						: CopyPicture.make(picture),
				)
			},
			Pictured: ({ how, ok }) => $.set($.model).emit(BoardEvents.Pictured({ how, ok })),
			// the board's scene replaces this one when nothing of this person's is on its way; the
			// undo steps stay, each a whole scene as it was
			Told: () =>
				$.props.sending || $.props.mark === m.mark
					? m
					: $.evolve({
							mark: $.props.mark,
							canvas: {
								...m.canvas,
								shapes: $.props.shapes,
								selection: m.canvas.selection.filter((id) =>
									$.props.shapes.some((shape) => shape.id === id),
								),
							},
						}),
			RequestedCanvas: ({ event }) => {
				switch (event._tag) {
					case "RequestedSelect":
						return $.evolve({ canvas: { ...m.canvas, selection: [...event.ids] } })
					case "RequestedTool":
						// a locked tool stays picked after drawing
						return m.toolLocked && event.tool === "select" && m.canvas.tool !== "select"
							? m
							: $.evolve({ canvas: { ...m.canvas, tool: event.tool } })
					case "MovedPointer":
						return $.set(m).emit(BoardEvents.Pointed({ at: { x: event.x, y: event.y } }))
					case "LeftPointer":
						return $.set(m).emit(BoardEvents.Pointed({ at: null }))
					case "RequestedCopy":
						return $.evolve({ clipboard: copyShapes(m.canvas.shapes, event.ids) })
					case "RequestedCut":
						return $.props.locked
							? m
							: stepped(
									commandCanvas({ ...m.canvas, selection: [...event.ids] }, "delete", prefix),
									{ clipboard: copyShapes(m.canvas.shapes, event.ids) },
								)
					case "RequestedPaste": {
						if ($.props.locked) {
							return m
						}
						const pasted = pasteCanvas(
							m.canvas,
							event.shapes === undefined ? m.clipboard : { shapes: event.shapes, pastes: 0 },
							prefix,
						)
						return stepped(
							pasted.canvas,
							event.shapes === undefined ? { clipboard: pasted.clipboard } : {},
						)
					}
					case "RequestedChange":
					case "RequestedCommand":
					case "RequestedUndo":
					case "RequestedRedo":
						return $.props.locked ? m : stepped(answerCanvas(m.canvas, event, prefix))
					default:
						return m
				}
			},
			PickedTool: ({ tool }) => $.evolve({ canvas: { ...m.canvas, tool } }),
			ToggledToolLock: () => $.evolve({ toolLocked: !m.toolLocked }),
			PickedStyle: ({ pick, group }) => {
				const result = applyPick(m.style, m.canvas.shapes, m.canvas.selection, pick)
				return result.changes.length === 0 || $.props.locked
					? $.evolve({ style: result.style })
					: stepped(changeCanvas(m.canvas, result.changes, group === undefined ? {} : { group }), {
							style: result.style,
						})
			},
			PickedArrange: ({ action }) => {
				const ids = m.canvas.selection
				if (ids.length === 0 || $.props.locked) {
					return m
				}
				const command = COMMANDS[action]
				if (command !== undefined) {
					return stepped(commandCanvas(m.canvas, command, prefix))
				}
				if (action === "distribute-x" || action === "distribute-y") {
					return stepped(
						changeCanvas(
							m.canvas,
							distributeChanges(m.canvas.shapes, ids, action === "distribute-x" ? "x" : "y"),
						),
					)
				}
				return Schema.is(AlignEdge)(action)
					? stepped(changeCanvas(m.canvas, alignChanges(m.canvas.shapes, ids, action)))
					: m
			},
			ClickedUndo: () => stepped(answerCanvas(m.canvas, { _tag: "RequestedUndo" }, prefix)),
			ClickedRedo: () => stepped(answerCanvas(m.canvas, { _tag: "RequestedRedo" }, prefix)),
		})
	},
	view: (h, m) => {
		const { locked } = h.props
		const tool = Schema.is(CanvasTool)(m.canvas.tool) ? m.canvas.tool : "select"
		const index = indexScene(m.canvas.shapes)
		const selected = m.canvas.selection.flatMap((id) => {
			const shape = index.byId.get(id)
			return shape === undefined ? [] : [shape]
		})
		const rows = styleRows(tool, selected)
		const step = (label: string, icon: IconName, message: typeof BoardMessage.Type, off: boolean) =>
			h.button
				.key(label)
				.attrs({ type: "button", "aria-label": label, title: label, ...sx(chrome.icon) })
				.disabled(off)
				.on("click", message)
				.children(Icon(h, icon))
		return h.div.attrs(sx(styles.root)).children(
			h.div.attrs(sx(styles.canvas)).children(
				CanvasViewport(h, {
					key: "canvas",
					props: {
						label: h.props.label,
						shapes: m.canvas.shapes,
						selection: m.canvas.selection,
						tool,
						can: locked ? [] : ["edit"],
						peers: h.props.peers,
						reportPointer: true,
						drawStyle: m.style,
						sketch: true,
						background: "dots",
						minimap: false,
						// the bars float over the board: fitting keeps clear of them
						insets: { top: 64, bottom: 60, left: 12, right: 12 },
						idPrefix: h.props.prefix,
					},
					onEmit: (event) => BoardMessage.RequestedCanvas({ event }),
				}),
			),
			!locked &&
				BoardToolbar(h, {
					tool,
					locked: m.toolLocked,
					onToolChange: (picked) => BoardMessage.PickedTool({ tool: picked }),
					onLock: BoardMessage.ToggledToolLock(),
					// pictures and the pointer for presenting come with their own pieces
					without: LEFT_OUT,
					style: styles.tools,
				}),
			!locked &&
				rows.any &&
				(tool === "select" ? selected.length > 0 : DRAWS.has(tool)) &&
				BoardStylePanel(h, {
					value: styleOf(m.style, selected),
					rows,
					selected: topmost(index, m.canvas.selection).length,
					grouped: selected.some((shape) => shape.kind === "group" || shape.kind === "frame"),
					locked: selected.length > 0 && selected.every((shape) => shape.locked === true),
					onChange: (pick, group) =>
						BoardMessage.PickedStyle({ pick, ...(group === undefined ? {} : { group }) }),
					onArrange: (action) => BoardMessage.PickedArrange({ action }),
					style: styles.look,
				}),
			!locked &&
				h.div
					.attrs({ role: "group", "aria-label": "Steps", ...sx(chrome.island, styles.steps) })
					.children(
						step("Undo", "undo", BoardMessage.ClickedUndo(), !canUndo(m.canvas.history)),
						step("Redo", "redo", BoardMessage.ClickedRedo(), !canRedo(m.canvas.history)),
					),
			// a picture of what is picked, or of the whole board: there for anyone who can see it
			h.div
				.attrs({ role: "group", "aria-label": "Picture", ...sx(chrome.island, styles.picture) })
				.children(
					step(
						"Save as picture",
						"download",
						BoardMessage.ClickedPicture({ how: "saved" }),
						m.canvas.shapes.length === 0,
					),
					step(
						"Copy as picture",
						"duplicate",
						BoardMessage.ClickedPicture({ how: "copied" }),
						m.canvas.shapes.length === 0,
					),
				),
		)
	},
})
