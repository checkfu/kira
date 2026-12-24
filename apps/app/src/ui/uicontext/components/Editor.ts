import { Command, Component, Mount, UiSchema } from "effect/ui"
import { browserClipboardLayer } from "./BrowserClipboard.ts"
import { writeClipboard } from "./Clipboard.ts"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Random, Schema } from "effect"
import { contract } from "./agent/Agent.ts"
import { formatKeys, KeyHint } from "./Kbd.ts"
import type { LabelSource } from "./locale/labels.ts"
import { Menu as KitMenu } from "effect/ui/kit"
import { eventOf, itemsOf, Menu, menuPopupStyle, menuRows } from "./Menu.ts"
import type { MenuEntry } from "./Menu.ts"
import { motionStyles } from "./Motion.ts"
import { sx, varName } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { menuFit, toolbarFade } from "./editor.stylex.ts"
import { tint } from "./tints.stylex.ts"
import {
	color,
	corner,
	density,
	elevation,
	font,
	leading,
	motion,
	space,
	stroke,
	tracking,
	weight,
	family,
} from "./tokens.stylex.ts"
import type { BlockType } from "./Blocks.ts"
import {
	Block,
	BlockColor,
	blocksIn,
	colorBlocks,
	colorText,
	rangeColor,
	syncBlocks,
	setTableHeader,
	removeTableRow,
	removeTableColumn,
	addTableRow,
	addTableColumn,
	tableRows,
	deleteBlocks,
	duplicateBlocks,
	moveBlocks,
	setTypes,
	subtreeEnd,
	contentLength,
	deleteRange,
	ensureLine,
	fromMarkdown,
	insertColumns,
	insertMention,
	isCollapsed,
	isTextBlock,
	Mark,
	MentionRef,
	offsetText,
	plainText,
	lineAfter,
	pressEnter,
	Range,
	rangeHasMark,
	rangeHref,
	linkAt,
	safeHref,
	revision,
	setLink,
	textIn,
	toggleMark,
	toMarkdown,
	updateBlock,
	withChildren,
	wordsOf,
	blockElementId,
} from "./Blocks.ts"
import { blockStyles, BlocksView } from "./EditorBlocks.ts"
import { AttachEditor, EditorArgs, ImageFile, OwnEdit } from "./EditorMount.ts"
import type { EditorReport } from "./EditorMount.ts"
import {
	applyBlockType,
	blockItems,
	blockLabel,
	EditorChangeToken,
	EditorEvents,
	EditorProps,
	linkPages,
	menuItems,
	mintIds,
	recentKey,
	Trigger,
	triggerRange,
	blockColorLabels,
	pressButton,
} from "./Editor.core.ts"
import type { MenuItem } from "./Editor.core.ts"
import { ButtonEditor } from "./EditorButton.ts"
import { ButtonStep } from "./domain/BlockButton.ts"
import { iconStroke } from "./IconStroke.ts"
import { iconPaths } from "./icons/paths.ts"
import { only } from "./Emit.ts"
import { countLabel, labels, localeOf, localeSource } from "./Locale.ts"
import { showToast, ToastProvider } from "./Toast.ts"
import { formatBytes } from "./domain/Upload.ts"
import { editorLabels } from "./locale/en/editor.ts"
import { editorBlocksLabels } from "./locale/en/editorBlocks.ts"

const english = editorLabels
const { t } = labels(english)
const docWords = labels(editorBlocksLabels).t

export {
	applyBlockType,
	blockItems,
	EditorChangeToken,
	EditorComment,
	EditorEvents,
	EditorProps,
	EditorUpload,
	EditorSync,
	fuzzyIndexes,
	fuzzyScore,
	localBlockItems,
	MentionOption,
	linkPages,
	menuItems,
	SlashCommand,
	ToolbarAction,
} from "./Editor.core.ts"

// Editor: a block editor for documents, descriptions, comments and instructions. One native
// contenteditable run by a Mount (EditorMount.ts); blocks are plain data (Blocks.ts) and controlled:
// the app keeps them and the editor reports every change as `RequestedChange`. Type `/` for the block menu,
// `@` for mentions (the app answers `RequestedQueryMention` with `mentionOptions`), Markdown at the start of
// a line (`# `, `- `, `1. `, `[] `, `> `, ```` ``` ````, `---`) or around words (`**bold**`), and
// select text for the toolbar: marks, link, turn into, and the app's own actions such as "Ask AI".
//
//   Editor(h, { key: "body", props: { id: "page-1", label: "Page", blocks: model.blocks },
//     onEmit: { RequestedChange: ({ blocks }) => Msg.EditedBody({ blocks }), ... } })
//
// Before the Mount runs (on the server, in tests, while a read-only person views it) the same blocks
// render as plain elements with the same styles, so the page doesn't move when it goes live.
//
// Blocks have handles (on by default, off in a compact editor): hovering a block shows "+" and a
// drag handle in the left gutter. Drag the handle to move the block, or every chosen block (a line
// shows where they land; across, they nest under the block above or step out); click it for the
// block menu: turn into, color, duplicate, copy link, move, delete. A rectangle dragged from the
// margin chooses the blocks it crosses. From the keyboard: Escape chooses the blocks the caret is in
// (Up and Down move, Shift extends, Enter goes back to the text), Shift+click adds blocks, Mod+Shift
// (or Alt+Shift) with Up and Down moves them, Tab nests them, Mod+/ opens the menu, Mod+D
// duplicates, Backspace deletes. Escape then Tab reaches "+" and the handle.
//
// A `database` block is a view of the app's records: the app draws it in the `databases` slot, as
// an element with `data-database-for` set to the block's id (InlineDatabase does), and the editor
// places it over the block. Comments on a range (`comments`) are highlighted, each with a bubble in
// the right margin; clicking either reports `RequestedOpenComment`.

const Toolbar = /* @__PURE__ */ Schema.Literals(["auto", "link", "color", "hidden"])

const EditorModel = /* @__PURE__ */ Schema.Struct({
	live: Schema.Boolean,
	focused: Schema.Boolean,
	selection: Schema.NullOr(Range),
	trigger: Schema.NullOr(Trigger),
	active: Schema.Finite,
	toolbar: Toolbar,
	linkDraft: Schema.String,
	linkRange: Schema.NullOr(Range),
	/** the address in the link form isn't one the editor can link */
	linkError: Schema.Boolean,
	/** `cell`: the table cell the caret goes to */
	select: Schema.NullOr(
		Schema.Struct({
			range: Range,
			nonce: Schema.Finite,
			slash: Schema.optional(Schema.Boolean),
			cell: Schema.optional(Schema.Struct({ row: Schema.Finite, column: Schema.Finite })),
		}),
	),
	/** the line files were asked for on from the `/` menu: the Mount opens the picker, once per nonce */
	pickFiles: EditorArgs.fields.pickFiles,
	/** the last edit made here: see `OwnEdit` */
	own: Schema.NullOr(OwnEdit),
	nonce: Schema.Finite,
	/** the block the gutter is beside */
	hovered: Schema.NullOr(Schema.String),
	/** the table cell written in last: its menu acts on its row and column */
	cell: Schema.NullOr(
		Schema.Struct({ block: Schema.String, row: Schema.Finite, column: Schema.Finite }),
	),
	/** the page has room left of the gutter: the block menu opens there, else below the handle */
	menuBeside: Schema.Boolean,
	/** whole blocks chosen with Escape, Shift+click or the handle */
	chosen: Schema.Array(Schema.String),
	/** `/` menu keys picked in this editor, newest first */
	recent: Schema.Array(Schema.String),
	/** the button block whose steps are being edited */
	buttonEditor: Schema.NullOr(Schema.String),
	/** this editor's random prefix for the blocks it makes, and how many it has made */
	seed: Schema.String,
	minted: Schema.Finite,
})
type EditorModel = typeof EditorModel.Type

const MenuKey = /* @__PURE__ */ Schema.Literals(["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"])

/** How many blocks the copy drawn before the editor is live shows: a few screens' worth. */
const STATIC_BLOCKS = 120
export const EditorMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	// from the Mount
	WentLive: {},
	EditedBlocks: {
		blocks: Schema.Array(Block),
		selection: Schema.NullOr(Range),
		change: Schema.optional(EditorChangeToken),
	},
	MovedSelection: { selection: Schema.NullOr(Range) },
	Triggered: { trigger: Schema.NullOr(Trigger) },
	/** `blocks`: the document as the person sees it, when the app hasn't sent the latest edit back yet */
	PressedMenuKey: { key: MenuKey, blocks: Schema.optional(Schema.Array(Block)) },
	PressedShortcut: { shortcut: Schema.Literals(["link", "toolbar", "escape", "comment"]) },
	ClickedLink: { href: Schema.String },
	TickedTodo: { nth: Schema.Int, checked: Schema.Boolean },
	ClickedMention: { mention: MentionRef },
	HoveredBlock: { block: Schema.String },
	FocusedCell: { block: Schema.String, row: Schema.Finite, column: Schema.Finite },
	PlacedGutter: { roomBeside: Schema.Boolean },
	PickedBlocks: { blocks: Schema.Array(Schema.String) },
	/** a button block was pressed: its steps run */
	PressedButton: { block: Schema.String },
	/** the small button beside a button block: edit its label and steps */
	OpenedButton: { block: Schema.String },
	/** blocks chosen could not be put on the clipboard; `cut` says it was a cut, which took nothing out */
	RefusedCopy: { cut: Schema.Boolean },
	ClosedButton: {},
	EditedButtonLabel: { block: Schema.String, label: Schema.String },
	EditedButtonSteps: { block: Schema.String, steps: Schema.Array(ButtonStep) },
	ClickedComment: { comment: Schema.String },
	AddedFile: { block: Schema.String, file: ImageFile },
	CanceledUpload: { block: Schema.String },
	RetriedUpload: { block: Schema.String },
	PressedEmbedAction: { block: Schema.String, action: Schema.String },
	// people
	MovedFocus: { within: Schema.Boolean },
	HoveredItem: { index: Schema.Finite },
	PickedItem: { index: Schema.Finite },
	HeldSelection: {},
	ClickedMark: { mark: Mark },
	ClickedLinkButton: {},
	/** the toolbar's Color menu opened or closed */
	ToggledColorMenu: { open: Schema.Boolean },
	/** a color for the selected text, or behind it; "default" takes it off */
	PickedTextColor: { kind: Schema.Literals(["color", "highlight"]), value: Schema.String },
	UpdatedLinkDraft: { value: Schema.String },
	PickedLinkPage: { href: Schema.String },
	SubmittedLink: {},
	ClickedRemoveLink: {},
	ClickedEditLink: {},
	ClickedOpenLink: {},
	PressedToolbarEscape: {},
	PickedTurnInto: { kind: Schema.String },
	ClickedAction: { action: Schema.String },
	CompletedFocus: {},
	/** "+": a line below the block, or above it with Alt held */
	ClickedAddBlock: { above: Schema.optional(Schema.Boolean) },
	PickedBlockAction: { value: Schema.String },
	CompletedCopyLink: { copied: Schema.Boolean },
	PickedBlockOption: { group: Schema.String, value: Schema.String },
	/** an item in a table cell's menu, for the cell written in last */
	PickedCellAction: { value: Schema.String, checked: Schema.optional(Schema.Boolean) },
	// agents
	AgentInserted: { after: Schema.NullOr(Schema.String), markdown: Schema.String },
	AgentReplaced: { block: Schema.String, markdown: Schema.String },
	AgentDeleted: { block: Schema.String },
	AgentChecked: { block: Schema.String, checked: Schema.Boolean },
	/** selects whole blocks, or the first `text` in one block, then runs a toolbar action on it */
	AgentRanSelectionAction: {
		action: Schema.String,
		blocks: Schema.Array(Schema.String),
		text: Schema.optional(Schema.String),
	},
	// from the Command that picks this editor's id prefix
	CompletedSeedBlockIds: { seed: Schema.String },
})
export type EditorMessage = typeof EditorMessage.Type

/** Picks this editor's random id prefix; a story answers it with `CompletedSeedBlockIds`. */
export const SeedBlockIds = /* @__PURE__ */ Command.make("Editor.SeedBlockIds", {}, () =>
	Random.nextIntBetween(0, 36 ** 6).pipe(
		Effect.map((n) => EditorMessage.CompletedSeedBlockIds({ seed: n.toString(36) })),
	),
)

// ---------------------------------------------------------------------------
// The agent contract
// ---------------------------------------------------------------------------

const editable = (props: EditorProps) => props.readOnly !== true
const excerpt = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text)

/**
 * The range an agent names: whole blocks (from the first one's start to the last one's end), or the
 * first occurrence of `text` inside a single block. A string says why it can't be found.
 */
