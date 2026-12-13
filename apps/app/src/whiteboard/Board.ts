import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html"
import { fileSrc } from "../doc/Pictures.ts"
import { AttachFiles, failureText } from "../Kira.ts"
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
import {
	canRedo,
	canUndo,
	emptyHistory,
	storeImages,
} from "../ui/uicontext/components/canvas/History.ts"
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
	CanvasPin,
	CanvasTool,
	CanvasViewport,
	CanvasViewportEvents,
	DrawStyle,
} from "../ui/uicontext/components/canvas/Viewport.ts"
import { sx, visuallyHidden } from "../ui/uicontext/components/Sx.ts"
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

/** A picture about to be placed: `uploading` while `src` is still where the browser holds it. */
const Placing = Schema.Struct({
	src: Schema.String,
	w: Schema.Finite,
	h: Schema.Finite,
	uploading: Schema.optional(Schema.Boolean),
})

/** The shapes the board is told of: one still drawn from a local preview waits for its address. */
const settled = (shapes: ReadonlyArray<Shape>) => shapes.filter((shape) => shape.uploading !== true)

const PictureInput = Html.ref("WhiteboardBoard.picture", "input")

/** Keeps a picture with the whiteboard and answers where it is kept. */
const storePicture = (
	id: string,
	file: { readonly name: string; readonly type: string; readonly uri: string },
) =>
	AttachFiles.make({ homeType: "doc", home: id, files: [file] }).pipe(
		Command.match({
			onSuccess: (stored) =>
				BoardMessage.Stored({ preview: file.uri, file: stored[0]?.id ?? null, reason: null }),
			onFailure: (failure) =>
				BoardMessage.Stored({ preview: file.uri, file: null, reason: failureText(failure) }),
		}),
	)

/** Opens a picture to learn its own size. */
const MeasurePicture = Command.make(
	"whiteboard/MeasurePicture",
	{ args: { name: Schema.String, type: Schema.String, uri: Schema.String } },
	(args) =>
		Effect.callback<typeof BoardMessage.Type>((resume) => {
			const image = new Image()
			image.addEventListener("load", () =>
				resume(
					Effect.succeed(
						BoardMessage.ReadPicture({
							...args,
							size: { w: image.naturalWidth || 320, h: image.naturalHeight || 240 },
						}),
					),
				),
			)
			image.addEventListener("error", () =>
				resume(Effect.succeed(BoardMessage.ReadPicture({ ...args, size: null }))),
			)
			image.src = args.uri
		}),
)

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

/** Tools not offered yet: the pointer for presenting comes with its own piece. */
const LEFT_OUT: ReadonlyArray<CanvasTool> = ["laser"]

/** A picture's size on the board: its own, brought down to fit a comfortable box. */
const fitted = (size: { readonly w: number; readonly h: number }) => {
	const by = Math.min(1, 640 / size.w, 480 / size.h)
	return { w: Math.max(1, Math.round(size.w * by)), h: Math.max(1, Math.round(size.h * by)) }
}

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
	/** a picture chosen for the image tool, where the browser holds it */
	PickedPicture: { name: Schema.String, type: Schema.String, uri: Schema.String },
	/** that picture's own size, or that it could not be opened */
	ReadPicture: {
		name: Schema.String,
		type: Schema.String,
		uri: Schema.String,
		size: Schema.NullOr(Schema.Struct({ w: Schema.Finite, h: Schema.Finite })),
	},
	/** a picture was kept with the whiteboard, or could not be */
	Stored: {
		preview: Schema.String,
		file: Schema.NullOr(Schema.String),
		reason: Schema.NullOr(Schema.String),
	},
	Opened: {},
	/** a picture of the board asked for: a file, or on the clipboard */
	ClickedPicture: { how: Schema.Literals(["saved", "copied"]) },
	Pictured: { how: Schema.Literals(["saved", "copied"]), ok: Schema.Boolean },
	ClickedRedo: {},
	/** the board's scene, read again */
	Told: {},
	/** a shape was asked for from outside: it is picked */
	Shown: { id: Schema.String },
})

export const BoardEvents = UiSchema.TaggedEnum({
	/** where this person points on the board, in its own measure; null off it */
	Pointed: { at: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })) },
	/** a picture of the board was saved or copied, or could not be */
	Pictured: { how: Schema.Literals(["saved", "copied"]), ok: Schema.Boolean },
	/** a picture could not be put on the board, and why */
	Refused: { reason: Schema.String },
	/** the shapes picked changed */
	Selected: { ids: Schema.Array(Schema.String) },
	/** a comment's pin was pressed */
	OpenedPin: { id: Schema.String },
	/** one step of this person's, as the changes that make it on the board */
	Changed: { changes: Schema.Array(Schema.Json) },
})

