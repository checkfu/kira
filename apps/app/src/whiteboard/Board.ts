import { Effect, Queue, Schema, Stream } from "effect"
import { Command, Mount, Subscription } from "effect/ui"
import { Html, HtmlCommand, HtmlKeyboard, HtmlSubscription } from "effect/ui/html"
import { placeKept } from "../Drawn.ts"
import { shownShapes } from "./ShownShapes.ts"
import { fileSrc } from "../doc/Pictures.ts"
import { AddLibraryItem, failureText } from "../Kira.ts"
import * as stylex from "@stylexjs/stylex"
import { Button } from "../ui/uicontext/components/Button.ts"
import { color, density, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import {
	ContextMenu,
	contextMenuClosed,
	ContextMenuState,
} from "../ui/uicontext/components/ContextMenu.ts"
import {
	answerCanvas,
	CanvasClipboard,
	CanvasState,
	canvasState,
	changeCanvas,
	commandCanvas,
	clipboardWith,
	copyShapes,
	pasteCanvas,
} from "../ui/uicontext/components/canvas/Editor.ts"
import {
	canRedo,
	canUndo,
	carriedOver,
	storedShapes,
	storeImages,
} from "../ui/uicontext/components/canvas/History.ts"
import { PasteAsk } from "../ui/uicontext/components/canvas/PasteAsk.ts"
import type { CanvasCommand } from "../ui/uicontext/components/canvas/Scene.ts"
import {
	AlignEdge,
	alignChanges,
	distributeChanges,
	indexScene,
	patch,
	settle,
	Shape,
	topmost,
} from "../ui/uicontext/components/canvas/Scene.ts"
import {
	CanvasPeer,
	CanvasPin,
	CanvasTool,
	CanvasViewport,
	DrawStyle,
} from "../ui/uicontext/components/canvas/Viewport.ts"
import { sx, visuallyHidden } from "../ui/uicontext/components/Sx.ts"
import { chrome } from "../ui/uicontext/components/whiteboard/chrome.ts"
import { Icon } from "../ui/uicontext/components/whiteboard/icons.ts"
import type { IconName } from "../ui/uicontext/components/whiteboard/icons.ts"
import { customColors, PALETTE_KEYS } from "../ui/uicontext/components/whiteboard/palette.ts"
import {
	applyPick,
	boardStyle,
	nextRoute,
	styleOf,
	styleRows,
	styleTargets,
} from "../ui/uicontext/components/whiteboard/style.ts"
import { clearOfLook, lookCovers } from "./LookRoom.ts"
import { BoardStylePanel } from "../ui/uicontext/components/whiteboard/StylePanel.ts"
import {
	BoardToolbar,
	boardTools,
	ToolButton,
} from "../ui/uicontext/components/whiteboard/Toolbar.ts"
import { offered } from "./Offered.ts"
import { fontsArrive, inBoardFonts } from "./BoardFonts.ts"
import { forClipboard, KeepCopy, steppedAside } from "./BoardClipboard.ts"
import { hiddenIds, lockedIds } from "./Locks.ts"
import { CELL, Choices, FIRST, KeepChoices, ReadChoices } from "./Choices.ts"
import type { SomeChoices } from "./Choices.ts"
import { BoardEvents, BoardMessage, COMMANDS, LookPick, Screen } from "./BoardMessages.ts"
import {
	CopyPicture,
	CopySvg,
	dataIn,
	fileName,
	MeasurePicture,
	drawingOf,
	PLAIN,
	SavePicture,
	storePicture,
	waiting,
} from "./BoardPictures.ts"
import { OpenFile, SaveBoard } from "./BoardFiles.ts"
import { lookKeyOf, lookOf, withLook } from "./Look.ts"
import { modeKeyOf } from "./ModeKey.ts"
import { isPictureKey } from "./PictureKey.ts"
import { FindBar, FindField } from "./FindBar.ts"
import { Finding, foundAt, matchesOf, NOTHING_SOUGHT, steppedTo } from "./Finding.ts"
import { forLibrary } from "./ForLibrary.ts"
import { Library } from "./Library.ts"
import { LinkDialog } from "./LinkDialog.ts"
import { linkAddress } from "../ui/uicontext/components/canvas/ShapeLink.ts"
import { AskKeys } from "../KeysAsked.ts"
import { lineToEdit, pictureToCrop, menuEntries, menuMessage } from "./BoardMenu.ts"
import { ExportDialog } from "./ExportDialog.ts"
import { MainMenu } from "./MainMenu.ts"
import { ReadClipboard } from "./ReadClipboard.ts"
import { chosen, forCanvas, kept, Picture, refused, unplaced, waitsOn } from "./Picture.ts"
import { named, SheetName, sheetOf } from "./Sheets.ts"
import { alike, changesBetween, forBoard } from "./Sync.ts"
import { withTool } from "./Tools.ts"
import { Welcome } from "./Welcome.ts"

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

/** The shapes the board is told of: one still drawn from a local preview waits for its address. */
const settled = (shapes: ReadonlyArray<Shape>) => shapes.filter((shape) => shape.uploading !== true)

/** The board's scene as it is worked on here: in the fonts it goes by now, its words in place. */
const taken = (shapes: ReadonlyArray<Shape>) => settle(inBoardFonts(shapes))

const FileInput = Html.ref("WhiteboardBoard.file", "input")
const PictureInput = Html.ref("WhiteboardBoard.picture", "input")

const NARROW = "@media (max-width: 639px)"

/** Narrower than this, the board is a phone's. As NARROW says for the page. */
const PHONE_WIDTH = 640

/** Says whether the board is as narrow as a phone, as it resizes. */
export const MeasureWidth = Mount.makeStream("Board.MeasureWidth", {}, (node: HTMLElement) =>
	Stream.callback<boolean>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const observer = new ResizeObserver(() => {
					Queue.offerUnsafe(queue, node.getBoundingClientRect().width < PHONE_WIDTH)
				})
				observer.observe(node)
				return observer
			}),
			(observer) => Effect.sync(() => observer.disconnect()),
		),
	).pipe(
		Stream.changes,
		Stream.map((narrow) => BoardMessage.MeasuredWidth({ narrow })),
	),
)