export const agentRange = (
	blocks: ReadonlyArray<Block>,
	ids: ReadonlyArray<string>,
	text?: string,
): Range | string => {
	if (ids.length === 0) {
		return "Name at least one block."
	}
	const indexes = ids.map((id) => blocks.findIndex((b) => b.id === id))
	const missing = ids.find((_, i) => (indexes[i] ?? -1) < 0)
	if (missing !== undefined) {
		return `No block ${missing}.`
	}
	const first = blocks[Math.min(...indexes)]
	const last = blocks[Math.max(...indexes)]
	if (first === undefined || last === undefined) {
		return "Name at least one block."
	}
	if (text === undefined || text === "") {
		const end = isTextBlock(last) ? contentLength(last.content) : 0
		return { anchor: { block: first.id, offset: 0 }, focus: { block: last.id, offset: end } }
	}
	if (ids.length > 1) {
		return "Name one block when you give text to find."
	}
	const at = isTextBlock(first) ? offsetText(first.content).indexOf(text) : -1
	if (at < 0) {
		return `"${excerpt(text, 40)}" isn't in block ${first.id}.`
	}
	return {
		anchor: { block: first.id, offset: at },
		focus: { block: first.id, offset: at + text.length },
	}
}

const EditorAgent = contract({
	component: "Editor",
	message: EditorMessage,
	id: (props: EditorProps) => props.agentId ?? `editor:${props.id}`,
	label: (_model: EditorModel, props) => props.label,
	snapshot: {
		schema: Schema.Struct({
			readOnly: Schema.Boolean,
			revision: Schema.String,
			blocks: Schema.Finite,
			markdown: Schema.String,
			selection: Schema.NullOr(Schema.String),
			/** the selection toolbar's actions, for AgentRanSelectionAction */
			selectionActions: Schema.Array(Schema.String),
		}),
		from: (model, props) => ({
			readOnly: !editable(props),
			revision: revision(props.blocks),
			blocks: props.blocks.length,
			markdown: excerpt(toMarkdown(props.blocks), 900),
			selection:
				model.selection === null || isCollapsed(model.selection)
					? null
					: excerpt(textIn(props.blocks, model.selection), 200),
			selectionActions: editable(props) ? (props.actions ?? []).map((a) => a.id) : [],
		}),
	},
	// page_query lists the blocks, so an agent can name one
	choices: (_model, props) =>
		props.blocks.map((b) => ({
			value: b.id,
			label: `${b.type}: ${excerpt(isTextBlock(b) ? plainText(b.content) : (b.embed?.title ?? ""), 80)}`,
		})),
	actions: {
		AgentInserted: {
			description:
				"Insert Markdown as new blocks after a block (by id, see page_query), or at the end with after: null",
			enabled: (_model, props) => editable(props),
			check: (_model, props, message: { readonly after: string | null }) =>
				message.after === null || props.blocks.some((b) => b.id === message.after)
					? undefined
					: `No block ${message.after}.`,
			settled: (_model, props, message: { readonly markdown: string }) =>
				message.markdown.trim() === "" || props.blocks.length > 0,
		},
		AgentReplaced: {
			description:
				"Replace one block (by id) with Markdown. Overwrites a person's text: name the revision you read",
			enabled: (_model, props) => editable(props),
			consequential: true,
			target: (_model, props) => ({ revision: revision(props.blocks) }),
			check: (_model, props, message: { readonly block: string }) =>
				props.blocks.some((b) => b.id === message.block) ? undefined : `No block ${message.block}.`,
		},
		AgentDeleted: {
			description: "Delete one block (by id). Name the revision you read",
			enabled: (_model, props) => editable(props) && props.blocks.length > 0,
			consequential: true,
			target: (_model, props) => ({ revision: revision(props.blocks) }),
			check: (_model, props, message: { readonly block: string }) =>
				props.blocks.some((b) => b.id === message.block) ? undefined : `No block ${message.block}.`,
		},
		AgentChecked: {
			description: "Check or uncheck a to-do block (by id)",
			enabled: (_model, props) => editable(props) && props.blocks.some((b) => b.type === "todo"),
			check: (_model, props, message: { readonly block: string }) =>
				props.blocks.some((b) => b.id === message.block && b.type === "todo")
					? undefined
					: `${message.block} isn't a to-do.`,
			settled: (_model, props, message: { readonly block: string; readonly checked: boolean }) =>
				props.blocks.some(
					(b) => b.id === message.block && (b.checked === true) === message.checked,
				),
		},
		AgentRanSelectionAction: {
			description:
				"Select text and run a selection toolbar action on it (see selectionActions), as a person would: whole blocks by id, or `text` found in one block",
			enabled: (_model, props) => editable(props) && (props.actions ?? []).length > 0,
			check: (
				_model,
				props,
				message: {
					readonly action: string
					readonly blocks: ReadonlyArray<string>
					readonly text?: string
				},
			) => {
				if (!(props.actions ?? []).some((a) => a.id === message.action)) {
					return `${message.action} isn't one of the selection actions.`
				}
				const range = agentRange(props.blocks, message.blocks, message.text)
				return typeof range === "string" ? range : undefined
			},
			consequential: (_model, props, message: { readonly action: string }) =>
				(props.actions ?? []).find((a) => a.id === message.action)?.consequential === true,
			target: (_model, props) => ({ revision: revision(props.blocks) }),
		},
	},
})

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const phone = "@media (max-width: 480px)"
const styles = stylex.create({
	wrap: { position: "relative" },
	root: { position: "relative", minHeight: "1.5em", cursor: "text" },
	layer: { position: "absolute", inset: 0, pointerEvents: "none" },
	// shown while its cell has focus or its menu is open; its end at the left it's given
	cellMenu: {
		position: "absolute",
		top: 0,
		insetInlineStart: 0,
		zIndex: 2,
		transform: "translateX(-100%)",
		opacity: {
			default: 0,
			":is([data-visible])": 1,
			":focus-within": 1,
			":has([data-popup-open])": 1,
		},
		pointerEvents: {
			default: "none",
			":is([data-visible])": "auto",
			":focus-within": "auto",
			":has([data-popup-open])": "auto",
		},
		transitionProperty: "opacity",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
	popover: {
		boxSizing: "border-box",
		// never wider than a phone screen, less its margins
		maxInlineSize: "calc(100vw - 16px)",
		margin: 0,
		padding: 0,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.popover,
		backgroundColor: color.overlay,
		color: color.fg,
		boxShadow: elevation.menu,
		fontSize: font.base,
		opacity: { default: 0, ":popover-open": { default: 1, "@starting-style": 0 } },
		transitionProperty: "opacity, display, overlay",
		transitionDuration: motion.fast,
		transitionBehavior: "allow-discrete",
		inset: "auto",
	},
	group: {
		paddingInline: space.sm,
		paddingTop: space.md,
		paddingBottom: space.xs,
		fontSize: font.xs,
		fontWeight: weight.medium,
		color: color.muted,
	},
	item: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		minHeight: density.control,
		paddingBlock: space.xs,
		paddingInline: space.sm,
		borderRadius: `calc(${corner.control} - 2px)`,
		cursor: "pointer",
		userSelect: "none",
		transitionProperty: "background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	active: { backgroundColor: color.hover },
	tile: {
		display: "flex",
		alignItems: "center",
		justifyContent: "center",
		flexShrink: 0,
		width: 32,
		height: 32,
		borderRadius: corner.tag,
		borderWidth: 0,
		backgroundColor: color.panel,
		boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.line}`,
		color: color.fg,
		fontSize: font.base,
		fontWeight: weight.medium,
	},
	tileAgent: { color: color.agent },
	avatar: { width: 24, height: 24, borderRadius: corner.pill, fontSize: font.xs },
	itemText: { display: "flex", flexDirection: "column", gap: 1, minWidth: 0, flexGrow: 1 },
	itemLabel: {
		fontSize: font.sm,
		fontWeight: weight.medium,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	itemDescription: {
		fontSize: font.xs,
		color: color.faint,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	hint: {
		flexShrink: 0,
		fontSize: font.xs,
		color: color.faint,
		fontFamily: family.mono,
		fontVariantLigatures: "none",
	},
	empty: { paddingBlock: space.md, paddingInline: space.lg, fontSize: font.sm, color: color.faint },
	toolbar: {
		display: "flex",
		alignItems: "center",
		// a phone's row is tight: a pixel between buttons keeps two pressed ones apart
		gap: { default: space.xxs, [phone]: 1 },
		padding: space.xs,
		borderRadius: `calc(${corner.control} + 4px)`,
		// on a phone the toolbar scrolls sideways rather than running off the screen, its edges fading
		// where more buttons wait (FadeHiddenEdges sets `toolbarFade`)
		maxInlineSize: "100%",
		overflowX: "auto",
		overscrollBehaviorX: "contain",
		scrollbarWidth: "none",
		"::-webkit-scrollbar": { display: "none" },
		maskImage: {
			default: `linear-gradient(to right, transparent 0, #000 ${toolbarFade.start}, #000 calc(100% - ${toolbarFade.end}), transparent 100%)`,
			":dir(rtl)": `linear-gradient(to left, transparent 0, #000 ${toolbarFade.start}, #000 calc(100% - ${toolbarFade.end}), transparent 100%)`,
		},
	},
	tool: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		gap: space.xs,
		flexShrink: 0,
		// a phone's buttons are a finger tall and narrower, so the row fits with Color and Comment in it
		minWidth: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse) and (min-width: 481px)": density.control,
			[phone]: 34,
		},
		height: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse)": density.control,
		},
		paddingInline: { default: space.sm, [phone]: space.xs },
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.base,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
		transitionProperty: "background-color, color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	toolPressed: { color: color.fg, backgroundColor: color.selected },
	// on a phone the toolbar trades words for icons, so every button fits without scrolling
	wideOnly: { display: { default: "inline", [phone]: "none" } },
	narrowOnly: {
		display: { default: "none", [phone]: "block" },
		inlineSize: 16,
		blockSize: 16,
		flexShrink: 0,
	},
	// the Color button's "A", in the selection's color, over its highlight when it has one
	colorGlyph: {
		fontWeight: weight.semibold,
		paddingInline: space.xxs,
		borderRadius: `calc(${corner.tag} / 2)`,
		lineHeight: leading.label,
	},
	colorBehind: { backgroundColor: tint.fgSoft },
	colorChevron: {
		display: { default: null, [phone]: "none" },
		width: 10,
		height: 10,
		color: color.faint,
		marginInlineStart: `calc(-1 * ${space.xxs})`,
	},
	toolAgent: { color: color.agent, fontWeight: weight.medium },
	b: { fontWeight: weight.bold },
	i: { fontStyle: "italic" },
	u: { textDecorationLine: "underline" },
	s: { textDecorationLine: "line-through" },
	mono: { fontFamily: family.mono, fontVariantLigatures: "none", fontSize: font.sm },
	sep: {
		display: { default: null, [phone]: "none" },
		width: 1,
		alignSelf: "stretch",
		marginBlock: space.xs,
		marginInline: space.xxs,
		backgroundColor: color.line,
	},
	turn: {
		// as wide as the type it shows, not its longest option
		fieldSizing: "content",
		maxInlineSize: { default: null, [phone]: 112 },
		// on a phone it gives up the last pixels when the fonts run wide, so the row never scrolls
		flexShrink: { default: 0, [phone]: 1 },
		minInlineSize: { default: null, [phone]: 72 },
		height: 28,
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.fg,
		fontFamily: "inherit",
		fontSize: { default: font.sm, "@media (pointer: coarse)": "1rem" },
		fontWeight: weight.medium,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	linkForm: {
		display: "flex",
		flexDirection: "column",
		gap: space.xxs,
		padding: space.xxs,
		maxInlineSize: "calc(100vw - 16px)",
	},
	linkRow: { display: "flex", alignItems: "center", gap: space.xs },
	linkInputInvalid: { borderColor: { default: color.danger, ":focus": color.danger } },
	linkPages: {
		display: "flex",
		flexDirection: "column",
		gap: 1,
		paddingTop: space.xxs,
		borderTopWidth: stroke.hairline,
		borderTopStyle: "solid",
		borderTopColor: color.line,
	},
	linkPage: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		inlineSize: "100%",
		minBlockSize: density.control,
		paddingInline: space.sm,
		paddingBlock: space.xxs,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
			":focus-visible": color.hover,
		},
		color: color.fg,
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": "2px solid transparent" },
	},
	linkPageFirst: { backgroundColor: color.hover },
	linkPageIcon: { flexShrink: 0, inlineSize: "1.25em", textAlign: "center" },
	linkPageText: { display: "flex", flexDirection: "column", minInlineSize: 0, flexGrow: 1 },
	linkPageLabel: {
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.sm,
	},
	linkPageDetail: {
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.xs,
		color: color.muted,
	},
	linkError: {
		margin: 0,
		paddingInline: space.sm,
		paddingBottom: space.xs,
		fontSize: font.xs,
		color: color.danger,
	},
	toolStrong: { fontWeight: weight.medium },
	linkHref: { maxInlineSize: 260, justifyContent: "flex-start", color: color.muted },
	linkHrefText: {
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.sm,
	},
	linkIcon: { inlineSize: 14, blockSize: 14, flexShrink: 0 },
	linkInput: {
		boxSizing: "border-box",
		width: 240,
		minWidth: 0,
		flexShrink: 1,
		height: `calc(${density.control} - 4px)`,
		paddingInline: space.sm,
		borderWidth: stroke.control,
		borderStyle: "solid",
		borderColor: { default: color.controlLine, ":focus-visible": color.focusRing },
		borderRadius: corner.control,
		backgroundColor: color.panel,
		color: color.fg,
		fontFamily: "inherit",
		fontSize: { default: font.sm, "@media (pointer: coarse)": "1rem" },
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: 0,
		transitionProperty: "border-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
		"::placeholder": { color: color.faint },
	},
	aside: {
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		boxShadow: "none",
		overflow: "visible",
	},
	hidden: { display: "none" },
	// the `/` menu: the list, a preview of the active block type beside it, and the keys below
	// flex only while open: a closed popover stays hidden
	menuFrame: {
		display: { default: "none", ":popover-open": "flex" },
		flexDirection: "column",
		overflow: "hidden",
		maxHeight: menuFit.room,
	},
	menuColumns: { display: "flex", minHeight: 0 },
	menuList: {
		width: 300,
		maxHeight: "min(360px, 42dvh)",
		overflowY: "auto",
		overscrollBehavior: "contain",
		padding: space.xs,
		flexShrink: 0,
		scrollPaddingBlock: space.xl,
	},
	preview: {
		display: { default: "flex", "@media (max-width: 639px)": "none" },
		flexDirection: "column",
		gap: space.md,
		width: 232,
		padding: space.lg,
		borderInlineStartWidth: stroke.hairline,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
		backgroundColor: color.raised,
	},
	previewPage: {
		padding: space.lg,
		borderRadius: `calc(${corner.card} - 4px)`,
		backgroundColor: color.panel,
		boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.line}`,
		fontSize: font.meta,
		lineHeight: leading.body,
		pointerEvents: "none",
		overflow: "hidden",
		maxHeight: 150,
	},
	previewLabel: { fontSize: font.sm, fontWeight: weight.semibold, color: color.fg },
	previewText: { margin: 0, fontSize: font.xs, color: color.muted, lineHeight: leading.body },
	menuFooter: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.lg,
		paddingBlock: space.sm,
		paddingInline: space.md,
		borderTopWidth: stroke.hairline,
		borderTopStyle: "solid",
		borderTopColor: color.line,
		color: color.faint,
		fontSize: font.xs,
	},
	footerKey: { display: "inline-flex", alignItems: "center", gap: space.xs },
	cap: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		minWidth: 16,
		height: 16,
		paddingInline: 3,
		borderRadius: `calc(${corner.tag} - 2px)`,
		boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.lineStrong}`,
		backgroundColor: color.panel,
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.xxs,
		fontWeight: weight.medium,
	},
	shortcut: {
		flexShrink: 0,
		fontSize: font.xs,
		color: color.faint,
		letterSpacing: tracking.caps,
		fontFamily: "inherit",
	},
	matched: {
		color: color.fg,
		fontWeight: `calc(${weight.semibold} + 50)`,
		textDecorationLine: "underline",
		textDecorationColor: tint.fgEdge,
		textUnderlineOffset: "0.2em",
	},
	// the gutter beside the hovered block: "+" and the handle
	gutter: {
		position: "absolute",
		top: 0,
		insetInlineStart: 0,
		zIndex: 2,
		display: "flex",
		alignItems: "center",
		gap: space.xxs,
		// with no margin to sit in (a narrow page), it sits on the block's right end, raised off the text
		borderRadius: corner.control,
		backgroundColor: { default: "transparent", ":is([data-inside])": color.overlay },
		boxShadow: { default: "none", ":is([data-inside])": elevation.raised },
		opacity: {
			default: 0,
			":is([data-visible])": 1,
			":focus-within": 1,
			":has([data-popup-open])": 1,
		},
		pointerEvents: {
			default: "none",
			":is([data-visible])": "auto",
			":focus-within": "auto",
			":has([data-popup-open])": "auto",
		},
		transitionProperty: "opacity",
		transitionDuration: motion.base,
		transitionTimingFunction: motion.ease,
	},
	gutterButton: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		// the size of a menu's xs trigger, the handle beside it: a chip by pointer, a control by touch
		width: { default: density.chip, "@media (pointer: coarse)": density.control },
		height: { default: density.chip, "@media (pointer: coarse)": density.control },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: {
			default: color.faint,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	plus: { width: 14, height: 14 },
	// the handle's own button is the menu's: the same 24px box and 14px icon as "+"
	handle: { display: "inline-flex", alignItems: "center", cursor: "grab", touchAction: "none" },
	// where a dragged block lands
	drop: {
		position: "absolute",
		// hidden until a drag shows it where the blocks would land
		display: "none",
		zIndex: 3,
		width: 0,
		height: 3,
		borderRadius: corner.pill,
		backgroundColor: color.info,
		boxShadow: `0 0 0 1px ${tint.infoStrong}`,
		pointerEvents: "none",
	},
	// the app's database views, placed over their blocks
	databases: { position: "absolute", inset: 0, pointerEvents: "none", zIndex: 1 },
	// the comment bubbles, in the right margin
	// on a narrow page there's no margin: the highlight itself opens the discussion
	bubbles: {
		display: { default: "block", "@media (max-width: 760px)": "none" },
		position: "absolute",
		top: 0,
		bottom: 0,
		insetInlineStart: { default: "calc(100% + 20px)", "@media (max-width: 760px)": "auto" },
		insetInlineEnd: { default: "auto", "@media (max-width: 760px)": -8 },
		width: 0,
		pointerEvents: "none",
	},
	bubble: {
		position: "absolute",
		top: 0,
		insetInlineStart: { default: 0, "@media (max-width: 760px)": "auto" },
		insetInlineEnd: { default: "auto", "@media (max-width: 760px)": 0 },
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		height: 24,
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.pill,
		backgroundColor: {
			default: color.panel,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		boxShadow: `${elevation.card}, inset 0 0 0 ${stroke.hairline} ${color.line}`,
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: weight.medium,
		fontVariantNumeric: "tabular-nums",
		cursor: "pointer",
		pointerEvents: "auto",
		whiteSpace: "nowrap",
		transitionProperty: "background-color, color, box-shadow",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	bubbleActive: {
		color: color.fg,
		backgroundColor: {
			default: `color-mix(in srgb, ${color.caution} 18%, ${color.panel})`,
			":hover": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": `color-mix(in srgb, ${color.caution} 26%, ${color.panel})`,
			},
		},
		boxShadow: `${elevation.control}, inset 0 0 0 1px color-mix(in srgb, ${color.caution} 50%, transparent)`,
	},
	bubbleIcon: { width: 13, height: 13 },
})