const NARROW = "@media (max-width: 639px)"

const styles = stylex.create({
	root: { position: "relative", flex: 1, minHeight: 0, minWidth: 0, height: "100%" },
	canvas: { position: "absolute", inset: 0, display: "flex" },
	tools: {
		position: "absolute",
		insetBlockStart: 12,
		insetInlineStart: "50%",
		transform: "translateX(-50%)",
		maxWidth: "calc(100% - 24px)",
		// a narrow screen: the bar keeps every tool and slides under the finger
		overflowX: { default: "visible", [NARROW]: "auto" },
		scrollbarWidth: "none",
	},
	look: {
		position: "absolute",
		insetBlockStart: 68,
		insetInlineStart: 12,
		// a narrow screen: the look takes the top of the canvas at most, and scrolls
		maxHeight: { default: "calc(100% - 140px)", [NARROW]: "38%" },
		overflow: "auto",
	},
	steps: { position: "absolute", insetBlockEnd: 12, insetInlineStart: 12 },
	// beside the tools; on a narrow screen the tools take the top, so it sits at the bottom
	picture: {
		position: "absolute",
		insetBlockStart: { default: 12, [NARROW]: "auto" },
		insetBlockEnd: { default: "auto", [NARROW]: 12 },
		insetInlineEnd: { default: 12, [NARROW]: "auto" },
		insetInlineStart: { default: "auto", [NARROW]: 108 },
	},
})