const styles = stylex.create({
	root: { position: "relative", flex: 1, minHeight: 0, minWidth: 0, height: "100%" },
	canvas: { position: "absolute", inset: 0, display: "flex" },
	// a narrow screen: the canvas keeps its top for the zoom, so the tools take the bottom, under
	// the thumb, with the everyday ones in the bar and the rest in More
	tools: {
		position: "absolute",
		insetBlockStart: { default: 12, [NARROW]: "auto" },
		insetBlockEnd: { default: "auto", [NARROW]: 12 },
		insetInlineStart: "50%",
		transform: "translateX(-50%)",
		// on a wide screen the menu has the corner beside it
		maxWidth: { default: "calc(100% - 128px)", [NARROW]: "calc(100% - 24px)" },
		// narrower than its bar: it slides under the finger
		overflowX: "auto",
		scrollbarWidth: "none",
	},
	// the room the look has: on a wide screen from under the tools to clear of the steps, by the
	// gap it keeps from the tools; a narrow screen's is the half of the board just above the tools.
	// The panel is never taller than this room, and scrolls inside itself: a long look stays whole
	// on a short window. The room itself takes no pointer, so the board around the panel draws
	lookRoom: {
		position: "absolute",
		insetBlockStart: { default: 68, [NARROW]: "auto" },
		insetBlockEnd: { default: 80, [NARROW]: 64 },
		insetInlineStart: 12,
		insetInlineEnd: { default: "auto", [NARROW]: 12 },
		height: { default: "auto", [NARROW]: "50%" },
		display: "flex",
		flexDirection: "column",
		justifyContent: { default: "flex-start", [NARROW]: "flex-end" },
		zIndex: { default: "auto", [NARROW]: 1 },
		pointerEvents: "none",
	},
	// a narrow screen's look spans the screen, so each row of swatches stays one row
	look: {
		// this style is laid over the panel's own, so the wide width is said twice: keep it the same
		// as `panel` in ui/uicontext/components/whiteboard/StylePanel.ts (a row of colors)
		width: { default: 228, [NARROW]: "auto" },
	},
	// a long look's foot is a fade that stays at the bottom of what shows: over the rows still under
	// it, so a row cut there reads as more to come and not as hidden; and under the last row once
	// the look is at its end, where with the panel's own padding it is only room
	lookFoot: {
		"::after": {
			content: '""',
			position: "sticky",
			insetBlockEnd: 0,
			height: space.lg,
			// the rows' own gap above it is taken back: the foot is the room after the last row
			marginBlockStart: `calc(${space.lg} * -1)`,
			marginInline: `calc(${space.md} * -1)`,
			backgroundImage: `linear-gradient(to bottom, transparent, ${color.overlay})`,
			pointerEvents: "none",
		},
	},

	// a narrow screen: the tools take the bottom, so the steps sit just above them at the end,
	// under the thumb, and the top of the board stays clear
	steps: {
		position: "absolute",
		insetBlockEnd: { default: 12, [NARROW]: 80 },
		// after the zoom, which is two buttons and its level wide
		insetInlineStart: {
			default: `calc(${space.lg} * 2 + ${density.control} * 2 + 4.5rem)`,
			[NARROW]: "auto",
		},
		insetInlineEnd: { default: "auto", [NARROW]: 12 },
	},
	// a phone's look sheet lies over the bottom half of the board, the steps' place with it: while
	// it is open they sit at the top, so a look just tried can be undone without closing the sheet
	stepsOverSheet: {
		insetBlockEnd: { default: 12, [NARROW]: "auto" },
		insetBlockStart: { default: "auto", [NARROW]: 12 },
	},
	mainMenu: { position: "absolute", insetBlockStart: 12, insetInlineStart: 12 },
	help: { position: "absolute", insetBlockEnd: 12, insetInlineEnd: 12 },
	// beside the menu's button, across the board's top
	pictureNext: {
		position: "absolute",
		insetBlockStart: 12,
		insetInline: 72,
		minHeight: 44,
		margin: 0,
		display: "grid",
		placeItems: "center",
		textAlign: "center",
		fontSize: font.sm,
		color: color.muted,
		pointerEvents: "none",
	},
	modes: {
		position: "absolute",
		// a phone's tools are at the foot
		insetBlockEnd: { default: 12, [NARROW]: 80 },
		insetInlineEnd: 12,
		display: "flex",
		gap: space.sm,
	},
})

/** What an archived board still does by key: it is saved as a picture, and words are found on it. */
const ANY_BOARD = [
	{ key: "e", mod: true, shift: true, message: BoardMessage.OpenedExport() },
	// the browser's find sees none of a board's words
	{ key: "f", mod: true, shift: false, message: BoardMessage.OpenedFind() },
	// a link to the shapes picked, or to the board with none: an archived board can be linked to
	{ key: "l", mod: true, shift: false, message: BoardMessage.ClickedCopyLink() },
]
const ARCHIVED_KEYS = HtmlKeyboard.shortcuts(ANY_BOARD)

/**
 * Find from a text field of the board's own: its words being typed, or the find field. In a field
 * beside the board, a comment's, the key is the browser's.
 */
const FIND_TYPING = HtmlKeyboard.shortcuts([
	{
		key: "f",
		mod: true,
		shift: false,
		whileTyping: true,
		message: BoardMessage.OpenedFind(),
	},
])

/** Escape leaves zen mode. */
const LEAVE_ZEN = HtmlKeyboard.shortcuts([
	{ key: "Escape", message: BoardMessage.ToggledMode({ mode: "zen" }) },
])

/** Mod+K asks for the link of the one shape picked. */
const LINK_KEY = HtmlKeyboard.shortcuts([
	{ key: "k", mod: true, message: BoardMessage.OpenedLink() },
])

/** Each tool's digit, Q to keep the tool picked, and S and G for the colors. */
const BOARD_KEYS = HtmlKeyboard.shortcuts([
	...ANY_BOARD,
	...boardTools.flatMap((each) =>
		each.digit === undefined
			? []
			: [{ key: each.digit, message: BoardMessage.PickedTool({ tool: each.tool }) }],
	),
	{ key: "q", message: BoardMessage.ToggledToolLock() },
	...PALETTE_KEYS.map(({ key, opens }) => ({
		key,
		message: BoardMessage.PressedPaletteKey({ opens }),
	})),
])