const TurnSelect = /* @__PURE__ */ Html.ref("Editor.turn", "select")
const LinkInput = /* @__PURE__ */ Html.ref("Editor.link", "input")
const silent = () => Component.noop

/** Copies a link to a block: the menu has closed, so the app says it is copied. */
const CopyBlockLink = /* @__PURE__ */ Command.make(
	"Editor.CopyBlockLink",
	{ args: { text: Schema.String } },
	({ text }) =>
		writeClipboard(text).pipe(
			Effect.match({
				onSuccess: () => EditorMessage.CompletedCopyLink({ copied: true }),
				onFailure: () => EditorMessage.CompletedCopyLink({ copied: false }),
			}),
		),
)

/** The id a link to a block names it by, when it has one that will still find it. */
const anchorOf = (
	props: Pick<EditorProps, "blockAnchors">,
	id: string | undefined,
): string | undefined =>
	id === undefined || props.blockAnchors === undefined ? id : props.blockAnchors[id]

const colorLabels = blockColorLabels

/** A table cell's menu: a row or column beside it, its row or column taken out, the header row. */
export const cellMenuEntries = (block: Block, from: LabelSource = {}): ReadonlyArray<MenuEntry> => {
	const rows = tableRows(block)
	return [
		{ _tag: "Item", value: "insert-row-above", label: t(from, "editor.insertRowAbove") },
		{ _tag: "Item", value: "insert-row-below", label: t(from, "editor.insertRowBelow") },
		{ _tag: "Item", value: "insert-column-left", label: t(from, "editor.insertColumnLeft") },
		{ _tag: "Item", value: "insert-column-right", label: t(from, "editor.insertColumnRight") },
		{ _tag: "Separator" },
		{
			_tag: "Item",
			value: "delete-row",
			label: t(from, "editor.deleteRow"),
			disabled: rows.length <= 1,
		},
		{
			_tag: "Item",
			value: "delete-column",
			label: t(from, "editor.deleteColumn"),
			disabled: (rows[0]?.length ?? 0) <= 1,
		},
		{ _tag: "Separator" },
		{
			_tag: "Checkbox",
			value: "header-row",
			label: t(from, "editor.headerRow"),
			checked: block.table?.header === true,
		},
	]
}

/** The blocks the block menu acts on: the chosen blocks when the handle's block is one of them. */
const menuTargets = (model: EditorModel) =>
	model.hovered === null
		? model.chosen
		: model.chosen.includes(model.hovered)
			? model.chosen
			: [model.hovered]

/** The block menu, for the blocks it acts on. */
/** The ids still in the document, in their order: a lookup each, so a long page chosen whole stays quick. */
const present = (blocks: ReadonlyArray<Block>, ids: ReadonlyArray<string>) => {
	const known = new Set(blocks.map((b) => b.id))
	return ids.filter((id) => known.has(id))
}

export const blockMenuEntries = (
	props: EditorProps,
	targets: ReadonlyArray<string>,
	from: LabelSource = {},
): ReadonlyArray<MenuEntry> => {
	const chosen = new Set(targets)
	const blocks = props.blocks.filter((b) => chosen.has(b.id))
	const kinds = new Set(blocks.map(kindOf))
	const colors = new Set(blocks.map((b) => b.color ?? "default"))
	const text = blocks.some((b) => isTextBlock(b))
	const allowed = new Set(props.blockTypes ?? blockItems.map((i) => i.type))
	const many = blocks.length > 1
	return [
		{
			_tag: "Submenu",
			value: "turn",
			label: t(from, "editor.turnInto"),
			disabled: !text,
			entries: [
				{
					_tag: "Radio",
					group: "type",
					value: kinds.size === 1 ? ([...kinds][0] ?? null) : null,
					options: turnable
						.filter((i) => allowed.has(i.type))
						.map((i) => ({ value: kindOf(i), label: blockLabel(from, i) })),
				},
			],
		},
		{
			_tag: "Submenu",
			value: "color",
			label: t(from, "editor.color"),
			entries: [
				{
					_tag: "Radio",
					group: "color",
					value: colors.size === 1 ? ([...colors][0] ?? null) : null,
					options: [
						{ value: "default", label: t(from, "editor.default") },
						...BlockColor.literals.map((tone) => ({ value: tone, label: colorLabels[tone] })),
					],
				},
			],
		},
		// a table's first row can name its columns
		...(blocks.length === 1 && blocks[0]?.type === "table"
			? [
					blocks[0].table?.header === true
						? {
								_tag: "Item" as const,
								value: "header-row:off",
								label: t(from, "editor.removeHeaderRow"),
							}
						: {
								_tag: "Item" as const,
								value: "header-row:on",
								label: t(from, "editor.addHeaderRow"),
							},
				]
			: []),
		{ _tag: "Separator" },
		{
			_tag: "Item",
			value: "duplicate",
			label: many ? "Duplicate blocks" : t(from, "editor.duplicate"),
			shortcut: "mod+d",
		},
		// a synced block shows alike wherever it's placed; Unsync makes its blocks this page's own
		...(props.syncs !== true
			? []
			: blocks.some((b) => b.synced !== undefined)
				? [{ _tag: "Item" as const, value: "unsync", label: t(from, "editor.unsync") }]
				: [{ _tag: "Item" as const, value: "sync", label: t(from, "editor.sync") }]),
		...(props.blockLink === undefined || many || anchorOf(props, blocks[0]?.id) === undefined
			? []
			: [{ _tag: "Item" as const, value: "copy-link", label: t(from, "editor.copyLinkToBlock") }]),
		...((props.moveTargets ?? []).length === 0
			? []
			: [
					{
						_tag: "Submenu" as const,
						value: "move-to",
						label: t(from, "editor.moveTo"),
						entries: (props.moveTargets ?? []).map((page) => ({
							_tag: "Item" as const,
							value: `move-to:${page.id}`,
							label: page.icon === undefined ? page.label : `${page.icon}  ${page.label}`,
						})),
					},
				]),
		{ _tag: "Item", value: "move-up", label: t(from, "editor.moveUp"), shortcut: "mod+shift+up" },
		{
			_tag: "Item",
			value: "move-down",
			label: t(from, "editor.moveDown"),
			shortcut: "mod+shift+down",
		},
		// the app's actions on the text (Comment, Ask AI), run on the whole of the blocks
		...(text && (props.actions ?? []).length > 0
			? [
					{ _tag: "Separator" as const },
					...(props.actions ?? []).map((a) => ({
						_tag: "Item" as const,
						value: `action:${a.id}`,
						label: a.label,
						...(a.id === "comment" ? { shortcut: "mod+shift+m" } : {}),
					})),
				]
			: []),
		{ _tag: "Separator" },
		{
			_tag: "Item",
			value: "delete",
			label: many ? `Delete ${blocks.length} blocks` : "Delete",
			tone: "danger",
			shortcut: "backspace",
		},
	]
}

const sampleLine = (
	id: string,
	text: string,
	t: BlockType = "paragraph",
	extra: Partial<Block> = {},
): Block => ({
	id,
	type: t,
	content: [{ text }],
	...extra,
})