export const Board = Html.component({
	name: "WhiteboardBoard",
	props: Schema.Struct({
		/** the whiteboard: where its pictures are kept */
		id: Schema.String,
		/** the whiteboard's name, for the canvas's own */
		label: Schema.String,
		/** the board's scene, bottom to top, and the count it was read at */
		shapes: Schema.Array(Shape),
		mark: Schema.Finite,
		/** changes of this person's are on their way: the board's scene waits for them */
		sending: Schema.Boolean,
		/** the open comments, each pinned where its shape is */
		pins: Schema.Array(CanvasPin),
		/** the others here, each where they point */
		peers: Schema.Array(CanvasPeer),
		/** it can be looked at and not changed */
		locked: Schema.Boolean,
		/** a shape to pick and bring into view: its id, a colon, and a count that asks again */
		shown: Schema.NullOr(Schema.String),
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
		/** the picture the image tool is about to place, at its own size */
		image: Schema.NullOr(Placing),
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
		image: null,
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
			: props.shown !== previous.shown && props.shown !== null
				? BoardMessage.Shown({ id: props.shown.split(":")[0] ?? "" })
				: undefined,
	update: ($, message) => {
		const m = $.model
		// a step taken: kept here, and said as what changed
		const stepped = (canvas: CanvasState, more: Partial<typeof m> = {}) => {
			const changes = changesBetween(settled(m.canvas.shapes), settled(canvas.shapes))
			const moved =
				canvas.selection.length !== m.canvas.selection.length ||
				canvas.selection.some((id, at) => id !== m.canvas.selection[at])
			const kept = $.evolve({ ...more, canvas })
			const next = moved ? kept.emit(BoardEvents.Selected({ ids: [...canvas.selection] })) : kept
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
			Shown: ({ id }) =>
				m.canvas.shapes.some((shape) => shape.id === id)
					? $.evolve({ canvas: { ...m.canvas, selection: [id], tool: "select" } }).emit(
							BoardEvents.Selected({ ids: [id] }),
						)
					: m,
			// the board's scene replaces this one when nothing of this person's is on its way. An
			// undo step is a whole scene as it was: once someone else has changed the board, going
			// back to one would take their work away, so the steps are let go then
			Told: () =>
				$.props.sending || $.props.mark === m.mark
					? m
					: $.evolve({
							mark: $.props.mark,
							canvas: {
								...m.canvas,
								history:
									changesBetween(settled(m.canvas.shapes), $.props.shapes).length === 0
										? m.canvas.history
										: emptyHistory,
								// a picture still on its way here is not the board's yet: it stays
								shapes: [
									...$.props.shapes,
									...m.canvas.shapes.filter((shape) => shape.uploading === true),
								],
								selection: m.canvas.selection.filter((id) =>
									$.props.shapes.some((shape) => shape.id === id),
								),
							},
						}),
			RequestedCanvas: ({ event }) => {
				switch (event._tag) {
					case "RequestedSelect":
						return $.evolve({ canvas: { ...m.canvas, selection: [...event.ids] } }).emit(
							BoardEvents.Selected({ ids: [...event.ids] }),
						)
					case "RequestedOpenPin":
						return $.set(m).emit(BoardEvents.OpenedPin({ id: event.id }))
					case "RequestedTool":
						// a locked tool stays picked after drawing
						return m.toolLocked && event.tool === "select" && m.canvas.tool !== "select"
							? m
							: $.evolve({ canvas: { ...m.canvas, tool: event.tool } })
					case "MovedPointer":
						return $.set(m).emit(BoardEvents.Pointed({ at: { x: event.x, y: event.y } }))
					case "LeftPointer":
						return $.set(m).emit(BoardEvents.Pointed({ at: null }))
					case "RequestedUpload":
						return $.props.locked
							? m
							: $.set(m).run(
									storePicture($.props.id, {
										name: event.name,
										type: event.type,
										uri: event.preview,
									}),
								)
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
					case "RequestedChange": {
						if ($.props.locked) {
							return m
						}
						const canvas = answerCanvas(m.canvas, event, prefix)
						// the image tool places one picture, then hands back to select
						const placed =
							m.canvas.tool === "image" && canvas.shapes.length > m.canvas.shapes.length
						return stepped(
							placed ? { ...canvas, tool: "select" } : canvas,
							placed ? { image: null } : {},
						)
					}
					case "RequestedCommand":
					case "RequestedUndo":
					case "RequestedRedo":
						return $.props.locked ? m : stepped(answerCanvas(m.canvas, event, prefix))
					default:
						return m
				}
			},
			// the image tool first asks which picture
			PickedTool: ({ tool }) =>
				tool === "image" && m.image === null
					? $.set(m).run(HtmlCommand.showPicker(PictureInput, () => BoardMessage.Opened()))
					: $.evolve({ canvas: { ...m.canvas, tool } }),
			Opened: () => m,
			PickedPicture: (picked) =>
				picked.type.startsWith("image/")
					? $.set(m).run(MeasurePicture.make(picked))
					: $.set(m).emit(BoardEvents.Refused({ reason: "Only a picture can be put here." })),
			ReadPicture: ({ name, type, uri, size }) =>
				size === null
					? $.set(m).emit(
							BoardEvents.Refused({ reason: "That file isn't a picture this browser can open." }),
						)
					: $.evolve({
							image: { src: uri, ...fitted(size), uploading: true },
							canvas: { ...m.canvas, tool: "image" },
						}).run(storePicture($.props.id, { name, type, uri })),
			Stored: ({ preview, file, reason }) => {
				if (file === null) {
					// it never reached the board: it goes from here too
					const kept = m.canvas.shapes.filter(
						(shape) => !(shape.uploading === true && shape.src === preview),
					)
					return $.evolve({
						image: m.image?.src === preview ? null : m.image,
						canvas: {
							...m.canvas,
							shapes: kept,
							selection: m.canvas.selection.filter((id) => kept.some((shape) => shape.id === id)),
							tool: m.image?.src === preview ? "select" : m.canvas.tool,
						},
					}).emit(BoardEvents.Refused({ reason: reason ?? "The picture couldn't be kept." }))
				}
				const src = fileSrc(file)
				// the address takes the preview's place, in the undo steps too; it is not a step
				return stepped(storeImages(m.canvas, new Map([[preview, src]])), {
					image: m.image?.src === preview ? { src, w: m.image.w, h: m.image.h } : m.image,
				})
			},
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
						pins: h.props.pins,
						reveal: h.props.shown,
						uploads: true,
						image: m.image,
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
			!locked &&
				h.input
					.key("picture")
					.ref(PictureInput)
					.attrs({
						type: "file",
						accept: "image/*",
						tabindex: "-1",
						"aria-label": "Add a picture",
						...sx(visuallyHidden),
					})
					.value("")
					.on("change", ({ files }) => {
						const [file] = files
						return file === undefined
							? undefined
							: BoardMessage.PickedPicture({
									name: file.name,
									type: file.type,
									uri: URL.createObjectURL(file),
								})
					}),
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