// a copy just made, stepped aside from the shape it would cover: on it, it cannot be seen
const aside = (before: CanvasState, after: CanvasState): CanvasState => ({
	...after,
	shapes: steppedAside(before.shapes, after.shapes, after.selection),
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
		/** what the board is drawn on, by name; the plain sheet when left out */
		background: Schema.optional(Schema.String),
		/** changes of this person's are on their way: the board's scene waits for them */
		sending: Schema.Boolean,
		/** how many of this person's steps the board has refused: a new one takes its scene again */
		refused: Schema.optional(Schema.Int),
		/** the open comments, each pinned where its shape is */
		pins: Schema.Array(CanvasPin),
		/** the others here, each where they point */
		peers: Schema.Array(CanvasPeer),
		/** what to keep in view: the part of the board someone followed has on their screen */
		follow: Schema.optional(
			Schema.NullOr(
				Schema.Struct({
					x: Schema.Finite,
					y: Schema.Finite,
					w: Schema.optional(Schema.Finite),
					h: Schema.optional(Schema.Finite),
				}),
			),
		),
		/** it can be looked at and not changed */
		locked: Schema.Boolean,
		/** a shape to pick and bring into view: its id, a colon, and a count that asks again */
		shown: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({
		canvas: CanvasState,
		/** A fresh prefix whenever the canvas starts counting new shapes from zero. */
		prefix: Schema.String,
		/** the look new shapes take */
		style: DrawStyle,
		/** a tool stays picked after drawing with it */
		toolLocked: Schema.Boolean,
		/** a phone's or a wide one: a phone's bar keeps the everyday tools, and its look is a sheet */
		screen: Screen,
		/** what this person chose for every board: the grid, and what a drag selects */
		choices: Choices,
		clipboard: CanvasClipboard,
		/** the board's count this scene was last taken from */
		mark: Schema.Finite,
		/** what the board is drawn on, by name; a name this page doesn't know is kept as none */
		background: SheetName,
		/** the picture the image tool is about to place, at its own size */
		picture: Picture,
		upload: Schema.Int,
		/** the look copied with Mod+Alt+C, as the panel's picks that give it: Mod+Alt+V puts it on */
		look: Schema.optional(Schema.Array(LookPick)),
		/** how many times a pick changed what is picked: the canvas brings each pick clear of the look once */
		picks: Schema.Int,
		/** the shapes just made (drawn, pasted, copied), until the pick is of others: not brought clear of the look */
		fresh: Schema.Array(Schema.String),
		/** how many times each color key was pressed, for the look's panel to open its colors */
		asked: Schema.Struct({ stroke: Schema.Int, background: Schema.Int }),
		/** the line last asked to be opened, and how many times one was: the canvas acts on each once */
		editLine: Schema.NullOr(Schema.Struct({ id: Schema.String, ask: Schema.Int })),
		/** the picture last asked to be cropped, the same way */
		crop: Schema.NullOr(Schema.Struct({ id: Schema.String, ask: Schema.Int })),
		/** the dialog open over the board, one at a time: Export image, or the link field on the one shape picked */
		dialog: Schema.NullOr(Schema.Literals(["export", "link"])).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		/** what was last looked for on the board, and whether the find field is open */
		finding: Finding,
		/** the workspace's library is open beside the board */
		library: Schema.Boolean,
		/** only the board, its tools and its menu are shown */
		zen: Schema.Boolean,
		/** this person looks around and changes nothing, until they say otherwise */
		viewing: Schema.Boolean,
		/** the zoom last asked for in the main menu, and how many times one was: the canvas acts on each once */
		zoomTo: Schema.NullOr(Schema.Struct({ value: Schema.String, ask: Schema.Int })),
		/** the canvas's menu: for what is picked, or for the board when nothing is */
		menu: ContextMenuState,
		/** what the menu's Paste last read, for the canvas to put down */
		paste: Schema.optional(PasteAsk),
	}),
	message: BoardMessage,
	events: BoardEvents,
	// after Back, forward or a reload the canvas starts from the board's scene in its props: its
	// own undo steps and picked tool are not kept, which is the price of never showing unsent steps
	restore: false,
}).make({
	init: ({ props }) => ({
		canvas: canvasState(taken(props.shapes)),
		prefix: `s${crypto.randomUUID().slice(0, 8)}`,
		style: boardStyle,
		toolLocked: false,
		screen: Screen.Wide(),
		clipboard: { shapes: [], pastes: 0 },
		mark: props.mark,
		background: named(props.background),
		picture: Picture.None(),
		upload: 0,
		menu: contextMenuClosed,
		picks: 0,
		fresh: [],
		asked: { stroke: 0, background: 0 },
		editLine: null,
		crop: null,
		zoomTo: null,
		finding: NOTHING_SOUGHT,
		library: false,
		zen: false,
		viewing: false,
		dialog: null,
		choices: FIRST,
	}),
	// Mod+Shift+E exports an image, on an archived board too. Then each tool's digit, and Q to keep
	// the tool picked, as their buttons say; in a text field
	// they are typed. Mod+Alt+C and V copy a look and paste it, matched by the key's place
	subscriptions: ($) => [
		Subscription.make("WhiteboardBoard.fonts", "", () =>
			fontsArrive.pipe(Stream.map(() => BoardMessage.FontsArrived())),
		),
		// the shape asked for, as the board opens or later
		$.props.shown !== null &&
			Subscription.make("WhiteboardBoard.shown", $.props.shown, () =>
				Stream.make(BoardMessage.Shown({ ids: shownShapes($.props.shown).ids })),
			),
		// Mod+K on the one shape picked is its link's: heard first (capture) and cancelled, so the
		// workspace's search, which listens after it, never sees it. With nothing or several picked,
		// or on a locked board, this listens to nothing and the key is search's
		$.model.canvas.selection.length === 1 &&
			!$.props.locked &&
			!$.model.viewing &&
			HtmlSubscription.onDocument("keydown", LINK_KEY, { preventDefault: true, capture: true }),
		// in zen mode Escape first lets go of what is picked and of the tool, then leaves the mode.
		// Heard before the canvas hears it, so one press is never both
		$.model.zen &&
			!$.model.menu.open &&
			($.props.locked ||
				$.model.viewing ||
				($.model.canvas.selection.length === 0 &&
					($.model.canvas.tool === "select" || $.model.toolLocked))) &&
			HtmlSubscription.onDocument("keydown", LEAVE_ZEN, { capture: true }),
		HtmlSubscription.onDocument(
			"keydown",
			(payload) => {
				const mode = modeKeyOf(payload)
				if (mode !== undefined) {
					return BoardMessage.ToggledMode({ mode })
				}
				if ($.props.locked || $.model.viewing) {
					return ARCHIVED_KEYS(payload)
				}
				if (isPictureKey(payload)) {
					return BoardMessage.ClickedPicture({ way: "png" })
				}
				const look = lookKeyOf(payload)
				return look === undefined
					? BOARD_KEYS(payload)
					: look === "copy"
						? BoardMessage.PressedCopyLook()
						: BoardMessage.PressedPasteLook()
			},
			{ preventDefault: true },
		),
	],
	onPropsChange: (props, previous) =>
		props.refused !== previous.refused
			? BoardMessage.Refused()
			: props.mark !== previous.mark || props.sending !== previous.sending
				? BoardMessage.Told()
				: undefined,
	update: ($, message) => {
		const m = $.model
		// an archived board, and one in view mode, is looked at and not changed
		const still = $.props.locked || m.viewing
		// a step taken: kept here, and said as what changed
		const stepped = (
			canvas: CanvasState,
			more: Partial<typeof m> = {},
			command?: CanvasCommand,
		) => {
			const changes = changesBetween(settled(m.canvas.shapes), settled(canvas.shapes), command)
			const moved =
				canvas.selection.length !== m.canvas.selection.length ||
				canvas.selection.some((id, at) => id !== m.canvas.selection[at])
			const there = new Set(m.canvas.shapes.map((shape) => shape.id))
			const added = canvas.shapes.flatMap((shape) => (there.has(shape.id) ? [] : [shape.id]))
			// a drawn shape is made in one step and picked in the next
			const fresh =
				added.length > 0
					? added
					: moved
						? m.fresh.filter((id) => canvas.selection.includes(id))
						: m.fresh

			const kept = $.evolve({
				...more,
				canvas,
				fresh,
				...(moved && { picks: m.picks + 1 }),
			})
			const next = moved ? kept.emit(BoardEvents.Selected({ ids: [...canvas.selection] })) : kept
			return changes.length === 0
				? next
				: next.emit(BoardEvents.Changed({ changes: [...forBoard(changes)] }))
		}
		const prefix = `${m.prefix}-${m.canvas.made}`
		// the link on the one shape picked, one undo step; the field closes
		const linked = (address: string) => {
			const [id] = m.canvas.selection
			return still || id === undefined || m.canvas.selection.length !== 1
				? $.evolve({ dialog: null })
				: stepped(changeCanvas(m.canvas, [patch([{ id, patch: { link: address } }])]), {
						dialog: null,
					})
		}
		// what was just copied, on the system clipboard as well
		const out = (next: ReturnType<typeof stepped>, ids: ReadonlyArray<string>) => {
			const copy = forClipboard(m.canvas.shapes, ids, $.props.id, sheetOf(m.background))
			return copy === null ? next : next.run(KeepCopy.make(copy).pipe(Command.asNoop))
		}
		// what this person likes, for this board and their next ones
		const chose = (more: typeof SomeChoices.Type) => {
			const choices = { ...m.choices, ...more }
			return $.evolve({ choices }).run(KeepChoices.make({ choices }).pipe(Command.asNoop))
		}
		// the board's scene replaces the one here
		const takeBoard = () => {
			// settled as every step here is: the words in a shape are measured on this machine, and a
			// scene taken as it was kept would read as somebody's change to each of them
			const theirs = taken($.props.shapes)
			return $.evolve({
				mark: $.props.mark,
				background: named($.props.background),
				canvas: {
					...m.canvas,
					history: carriedOver(m.canvas.history, settled(m.canvas.shapes), theirs, alike),
					// a picture still on its way here is not the board's yet: it stays
					shapes: [...theirs, ...m.canvas.shapes.filter((shape) => shape.uploading === true)],
					selection: m.canvas.selection.filter((id) => theirs.some((shape) => shape.id === id)),
				},
			})
		}
		return BoardMessage.match(message, {
			// what is picked, or the whole board when nothing is
			ClickedPicture: ({ way }) => {
				const drawing = drawingOf(m.canvas.shapes, m.canvas.selection, PLAIN, sheetOf(m.background))
				return drawing === null
					? m
					: $.set(m).run(
							way === "svg" ? CopySvg.make({ svg: drawing.svg }) : CopyPicture.make(drawing),
						)
			},
			// the link field: for the one shape picked, unless the board is locked
			OpenedLink: () =>
				still || m.canvas.selection.length !== 1 ? m : $.evolve({ dialog: "link" }),
			ClosedLink: () => $.evolve({ dialog: (now) => (now === "link" ? null : now) }),
			ClickedCopyLink: () =>
				$.set(m).emit(BoardEvents.AskedLink({ shapes: [...m.canvas.selection] })),
			SavedLink: ({ address }) => linked(address),
			// no link is an empty one: a patch sets what it names
			RemovedLink: () => linked(""),
			// what was looked for last is picked, to go on with or to type over
			OpenedFind: () =>
				$.evolve({ finding: { ...m.finding, open: true, ask: m.finding.ask + 1 } }).run(
					HtmlCommand.focus(FindField, () => BoardMessage.ReadiedFind()),
					HtmlCommand.select(FindField, () => BoardMessage.ReadiedFind()),
				),
			ReadiedFind: () => m,
			TypedFind: ({ words }) =>
				$.evolve({ finding: { ...m.finding, words, at: 0, ask: m.finding.ask + 1 } }),
			SteppedFind: ({ by }) =>
				$.evolve({
					finding: steppedTo(m.finding, matchesOf(m.canvas.shapes, m.finding.words).length, by),
				}),
			ClosedFind: () => $.evolve({ finding: { ...m.finding, open: false } }),
			OpenedExport: () => (m.canvas.shapes.length === 0 ? m : $.evolve({ dialog: "export" })),
			ClosedExport: () => $.evolve({ dialog: (now) => (now === "export" ? null : now) }),
			Exported: ({ to, svg, w, h, scale }) =>
				$.evolve({ dialog: (now) => (now === "export" ? null : now) }).run(
					to === "clipboard"
						? CopyPicture.make({ svg, w, h, scale })
						: SavePicture.make({
								svg,
								w,
								h,
								scale,
								format: to,
								file: `${fileName($.props.label)}.${to}`,
							}),
				),
			ClickedSaveFile: () =>
				$.set(m).run(
					SaveBoard.make({ shapes: settled(m.canvas.shapes), name: fileName($.props.label) }),
				),
			ClickedOpenFile: () =>
				$.set(m).run(HtmlCommand.showPicker(FileInput, () => BoardMessage.Opened())),
			PickedFile: ({ file }) => $.set(m).run(OpenFile.make({ from: { _tag: "Picked", file } })),
			ReadFile: ({ shapes, said, at }) => {
				const next = $.evolve({
					paste: {
						ask: (m.paste?.ask ?? 0) + 1,
						what: { _tag: "Layers", shapes, outside: true, source: "a whiteboard", ...at },
					},
				})
				return said === null ? next : next.emit(BoardEvents.Noted({ ok: true, title: said }))
			},
			ClickedAddToLibrary: () => {
				const item = forLibrary(m.canvas.shapes, m.canvas.selection, $.props.id)
				return item === null || still
					? m
					: $.set(m).run(
							AddLibraryItem.make(item).pipe(
								Command.match({
									onSuccess: () =>
										BoardMessage.Noted({ ok: true, title: `Added ${item.name} to the library` }),
									onFailure: (failure) =>
										BoardMessage.Noted({ ok: false, title: failureText(failure) }),
								}),
							),
						)
			},
			ToggledLibrary: () => $.evolve({ library: !m.library }),
			// a copy in the middle of the view, as a file's shapes land; a phone's library lies over the
			// board, so it gets out of the way
			PickedItem: ({ shapes }) =>
				still
					? m
					: $.evolve({
							library: m.library && m.screen._tag === "Wide",
							paste: {
								ask: (m.paste?.ask ?? 0) + 1,
								what: { _tag: "Layers", shapes, outside: true },
							},
						}),
			Noted: ({ ok, title }) => $.set(m).emit(BoardEvents.Noted({ ok, title })),
			Pictured: ({ how, ok }) => $.set($.model).emit(BoardEvents.Pictured({ how, ok })),
			Shown: ({ ids }) => {
				const found = ids.filter((id) => m.canvas.shapes.some((shape) => shape.id === id))
				return found.length === 0
					? m
					: $.evolve({ canvas: { ...m.canvas, selection: found, tool: "select" } }).emit(
							BoardEvents.Selected({ ids: found }),
						)
			},
			// the board's scene replaces this one when nothing of this person's is on its way, and
			// what someone else changed is carried into every undo and redo step: going back or on
			// then keeps their work (History.carriedOver)
			Told: () => ($.props.sending || $.props.mark === m.mark ? m : takeBoard()),
			// the mark is not asked: after a refusal the board's count has not moved, but its scene
			// is still the one to show
			Refused: () => ($.props.sending ? m : takeBoard()),
			RequestedCanvas: ({ event }) => {
				switch (event._tag) {
					case "RequestedGrid":
						return chose({ grid: event.shown })
					case "UsedPen":
						return chose({ pen: "on" })
					case "RequestedSnap":
						return chose({ objects: event.on })
					case "RequestedSelect":
						return stepped({ ...m.canvas, selection: [...event.ids] })
					case "RequestedOpenPin":
						return $.set(m).emit(BoardEvents.OpenedPin({ id: event.id }))
					case "RequestedTool":
						// the arrow's letter pressed again goes on to the next type of arrow
						if (event.tool === "arrow" && m.canvas.tool === "arrow") {
							return $.evolve({ style: { ...m.style, route: nextRoute(m.style.route) } })
						}
						// the canvas has a letter for every tool it knows; one the bar does not show is
						// not picked. A locked tool stays picked after drawing
						return !offered(event.tool) ||
							(m.toolLocked && event.tool === "select" && m.canvas.tool !== "select")
							? m
							: stepped(withTool(m.canvas, event.tool))
					case "MovedPointer":
						return $.set(m).emit(
							BoardEvents.Pointed({ at: { x: event.x, y: event.y }, laser: event.laser }),
						)
					case "LeftPointer":
						return $.set(m).emit(BoardEvents.Pointed({ at: null, laser: false }))
					case "ShowedView":
						return $.set(m).emit(BoardEvents.Showed({ view: event.view, by: event.by }))
					case "LostDraft":
						return $.set(m).emit(BoardEvents.LostWords({ text: event.text }))
					case "RequestedUpload":
						return still
							? m
							: $.evolve({ upload: m.upload + 1 }).run(
									MeasurePicture.make({
										upload: m.upload,
										file: { name: event.name, type: event.type, uri: event.preview },
									}),
								)
					// a copy leaves the board too: it pastes in another one, and as a picture elsewhere
					case "RequestedCopy":
						return out($.evolve({ clipboard: copyShapes(m.canvas.shapes, event.ids) }), event.ids)
					case "RequestedCut":
						return still
							? m
							: out(
									stepped(
										commandCanvas({ ...m.canvas, selection: [...event.ids] }, "delete", prefix),
										{ clipboard: copyShapes(m.canvas.shapes, event.ids) },
									),
									event.ids,
								)
					case "RequestedPaste": {
						if (still) {
							return m
						}
						// the clipboard holding this board's own copy is that copy; another board's is its shapes
						const from = clipboardWith(m.clipboard, event.shapes)
						const own = from === m.clipboard
						// a picture that came as data is kept with the board first, as one dropped on it is
						const pictures = own ? [] : dataIn(from.shapes)
						const pasted = pasteCanvas(
							m.canvas,
							own ? from : { ...from, shapes: waiting(from.shapes) },
							prefix,
							event.at,
						)
						return stepped(
							aside(m.canvas, pasted.canvas),
							own ? { clipboard: pasted.clipboard } : {},
						).run(...pictures.map((picture) => storePicture($.props.id, picture)))
					}
					case "RequestedFile":
						return $.set(m).run(
							OpenFile.make({
								from: { _tag: "Dropped", uri: event.uri, at: { x: event.x, y: event.y } },
							}),
						)
					case "RequestedChange": {
						if (still) {
							return m
						}
						const canvas = answerCanvas(m.canvas, event, prefix)
						// the image tool places one picture, then hands back to select
						const placed =
							m.canvas.tool === "image" && canvas.shapes.length > m.canvas.shapes.length
						return stepped(
							placed ? { ...canvas, tool: "select" } : canvas,
							placed ? { picture: Picture.None() } : {},
						)
					}
					case "RequestedCommand":
						return still
							? m
							: event.command === "duplicate"
								? stepped(aside(m.canvas, answerCanvas(m.canvas, event, prefix)))
								: stepped(answerCanvas(m.canvas, event, prefix), {}, event.command)
					case "RequestedUndo":
					case "RequestedRedo":
						return still ? m : stepped(answerCanvas(m.canvas, event, prefix))
					// RequestedMenu among them: the menu opens from the area around the canvas, at the
					// pointer (ChangedMenu), for the pick the canvas asked for just before
					default:
						return m
				}
			},
			// with another tool picked a press is for drawing: a finger held still must not open it
			ChangedMenu: ({ menu }) => (menu.open && m.canvas.tool !== "select" ? m : $.evolve({ menu })),
			ClickedPaste: () => (still ? m : $.set(m).run(ReadClipboard.make({}))),
			ReadClipboard: ({ what }) =>
				$.evolve({ paste: { ask: (m.paste?.ask ?? 0) + 1, menu: true, what } }),
			// the image tool first asks which picture, and asks again when pressed while one waits
			PickedTool: ({ tool }) =>
				tool === "image" && (m.picture._tag === "None" || m.canvas.tool === "image")
					? $.set(m).run(HtmlCommand.showPicker(PictureInput, () => BoardMessage.Opened()))
					: stepped(withTool(m.canvas, tool)),
			Opened: () => m,
			PickedPicture: ({ file }) =>
				file.type.startsWith("image/")
					? $.evolve({ upload: m.upload + 1 }).run(MeasurePicture.make({ upload: m.upload, file }))
					: $.set(m).emit(BoardEvents.Refused({ reason: "Only a picture can be put here." })),
			ReadPicture: ({ name, type, uri, size, upload }) =>
				size === null
					? $.set(m).emit(
							BoardEvents.Refused({ reason: "That file isn't a picture this browser can open." }),
						)
					: (size === "placed"
							? $.set(m)
							: $.evolve({
									picture: chosen(uri, size),
									canvas: { ...m.canvas, tool: "image" },
								})
						).run(storePicture($.props.id, { name, type, uri }, upload)),
			Stored: ({ preview, file, reason, upload }) => {
				const release = upload === null ? [] : [Command.interrupt(MeasurePicture, { upload })]
				if (file === null) {
					// it never reached the board: it goes from here, and from the steps of undo
					return $.evolve({
						picture: refused(m.picture, preview),
						canvas: {
							...unplaced(m.canvas, preview),
							tool: waitsOn(m.picture, preview) ? "select" : m.canvas.tool,
						},
					})
						.run(...release)
						.emit(BoardEvents.Refused({ reason: reason ?? "The picture couldn't be kept." }))
				}
				const src = fileSrc(file)
				// the address takes the preview's place, in the undo steps too; it is not a step
				return stepped(storeImages(m.canvas, new Map([[preview, src]])), {
					picture: kept(m.picture, preview, src),
					// a copy made meanwhile is pasted from where it is kept too
					clipboard: {
						...m.clipboard,
						shapes: storedShapes(m.clipboard.shapes, new Map([[preview, src]])),
					},
				}).run(...release)
			},
			ToggledToolLock: () => $.evolve({ toolLocked: !m.toolLocked }),
			// a phone that stays a phone keeps its look as it was
			MeasuredWidth: ({ narrow }) =>
				narrow === (m.screen._tag === "Phone")
					? m
					: $.evolve({ screen: narrow ? Screen.Phone({ look: "away" }) : Screen.Wide() }),
			ToggledLook: () =>
				m.screen._tag === "Phone"
					? $.evolve({ screen: Screen.Phone({ look: m.screen.look === "open" ? "away" : "open" }) })
					: m,
			// a touch of the board is for the board: a phone's look gets out of its way
			TouchedBoard: () =>
				m.screen._tag === "Phone" && m.screen.look === "open"
					? $.evolve({ screen: Screen.Phone({ look: "away" }) })
					: m,
			ReadChoices: ({ choices }) => $.evolve({ choices }),
			Chose: ({ more }) => chose(more),
			// the board's own, so everyone's: sent as a step, and shown here at once
			PickedBackground: ({ background }) =>
				still || background === m.background
					? m
					: $.evolve({ background }).emit(
							BoardEvents.Changed({ changes: [{ _tag: "Background", background }] }),
						),
			ToggledMode: ({ mode }) =>
				mode === "zen"
					? $.evolve({ zen: !m.zen })
					: $.props.locked
						? m
						: $.evolve({
								viewing: !m.viewing,
								dialog: (now) => (now === "link" ? null : now),
							}),
			ClickedZoom: ({ value }) => $.evolve({ zoomTo: { value, ask: (m.zoomTo?.ask ?? 0) + 1 } }),
			ClickedHelp: () => $.set(m).run(AskKeys.make({}).pipe(Command.asNoop)),
			PressedPaletteKey: ({ opens }) =>
				$.evolve({ asked: { ...m.asked, [opens]: m.asked[opens] + 1 } }),
			// not a step: the same words in the same shapes, in the font they were always in. A shape that
			// grew to hold them in the font that stood in is fitted from the board's scene again: fitting
			// never makes one shorter. Not over steps still on their way, which that scene is without
			FontsArrived: () =>
				$.props.sending
					? $.evolve({ canvas: { ...m.canvas, shapes: settle(m.canvas.shapes) } })
					: takeBoard(),
			PickedStyle: ({ pick, group }) => {
				const result = applyPick(m.style, m.canvas.shapes, m.canvas.selection, pick)
				return result.changes.length === 0 || still
					? $.evolve({ style: result.style })
					: stepped(changeCanvas(m.canvas, result.changes, group === undefined ? {} : { group }), {
							style: result.style,
						})
			},
			// the look of the picked shape, as the panel shows it; nothing picked keeps what was copied
			PressedCopyLook: () => {
				const look = lookOf(m.style, m.canvas.shapes, m.canvas.selection)
				return look.length === 0 ? m : $.evolve({ look })
			},
			// every pick of the look, as the panel puts one on, in one step
			PressedPasteLook: () => {
				if (m.look === undefined || m.canvas.selection.length === 0 || still) {
					return m
				}
				const put = withLook(m.style, m.canvas.shapes, m.canvas.selection, m.look)
				return put.changes.length === 0
					? m
					: stepped(changeCanvas(m.canvas, put.changes), { style: put.style })
			},
			ClickedEditLine: () => {
				const line = lineToEdit(m.canvas.shapes, m.canvas.selection)
				return line === undefined || still
					? m
					: $.evolve({ editLine: { id: line, ask: (m.editLine?.ask ?? 0) + 1 } })
			},
			ClickedCrop: () => {
				const picture = pictureToCrop(m.canvas.shapes, m.canvas.selection)
				return picture === undefined || still
					? m
					: $.evolve({ crop: { id: picture, ask: (m.crop?.ask ?? 0) + 1 } })
			},
			PickedArrange: ({ action }) => {
				const ids = m.canvas.selection
				if (ids.length === 0 || still) {
					return m
				}
				const command = COMMANDS[action]
				if (command !== undefined) {
					return stepped(commandCanvas(m.canvas, command, prefix), {}, command)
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
			// a locked shape can't be picked, so nothing on it can offer to unlock it: this does,
			// for all of them, and picks them so the person sees which they were
			ClickedUnlockAll: () => {
				const locked = lockedIds(m.canvas.shapes)
				return locked.length === 0 || still
					? m
					: stepped(
							changeCanvas(
								m.canvas,
								[patch(locked.map((id) => ({ id, patch: { locked: false } })))],
								{ selection: locked },
							),
						)
			},
			// a hidden shape is not drawn, so it can't be picked to show it again: this shows them
			// all, and picks them so the person sees which they were
			ClickedShowHidden: () => {
				const hidden = hiddenIds(m.canvas.shapes)
				return hidden.length === 0 || still
					? m
					: stepped(
							changeCanvas(
								m.canvas,
								[patch(hidden.map((id) => ({ id, patch: { hidden: false } })))],
								{ selection: hidden },
							),
						)
			},
			ClickedRedo: () => stepped(answerCanvas(m.canvas, { _tag: "RequestedRedo" }, prefix)),
		})
	},
	view: (h, m) => {
		const locked = h.props.locked || m.viewing
		const picked = Schema.is(CanvasTool)(m.canvas.tool) ? m.canvas.tool : "select"
		// in view mode a drag moves around the board; the laser still points things out
		const tool = m.viewing && picked !== "laser" ? "hand" : picked
		const index = indexScene(m.canvas.shapes)
		const selected = m.canvas.selection.flatMap((id) => {
			const shape = index.byId.get(id)
			return shape === undefined ? [] : [shape]
		})
		// what a pick in the Style panel changes: the selection and the words its shapes hold
		const reached = styleTargets(m.canvas.shapes, m.canvas.selection)
		const rows = styleRows(tool, selected, reached)
		const phone = m.screen._tag === "Phone"
		// something picked that has a look to change
		// whatever is picked has a look sheet: a group has no look rows of its own, but its
		// opacity, its order and its actions (Ungroup among them) are there
		const styled = tool === "select" && selected.length > 0
		const sheetOpen = m.screen._tag === "Phone" && styled && m.screen.look === "open"
		// a wide screen keeps the look beside the board, for what is picked or what the tool will
		// draw; a phone's never covers the board: it is a sheet its person opens
		const lookShown =
			!locked &&
			!m.zen &&
			(rows.any || styled) &&
			(phone ? sheetOpen : tool === "select" ? selected.length > 0 : DRAWS.has(tool))
		const lookBeside = lookShown && !phone
		const onMenu = {
			shapes: m.canvas.shapes,
			selection: locked ? [] : m.canvas.selection,
			locked,
			look: m.look !== undefined,
			choices: m.choices,
		}
		const step = (
			label: string,
			icon: IconName,
			message: typeof BoardMessage.Type,
			off: boolean,
			title = label,
		) =>
			h.button
				.key(label)
				.attrs({ type: "button", "aria-label": label, title, ...sx(chrome.icon) })
				.disabled(off)
				.on("click", message)
				.children(Icon(h, icon))
		const matches = m.finding.open ? matchesOf(m.canvas.shapes, m.finding.words) : []
		const found = foundAt(m.finding, matches)
		// the canvas's keys (undo, Delete, the arrows) are heard with one of the bars focused too:
		// a tool just clicked would otherwise keep them until the canvas is pressed again
		return h.div
			.attrs({
				"data-canvas-keys": "",
				// zen: the frame's rail, sidebar and header step aside (frameAlone.stylex.ts)
				...(m.zen && { "data-frame-alone": "" }),
				...sx(styles.root),
			})
			.on(
				"keydown",
				(payload) => (payload.editable && m.dialog === null ? FIND_TYPING(payload) : undefined),
				{
					preventDefault: true,
				},
			)
			.onMount(MeasureWidth())
			.children(
				ContextMenu(h, {
					key: "menu",
					state: m.menu,
					onStateChange: (menu) => BoardMessage.ChangedMenu({ menu }),
					entries: menuEntries(onMenu),
					onSelect: (event) => menuMessage(event, onMenu),
					view: (area) =>
						placeKept(h, () =>
							area(
								h.div.attrs({ "data-board-canvas": "", tabindex: "-1" }),
								undefined,
								styles.canvas,
							)
								.on("pointerdown", BoardMessage.TouchedBoard())
								.onMount(
									ReadChoices().pipe(Mount.map((choices) => BoardMessage.ReadChoices({ choices }))),
								)
								.children(
									CanvasViewport(h, {
										key: "canvas",
										props: {
											label: h.props.label,
											shapes: m.canvas.shapes,
											// SEEN on the live board: an archived whiteboard kept its selection box and
											// size badge. An archived board is looked at: nothing on it is picked
											selection: locked ? [] : m.canvas.selection,
											tool,
											can: locked ? [] : ["edit"],
											peers: h.props.peers,
											follow: h.props.follow ?? null,
											pins: h.props.pins,
											reveal: shownShapes(h.props.shown).reveal,
											editLine: m.editLine === null ? null : `${m.editLine.id}:${m.editLine.ask}`,
											cropPicture: m.crop === null ? null : `${m.crop.id}:${m.crop.ask}`,
											uploads: true,
											// a picture dropped or pasted takes at most a third of the view
											pictureShare: 1 / 3,
											image: forCanvas(m.picture),
											reportPointer: true,
											drawStyle: m.style,
											sketch: true,
											sheet: sheetOf(m.background),
											background: m.choices.grid ? "dots" : "plain",
											marquee: m.choices.marquee,
											hints: m.choices.hints && !m.zen,
											...(m.paste !== undefined && { paste: m.paste }),
											// on a phone the zoom sits in the row the undo pair is in, just above the tools
											narrowZoom: { above: 80 },
											zoomSide: m.zen ? "none" : "start",
											zoomTo: m.zoomTo,
											// what is picked is brought clear of the look beside the board
											show: clearOfLook(
												lookBeside,
												locked || m.canvas.selection.some((id) => m.fresh.includes(id))
													? []
													: m.canvas.selection,
												m.picks,
											),
											...(m.finding.open && {
												show: found === undefined ? null : `${found}:${m.finding.ask}`,
												// words found from far off are too small to read: it comes close to them
												showNear: true,
												marks: matches.map((id) => ({
													id,
													tone: id === found ? ("here" as const) : ("found" as const),
												})),
											}),
											...(m.choices.pen !== "unseen" && { penMode: m.choices.pen === "on" }),
											gridChoice: true,
											...(m.choices.grid && { snapGrid: CELL }),
											snap: m.choices.objects,
											snapChoice: true,
											minimap: false,
											// the bars float over the board: fitting keeps clear of them
											insets: { top: 64, bottom: 60, left: lookCovers(lookBeside), right: 12 },
											idPrefix: m.prefix,
										},
										onEmit: (event) => BoardMessage.RequestedCanvas({ event }),
									}),
								),
						),
				}),
				!locked &&
					!m.zen &&
					m.canvas.shapes.length === 0 &&
					tool === "select" &&
					Welcome(h, { phone }),
				// SEEN at 390 wide: a picture was chosen and nothing came of it. A phone has no line of
				// hints, and no pointer with the picture on it, to say that it waits to be placed
				phone &&
					!locked &&
					tool === "image" &&
					m.picture._tag !== "None" &&
					h.p
						.key("picture-next")
						.attrs({ role: "status", ...sx(styles.pictureNext) })
						.children("Tap where the picture goes"),
				h.div
					.key("main-menu")
					.attrs(sx(chrome.island, styles.mainMenu))
					.children(
						MainMenu(h, {
							choices: m.choices,
							toolLocked: m.toolLocked,
							locked,
							viewing: h.props.locked ? null : m.viewing,
							zen: m.zen,
							background: m.background,
							empty: m.canvas.shapes.length === 0,
							picked: !locked && m.canvas.selection.length > 0,
							phone,
						}),
					),
				m.finding.open && FindBar(h, { finding: m.finding, matches: matches.length }),
				m.library &&
					!locked &&
					Library(h, {
						key: "library",
						props: {},
						onEmit: (event) =>
							event._tag === "Picked"
								? BoardMessage.PickedItem({ shapes: event.shapes })
								: BoardMessage.ToggledLibrary(),
					}),
				m.dialog === "link" &&
					selected.length === 1 &&
					LinkDialog(h, {
						key: "link",
						props: {
							name: selected[0]?.name ?? "",
							link: linkAddress(selected[0]?.link ?? ""),
						},
						onEmit: (event) =>
							event._tag === "Saved"
								? BoardMessage.SavedLink({ address: event.address })
								: event._tag === "Removed"
									? BoardMessage.RemovedLink()
									: BoardMessage.ClosedLink(),
					}),
				m.dialog === "export" &&
					ExportDialog(h, {
						key: "export",
						props: {
							shapes: m.canvas.shapes,
							selection: m.canvas.selection,
							sheet: sheetOf(m.background),
						},
						onEmit: (event) =>
							event._tag === "Closed"
								? BoardMessage.ClosedExport()
								: BoardMessage.Exported({
										to: event.to,
										svg: event.svg,
										w: event.w,
										h: event.h,
										scale: event.scale,
									}),
					}),
				// each mode's way out, where the help button was
				(m.zen || m.viewing) &&
					h.div
						.key("modes")
						.attrs(sx(styles.modes))
						.children(
							m.zen &&
								Button(h, { size: "sm" })
									.key("zen")
									.on("click", BoardMessage.ToggledMode({ mode: "zen" }))
									.children("Exit zen mode"),
							m.viewing &&
								Button(h, { size: "sm" })
									.key("view")
									.on("click", BoardMessage.ToggledMode({ mode: "view" }))
									.children("Exit view mode"),
						),
				// a phone has no keys to show
				!phone &&
					!m.zen &&
					!m.viewing &&
					h.div
						.key("help")
						.attrs(sx(chrome.island, styles.help))
						.children(
							ToolButton(h, {
								key: "help",
								label: "Keyboard shortcuts",
								icon: "help",
								keys: ["?"],
								message: BoardMessage.ClickedHelp(),
							}),
						),
				!locked &&
					BoardToolbar(h, {
						tool,
						locked: m.toolLocked,
						onToolChange: (picked) => BoardMessage.PickedTool({ tool: picked }),
						onLock: BoardMessage.ToggledToolLock(),
						...(m.choices.pen !== "unseen" && {
							pen: {
								on: m.choices.pen === "on",
								onToggle: BoardMessage.Chose({
									more: { pen: m.choices.pen === "on" ? "off" : "on" },
								}),
							},
						}),
						// a phone's bar keeps the everyday tools, and the rest are a press away in More
						layout: phone ? "phone" : "auto",
						// a phone's look is a press away, once there is something to style
						...(m.screen._tag === "Phone" &&
							styled && {
								look: {
									open: m.screen.look === "open",
									onToggle: BoardMessage.ToggledLook(),
								},
							}),
						style: styles.tools,
					}),
				lookShown &&
					h.div.attrs(sx(styles.lookRoom)).children(
						BoardStylePanel(h, {
							value: styleOf(m.style, selected, reached),
							rows,
							selected: topmost(index, m.canvas.selection).length,
							grouped: selected.some((shape) => shape.kind === "group" || shape.kind === "frame"),
							locked: selected.length > 0 && selected.every((shape) => shape.locked === true),
							onChange: (pick, group) =>
								BoardMessage.PickedStyle({ pick, ...(group === undefined ? {} : { group }) }),
							custom: (slot) => customColors(m.canvas.shapes, slot),
							asked: m.asked,
							onArrange: (action) => BoardMessage.PickedArrange({ action }),
							onEditLine:
								lineToEdit(m.canvas.shapes, m.canvas.selection) === undefined
									? undefined
									: BoardMessage.ClickedEditLine(),
							onCrop:
								pictureToCrop(m.canvas.shapes, m.canvas.selection) === undefined
									? undefined
									: BoardMessage.ClickedCrop(),
							style: [styles.look, styles.lookFoot],
						}),
					),
				!locked &&
					!m.zen &&
					h.div
						.attrs({
							role: "group",
							"aria-label": "Steps",
							...sx(chrome.island, styles.steps, sheetOpen && styles.stepsOverSheet),
						})
						.children(
							hiddenIds(m.canvas.shapes).length > 0 &&
								step("Show hidden", "follow", BoardMessage.ClickedShowHidden(), false),
							lockedIds(m.canvas.shapes).length > 0 &&
								step("Unlock all", "lock", BoardMessage.ClickedUnlockAll(), false),
							step("Undo", "undo", BoardMessage.ClickedUndo(), !canUndo(m.canvas.history)),
							step("Redo", "redo", BoardMessage.ClickedRedo(), !canRedo(m.canvas.history)),
						),
				!locked &&
					h.input
						.key("file")
						.ref(FileInput)
						.attrs({
							type: "file",
							tabindex: "-1",
							"aria-label": "Open a whiteboard",
							...sx(visuallyHidden),
						})
						.value("")
						.on("change", ({ files }) => {
							const [file] = files
							return file === undefined ? undefined : BoardMessage.PickedFile({ file })
						}),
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
							return file === undefined ? undefined : BoardMessage.PickedPicture({ file })
						}),
			)
	},
})