/** A small sample of a block type, drawn in the `/` menu's preview. */
const previewBlocks = (type: BlockType, toggle = false): ReadonlyArray<Block> => {
	switch (type) {
		case "heading1":
		case "heading2":
		case "heading3":
			return toggle
				? [
						sampleLine("a", "Launch plan", type, { toggle: true }),
						sampleLine("b", "Goals, owners and dates.", "paragraph", { indent: 1 }),
					]
				: [sampleLine("a", "Launch plan", type), sampleLine("b", "Goals, owners and dates.")]
		case "bulleted":
		case "numbered":
			return [
				sampleLine("a", "Draft the brief", type),
				sampleLine("b", "Review with design", type),
				sampleLine("c", "Ship it", type),
			]
		case "todo":
			return [
				sampleLine("a", "Write the spec", "todo", { checked: true }),
				sampleLine("b", "Share for review", "todo", { checked: false }),
			]
		case "toggle":
			return [
				sampleLine("a", "Open questions", "toggle"),
				sampleLine("b", "Pricing for teams", "paragraph", { indent: 1 }),
			]
		case "quote":
			return [sampleLine("a", "Make it simple, then make it fast.", "quote")]
		case "callout":
			return [sampleLine("a", "Ship behind a flag first.", "callout")]
		case "code":
			return [{ id: "a", type: "code", content: [{ text: "const ok = checks.every(Boolean)" }] }]
		case "divider":
			return [
				sampleLine("a", "Above the line"),
				{ id: "b", type: "divider", content: [] },
				sampleLine("c", "Below it"),
			]
		case "toc":
			return [
				{ id: "t", type: "toc", content: [] },
				sampleLine("a", "Overview", "heading1"),
				sampleLine("b", "How it works", "heading2"),
				sampleLine("c", "Next steps", "heading2"),
			]
		case "button":
			return [
				{ id: "a", type: "button", content: [{ text: "Start a meeting" }], button: { steps: [] } },
			]
		case "table":
			return [
				{
					id: "a",
					type: "table",
					content: [],
					table: {
						header: true,
						rows: [
							[[{ text: "Owner" }], [{ text: "Due" }]],
							[[{ text: "Ana" }], [{ text: "Friday" }]],
							[[{ text: "Sam" }], [{ text: "Monday" }]],
						],
					},
				},
			]
		case "image":
			return [
				{
					id: "a",
					type: "image",
					content: [{ text: "The new onboarding flow" }],
					image: { src: PREVIEW_PICTURE, width: 4, height: 3 },
				},
			]
		default:
			return [sampleLine("a", "Plain text, the way you'd write it.")]
	}
}

/** What a block may turn into: the kinds made of words. */
const turnable = blockItems.filter(
	(i) =>
		i.type !== "divider" &&
		i.type !== "image" &&
		i.type !== "toc" &&
		i.type !== "table" &&
		i.type !== "button" &&
		i.columns === undefined,
)

/** A block's kind as Turn into offers it: its type, and for a heading whether it folds. */
const kindOf = (of: { readonly type: BlockType; readonly toggle?: boolean | undefined }) =>
	of.toggle === true ? `${of.type}-toggle` : of.type

/** The blocks `ids` turned into a kind Turn into offers. */
const turned = (blocks: ReadonlyArray<Block>, ids: ReadonlyArray<string>, kind: string | null) => {
	const item = turnable.find((i) => kindOf(i) === kind)
	return item === undefined ? blocks : setTypes(blocks, ids, item.type, item.toggle === true)
}

/** A soft gradient that stands in for a picture in the `/` menu's preview. */
const PREVIEW_PICTURE =
	"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 4 3'><defs><linearGradient id='g' x2='1' y2='1'><stop offset='0' stop-color='%23c7d2fe'/><stop offset='1' stop-color='%23fbcfe8'/></linearGradient></defs><rect width='4' height='3' fill='url(%23g)'/></svg>"

/** Said when chosen blocks could not be put on the clipboard: a cut then took nothing out. */
export const copyRefusedToast = (cut: boolean) => ({
	id: "editor-copy-refused",
	title: cut
		? "Couldn't copy to the clipboard. Nothing was cut."
		: "Couldn't copy to the clipboard.",
	variant: "danger" as const,
})

const reportToMessage = (report: EditorReport): EditorMessage => {
	switch (report._tag) {
		case "Live":
			return EditorMessage.WentLive()
		case "Edited":
			return EditorMessage.EditedBlocks({
				blocks: report.blocks,
				selection: report.selection,
				change: report.change,
			})
		case "Selected":
			return EditorMessage.MovedSelection({ selection: report.selection })
		case "Triggered":
			return EditorMessage.Triggered({ trigger: report.trigger })
		case "PressedMenuKey":
			return EditorMessage.PressedMenuKey({ key: report.key, blocks: report.blocks })
		case "PressedShortcut":
			return EditorMessage.PressedShortcut({ shortcut: report.shortcut })
		case "OpenedLink":
			return EditorMessage.ClickedLink({ href: report.href })
		case "OpenedMention":
			return EditorMessage.ClickedMention({ mention: report.mention })
		case "Hovered":
			return EditorMessage.HoveredBlock({ block: report.block })
		case "FocusedCell":
			return EditorMessage.FocusedCell({
				block: report.block,
				row: report.row,
				column: report.column,
			})
		case "PlacedGutter":
			return EditorMessage.PlacedGutter({ roomBeside: report.roomBeside })
		case "SelectedBlocks":
			return EditorMessage.PickedBlocks({ blocks: report.blocks })
		case "OpenedComment":
			return EditorMessage.ClickedComment({ comment: report.comment })
		case "AddedFile":
			return EditorMessage.AddedFile({ block: report.block, file: report.file })
		case "CanceledUpload":
			return EditorMessage.CanceledUpload({ block: report.block })
		case "RetriedUpload":
			return EditorMessage.RetriedUpload({ block: report.block })
		case "PressedEmbedAction":
			return EditorMessage.PressedEmbedAction({ block: report.block, action: report.action })
		case "PressedButton":
			return EditorMessage.PressedButton({ block: report.block })
		case "OpenedButton":
			return EditorMessage.OpenedButton({ block: report.block })
		case "RefusedCopy":
			return EditorMessage.RefusedCopy({ cut: report.cut })
	}
}

/** Each file's progress in words ("1.2 MB of 4 MB"), or why it stopped, for the Mount to show. */
const uploadsOf = (h: LabelSource, uploads: EditorProps["uploads"]) => {
	if (uploads === undefined || uploads.length === 0) {
		return []
	}
	const locale = localeOf(h, undefined)
	return uploads.map((u) => ({
		block: u.block,
		fraction: u.size > 0 ? u.loaded / u.size : 0,
		failed: u.failed !== undefined,
		status:
			u.failed ??
			t(h, "editor.uploadProgress", {
				loaded: formatBytes(u.loaded, locale),
				size: formatBytes(u.size, locale),
			}),
	}))
}

const compactOf = (props: EditorProps) =>
	(props.density ?? (props.compact === true ? "compact" : "comfortable")) === "compact"
const handlesOn = (props: EditorProps) => props.handles ?? !compactOf(props)

const partId = (props: EditorProps, part: string) =>
	`editor-${props.id.replaceAll(/[^a-zA-Z0-9_-]/gu, "-")}-${part}`

/** The link the caret rests in, when nothing is selected: its card offers open, edit and remove. */
const caretLink = (model: EditorModel, props: EditorProps) =>
	model.live &&
	editable(props) &&
	model.focused &&
	model.trigger === null &&
	props.aside !== true &&
	model.toolbar === "auto" &&
	model.selection !== null &&
	isCollapsed(model.selection)
		? linkAt(props.blocks, model.selection.focus)
		: undefined

/** Fades a scrolling row's start or end while buttons are hidden past it, so the row reads as one that scrolls. */
const FadeHiddenEdges = /* @__PURE__ */ Mount.make(
	"Editor.FadeHiddenEdges",
	{},
	(node: HTMLElement) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const edges = () => {
					const room = node.scrollWidth - node.clientWidth
					const start = Math.abs(node.scrollLeft)
					node.style.setProperty(varName(toolbarFade.start), room > 1 && start > 1 ? "20px" : "0px")
					node.style.setProperty(
						varName(toolbarFade.end),
						room > 1 && start < room - 1 ? "28px" : "0px",
					)
				}
				const sizes = new ResizeObserver(edges)
				sizes.observe(node)
				node.addEventListener("scroll", edges, { passive: true })
				edges()
				return () => {
					sizes.disconnect()
					node.removeEventListener("scroll", edges)
				}
			}),
			(stop) => Effect.sync(stop),
		).pipe(Effect.andThen(Effect.never), Effect.as(Component.noop)),
)

const showToolbar = (model: EditorModel, props: EditorProps) =>
	model.live &&
	editable(props) &&
	(model.focused || model.toolbar === "link") &&
	model.trigger === null &&
	props.aside !== true &&
	model.toolbar !== "hidden" &&
	(model.toolbar === "link" || (model.selection !== null && !isCollapsed(model.selection)))

const caretAt = (id: string, blocks: ReadonlyArray<Block>) => {
	const block = blocks.find((b) => b.id === id)
	const offset = block === undefined || !isTextBlock(block) ? 0 : contentLength(block.content)
	return { anchor: { block: id, offset }, focus: { block: id, offset } }
}

export const Editor = /* @__PURE__ */ Html.component({
	name: "Editor",
	props: EditorProps,
	model: EditorModel,
	message: EditorMessage,
	events: EditorEvents,
	reads: { locale: localeSource, toast: { provider: ToastProvider, optional: true } },
	slots: ["aside", "databases"],
})
	.make({
		// the prefix is random, so two people's new blocks never collide; a server runs no Command, so the
		// browser picks it
		init: ($) =>
			$.set({
				live: false,
				focused: false,
				selection: null,
				trigger: null,
				active: 0,
				toolbar: "auto" as const,
				linkDraft: "",
				linkRange: null,
				linkError: false,
				select: null,
				pickFiles: null,
				own: null,
				nonce: 0,
				hovered: null,
				cell: null,
				menuBeside: true,
				chosen: [],
				recent: [],
				buttonEditor: null,
				seed: "",
				minted: 0,
			}).run(SeedBlockIds.make()),
		subscriptions: ($) => [EditorAgent($)],
		update: ($, message) => {
			const p = $.props
			const ids = mintIds($.model, p.id)
			const changed = (blocks: ReadonlyArray<Block>) =>
				EditorEvents.RequestedChange({ id: p.id, blocks })
			// every edit made here, not typed in the Mount, goes out by this: the Mount takes it as a step to undo
			const edits = (step: ReturnType<typeof $.evolve>, blocks: ReadonlyArray<Block>) =>
				step
					.evolve({ own: { number: ($.model.own?.number ?? 0) + 1, words: wordsOf(blocks) } })
					.emit(changed(blocks))
			const putBack = (range: Range) => ({ range, nonce: $.model.nonce + 1 })
			const recentList = () => [
				...(p.recent ?? []),
				...$.model.recent.filter((k) => !(p.recent ?? []).includes(k)),
			]
			const remember = (item: MenuItem) => {
				const key = recentKey(item)
				return [key, ...$.model.recent.filter((k) => k !== key)].slice(0, 5)
			}
			// the menu edits the document the person sees: a key can come before the app sends the
			// latest typing back, and the `/query` must go with it
			const pick = (index: number, blocks: ReadonlyArray<Block> = p.blocks) => {
				const trigger = $.model.trigger
				const item = menuItems(p, trigger, recentList(), $, p.files === true)[index]
				if (trigger === null || item === undefined || !editable(p)) {
					return $.evolve({ trigger: null })
				}
				if (item._tag === "Mention") {
					const { detail: _, ...ref } = item.option
					const edit = insertMention(blocks, triggerRange(trigger), ref)
					return edits(
						$.evolve({
							trigger: null,
							select: putBack({ anchor: edit.caret, focus: edit.caret }),
							nonce: (n) => n + 1,
						}),
						edit.blocks,
					)
				}
				if (trigger.kind === "link") {
					const note = p.linkChoices?.[index]?.note
					const line = blocks.find((b) => b.id === trigger.block)
					if (line === undefined) {
						return $.evolve({ trigger: null })
					}
					if (note === undefined) {
						return $.evolve({
							trigger: null,
							select: putBack(caretAt(line.id, blocks)),
							nonce: (n) => n + 1,
						})
					}
					// the line is a card from here on: the caret goes to the line after it
					const edit = lineAfter(
						blocks.map((b) => (b.id === line.id ? { ...b, note } : b)),
						line.id,
						ids.make,
					)
					return edits(
						$.evolve({
							trigger: null,
							select: putBack({ anchor: edit.caret, focus: edit.caret }),
							nonce: (n) => n + 1,
							minted: ids.minted,
						}),
						edit.blocks,
					)
				}
				if (item._tag === "Command") {
					const cleared = deleteRange(blocks, triggerRange(trigger))
					return edits(
						$.evolve({
							trigger: null,
							select: putBack({ anchor: cleared.caret, focus: cleared.caret }),
							nonce: (n) => n + 1,
							recent: remember(item),
						}),
						cleared.blocks,
					).emit(
						EditorEvents.RequestedPickCommand({
							id: p.id,
							command: item.command.id,
							block: trigger.block,
						}),
					)
				}
				if (item.item.type === "embed" || item.item.type === "image") {
					// a file or a picture: it comes once one is picked, and nothing does when none is
					const cleared = deleteRange(blocks, triggerRange(trigger))
					return edits(
						$.evolve({
							trigger: null,
							select: putBack({ anchor: cleared.caret, focus: cleared.caret }),
							pickFiles: {
								block: trigger.block,
								accept: item.item.type === "image" ? "image/*" : null,
								nonce: $.model.nonce + 1,
							},
							nonce: (n) => n + 1,
							recent: remember(item),
						}),
						cleared.blocks,
					)
				}
				const edit =
					item.item.columns === undefined
						? applyBlockType(blocks, trigger, item.item.type, ids.make, item.item.toggle === true)
						: (() => {
								const cleared = deleteRange(blocks, triggerRange(trigger))
								return insertColumns(cleared.blocks, trigger.block, item.item.columns, ids.make)
							})()
				// a new button opens its steps, so it does something from the start
				const button =
					item.item.type === "button"
						? edit.blocks.find(
								(b) =>
									b.type === "button" && !blocks.some((x) => x.id === b.id && x.type === "button"),
							)
						: undefined
				return edits(
					$.evolve({
						trigger: null,
						select: putBack({ anchor: edit.caret, focus: edit.caret }),
						nonce: (n) => n + 1,
						recent: remember(item),
						minted: ids.minted,
						...(button === undefined ? {} : { buttonEditor: button.id }),
					}),
					edit.blocks,
				)
			}
			const formatted = (blocks: ReadonlyArray<Block>, range: Range) =>
				edits(
					$.evolve({
						toolbar: "auto",
						linkRange: null,
						linkError: false,
						select: putBack(range),
						nonce: (n) => n + 1,
					}),
					blocks,
				)
			// what Mod+K and the Link button edit: the selection, or the whole link the caret is in
			const linkTarget = (): Range | null => {
				const range = $.model.selection
				if (range === null) {
					return null
				}
				if (!isCollapsed(range)) {
					return range
				}
				return linkAt(p.blocks, range.focus)?.range ?? null
			}
			// one of the app's actions on the whole of some blocks: they're selected as text, then the app hears it
			const blocksAction = (targets: ReadonlyArray<string>, action: string) => {
				const range = agentRange(p.blocks, targets)
				if (typeof range === "string" || !(p.actions ?? []).some((a) => a.id === action)) {
					return $.model
				}
				return $.evolve({
					selection: range,
					select: putBack(range),
					nonce: (n) => n + 1,
					trigger: null,
					chosen: [],
				}).emit(
					EditorEvents.RequestedAction({
						id: p.id,
						action,
						range,
						text: textIn(p.blocks, range),
						markdown: toMarkdown(blocksIn(p.blocks, range)),
					}),
				)
			}
			// Mod+Shift+M: a comment on the chosen blocks, or on the selected text
			const commentKey = () => {
				if ($.model.chosen.length > 0) {
					return blocksAction($.model.chosen, "comment")
				}
				const range = $.model.selection
				if (
					range === null ||
					isCollapsed(range) ||
					!(p.actions ?? []).some((a) => a.id === "comment")
				) {
					return $.model
				}
				return $.emit(
					EditorEvents.RequestedAction({
						id: p.id,
						action: "comment",
						range,
						text: textIn(p.blocks, range),
						markdown: toMarkdown(blocksIn(p.blocks, range)),
					}),
				)
			}
			const openLinkForm = () => {
				const range = linkTarget()
				if (range === null || !editable(p)) {
					return $.model
				}
				return $.evolve({
					toolbar: "link",
					linkDraft: rangeHref(p.blocks, range) ?? "",
					linkRange: range,
					linkError: false,
				}).run(HtmlCommand.focus(LinkInput, silent))
			}
			switch (message._tag) {
				case "CompletedSeedBlockIds":
					return $.evolve({ seed: message.seed })
				case "WentLive":
					return $.evolve({ live: true })
				case "EditedBlocks": {
					const { change } = message
					if (change !== undefined && p.sync !== undefined && change.revision < p.sync.revision) {
						return $.model
					}
					return $.evolve({ selection: message.selection }).emit(
						change === undefined
							? changed(message.blocks)
							: EditorEvents.RequestedChange({ id: p.id, blocks: message.blocks, change }),
					)
				}
				case "MovedSelection":
					return $.evolve({
						selection: message.selection,
						toolbar: $.model.toolbar === "link" ? "link" : "auto",
					}).emit(EditorEvents.ChangedSelection({ id: p.id, range: message.selection }))
				case "Triggered": {
					const next = message.trigger
					if (next?.kind === "link") {
						return $.evolve({ trigger: next, active: 0 }).emit(
							EditorEvents.RequestedLinkChoices({ id: p.id, href: next.query }),
						)
					}
					const query =
						next !== null && next.kind !== "slash" && next.query !== $.model.trigger?.query
							? [EditorEvents.RequestedQueryMention({ id: p.id, query: next.query })]
							: []
					const evolved = $.evolve({ trigger: next, active: 0 })
					return evolved.emit(...query)
				}
				case "PressedMenuKey": {
					const count = menuItems(p, $.model.trigger, recentList(), $, p.files === true).length
					// the Mount keeps the active option in view
					const reveal = (active: number) => $.evolve({ active })
					if (message.key === "Escape") {
						return $.evolve({ trigger: null })
					}
					const trigger = $.model.trigger
					// nothing matches (the menu was never shown): Enter makes the new line it would have made
					if (count === 0) {
						if (message.key !== "Enter" || trigger === null || !editable(p)) {
							return $.evolve({ trigger: null })
						}
						const end = triggerRange(trigger).focus
						const edit = pressEnter(
							message.blocks ?? p.blocks,
							{ anchor: end, focus: end },
							ids.make,
						)
						return edits(
							$.evolve({
								trigger: null,
								select: putBack({ anchor: edit.caret, focus: edit.caret }),
								nonce: (n) => n + 1,
								minted: ids.minted,
							}),
							edit.blocks,
						)
					}
					if (message.key === "ArrowDown") {
						return reveal(($.model.active + 1) % count)
					}
					if (message.key === "ArrowUp") {
						return reveal(($.model.active - 1 + count) % count)
					}
					return pick($.model.active, message.blocks ?? p.blocks)
				}
				case "HoveredBlock":
					return $.model.hovered === message.block ? $.model : $.evolve({ hovered: message.block })
				case "PlacedGutter":
					return $.evolve({ menuBeside: message.roomBeside })
				case "FocusedCell":
					return $.evolve({
						cell: { block: message.block, row: message.row, column: message.column },
					})
				case "PickedBlocks":
					return $.evolve({ chosen: message.blocks })
				case "ClickedComment":
					return $.emit(EditorEvents.RequestedOpenComment({ id: p.id, comment: message.comment }))
				case "ClickedAddBlock": {
					// "+" opens the `/` menu on a fresh line below the block (above it with Alt; on the block, when it's empty)
					const id = $.model.hovered
					const index = id === null ? -1 : p.blocks.findIndex((b) => b.id === id)
					const block = p.blocks[index]
					if (!editable(p) || block === undefined) {
						return $.model
					}
					const empty = block.type === "paragraph" && contentLength(block.content) === 0
					const line: Block = empty
						? { ...block, content: [{ text: "/" }] }
						: {
								id: ids.make(),
								type: "paragraph",
								content: [{ text: "/" }],
								...(block.indent === undefined ? {} : { indent: block.indent }),
							}
					const end = message.above === true ? index : subtreeEnd(p.blocks, index)
					const blocks = empty
						? p.blocks.map((b) => (b.id === block.id ? line : b))
						: [...p.blocks.slice(0, end), line, ...p.blocks.slice(end)]
					const at = { block: line.id, offset: 1 }
					return edits(
						$.evolve({
							select: { range: { anchor: at, focus: at }, nonce: $.model.nonce + 1, slash: true },
							nonce: (n) => n + 1,
							minted: ids.minted,
						}),
						blocks,
					)
				}
				case "CompletedCopyLink":
					return $.emit(EditorEvents.CopiedBlockLink({ id: p.id, copied: message.copied }))
				case "PickedBlockAction": {
					const targets = present(p.blocks, menuTargets($.model))
					const first = targets[0]
					if (first === undefined) {
						return $.model
					}
					if (message.value === "copy-link") {
						const anchor = anchorOf(p, first)
						return p.blockLink === undefined || anchor === undefined
							? $.model
							: $.run(CopyBlockLink.make({ text: `${p.blockLink}#${blockElementId(anchor)}` }))
					}
					if (message.value.startsWith("action:")) {
						return blocksAction(targets, message.value.slice("action:".length))
					}
					if (!editable(p)) {
						return $.model
					}
					const settle = (blocks: ReadonlyArray<Block>, caret: string) =>
						edits(
							$.evolve({
								select: putBack(caretAt(caret, blocks)),
								nonce: (n) => n + 1,
								chosen: [],
							}),
							blocks,
						)
					if (message.value.startsWith("move-to:")) {
						const to = message.value.slice("move-to:".length)
						const going = new Set(withChildren(p.blocks, targets))
						const index = p.blocks.findIndex((b) => b.id === first)
						const blocks = deleteBlocks(p.blocks, targets)
						return settle(blocks, blocks[Math.max(0, index - 1)]?.id ?? blocks[0]?.id ?? "").emit(
							EditorEvents.RequestedMoveBlocks({
								id: p.id,
								to,
								blocks: p.blocks.filter((b) => going.has(b.id)),
							}),
						)
					}
					switch (message.value) {
						case "duplicate": {
							const copy = duplicateBlocks(p.blocks, targets)
							return settle(copy.blocks, copy.ids[0] ?? first)
						}
						case "sync": {
							const ids = mintIds($.model, p.id)
							return settle(syncBlocks(p.blocks, targets, `synced-${ids.make()}`), first)
						}
						case "unsync":
							return settle(syncBlocks(p.blocks, targets, undefined), first)
						case "header-row:on":
						case "header-row:off":
							return settle(
								setTableHeader(p.blocks, first, message.value === "header-row:on"),
								first,
							)
						case "move-up":
							return settle(moveBlocks(p.blocks, targets, -1), first)
						case "move-down":
							return settle(moveBlocks(p.blocks, targets, 1), first)
						case "delete": {
							const index = p.blocks.findIndex((b) => b.id === first)
							const blocks = deleteBlocks(p.blocks, targets)
							return settle(blocks, blocks[Math.max(0, index - 1)]?.id ?? blocks[0]?.id ?? "")
						}
						default:
							return $.model
					}
				}
				case "PickedCellAction": {
					const cell = $.model.cell
					const block = cell === null ? undefined : p.blocks.find((b) => b.id === cell.block)
					if (cell === null || block?.type !== "table" || !editable(p)) {
						return $.model
					}
					const { row, column } = cell
					const rows = tableRows(block)
					const width = rows[0]?.length ?? 1
					const [blocks, to] = ((): readonly [
						ReadonlyArray<Block>,
						{ readonly row: number; readonly column: number },
					] => {
						switch (message.value) {
							case "insert-row-above":
								return [addTableRow(p.blocks, block.id, row), { row, column }]
							case "insert-row-below":
								return [addTableRow(p.blocks, block.id, row + 1), { row: row + 1, column }]
							case "insert-column-left":
								return [addTableColumn(p.blocks, block.id, column), { row, column }]
							case "insert-column-right":
								return [addTableColumn(p.blocks, block.id, column + 1), { row, column: column + 1 }]
							case "delete-row":
								return [
									removeTableRow(p.blocks, block.id, row),
									{ row: Math.min(row, rows.length - 2), column },
								]
							case "delete-column":
								return [
									removeTableColumn(p.blocks, block.id, column),
									{ row, column: Math.min(column, width - 2) },
								]
							case "header-row":
								return [
									setTableHeader(
										p.blocks,
										block.id,
										message.checked ?? block.table?.header !== true,
									),
									{ row, column },
								]
							default:
								return [p.blocks, { row, column }]
						}
					})()
					if (blocks === p.blocks) {
						return $.model
					}
					// the caret goes back to the cell, or to the one that took its place
					return edits(
						$.evolve({
							select: { ...putBack(caretAt(block.id, blocks)), cell: to },
							nonce: (n) => n + 1,
							cell: { block: block.id, ...to },
						}),
						blocks,
					)
				}
				case "PickedBlockOption": {
					const targets = present(p.blocks, menuTargets($.model))
					const first = targets[0]
					if (first === undefined || !editable(p)) {
						return $.model
					}
					const blocks =
						message.group === "type"
							? turned(p.blocks, targets, message.value)
							: colorBlocks(
									p.blocks,
									targets,
									Schema.is(BlockColor)(message.value) ? message.value : undefined,
								)
					return edits(
						$.evolve({ select: putBack(caretAt(first, blocks)), nonce: (n) => n + 1, chosen: [] }),
						blocks,
					)
				}
				case "HoveredItem":
					return $.evolve({ active: message.index })
				case "PickedItem":
					return pick(message.index)
				case "PressedShortcut":
					if (message.shortcut === "comment") {
						return commentKey()
					}
					if (message.shortcut === "escape") {
						return $.evolve({ toolbar: "hidden", trigger: null })
					}
					if (message.shortcut === "link") {
						return openLinkForm()
					}
					return showToolbar($.model, p) ? $.run(HtmlCommand.focus(TurnSelect, silent)) : $.model
				case "ClickedLink":
					return $.emit(EditorEvents.RequestedOpenLink({ id: p.id, href: message.href }))
				case "TickedTodo":
					return $.emit(
						EditorEvents.RequestedTick({ id: p.id, nth: message.nth, checked: message.checked }),
					)
				case "AddedFile":
					return $.emit(
						EditorEvents.RequestedUpload({ id: p.id, block: message.block, ...message.file }),
					)
				case "CanceledUpload":
					return $.emit(EditorEvents.RequestedCancelUpload({ id: p.id, block: message.block }))
				case "PressedEmbedAction":
					return $.emit(
						EditorEvents.RequestedEmbedAction({
							id: p.id,
							block: message.block,
							action: message.action,
						}),
					)
				case "RetriedUpload":
					return $.emit(EditorEvents.RequestedRetryUpload({ id: p.id, block: message.block }))
				case "PressedButton": {
					// its blocks go in here; the rows it adds are the app's to make
					const pressed = pressButton(p.blocks, message.block, ids.make)
					const request = EditorEvents.RequestedPressButton({
						id: p.id,
						block: message.block,
						steps: pressed.steps,
					})
					if (pressed.blocks === p.blocks) {
						return pressed.steps.length === 0 ? $.model : $.emit(request)
					}
					const step = edits($.evolve({ minted: ids.minted }), pressed.blocks)
					return pressed.steps.length === 0 ? step : step.emit(request)
				}
				case "OpenedButton":
					return editable(p) ? $.evolve({ buttonEditor: message.block }) : $.model
				case "RefusedCopy":
					return $.evolve({}).send(ToastProvider, showToast(copyRefusedToast(message.cut)))
				case "ClosedButton":
					return $.evolve({ buttonEditor: null })
				case "EditedButtonLabel":
					return edits(
						$.evolve({}),
						p.blocks.map((b) =>
							b.id === message.block
								? { ...b, content: message.label === "" ? [] : [{ text: message.label }] }
								: b,
						),
					)
				case "EditedButtonSteps":
					return edits(
						$.evolve({}),
						p.blocks.map((b) =>
							b.id === message.block ? { ...b, button: { steps: message.steps } } : b,
						),
					)
				case "ClickedMention":
					return $.emit(EditorEvents.RequestedOpenMention({ id: p.id, mention: message.mention }))
				case "MovedFocus":
					if (message.within) {
						return $.evolve({ focused: true })
					}
					return $.evolve({ focused: false, trigger: null, toolbar: "auto" }).emit(
						EditorEvents.Blurred({ id: p.id }),
					)
				case "HeldSelection":
				case "CompletedFocus":
					return $.model
				case "ClickedMark": {
					const range = $.model.selection
					if (range === null || isCollapsed(range) || !editable(p)) {
						return $.model
					}
					return formatted(toggleMark(p.blocks, range, message.mark), range)
				}
				case "ToggledColorMenu":
					if (!message.open) {
						return $.model.toolbar === "color" ? $.evolve({ toolbar: "auto" }) : $.model
					}
					return $.model.selection === null || isCollapsed($.model.selection) || !editable(p)
						? $.model
						: $.evolve({ toolbar: "color" })
				case "PickedTextColor": {
					const range = $.model.selection
					if (range === null || isCollapsed(range) || !editable(p)) {
						return $.evolve({ toolbar: "auto" })
					}
					const tone = Schema.is(BlockColor)(message.value) ? message.value : undefined
					return formatted(colorText(p.blocks, range, message.kind, tone), range)
				}
				case "ClickedLinkButton":
				case "ClickedEditLink":
					return openLinkForm()
				case "ClickedOpenLink": {
					const range = $.model.selection
					const link = range === null ? undefined : linkAt(p.blocks, range.focus)
					return link === undefined
						? $.model
						: $.emit(EditorEvents.RequestedOpenLink({ id: p.id, href: link.href }))
				}
				case "UpdatedLinkDraft":
					return $.evolve({ linkDraft: message.value, linkError: false })
				case "PickedLinkPage": {
					const range = $.model.linkRange
					if (range === null || !editable(p)) {
						return $.evolve({ toolbar: "auto" })
					}
					return formatted(setLink(p.blocks, range, message.href), range)
				}
				case "SubmittedLink": {
					const range = $.model.linkRange
					if (range === null || !editable(p)) {
						return $.evolve({ toolbar: "auto" })
					}
					// a page's name links the best match, as picking it would
					const page = linkPages(p.mentionOptions, $.model.linkDraft, 1)[0]
					if (page?.href !== undefined) {
						return formatted(setLink(p.blocks, range, page.href), range)
					}
					const href = $.model.linkDraft.trim()
					// an address the editor can't link (a script, a typo) keeps the form open and says so
					if (href !== "" && safeHref(href) === undefined) {
						return $.evolve({ linkError: true })
					}
					return formatted(setLink(p.blocks, range, href === "" ? undefined : href), range)
				}
				case "ClickedRemoveLink": {
					const range = $.model.linkRange ?? linkTarget()
					if (range === null || !editable(p)) {
						return $.evolve({ toolbar: "auto" })
					}
					return formatted(
						setLink(p.blocks, range, undefined),
						isCollapsed(range) ? range : { anchor: range.focus, focus: range.focus },
					)
				}
				case "PressedToolbarEscape": {
					const range = $.model.linkRange ?? $.model.selection
					return range === null
						? $.evolve({ toolbar: "auto", linkRange: null, linkError: false })
						: $.evolve({
								toolbar: "auto",
								linkRange: null,
								linkError: false,
								select: putBack(range),
								nonce: (n) => n + 1,
							})
				}
				case "PickedTurnInto": {
					const range = $.model.selection
					if (range === null || !editable(p)) {
						return $.model
					}
					const ids = blocksIn(p.blocks, range).map((b) => b.id)
					const blocks = turned(p.blocks, ids, message.kind)
					return formatted(blocks, range)
				}
				case "ClickedAction": {
					const range = $.model.selection
					if (range === null || !(p.actions ?? []).some((a) => a.id === message.action)) {
						return $.model
					}
					return $.emit(
						EditorEvents.RequestedAction({
							id: p.id,
							action: message.action,
							range,
							text: textIn(p.blocks, range),
							markdown: toMarkdown(blocksIn(p.blocks, range)),
						}),
					)
				}
				case "AgentInserted": {
					if (!editable(p)) {
						return $.model
					}
					const fresh = fromMarkdown(message.markdown, ids.make)
					if (fresh.length === 0) {
						return $.model
					}
					const index =
						message.after === null
							? p.blocks.length - 1
							: p.blocks.findIndex((b) => b.id === message.after)
					if (message.after !== null && index < 0) {
						return $.model
					}
					const onlyEmpty =
						p.blocks.length === 1 &&
						p.blocks[0] !== undefined &&
						isTextBlock(p.blocks[0]) &&
						contentLength(p.blocks[0].content) === 0
					const blocks = onlyEmpty
						? fresh
						: [...p.blocks.slice(0, index + 1), ...fresh, ...p.blocks.slice(index + 1)]
					return edits($.evolve({ minted: ids.minted }), blocks)
				}
				case "AgentReplaced": {
					const index = p.blocks.findIndex((b) => b.id === message.block)
					if (!editable(p) || index < 0) {
						return $.model
					}
					const fresh = fromMarkdown(message.markdown, ids.make).map((b, i) =>
						i === 0 ? { ...b, id: message.block } : b,
					)
					const blocks = ensureLine(
						[...p.blocks.slice(0, index), ...fresh, ...p.blocks.slice(index + 1)],
						ids.make,
					)
					return edits($.evolve({ minted: ids.minted }), blocks)
				}
				case "AgentDeleted": {
					if (!editable(p) || !p.blocks.some((b) => b.id === message.block)) {
						return $.model
					}
					const blocks = ensureLine(
						p.blocks.filter((b) => b.id !== message.block),
						ids.make,
					)
					return edits($.evolve({ minted: ids.minted }), blocks)
				}
				case "AgentChecked":
					if (!editable(p) || !p.blocks.some((b) => b.id === message.block && b.type === "todo")) {
						return $.model
					}
					return edits(
						$.evolve({}),
						updateBlock(p.blocks, message.block, { checked: message.checked }),
					)
				case "AgentRanSelectionAction": {
					// the same path as a toolbar click: select the range (in the page too), then ask the app
					const range = agentRange(p.blocks, message.blocks, message.text)
					if (
						!editable(p) ||
						typeof range === "string" ||
						!(p.actions ?? []).some((a) => a.id === message.action)
					) {
						return $.model
					}
					return $.evolve({
						selection: range,
						select: putBack(range),
						nonce: (n) => n + 1,
						trigger: null,
					}).emit(
						EditorEvents.RequestedAction({
							id: p.id,
							action: message.action,
							range,
							text: textIn(p.blocks, range),
							markdown: toMarkdown(blocksIn(p.blocks, range)),
						}),
					)
				}
			}
		},
		view: (h, model) => {
			const p = h.props
			const ids = {
				menu: partId(p, "menu"),
				list: partId(p, "list"),
				toolbar: partId(p, "toolbar"),
				aside: partId(p, "aside"),
				layer: partId(p, "held"),
				gutter: partId(p, "gutter"),
				drop: partId(p, "drop"),
				bubbles: partId(p, "bubbles"),
				databases: partId(p, "databases"),
				cellMenu: partId(p, "cell-menu"),
			}
			if (!editable(p)) {
				return h.div.attrs(sx(styles.wrap)).children(
					BlocksView(h, {
						blocks: p.blocks,
						label: p.label,
						density: compactOf(p) ? "compact" : "comfortable",
						coloured: true,
						...(p.ticks === true && {
							ticks: (nth, checked) => EditorMessage.TickedTodo({ nth, checked }),
						}),
					}),
				)
			}
			const recent = [
				...(p.recent ?? []),
				...model.recent.filter((k) => !(p.recent ?? []).includes(k)),
			]
			const items = menuItems(p, model.trigger, recent, h, p.files === true)
			const menuOpen =
				model.live && model.trigger !== null && (items.length > 0 || model.trigger.kind !== "slash")
			const handles = handlesOn(p)
			const comments = (p.comments ?? []).filter((c) => c.resolved !== true)
			const cellBlock =
				model.cell === null
					? undefined
					: p.blocks.find((b) => b.id === model.cell?.block && b.type === "table")
			const activeItem = items[model.active]
			const optionId = (i: number) => `${ids.menu}-${i}`
			const card = caretLink(model, p)
			const toolbarOpen = showToolbar(model, p) || card !== undefined
			const range = model.selection
			const pressed = (mark: Mark) =>
				range !== null && !isCollapsed(range) && rangeHasMark(p.blocks, range, mark)
			const keep = { preventDefault: true } as const
			const appActions = (agent: boolean) =>
				(p.actions ?? [])
					.filter((action) => (action.agent === true) === agent)
					.map((action) =>
						h.button
							.key(action.id)
							.attrs({
								type: "button",
								...(action.icon === undefined ? {} : { "aria-label": action.label }),
								...sx(styles.tool, action.agent && styles.toolAgent),
							})
							.on("mousedown", () => EditorMessage.HeldSelection(), keep)
							.on("click", EditorMessage.ClickedAction({ action: action.id }))
							.children(
								action.icon === undefined
									? action.agent === true
										? `✦ ${action.label}`
										: action.label
									: [
											ToolIcon(h, iconPaths[action.icon], 24),
											h.span
												.attrs(sx(styles.wideOnly))
												.children(action.agent === true ? `✦ ${action.label}` : action.label),
										],
							),
					)
			const tool = (label: string, mark: Mark, glyph: string, style: Style) =>
				h.button
					.attrs({
						type: "button",
						"aria-label": label,
						title: label,
						"aria-pressed": pressed(mark) ? "true" : "false",
						...sx(styles.tool, pressed(mark) && styles.toolPressed),
					})
					.on("mousedown", () => EditorMessage.HeldSelection(), keep)
					.on("click", EditorMessage.ClickedMark({ mark }))
					.children(h.span.attrs({ "aria-hidden": "true", ...sx(style) }).children(glyph))
			// one type for every text block the selection touches, or null when they differ
			const currentType = (() => {
				if (range === null) {
					return "paragraph"
				}
				const types = new Set(blocksIn(p.blocks, range).filter(isTextBlock).map(kindOf))
				if (types.size > 1) {
					return null
				}
				const at = p.blocks.find((b) => b.id === range.focus.block)
				return [...types][0] ?? (at === undefined ? "paragraph" : kindOf(at))
			})()
			let lastGroup = ""
			return h.div
				.attrs(sx(styles.wrap))
				.on("focusin", () => EditorMessage.MovedFocus({ within: true }))
				.on("focusout", ({ within }) =>
					within ? undefined : EditorMessage.MovedFocus({ within: false }),
				)
				.children(
					// keyed: the static copy goes away when the editor is live, and nothing else may move
					// a press and typing here before then are kept and handed to the editor (EditorEarly.ts)
					!model.live &&
						h.div
							.key("static")
							.attrs({ "data-editor-static": p.id })
							// only what fills the first screens: on a long page the live editor draws the rest
							.children(
								BlocksView(h, {
									blocks:
										p.blocks.length > STATIC_BLOCKS ? p.blocks.slice(0, STATIC_BLOCKS) : p.blocks,
									density: compactOf(p) ? "compact" : "comfortable",
									...(p.databaseHeights === undefined
										? {}
										: { databaseHeights: p.databaseHeights }),
								}),
							),
					h.div.key("layer").attrs({ id: ids.layer, "aria-hidden": "true", ...sx(styles.layer) }),
					h.div
						.key("root")
						.attrs({
							role: "textbox",
							"aria-multiline": "true",
							"aria-label": p.label,
							"aria-autocomplete": "list",
							"aria-controls": menuOpen ? ids.list : undefined,
							"aria-activedescendant":
								menuOpen && items.length > 0 ? optionId(model.active) : undefined,
							contenteditable: "true",
							spellcheck: "true",
							"data-editor": p.id,
							...sx(
								blockStyles.doc,
								compactOf(p) && blockStyles.compact,
								styles.root,
								!model.live && styles.hidden,
							),
						})
						.onMount(
							AttachEditor({
								blocks: p.blocks,
								sync: p.sync,
								placeholder: p.placeholder ?? t(h, "editor.typeForCommands"),
								emptyPlaceholder: p.emptyPlaceholder ?? t(h, "editor.writeSomethingOrPress"),
								menuOpen,
								trigger: model.trigger,
								linkChoices: (p.linkChoices?.length ?? 0) > 0,
								slash: true,
								mentions: p.mentions === true,
								...(p.blockTypes === undefined ? {} : { blockTypes: p.blockTypes }),
								select: model.select,
								pickFiles: model.pickFiles,
								own: model.own,
								...(p.placed === undefined ? {} : { placed: p.placed }),
								// the text being linked stays marked while focus is in the link form
								held:
									p.held ??
									(model.toolbar === "link"
										? model.linkRange
										: model.toolbar === "color"
											? model.selection
											: null),
								linking: model.toolbar === "link",
								menuId: ids.menu,
								toolbarId: ids.toolbar,
								asideId: ids.aside,
								layerId: ids.layer,
								handles,
								gutterId: ids.gutter,
								dropId: ids.drop,
								comments: comments.map((c) => ({
									id: c.id,
									range: c.range,
									active: c.id === p.activeComment,
								})),
								...(p.carets === undefined ? {} : { carets: p.carets }),
								...(p.found === undefined ? {} : { found: p.found }),
								bubblesId: ids.bubbles,
								databasesId: ids.databases,
								cellMenuId: ids.cellMenu,
								words: {
									contents: docWords(h, "editorBlocks.tableOfContents"),
									contentsEmpty: docWords(h, "editorBlocks.addHeadingsToThe"),
									database: docWords(h, "editorBlocks.database"),
									button: docWords(h, "editorBlocks.button"),
									editButton: t(h, "editor.editButton"),
									addRow: t(h, "editor.addRow"),
									addColumn: t(h, "editor.addColumn"),
									uploading: t(h, "editor.uploading"),
									cancel: t(h, "editor.cancel"),
									retry: t(h, "editor.retry"),
									remove: t(h, "editor.remove"),
								},
								uploads: uploadsOf(h, p.uploads),
								...(p.pageTitle === undefined ? {} : { pageTitle: p.pageTitle }),
							}).pipe(Mount.map(reportToMessage)),
						),
					// the app's database views, which the editor places over their blocks
					h.div
						.key("databases")
						.attrs({ id: ids.databases, ...sx(styles.databases, !model.live && styles.hidden) })
						// a root (on the server, in a test) has no parent to fill the slot
						.children(model.live && h.slots.databases),
					// "+" and the handle, beside the block under the pointer
					handles &&
						model.live &&
						h.div
							.key("gutter")
							.attrs({ id: ids.gutter, ...sx(styles.gutter) })
							.children(
								h.button
									.attrs({
										type: "button",
										"aria-label": t(h, "editor.addABlockBelow"),
										title: t(h, "editor.addABlockBelowAltAbove"),
										"data-block-add": "",
										...sx(styles.gutterButton),
									})
									.on("mousedown", () => EditorMessage.HeldSelection(), keep)
									.on("click", ({ alt }) => EditorMessage.ClickedAddBlock({ above: alt }))
									.children(
										h.svg
											.attrs({
												viewBox: "0 0 16 16",
												"aria-hidden": "true",
												fill: "none",
												stroke: "currentColor",
												"stroke-width": "1.75",
												"stroke-linecap": "round",
												...sx(iconStroke.w175, styles.plus),
											})
											.children(h.path.attr("d", "M8 3v10M3 8h10")),
									),
								h.span
									.attrs({
										"data-block-handle": "",
										title: t(h, "editor.dragToMoveClick"),
										...sx(styles.handle),
									})
									.children(
										Menu(h, {
											key: "block-menu",
											props: {
												label:
													model.chosen.length > 1 &&
													model.hovered !== null &&
													model.chosen.includes(model.hovered)
														? t(h, "editor.actionsForLengthBlocks", { length: model.chosen.length })
														: t(h, "editor.blockActions"),
												entries: blockMenuEntries(p, menuTargets(model), h),
												search: {
													placeholder: t(h, "editor.searchActions"),
													empty: t(h, "editor.noResults"),
												},
												iconOnly: true,
												icon: "grip",
												emphasis: "ghost",
												size: "xs",
												// left of the handle, top level with it; below it, lined up with its end, where there's no room
												...(model.menuBeside
													? { side: "inline-start" as const }
													: { align: "end" as const }),
											},
											onEmit: only({
												RequestedPick: ({ value }) => EditorMessage.PickedBlockAction({ value }),
												RequestedPickRadio: ({ group, value }) =>
													EditorMessage.PickedBlockOption({ group, value }),
											}),
										}),
									),
							),
					handles &&
						h.div.key("drop").attrs({ id: ids.drop, "aria-hidden": "true", ...sx(styles.drop) }),
					// the written-in table cell's ⋯, placed at the cell's top end
					model.live &&
						h.div
							.key("cell-menu")
							.attrs({ id: ids.cellMenu, ...sx(styles.cellMenu) })
							.children(
								cellBlock !== undefined &&
									Menu(h, {
										key: "cell-menu",
										props: {
											label: t(h, "editor.cellActions"),
											entries: cellMenuEntries(cellBlock, h),
											iconOnly: true,
											size: "xs",
											align: "end",
											tabbable: false,
										},
										onEmit: only({
											RequestedPick: ({ value }) => EditorMessage.PickedCellAction({ value }),
											RequestedToggle: ({ value, checked }) =>
												EditorMessage.PickedCellAction({ value, checked }),
										}),
									}),
							),
					// a bubble in the margin for each discussion on the text
					comments.length > 0 &&
						h.div
							.key("bubbles")
							.attrs({ id: ids.bubbles, ...sx(styles.bubbles, !model.live && styles.hidden) })
							.children(
								...comments.map((c) => {
									const count = c.count ?? 1
									const active = c.id === p.activeComment
									return h.button
										.key(c.id)
										.attrs({
											type: "button",
											"data-comment-bubble": c.id,
											"aria-label": t(h, "editor.formatcountOnExcerpt", {
												formatCount: countLabel(h, count, "comment"),
												excerpt: excerpt(textIn(p.blocks, c.range), 60),
											}),
											"aria-pressed": active ? "true" : "false",
											...sx(styles.bubble, active && styles.bubbleActive),
										})
										.on("click", EditorMessage.ClickedComment({ comment: c.id }))
										.children(
											h.svg
												.attrs({
													viewBox: "0 0 16 16",
													"aria-hidden": "true",
													fill: "none",
													stroke: "currentColor",
													"stroke-width": "1.4",
													"stroke-linejoin": "round",
													...sx(iconStroke.w140, styles.bubbleIcon),
												})
												.children(h.path.attr("d", "M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z")),
											String(count),
										)
								}),
							),
					// the `/` and `@` menu: focus stays in the text, the active option is aria-activedescendant
					h.div
						.key("menu")
						.attrs({ id: ids.menu, ...sx(styles.popover, styles.menuFrame) })
						.popover("manual", menuOpen)
						.children(
							h.div.attrs(sx(styles.menuColumns)).children(
								h.div
									.attrs({
										id: ids.list,
										role: "listbox",
										"aria-label":
											model.trigger?.kind === "slash"
												? t(h, "editor.blocks")
												: model.trigger?.kind === "link"
													? t(h, "editor.showAs")
													: model.trigger?.kind === "page"
														? t(h, "editor.linkAPage")
														: t(h, "editor.mention"),
										...sx(styles.menuList),
									})
									.children(
										...items.flatMap((item, index) => {
											const heading = item.group !== lastGroup ? item.group : null
											lastGroup = item.group
											const active = index === model.active
											const option = h.div
												.key(item.key)
												.attrs({
													id: optionId(index),
													role: "option",
													"aria-selected": active ? "true" : "false",
													...sx(styles.item, active && styles.active),
												})
												.on("mousedown", () => EditorMessage.PickedItem({ index }), keep)
												// a pointer that moves takes the highlight, not a row that opens under a resting one
												.on("pointermove", ({ pointerType }) =>
													active || pointerType === "touch"
														? undefined
														: EditorMessage.HoveredItem({ index }),
												)
												.children(...menuRow(h, item, active))
											return heading === null
												? [option]
												: [
														h.div
															.key(`g:${heading}:${index}`)
															.attrs({ role: "presentation", ...sx(styles.group) })
															.children(heading),
														option,
													]
										}),
										items.length === 0 &&
											model.trigger !== null &&
											model.trigger.kind !== "slash" &&
											h.div
												.attrs(sx(styles.empty))
												.children(
													p.mentionsLoading === true
														? t(h, "editor.searching")
														: t(h, "editor.noResults"),
												),
									),
								// what the active block type looks like
								model.trigger?.kind === "slash" &&
									activeItem?._tag === "Type" &&
									h.div.attrs({ "aria-hidden": "true", ...sx(styles.preview) }).children(
										h.div.attrs(sx(styles.previewPage)).children(
											BlocksView(h, {
												blocks:
													activeItem.item.columns === undefined
														? previewBlocks(activeItem.item.type, activeItem.item.toggle === true)
														: Array.from(
																{ length: activeItem.item.columns },
																(_, column): Block => ({
																	id: `c${column}`,
																	type: "paragraph",
																	content: [{ text: ["Plan", "Build", "Ship"][column] ?? "" }],
																	column,
																}),
															),
												density: "compact",
											}),
										),
										h.span.attrs(sx(styles.previewLabel)).children(activeItem.item.label),
										h.p.attrs(sx(styles.previewText)).children(activeItem.item.description),
									),
							),
							KeyHint(h).children(
								h.div
									.attrs({ "aria-hidden": "true", ...sx(styles.menuFooter) })
									.children(
										h.span
											.attrs(sx(styles.footerKey))
											.children(
												h.kbd.attrs(sx(styles.cap)).children("↑"),
												h.kbd.attrs(sx(styles.cap)).children("↓"),
												t(h, "editor.navigate"),
											),
										h.span
											.attrs(sx(styles.footerKey))
											.children(
												h.kbd.attrs(sx(styles.cap)).children("↵"),
												model.trigger?.kind === "slash"
													? t(h, "editor.insert")
													: t(h, "editor.link"),
											),
										h.span
											.attrs(sx(styles.footerKey))
											.children(h.kbd.attrs(sx(styles.cap)).children("Esc"), t(h, "editor.close")),
									),
							),
						),
					// the selection toolbar
					h.div
						.key("toolbar")
						.attrs({
							id: ids.toolbar,
							role: "toolbar",
							"aria-label": t(h, "editor.formatText"),
							...sx(styles.popover),
						})
						.popover("manual", toolbarOpen)
						.on(
							"keydown",
							({ key }) => (key === "Escape" ? EditorMessage.PressedToolbarEscape() : undefined),
							keep,
						)
						.children(
							model.toolbar === "link"
								? h.form
										// the editor checks the address itself: a bare domain is fine, a script isn't
										.attrs({ novalidate: "", ...sx(styles.linkForm) })
										.on("submit", EditorMessage.SubmittedLink())
										.children(
											h.div.attrs(sx(styles.linkRow)).children(
												h.input
													.ref(LinkInput)
													.attrs({
														type: "url",
														name: "href",
														"aria-label": t(h, "editor.linkAddress"),
														"aria-invalid": model.linkError ? "true" : undefined,
														"aria-describedby": model.linkError
															? `${ids.toolbar}-error`
															: undefined,
														placeholder: (p.mentionOptions ?? []).some(
															(o) => o.kind === "page" && o.href !== undefined,
														)
															? t(h, "editor.linkOrPage")
															: t(h, "editor.pasteOrTypeA"),
														autocomplete: "url",
														...sx(styles.linkInput, model.linkError && styles.linkInputInvalid),
													})
													.value(model.linkDraft)
													.on("input", ({ value }) => EditorMessage.UpdatedLinkDraft({ value })),
												h.button
													.attrs({ type: "submit", ...sx(styles.tool, styles.toolStrong) })
													.children(
														model.linkRange !== null &&
															rangeHref(p.blocks, model.linkRange) !== undefined
															? t(h, "editor.save")
															: t(h, "editor.link"),
													),
												model.linkRange !== null &&
													rangeHref(p.blocks, model.linkRange) !== undefined &&
													h.button
														.attrs({ type: "button", ...sx(styles.tool) })
														.on("click", EditorMessage.ClickedRemoveLink())
														.children(t(h, "editor.remove")),
											),
											model.linkError &&
												h.p
													.attrs({
														id: `${ids.toolbar}-error`,
														role: "alert",
														...sx(styles.linkError),
													})
													.children(t(h, "editor.enterAWebOr")),
											// pages whose name matches: Enter links the first, a press links any
											...(() => {
												const pages = linkPages(p.mentionOptions, model.linkDraft)
												return pages.length === 0
													? []
													: [
															h.div
																.attrs({
																	role: "group",
																	"aria-label": t(h, "editor.linkAPage"),
																	...sx(styles.linkPages),
																})
																.children(
																	...pages.map((page, i) =>
																		h.button
																			.key(page.id)
																			.attrs({
																				type: "button",
																				...sx(styles.linkPage, i === 0 && styles.linkPageFirst),
																			})
																			.on(
																				"click",
																				EditorMessage.PickedLinkPage({ href: page.href }),
																			)
																			.children(
																				h.span
																					.attrs({
																						"aria-hidden": "true",
																						...sx(styles.linkPageIcon),
																					})
																					.children(page.icon ?? "📄"),
																				h.span
																					.attrs(sx(styles.linkPageText))
																					.children(
																						h.span
																							.attrs(sx(styles.linkPageLabel))
																							.children(page.label),
																						page.detail !== undefined &&
																							h.span
																								.attrs(sx(styles.linkPageDetail))
																								.children(page.detail),
																					),
																				i === 0 &&
																					h.kbd
																						.attrs({ "aria-hidden": "true", ...sx(styles.cap) })
																						.children("↵"),
																			),
																	),
																),
														]
											})(),
										)
								: card !== undefined
									? h.div.attrs(sx(styles.toolbar)).children(
											h.button
												.attrs({
													type: "button",
													title: t(h, "editor.openHref", { href: card.href }),
													"aria-label": t(h, "editor.openHref", { href: card.href }),
													...sx(styles.tool, styles.linkHref),
												})
												.on("mousedown", () => EditorMessage.HeldSelection(), keep)
												.on("click", EditorMessage.ClickedOpenLink())
												.children(
													h.svg
														.attrs({
															viewBox: "0 0 16 16",
															"aria-hidden": "true",
															fill: "none",
															stroke: "currentColor",
															"stroke-width": "1.5",
															"stroke-linecap": "round",
															...sx(iconStroke.w150, styles.linkIcon),
														})
														.children(h.path.attr("d", "M9 3h4v4M13 3 7.5 8.5M11 9.5V13H3V5h3.5")),
													h.span
														.attrs(sx(styles.linkHrefText))
														.children(
															card.href.replace(/^https?:\/\//u, "").replace(/^mailto:/u, ""),
														),
												),
											h.span.attrs({ role: "separator", ...sx(styles.sep) }),
											h.button
												.attrs({ type: "button", ...sx(styles.tool) })
												.on("mousedown", () => EditorMessage.HeldSelection(), keep)
												.on("click", EditorMessage.ClickedEditLink())
												.children(t(h, "editor.edit")),
											h.button
												.attrs({ type: "button", ...sx(styles.tool) })
												.on("mousedown", () => EditorMessage.HeldSelection(), keep)
												.on("click", EditorMessage.ClickedRemoveLink())
												.children(t(h, "editor.remove")),
										)
									: h.div
											.attrs(sx(styles.toolbar))
											.onMount(FadeHiddenEdges({}))
											.children(
												// the app's AI actions lead; its other actions (Comment) close the row
												...appActions(true),
												appActions(true).length > 0 &&
													h.span.attrs({ role: "separator", ...sx(styles.sep) }),
												h.select
													.ref(TurnSelect)
													.attrs({
														"aria-label": t(h, "editor.turnInto"),
														title: t(h, "editor.turnInto"),
														...sx(styles.turn),
													})
													.on("change", ({ value }) =>
														EditorMessage.PickedTurnInto({ kind: value }),
													)
													.children(
														currentType === null &&
															h.option
																.key("mixed")
																.attrs({ value: "", disabled: "", hidden: "" })
																.selected(true)
																.children(t(h, "editor.mixed")),
														...turnable.flatMap((i) =>
															(p.blockTypes ?? blockItems.map((x) => x.type)).includes(i.type)
																? [
																		h.option
																			.key(kindOf(i))
																			.attrs({ value: kindOf(i) })
																			.selected(kindOf(i) === currentType)
																			.children(blockLabel(h, i)),
																	]
																: [],
														),
													),
												h.span.attrs({ role: "separator", ...sx(styles.sep) }),
												tool("Bold", "bold", "B", styles.b),
												tool("Italic", "italic", "i", styles.i),
												tool("Underline", "underline", "U", styles.u),
												tool("Strikethrough", "strike", "S", styles.s),
												tool("Code", "code", "<>", styles.mono),
												h.button
													.attrs({
														type: "button",
														"aria-label": t(h, "editor.link"),
														title: t(h, "editor.linkModK"),
														"aria-pressed":
															range !== null && rangeHref(p.blocks, range) !== undefined
																? "true"
																: "false",
														...sx(
															styles.tool,
															range !== null &&
																rangeHref(p.blocks, range) !== undefined &&
																styles.toolPressed,
														),
													})
													.on("mousedown", () => EditorMessage.HeldSelection(), keep)
													.on("click", EditorMessage.ClickedLinkButton())
													.children(
														ToolIcon(h, iconPaths.link, 24),
														h.span
															.attrs({ "aria-hidden": "true", ...sx(styles.u, styles.wideOnly) })
															.children(t(h, "editor.link")),
													),
												ColorMenu(
													h,
													model,
													range === null ? undefined : rangeColor(p.blocks, range, "color"),
													range === null ? undefined : rangeColor(p.blocks, range, "highlight"),
												),
												appActions(false).length > 0 &&
													h.span.attrs({ role: "separator", ...sx(styles.sep) }),
												...appActions(false),
											),
						),
					// the app's aside (an AI prompt), under the held range
					h.div
						.key("aside")
						.attrs({ id: ids.aside, ...sx(styles.popover, styles.aside) })
						.popover("manual", model.live && p.aside === true)
						.children(model.live && p.aside === true && h.slots.aside),
					// a button block's label and steps
					editable(p) &&
						ButtonEditor(h, {
							block:
								model.buttonEditor === null
									? undefined
									: p.blocks.find((b) => b.id === model.buttonEditor && b.type === "button"),
							targets: p.buttonTargets ?? [],
							row: p.buttonRow,
							onClose: EditorMessage.ClosedButton(),
							onLabel: (label) =>
								EditorMessage.EditedButtonLabel({ block: model.buttonEditor ?? "", label }),
							onSteps: (steps) =>
								EditorMessage.EditedButtonSteps({ block: model.buttonEditor ?? "", steps }),
						}),
				)
		},
	})
	.pipe(Component.provide(browserClipboardLayer))

/** A toolbar button's icon, drawn only on a phone, where it stands in for the button's word. */
const ToolIcon = (h: Html.H<EditorMessage>, d: string, grid: number) =>
	h.svg
		.attrs({
			viewBox: `0 0 ${grid} ${grid}`,
			"aria-hidden": "true",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "2",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			...sx(iconStroke.w200, styles.narrowOnly),
		})
		.children(h.path.attr("d", d))

/** The toolbar's Color menu: the text's color, and the color behind it. */
const ColorMenu = (
	h: Html.H<EditorMessage>,
	model: EditorModel,
	text: BlockColor | undefined,
	behind: BlockColor | undefined,
) => {
	const options = [
		{ value: "default", label: t(h, "editor.default") },
		...BlockColor.literals.map((tone) => ({ value: tone, label: colorLabels[tone] })),
	]
	const entries: ReadonlyArray<MenuEntry> = [
		{
			_tag: "Radio",
			group: "color",
			label: t(h, "editor.textColor"),
			value: text ?? "default",
			options,
		},
		{
			_tag: "Radio",
			group: "highlight",
			label: t(h, "editor.background"),
			value: behind ?? "default",
			options,
		},
	]
	const pick = (value: string, checked: boolean | undefined) => {
		const event = eventOf(entries, value, checked)
		return event?._tag === "RequestedPickRadio"
			? EditorMessage.PickedTextColor({
					kind: event.group === "highlight" ? "highlight" : "color",
					value: event.value,
				})
			: EditorMessage.ToggledColorMenu({ open: false })
	}
	return KitMenu(h, {
		key: "color",
		props: {
			open: model.toolbar === "color",
			items: itemsOf(entries),
			side: "bottom",
			align: "start",
			sideOffset: 4,
		},
		onEmit: {
			RequestedOpen: () => EditorMessage.ToggledColorMenu({ open: true }),
			RequestedClose: () => EditorMessage.ToggledColorMenu({ open: false }),
			Picked: ({ value, checked }) => pick(value, checked),
			Highlighted: () => undefined,
			RequestedQuery: () => undefined,
			Settled: () => undefined,
		},
		view: (menu) =>
			h.span.children(
				menu
					.trigger({ element: h.button })
					.attrs({
						"aria-label": t(h, "editor.color"),
						title: t(h, "editor.color"),
						...sx(styles.tool, model.toolbar === "color" && styles.toolPressed),
					})
					.children(
						h.span
							.attrs({
								"aria-hidden": "true",
								...sx(
									styles.colorGlyph,
									text !== undefined && blockStyles[text],
									behind !== undefined && styles.colorBehind,
								),
							})
							.children("A"),
						h.svg
							.attrs({ viewBox: "0 0 12 12", "aria-hidden": "true", ...sx(styles.colorChevron) })
							.children(
								h.path.attrs({
									d: "M3 4.75l3 3 3-3",
									fill: "none",
									stroke: "currentColor",
									"stroke-width": "1.5",
									"stroke-linecap": "round",
									"stroke-linejoin": "round",
								}),
							),
					),
				menu
					.positioner(h.div)
					.attrs(sx(menuPopupStyle.positioner))
					.children(
						menu
							.popup(h.div)
							.attrs(sx(motionStyles.popup, menuPopupStyle.popup))
							.children(
								...(menu.mounted || model.toolbar === "color"
									? menuRows(h, menu, entries, {
											submenu: null,
											pick,
											openSubmenu: () => EditorMessage.ToggledColorMenu({ open: true }),
											closeSubmenu: () => EditorMessage.ToggledColorMenu({ open: true }),
										})
									: []),
							),
					),
			),
	})
}

/** A label with the letters the query matched drawn stronger. */
const Matched = <M>(h: Html.H<M>, label: string, match: ReadonlyArray<number> | undefined) => {
	if (match === undefined || match.length === 0) {
		return [label]
	}
	const hit = new Set(match)
	const parts: Array<{ text: string; on: boolean }> = []
	for (let i = 0; i < label.length; i += 1) {
		const on = hit.has(i)
		const last = parts.at(-1)
		if (last !== undefined && last.on === on) {
			last.text += label.charAt(i)
		} else {
			parts.push({ text: label.charAt(i), on })
		}
	}
	return parts.map((part, i) =>
		part.on ? h.span.key(String(i)).attrs(sx(styles.matched)).children(part.text) : part.text,
	)
}

const menuRow = <M>(h: Html.H<M>, item: MenuItem, active: boolean) => {
	switch (item._tag) {
		case "Type":
			return [
				h.span.attrs({ "aria-hidden": "true", ...sx(styles.tile) }).children(item.item.glyph),
				h.span
					.attrs(sx(styles.itemText))
					.children(
						h.span.attrs(sx(styles.itemLabel)).children(...Matched(h, item.item.label, item.match)),
						h.span.attrs(sx(styles.itemDescription)).children(item.item.description),
					),
				// the Markdown that makes it, or its shortcut while it's the active row
				!active &&
					item.item.hint !== undefined &&
					h.span.attrs({ "aria-hidden": "true", ...sx(styles.hint) }).children(item.item.hint),
				active &&
					item.item.key !== undefined &&
					h.kbd
						.attrs({ "aria-hidden": "true", ...sx(styles.shortcut) })
						.children(formatKeys(`mod+alt+${item.item.key}`)),
			]
		case "Command":
			return [
				h.span
					.attrs({
						"aria-hidden": "true",
						...sx(styles.tile, item.command.agent && styles.tileAgent),
					})
					.children(item.command.glyph ?? (item.command.agent === true ? "✦" : "›")),
				h.span
					.attrs(sx(styles.itemText))
					.children(
						h.span
							.attrs(sx(styles.itemLabel))
							.children(...Matched(h, item.command.label, item.match)),
						item.command.description !== undefined &&
							h.span.attrs(sx(styles.itemDescription)).children(item.command.description),
					),
			]
		case "Mention":
			return [
				h.span
					.attrs({ "aria-hidden": "true", ...sx(styles.tile, styles.avatar) })
					.children(
						item.option.kind === "person" ||
							item.option.kind === "agent" ||
							item.option.kind === "user"
							? item.option.label.slice(0, 1).toUpperCase()
							: (item.option.icon ?? "↗"),
					),
				h.span
					.attrs(sx(styles.itemText))
					.children(
						h.span.attrs(sx(styles.itemLabel)).children(item.option.label),
						item.option.detail !== undefined &&
							h.span.attrs(sx(styles.itemDescription)).children(item.option.detail),
					),
			]
	}
}
