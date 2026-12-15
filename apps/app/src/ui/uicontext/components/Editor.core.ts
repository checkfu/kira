import { UiSchema } from "effect/ui"
import { Schema } from "effect"
import {
	Block,
	blockShortcut,
	BlockType,
	contentLength,
	deleteRange,
	fromMarkdown,
	indentOf,
	inColumnOf,
	emptyTable,
	insertImage,
	isPerson,
	isTextBlock,
	linkMentions,
	makeBlock,
	MentionRef,
	mentionRef,
	newBlockId,
	normalize,
	paragraph,
	parseInline,
	plainText,
	pressEnter,
	Range,
	safeHref,
	setType,
	withChildren,
} from "./Blocks.ts"
import type { Edit, Inline, MakeId, Mark, Point } from "./Blocks.ts"
import { appSteps, ButtonStep } from "./domain/BlockButton.ts"
import { EditorComment } from "./domain/Comment.ts"
import { Property } from "./domain/Record.ts"
import { iconPaths } from "./icons/paths.ts"
import type { IconName } from "./icons/paths.ts"
import { dateMentions } from "./domain/DateWords.ts"
import { labels } from "./locale/labels.ts"
import { editorLabels } from "./locale/en/editor.ts"
import type { Reader } from "./locale/labels.ts"

// The block editor's core, shared by the browser's Editor and the native one: what an editor takes
// and reports, the `/` menu's items and ranking, and what picking one does to the blocks. Blocks.ts
// holds the document and the edits; each host draws and types.

const english = editorLabels
const { t } = labels(english)
type LabelKey = keyof typeof english

export const Trigger = /* @__PURE__ */ Schema.Struct({
	/** `/` for blocks, `@` for people and pages, `[[` for pages, `link` for how an address just pasted shows */
	kind: Schema.Literals(["slash", "mention", "page", "link"]),
	block: Schema.String,
	/** where the `/` or `@` is (for `[[`, the second `[`) */
	from: Schema.Number,
	query: Schema.String,
})
export type Trigger = typeof Trigger.Type

const Revision = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

export const EditorChangeToken = /* @__PURE__ */ Schema.Struct({
	session: Schema.String,
	sequence: Revision,
	revision: Revision,
})
export type EditorChangeToken = typeof EditorChangeToken.Type

export const EditorSync = /* @__PURE__ */ Schema.Struct({
	revision: Revision,
	acknowledged: Schema.optional(EditorChangeToken),
})

export const SlashCommand = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	description: Schema.optional(Schema.String),
	keywords: Schema.optional(Schema.Array(Schema.String)),
	/** the menu heading it sits under: "AI", "Embeds" */
	group: Schema.optional(Schema.String),
	/** one or two characters for its tile */
	glyph: Schema.optional(Schema.String),
	/** shown in the agent color: an AI command */
	agent: Schema.optional(Schema.Boolean),
})
export type SlashCommand = typeof SlashCommand.Type

/** A way to show a web address pasted on a line of its own. One with no `note` leaves the link as it is. */
export const LinkChoice = /* @__PURE__ */ Schema.Struct({
	...SlashCommand.fields,
	/** what picking it writes in the line's note, for the app to draw the line by */
	note: Schema.optional(Schema.String),
})
export type LinkChoice = typeof LinkChoice.Type

export const ToolbarAction = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	/** outward or destructive (share, publish, delete): an agent running it names the revision, and a person confirms */
	consequential: Schema.optional(Schema.Boolean),
	/** shown in the agent color, first in the toolbar */
	agent: Schema.optional(Schema.Boolean),
	/** on a phone the toolbar shows this icon in place of the label */
	icon: Schema.optional(Schema.Literals(Object.keys(iconPaths) as [IconName, ...Array<IconName>])),
})
export type ToolbarAction = typeof ToolbarAction.Type

export const MentionOption = /* @__PURE__ */ Schema.Struct({
	kind: Schema.String,
	id: Schema.String,
	label: Schema.String,
	href: Schema.optional(Schema.String),
	/** a second line: an email, a page's path */
	detail: Schema.optional(Schema.String),
	/** a page's icon (an emoji) */
	icon: Schema.optional(Schema.String),
})
export type MentionOption = typeof MentionOption.Type

export { EditorComment }

/** Every option `@` can pick for what was typed: the app's, and the dates the words name. */
export const mentionChoicesOf = (
	props: Pick<EditorProps, "mentionOptions" | "dates">,
	query: string,
): ReadonlyArray<MentionOption> => [
	...(props.mentionOptions ?? []),
	...(props.dates === undefined
		? []
		: dateMentions(
				query,
				new Date(props.dates.now),
				props.dates.reminders === true ? { reminders: true } : {},
			)),
]

/** A file on its way into the page: how much of it the app has sent, or why it stopped. */
export const EditorUpload = /* @__PURE__ */ Schema.Struct({
	/** the file's block */
	block: Schema.String,
	/** bytes sent so far */
	loaded: Schema.Number,
	/** in bytes */
	size: Schema.Number,
	/** it stopped: why, in a few words ("You're offline"); the card offers Retry */
	failed: Schema.optional(Schema.String),
})
export type EditorUpload = typeof EditorUpload.Type

export const EditorProps = /* @__PURE__ */ Schema.Struct({
	/** this editor's id for agents, unique on the page; `editor:<id>` by default */
	agentId: Schema.optional(Schema.String),
	/** unique on the page */
	id: Schema.String,
	/** the accessible name: "Page content", "Description" */
	label: Schema.String,
	/** the document's blocks, in order; edits come back as events */
	blocks: Schema.Array(Block),
	/** Opt in from the first mount when persisting native changes asynchronously. */
	sync: Schema.optional(EditorSync),
	/** shown as plain elements, with no editing (below Can edit, a locked page) */
	readOnly: Schema.optional(Schema.Boolean),
	/** `compact`: smaller type and no block handles, for comments and descriptions in a dense app */
	density: Schema.optional(Schema.Literals(["comfortable", "compact"])),
	/** @deprecated Use `density: "compact"`. */
	compact: Schema.optional(Schema.Boolean),
	/** on the empty line with the caret */
	placeholder: Schema.optional(Schema.String),
	/** when the whole document is empty */
	emptyPlaceholder: Schema.optional(Schema.String),
	/** the block types the menu offers (default: every type but embed) */
	blockTypes: Schema.optional(Schema.Array(BlockType)),
	/** whether the menu offers blocks side by side; left out, only where every block type is offered */
	columns: Schema.optional(Schema.Boolean),
	/**
	 * A number that goes up when the blocks handed now are a change the reader asked for and the page
	 * made for them (a table picked from `/`, made on the board before its link was written): taken as
	 * a step of theirs to undo, not as someone else's change, which empties undo.
	 */
	placed: Schema.optional(Schema.Number),
	/** the app's own `/` commands, sent as `RequestedPickCommand` */
	commands: Schema.optional(Schema.Array(SlashCommand)),
	/** offered when an `https` address of another site is pasted on a line of its own; Escape keeps the link */
	linkChoices: Schema.optional(Schema.Array(LinkChoice)),
	/** `@` opens the mention menu */
	mentions: Schema.optional(Schema.Boolean),
	/** for `@` and `[[`: people, agents and pages (a page option's `detail` is its path) */
	mentionOptions: Schema.optional(Schema.Array(MentionOption)),
	/**
	 * `@` also offers dates in plain words ("next friday", "in 3 days", "dec 25 3pm"), read against
	 * `now` in the reader's zone, and with `reminders`, reminders ("remind me tomorrow 9am"). A date
	 * mention's id is its day (or instant), a reminder's its instant.
	 */
	dates: Schema.optional(
		Schema.Struct({ now: Schema.String, reminders: Schema.optional(Schema.Boolean) }),
	),
	/** shows a loading row in the mention menu while results for the query arrive */
	mentionsLoading: Schema.optional(Schema.Boolean),
	/** the app's buttons on the selection toolbar, sent as `RequestedAction` */
	actions: Schema.optional(Schema.Array(ToolbarAction)),
	/** a range the app holds highlighted, such as the text an AI is rewriting */
	held: Schema.optional(Schema.NullOr(Range)),
	/** shows the `aside` slot under the held range (or the selection): an AI prompt, a comment box */
	aside: Schema.optional(Schema.Boolean),
	/** block handles, the block menu and block selection; on unless `density` is `compact` */
	handles: Schema.optional(Schema.Boolean),
	/** the page's address: "Copy link to block" copies it with `#` and the block's anchor (`blockElementId`) */
	blockLink: Schema.optional(Schema.String),
	/**
	 * the id each block is found by when the page is next read, by its id here, for an app whose
	 * stored ids differ from the ones made while typing. One left out has none yet: no link is offered
	 */
	blockAnchors: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	/** pages the block menu's "Move to" offers; a pick sends `RequestedMoveBlocks` */
	moveTargets: Schema.optional(
		Schema.Array(
			Schema.Struct({
				id: Schema.String,
				label: Schema.String,
				icon: Schema.optional(Schema.String),
			}),
		),
	),
	/** how tall each database block's view will be, by block, so the page doesn't move as views arrive */
	databaseHeights: Schema.optional(Schema.Record(Schema.String, Schema.Number)),
	/** the databases a button block can add rows to, with their fields; without them a button only puts blocks in */
	buttonTargets: Schema.optional(
		Schema.Array(
			Schema.Struct({ id: Schema.String, title: Schema.String, fields: Schema.Array(Property) }),
		),
	),
	/** the database this page is a row of, with its fields: a button can then set the page's own fields */
	buttonRow: Schema.optional(
		Schema.Struct({ id: Schema.String, title: Schema.String, fields: Schema.Array(Property) }),
	),
	/**
	 * the block menu offers Sync, which makes the chosen blocks a synced block (`Block.synced`), and
	 * Unsync. The app keeps a synced block alike on every page that holds it
	 */
	syncs: Schema.optional(Schema.Boolean),
	/** discussions on ranges of the text: highlighted, with a bubble each in the margin */
	comments: Schema.optional(Schema.Array(EditorComment)),
	/** where other people are in the text: each one's caret in their color, named, and what they selected */
	carets: Schema.optional(
		Schema.Array(
			Schema.Struct({ id: Schema.String, range: Range, color: Schema.String, name: Schema.String }),
		),
	),
	/** the discussion that is open now: its highlight is stronger */
	activeComment: Schema.optional(Schema.NullOr(Schema.String)),
	/** block menu keys picked lately (newest first), shown as "Recent" in the `/` menu */
	recent: Schema.optional(Schema.Array(Schema.String)),
	/**
	 * the title above this body (a textarea whose `data-page-title` says this): the caret goes between the
	 * two as between two lines, by the arrows, Enter and Backspace
	 */
	pageTitle: Schema.optional(Schema.String),
	/** files on their way in, by block: each file's card shows how far it got, or why it stopped */
	uploads: Schema.optional(Schema.Array(EditorUpload)),
	/**
	 * The `/` menu offers File, whatever `blockTypes` says: it opens the system's picker, and what is
	 * picked comes in as `RequestedUpload`. Native offers Image this way too, with the app's pickers
	 * (`PickFiles`). (The browser takes files dropped and pasted always.)
	 */
	files: Schema.optional(Schema.Boolean),
})
export type EditorProps = typeof EditorProps.Type

export const EditorEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** Keep blocks immediately. Native edits include an acknowledgement token in revisioned mode. */
	RequestedChange: {
		id: Schema.String,
		blocks: Schema.Array(Block),
		change: Schema.optional(EditorChangeToken),
	},
	/** one of the app's `/` commands; the `/query` is already gone from the line */
	RequestedPickCommand: { id: Schema.String, command: Schema.String, block: Schema.String },
	/** the person typed after `@`: answer with `mentionOptions` */
	RequestedQueryMention: { id: Schema.String, query: Schema.String },
	/** a web address was pasted on a line of its own, and `linkChoices` are offered for it: a choice that needs the page read can join them once it is */
	RequestedLinkChoices: { id: Schema.String, href: Schema.String },
	/** a toolbar action on the selection */
	RequestedAction: {
		id: Schema.String,
		action: Schema.String,
		range: Range,
		text: Schema.String,
		markdown: Schema.String,
	},
	/** Mod+click on a link, or a click on a card */
	RequestedOpenLink: { id: Schema.String, href: Schema.String },
	/** a click on a mention of a person, agent or page: open it */
	RequestedOpenMention: { id: Schema.String, mention: MentionRef },
	/** the caret or the selection moved, or left the text (null) */
	ChangedSelection: { id: Schema.String, range: Schema.NullOr(Range) },
	/** "Copy link to block" in the block menu was done, or the browser would not: say which */
	CopiedBlockLink: { id: Schema.String, copied: Schema.Boolean },
	/** focus left the editor and its parts: a good time to save */
	Blurred: { id: Schema.String },
	/** a comment's highlight or bubble was clicked: show its thread */
	RequestedOpenComment: { id: Schema.String, comment: Schema.String },
	/**
	 * "Move to" in the block menu: put `blocks` (the chosen ones, with what's nested under them) at
	 * the end of page `to`. They're already gone from this page, with a `RequestedChange`
	 */
	RequestedMoveBlocks: { id: Schema.String, to: Schema.String, blocks: Schema.Array(Block) },
	/**
	 * A button block was pressed. The blocks its steps put in are already there, with a
	 * `RequestedChange`; add the rows `steps` asks for (`setValues` gives each row's values).
	 */
	RequestedPressButton: {
		id: Schema.String,
		block: Schema.String,
		steps: Schema.Array(ButtonStep),
	},
	/**
	 * A picture or another file was pasted, dropped or chosen. Its block shows the local `preview`
	 * while uploading; store the file (fetch it from `preview`), then send the block back with its
	 * address (`storedImage`, `storedFile`). A file's card shows `uploads`: send its progress there,
	 * and why it stopped when it fails.
	 */
	RequestedUpload: {
		id: Schema.String,
		block: Schema.String,
		name: Schema.String,
		size: Schema.Number,
		type: Schema.String,
		preview: Schema.String,
	},
	/** Cancel or Remove on a file's card: stop sending it. Its block is already gone, with a `RequestedChange` */
	RequestedCancelUpload: { id: Schema.String, block: Schema.String },
	/** one of a card's `actions` was pressed: `action` is its id */
	RequestedEmbedAction: { id: Schema.String, block: Schema.String, action: Schema.String },
	/** Retry on a file that stopped: send it again from its `preview` */
	RequestedRetryUpload: { id: Schema.String, block: Schema.String },
})

// ---------------------------------------------------------------------------
// The menu
// ---------------------------------------------------------------------------

export type BlockItem = {
	readonly type: BlockType
	readonly label: string
	readonly description: string
	readonly hint?: string
	/** the key that turns a line into it: Mod+Alt and this */
	readonly key?: string
	readonly glyph: string
	readonly keywords: ReadonlyArray<string>
	/** a layout, not a type: this many columns of empty lines (`insertColumns`) */
	readonly columns?: 2 | 3
	/** a heading that folds what's under it */
	readonly toggle?: true
}

/** The key a block item is known by in the menu and in `recent`. */
/** What each block color is called, in the block menu and the Native block actions. */
export const blockColorLabels: Readonly<Record<NonNullable<Block["color"]>, string>> = {
	gray: "Gray",
	red: "Red",
	orange: "Orange",
	yellow: "Yellow",
	green: "Green",
	blue: "Blue",
	indigo: "Indigo",
	purple: "Purple",
}

export const itemKey = (item: BlockItem) =>
	item.columns !== undefined
		? `t:columns-${item.columns}`
		: item.toggle === true
			? `t:${item.type}-toggle`
			: `t:${item.type}`

/** The block types, as the `/` menu offers them. */
export const blockItems: ReadonlyArray<BlockItem> = [
	{
		type: "paragraph",
		label: "Text",
		description: "Just start writing with plain text.",
		key: "0",
		glyph: "Aa",
		keywords: ["plain", "paragraph"],
	},
	{
		type: "heading1",
		label: "Heading 1",
		description: "Big section heading.",
		hint: "#",
		key: "1",
		glyph: "H1",
		keywords: ["h1", "title"],
	},
	{
		type: "heading2",
		label: "Heading 2",
		description: "Medium section heading.",
		hint: "##",
		key: "2",
		glyph: "H2",
		keywords: ["h2", "subtitle"],
	},
	{
		type: "heading3",
		label: "Heading 3",
		description: "Small section heading.",
		hint: "###",
		key: "3",
		glyph: "H3",
		keywords: ["h3"],
	},
	{
		type: "bulleted",
		label: "Bulleted list",
		description: "A simple bulleted list.",
		hint: "-",
		key: "5",
		glyph: "•",
		keywords: ["bullet", "ul", "unordered"],
	},
	{
		type: "numbered",
		label: "Numbered list",
		description: "A list with numbering.",
		hint: "1.",
		key: "6",
		glyph: "1.",
		keywords: ["ol", "ordered", "number"],
	},
	{
		type: "todo",
		label: "To-do list",
		description: "Track tasks with check boxes.",
		hint: "[]",
		key: "4",
		glyph: "☐",
		keywords: ["todo", "task", "checkbox", "check"],
	},
	{
		type: "toggle",
		label: "Toggle list",
		description: "Hide and show what's inside.",
		hint: ">",
		key: "7",
		glyph: "▶",
		keywords: ["collapse", "details", "fold"],
	},
	{
		type: "heading1",
		toggle: true,
		label: "Toggle heading 1",
		description: "A heading that hides what’s under it.",
		glyph: "▶H1",
		keywords: ["toggle", "collapse", "fold", "h1"],
	},
	{
		type: "heading2",
		toggle: true,
		label: "Toggle heading 2",
		description: "A heading that hides what’s under it.",
		glyph: "▶H2",
		keywords: ["toggle", "collapse", "fold", "h2"],
	},
	{
		type: "heading3",
		toggle: true,
		label: "Toggle heading 3",
		description: "A heading that hides what’s under it.",
		glyph: "▶H3",
		keywords: ["toggle", "collapse", "fold", "h3"],
	},
	{
		type: "quote",
		label: "Quote",
		description: "Capture a quote.",
		hint: '"',
		glyph: "❝",
		keywords: ["blockquote", "citation"],
	},
	{
		type: "callout",
		label: "Callout",
		description: "Make writing stand out.",
		hint: "!",
		glyph: "💡",
		keywords: ["note", "info", "tip", "warning"],
	},
	{
		type: "code",
		label: "Code",
		description: "Capture a code snippet.",
		hint: "```",
		key: "8",
		glyph: "</>",
		keywords: ["snippet", "pre"],
	},
	{
		type: "table",
		label: "Simple table",
		description: "Rows and columns of text.",
		glyph: "▦",
		keywords: ["table", "grid", "rows", "columns", "cells"],
	},
	{
		type: "divider",
		label: "Divider",
		description: "Visually divide blocks.",
		hint: "---",
		glyph: "—",
		keywords: ["hr", "line", "separator", "rule"],
	},
	{
		type: "image",
		label: "Image",
		description: "Upload or paste a picture.",
		glyph: "▣",
		keywords: ["picture", "photo", "screenshot", "img", "upload"],
	},
	{
		type: "paragraph",
		columns: 2,
		label: "2 columns",
		description: "Two columns side by side.",
		glyph: "▥",
		keywords: ["columns", "layout", "side by side", "split"],
	},
	{
		type: "paragraph",
		columns: 3,
		label: "3 columns",
		description: "Three columns side by side.",
		glyph: "▥",
		keywords: ["columns", "layout", "side by side", "split"],
	},
	{
		type: "toc",
		label: "Table of contents",
		description: "Links to every heading on the page.",
		glyph: "≡",
		keywords: ["toc", "contents", "outline", "headings"],
	},
	{
		type: "button",
		label: "Button",
		description: "Runs its steps when pressed.",
		glyph: "▷",
		keywords: ["button", "action", "template", "automation", "add row"],
	},
]

// each block's name and description, by its menu key
export const blockWords: Readonly<Record<string, readonly [LabelKey, LabelKey]>> = {
	"t:paragraph": ["editor.block.paragraph", "editor.block.paragraphDescription"],
	"t:heading1": ["editor.block.heading1", "editor.block.heading1Description"],
	"t:heading2": ["editor.block.heading2", "editor.block.heading2Description"],
	"t:heading3": ["editor.block.heading3", "editor.block.heading3Description"],
	"t:bulleted": ["editor.block.bulleted", "editor.block.bulletedDescription"],
	"t:numbered": ["editor.block.numbered", "editor.block.numberedDescription"],
	"t:todo": ["editor.block.todo", "editor.block.todoDescription"],
	"t:toggle": ["editor.block.toggle", "editor.block.toggleDescription"],
	"t:heading1-toggle": ["editor.block.toggleHeading1", "editor.block.toggleHeadingDescription"],
	"t:heading2-toggle": ["editor.block.toggleHeading2", "editor.block.toggleHeadingDescription"],
	"t:heading3-toggle": ["editor.block.toggleHeading3", "editor.block.toggleHeadingDescription"],
	"t:quote": ["editor.block.quote", "editor.block.quoteDescription"],
	"t:callout": ["editor.block.callout", "editor.block.calloutDescription"],
	"t:code": ["editor.block.code", "editor.block.codeDescription"],
	"t:table": ["editor.block.table", "editor.block.tableDescription"],
	"t:divider": ["editor.block.divider", "editor.block.dividerDescription"],
	"t:image": ["editor.block.image", "editor.block.imageDescription"],
	"t:columns-2": ["editor.block.columns2", "editor.block.columns2Description"],
	"t:columns-3": ["editor.block.columns3", "editor.block.columns3Description"],
	"t:toc": ["editor.block.toc", "editor.block.tocDescription"],
	"t:button": ["editor.block.button", "editor.block.buttonDescription"],
	"t:embed": ["editor.block.file", "editor.block.fileDescription"],
}

/** A file, as a card the app uploads: offered when the app takes files (`files`). */
export const fileItem: BlockItem = {
	type: "embed",
	label: "File",
	description: "Upload a PDF or any other file.",
	glyph: "⎘",
	keywords: ["file", "pdf", "upload", "attach", "attachment", "documents"],
}

/** The block types with their names and descriptions in the reader's language. */
export const localBlockItems = (from: Reader): ReadonlyArray<BlockItem> =>
	blockItems.map((item) => {
		const words = blockWords[itemKey(item)]
		return words === undefined
			? item
			: { ...item, label: t(from, words[0]), description: t(from, words[1]) }
	})

export type MenuItem =
	| {
			readonly _tag: "Type"
			readonly key: string
			readonly item: BlockItem
			readonly group: string
			readonly match?: ReadonlyArray<number>
	  }
	| {
			readonly _tag: "Command"
			readonly key: string
			readonly command: SlashCommand
			readonly group: string
			readonly match?: ReadonlyArray<number>
	  }
	| {
			readonly _tag: "Mention"
			readonly key: string
			readonly option: MentionOption
			readonly group: string
	  }

/** The menu heading for each kind of mention. */
const kindGroups: ReadonlyMap<string, string> = new Map([
	["person", "People"],
	["user", "People"],
	["agent", "Agents"],
	["page", "Pages"],
	["issue", "Issues"],
	["project", "Projects"],
	["date", "Dates"],
	["reminder", "Reminders"],
	["file", "Files"],
])

/**
 * Where the letters of `query` fall in `text`, in order, or null when they don't all appear. Each
 * letter prefers the start of a word, so "bl" finds the b and l of "Bulleted list".
 */
export const fuzzyIndexes = (query: string, text: string): ReadonlyArray<number> | null => {
	const q = query.toLowerCase().replaceAll(/\s+/gu, "")
	const t = text.toLowerCase()
	const out: Array<number> = []
	let from = 0
	for (const ch of q) {
		let at = -1
		for (let i = from; i < t.length; i += 1) {
			if (t[i] !== ch) {
				continue
			}
			const start = i === 0 || /[\s\-_/]/u.test(t[i - 1] ?? "")
			if (at < 0) {
				at = i
			}
			if (start) {
				at = i
				break
			}
			// a letter right after the last match keeps the run going
			if (out.length > 0 && i === out.at(-1)! + 1) {
				break
			}
		}
		if (at < 0) {
			return null
		}
		out.push(at)
		from = at + 1
	}
	return out
}

/** How well `query` matches a label and its keywords: 0 for not at all. */
export const fuzzyScore = (query: string, label: string, keywords: ReadonlyArray<string>) => {
	const q = query.trim().toLowerCase()
	if (q === "") {
		return 1
	}
	const l = label.toLowerCase()
	if (l === q) {
		return 101
	}
	// a word the item is known by beats a longer name that only starts with it: "table" is a
	// database before it is a table of contents
	if (keywords.some((k) => k.toLowerCase() === q)) {
		return 100
	}
	if (l.startsWith(q)) {
		return 100 - l.length / 100
	}
	if (l.split(/\s+/u).some((word) => word.startsWith(q))) {
		return 80
	}
	if (keywords.some((k) => k.toLowerCase().startsWith(q))) {
		return 70
	}
	if (l.includes(q)) {
		return 60
	}
	const indexes = fuzzyIndexes(q, label)
	// the first letters of its words: "bl" for Bulleted list
	if (
		indexes !== null &&
		q.length > 1 &&
		indexes.every((i) => i === 0 || /\s/u.test(label[i - 1] ?? ""))
	) {
		return 75
	}
	if (indexes !== null) {
		// tighter runs and earlier letters rank higher
		const spread = indexes.at(-1)! - indexes[0]!
		return 40 - Math.min(20, spread) - Math.min(10, indexes[0]!)
	}
	return keywords.some((k) => fuzzyIndexes(q, k) !== null) ? 10 : 0
}

/**
 * The pages a link can go to for what's typed in the link form: the `mentionOptions` pages with an
 * address whose title matches, best first. None while it reads as an address: a scheme, a path, a domain.
 */
export const linkPages = (
	options: ReadonlyArray<MentionOption> | undefined,
	draft: string,
	limit = 6,
): ReadonlyArray<MentionOption> => {
	const q = draft.trim()
	if (q === "" || safeHref(q) !== undefined || /^[a-z][a-z0-9+.-]*:/iu.test(q)) {
		return []
	}
	return (
		(options ?? [])
			.filter((o) => o.kind === "page" && o.href !== undefined)
			.map((o) => ({ o, score: fuzzyScore(q, o.label, []) }))
			// a name that holds what's typed, or whose words start with it; scattered letters are too loose here
			.filter((x) => x.score >= 60)
			.sort((a, b) => b.score - a.score)
			.slice(0, limit)
			.map((x) => x.o)
	)
}

/**
 * A field's Markdown with `start`..`end` linked to `href`: the picked words, or `label` (a page's
 * name, the address) when none are picked. Brackets in the words are escaped. The caret lands after.
 */
export const linkInField = (
	text: string,
	start: number,
	end: number,
	href: string,
	label: string,
): { readonly text: string; readonly start: number; readonly end: number } => {
	const from = Math.max(0, Math.min(start, end, text.length))
	const to = Math.min(text.length, Math.max(start, end))
	const words = (to > from ? text.slice(from, to) : label).replaceAll(/[[\]]/gu, (c) => `\\${c}`)
	const link = `[${words}](${href.replaceAll(")", "%29").replaceAll(" ", "%20")})`
	const at = from + link.length
	return { text: `${text.slice(0, from)}${link}${text.slice(to)}`, start: at, end: at }
}

const labelMatch = (query: string, label: string) => {
	const q = query.trim()
	if (q === "") {
		return undefined
	}
	const at = label.toLowerCase().indexOf(q.toLowerCase())
	if (at >= 0) {
		return Array.from({ length: q.length }, (_, i) => at + i)
	}
	return fuzzyIndexes(q, label) ?? undefined
}

/**
 * What the menu shows for the current trigger, best first. With nothing typed after `/`, the items
 * picked lately (`recent`, newest first) come first under "Recent".
 */
export const menuItems = (
	props: EditorProps,
	trigger: Trigger | null,
	recent: ReadonlyArray<string> = [],
	from: Reader = {},
	/** offer File too (`fileItem`) */
	files = false,
): ReadonlyArray<MenuItem> => {
	if (trigger === null) {
		return []
	}
	if (trigger.kind === "link") {
		return (props.linkChoices ?? []).map((command) => ({
			_tag: "Command",
			key: `l:${command.id}`,
			command,
			group: t(from, "editor.showAs"),
		}))
	}
	if (trigger.kind === "mention" || trigger.kind === "page") {
		// `[[` links a page: people and agents aren't offered
		// what's typed narrows the list, best match first, also when the app answers with every option
		const options = (props.mentionOptions ?? [])
			.filter(
				(option) =>
					trigger.kind === "mention" ||
					!isPerson({ kind: option.kind, id: option.id, label: option.label }),
			)
			.map((option) => ({
				option,
				score:
					trigger.query === ""
						? 1
						: fuzzyScore(
								trigger.query,
								option.label,
								option.detail === undefined ? [] : [option.detail],
							),
			}))
			.filter(({ score }) => score > 0)
			.sort((a, b) => b.score - a.score)
			.map(({ option }) => option)
		// dates come from the words themselves, so they skip the fuzzy match; first when the words name one
		const dates: ReadonlyArray<MentionOption> =
			trigger.kind === "mention" && props.dates !== undefined
				? dateMentions(
						trigger.query,
						new Date(props.dates.now),
						props.dates.reminders === true ? { reminders: true } : {},
					)
				: []
		const ordered =
			trigger.query.trim() !== "" && dates.length > 0
				? [...dates, ...options]
				: [...options, ...dates]
		return gather<MenuItem>(
			ordered.map((option) => ({
				_tag: "Mention",
				key: `${option.kind}:${option.id}`,
				option,
				group:
					kindGroups.get(option.kind) ??
					`${option.kind.slice(0, 1).toUpperCase()}${option.kind.slice(1)}`,
			})),
		)
	}
	const allowed = new Set(props.blockTypes ?? [...blockItems.map((i) => i.type), "embed"])
	const fileWords = blockWords[itemKey(fileItem)]!
	const offeredItems = files
		? [
				...localBlockItems(from),
				{ ...fileItem, label: t(from, fileWords[0]), description: t(from, fileWords[1]) },
			]
		: localBlockItems(from)
	const types = offeredItems.flatMap((item) => {
		// columns are a layout, not a type: an app that takes only some types says whether it keeps them
		const offered =
			(allowed.has(item.type) || itemKey(item) === itemKey(fileItem)) &&
			(item.columns === undefined || (props.columns ?? props.blockTypes === undefined))
		const score = offered ? fuzzyScore(trigger.query, item.label, [...item.keywords, item.type]) : 0
		return score > 0 ? [{ item, score }] : []
	})
	const commands = (props.commands ?? []).flatMap((command) => {
		const score = fuzzyScore(trigger.query, command.label, command.keywords ?? [])
		return score > 0 ? [{ command, score }] : []
	})
	const query = trigger.query.trim() !== ""
	const ranked = <T extends { readonly score: number }>(xs: ReadonlyArray<T>) =>
		query ? [...xs].sort((a, b) => b.score - a.score) : xs
	const commandItem = (command: SlashCommand, key: string, group: string): MenuItem => {
		const match = labelMatch(trigger.query, command.label)
		return match === undefined
			? { _tag: "Command", key, command, group }
			: { _tag: "Command", key, command, group, match }
	}
	const typeItem = (item: BlockItem, key: string, group: string): MenuItem => {
		const match = labelMatch(trigger.query, item.label)
		return match === undefined
			? { _tag: "Type", key, item, group }
			: { _tag: "Type", key, item, group, match }
	}
	const basic = t(from, "editor.groupBasicBlocks")
	const media = t(from, "editor.groupMedia")
	const advanced = t(from, "editor.groupAdvanced")
	const groupOf = (item: BlockItem) =>
		item.type === "image" || item.type === "embed"
			? media
			: item.columns !== undefined || item.type === "toc" || item.type === "button"
				? advanced
				: basic
	const typeItems = ranked(types).map(({ item, score }) => ({
		score,
		item: typeItem(item, itemKey(item), groupOf(item)),
	}))
	const commandItems = ranked(commands).map(({ command, score }) => ({
		score,
		item: commandItem(command, `c:${command.id}`, command.group ?? t(from, "editor.groupActions")),
	}))
	if (query) {
		// best match first; each group stays together, the group of the best match leading
		return gather(
			[...commandItems, ...typeItems].sort((a, b) => b.score - a.score).map((x) => x.item),
		)
	}
	const recentItems = recent.slice(0, 3).flatMap((key): ReadonlyArray<MenuItem> => {
		const type = types.find(({ item }) => itemKey(item) === key)
		if (type !== undefined) {
			return [typeItem(type.item, `r:${key}`, t(from, "editor.groupRecent"))]
		}
		const command = commands.find(({ command }) => `c:${command.id}` === key)
		return command === undefined
			? []
			: [commandItem(command.command, `r:${key}`, t(from, "editor.groupRecent"))]
	})
	// recent first, then the basic blocks, the app's own groups ("Databases", "AI"), media and the advanced ones
	const byGroup = (group: string) =>
		typeItems.filter((x) => x.item.group === group).map((x) => x.item)
	return [
		...recentItems,
		...byGroup(basic),
		...gather(commandItems.map((x) => x.item)),
		...byGroup(media),
		...byGroup(advanced),
	]
}

/** Items with the same heading together, in the order each heading first shows up, so no heading shows twice. */
const gather = <T extends { readonly group: string }>(
	items: ReadonlyArray<T>,
): ReadonlyArray<T> => {
	const groups = new Map<string, Array<T>>()
	for (const item of items) {
		const list = groups.get(item.group)
		if (list === undefined) {
			groups.set(item.group, [item])
		} else {
			list.push(item)
		}
	}
	return [...groups.values()].flat()
}

/** The text a trigger covers: `/query`, `@query`, or `[[query`. */
export const triggerRange = (trigger: Trigger): Range => ({
	anchor: {
		block: trigger.block,
		offset: trigger.kind === "page" ? trigger.from - 1 : trigger.from,
	},
	focus: { block: trigger.block, offset: trigger.from + 1 + trigger.query.length },
})

/** The key a `/` menu item is remembered by in `recent`. */
export const recentKey = (item: MenuItem) => item.key.replace(/^r:/u, "")

/** Picks a block type from the `/` menu: an empty line becomes it; otherwise it goes below. */
export const applyBlockType = (
	blocks: ReadonlyArray<Block>,
	trigger: Trigger,
	type: BlockType,
	makeId: MakeId = newBlockId,
	toggle = false,
) => {
	const cleared = deleteRange(blocks, triggerRange(trigger))
	const index = cleared.blocks.findIndex((b) => b.id === trigger.block)
	const block = cleared.blocks[index]
	if (block === undefined) {
		return cleared
	}
	const empty = isTextBlock(block) && contentLength(block.content) === 0
	if (type === "image") {
		return insertImage(cleared.blocks, block.id, undefined, makeId)
	}
	if (type === "divider" || type === "toc" || type === "button" || type === "table") {
		const next = paragraph(makeId())
		const divider: Block =
			type === "button"
				? { id: empty ? block.id : makeId(), type, content: [], button: { steps: [] } }
				: type === "table"
					? { id: empty ? block.id : makeId(), type, content: [], table: emptyTable() }
					: { id: empty ? block.id : makeId(), type, content: [] }
		const out = empty
			? [...cleared.blocks.slice(0, index), divider, next, ...cleared.blocks.slice(index + 1)]
			: [...cleared.blocks.slice(0, index + 1), divider, next, ...cleared.blocks.slice(index + 1)]
		// a new table is written in from its first cell
		return { blocks: out, caret: { block: type === "table" ? divider.id : next.id, offset: 0 } }
	}
	if (empty || cleared.caret.offset === 0) {
		return { blocks: setType(cleared.blocks, block.id, type, { toggle }), caret: cleared.caret }
	}
	const fresh = makeBlock(makeId(), type, [], {
		indent: block.indent,
		checked: type === "todo" ? false : undefined,
		toggle,
	})
	return {
		blocks: [...cleared.blocks.slice(0, index + 1), fresh, ...cleared.blocks.slice(index + 1)],
		caret: { block: fresh.id, offset: 0 },
	}
}

/**
 * A press of button block `id`: the blocks its insert steps write go under it, nested as it is,
 * after whatever it put in before stays; `steps` are the ones the app carries out (rows to add).
 */
export const pressButton = (
	blocks: ReadonlyArray<Block>,
	id: string,
	makeId: MakeId = newBlockId,
): { readonly blocks: ReadonlyArray<Block>; readonly steps: ReadonlyArray<ButtonStep> } => {
	const index = blocks.findIndex((b) => b.id === id)
	const button = blocks[index]
	if (button === undefined || button.type !== "button") {
		return { blocks, steps: [] }
	}
	const made = (button.button?.steps ?? []).flatMap((step) =>
		step.kind === "insert" ? fromMarkdown(step.markdown, makeId) : [],
	)
	const lift = indentOf(button)
	const placed = made.map((b) => ({
		...b,
		...(lift + indentOf(b) === 0 ? {} : { indent: lift + indentOf(b) }),
		...(button.column === undefined ? {} : { column: button.column }),
	}))
	return {
		blocks: [...blocks.slice(0, index + 1), ...placed, ...blocks.slice(index + 1)],
		steps: appSteps(button.button),
	}
}

/** Ids for the blocks one update makes: the editor's prefix and a count, so update stays pure. */
export const mintIds = (
	state: { readonly seed: string; readonly minted: number },
	editorId: string,
) => {
	let minted = state.minted
	const prefix = state.seed === "" ? editorId.replaceAll(/[^a-zA-Z0-9]/gu, "") : state.seed
	return {
		make: (): string => `b${prefix}-${(minted++).toString(36)}`,
		get minted() {
			return minted
		},
	}
}

// ---------------------------------------------------------------------------
// A plain field per block
// ---------------------------------------------------------------------------

// A host without rich text editing (a phone, a terminal) edits each text block in its own plain
// field: marks as Markdown (`**bold**`, `_italic_`, `~~strike~~`, `` `code` ``, `<u>underline</u>`),
// links as `[text](href)` and mentions as `@Name`. These read a block into its field and back, and
// turn the field's Return, Backspace, `/` and `@` into the same edits the browser makes.

const WRAPS: ReadonlyArray<readonly [Mark, string, string]> = [
	["code", "`", "`"],
	["strike", "~~", "~~"],
	["italic", "_", "_"],
	["bold", "**", "**"],
	["underline", "<u>", "</u>"],
]

/** A block's text as its field shows it. Code is as written. */
export const fieldText = (block: Block): string => {
	if (block.type === "code") {
		return plainText(block.content)
	}
	return block.content
		.map((inline) => {
			if (inline.mention !== undefined) {
				return `@${inline.mention.label}`
			}
			const marked = WRAPS.reduce(
				(text, [mark, open, close]) =>
					inline.marks?.includes(mark) === true ? `${open}${text}${close}` : text,
				inline.text,
			)
			return inline.href === undefined ? marked : `[${marked}](${inline.href})`
		})
		.join("")
}

/** Text between `<u>` and `</u>` takes the underline mark; code keeps the tags as written. */
const underlined = (content: ReadonlyArray<Inline>): ReadonlyArray<Inline> => {
	let on = false
	const out: Array<Inline> = []
	for (const inline of content) {
		if (inline.mention !== undefined || inline.marks?.includes("code") === true) {
			out.push(
				on && inline.mention === undefined
					? { ...inline, marks: [...(inline.marks ?? []), "underline"] }
					: inline,
			)
			continue
		}
		inline.text.split(/(<\/?u>)/u).forEach((part) => {
			if (part === "<u>" || part === "</u>") {
				on = part === "<u>"
			} else if (part !== "") {
				out.push({
					...inline,
					text: part,
					...(on ? { marks: [...(inline.marks ?? []), "underline" as const] } : {}),
				})
			}
		})
	}
	return normalize(out)
}

/** A field's text read back into the block's content: marks, links, and "@Name" for each ref. */
export const fieldContent = (
	block: Block,
	text: string,
	refs: ReadonlyArray<MentionRef>,
): ReadonlyArray<Inline> => {
	if (block.type === "code") {
		return text === "" ? [] : [{ text }]
	}
	// Return makes a new block, so a line break only arrives pasted
	return linkMentions(underlined(parseInline(text.replaceAll(/\r\n|[\r\n]/gu, " "))), refs)
}

/** A table cell's field, read back: marks, links and mentions as in a text block's, its line breaks kept. */
export const cellContent = (text: string, refs: ReadonlyArray<MentionRef>): ReadonlyArray<Inline> =>
	text === "" ? [] : linkMentions(underlined(parseInline(text)), refs)

const withText = (
	blocks: ReadonlyArray<Block>,
	block: Block,
	text: string,
	refs: ReadonlyArray<MentionRef>,
) => blocks.map((b) => (b.id === block.id ? { ...b, content: fieldContent(block, text, refs) } : b))

/** Where a place in a field's text falls in its block's content. */
export const fieldOffset = (
	block: Block,
	text: string,
	at: number,
	refs: ReadonlyArray<MentionRef>,
) => contentLength(fieldContent(block, text.slice(0, at), refs))

/** Who and what "@" can name: the app's options, and everything the document already mentions. */
export const mentionRefsOf = (
	props: Pick<EditorProps, "mentionOptions">,
	blocks: ReadonlyArray<Block>,
): ReadonlyArray<MentionRef> => {
	const refs = new Map<string, MentionRef>()
	for (const block of blocks) {
		for (const inline of block.content) {
			if (inline.mention !== undefined) {
				refs.set(`${inline.mention.kind}:${inline.mention.id}`, inline.mention)
			}
		}
	}
	for (const o of props.mentionOptions ?? []) {
		refs.set(`${o.kind}:${o.id}`, mentionRef(o.kind, o.id, o.label, o.href, o.icon))
	}
	return [...refs.values()]
}

/** The `/` or `@` the caret is just after a word of: at the line's start or after a space. */
export const fieldTrigger = (
	block: Block,
	text: string,
	caret: number,
	refs: ReadonlyArray<MentionRef>,
	mentions: boolean,
): Trigger | null => {
	if (block.type === "code" || !isTextBlock(block)) {
		return null
	}
	// `@` takes a few words ("next friday 3pm"), as the browser's editor does; `/` takes one
	const before = text.slice(0, caret)
	const match =
		(mentions ? /(^|\s)(@)([^\s/@]*(?: [^\s/@]+){0,3} ?)$/u.exec(before) : null) ??
		/(^|\s)([/@])([^\s/@]*)$/u.exec(before)
	if (match === null || (match[2] === "@" && !mentions)) {
		return null
	}
	const at = match.index + match[1]!.length
	return {
		kind: match[2] === "/" ? "slash" : "mention",
		block: block.id,
		from: fieldOffset(block, text, at, refs),
		query: match[3]!,
	}
}

/**
 * Typing in a block's field: its new content, and a line that now starts with a Markdown prefix
 * (`- `, `1. `, `# `, `[] `, `> `, ```` ``` ````, `---`) turns into that kind of block. `caret` is
 * set when the block changed shape, so the field reads it again.
 */
export const typeInField = (
	blocks: ReadonlyArray<Block>,
	id: string,
	text: string,
	caret: number,
	refs: ReadonlyArray<MentionRef>,
	makeId: MakeId = newBlockId,
): { readonly blocks: ReadonlyArray<Block>; readonly caret: Point | null } => {
	const block = blocks.find((b) => b.id === id)
	if (block === undefined || !isTextBlock(block)) {
		return { blocks, caret: null }
	}
	const typed = withText(blocks, block, text, refs)
	const shortcut = blockShortcut(
		typed,
		{ block: id, offset: fieldOffset(block, text, caret, refs) },
		makeId,
	)
	return shortcut === null ? { blocks: typed, caret: null } : shortcut
}

/** Return in a field: the block splits at the caret, as Enter does in the browser. */
export const splitField = (
	blocks: ReadonlyArray<Block>,
	id: string,
	text: string,
	caret: number,
	refs: ReadonlyArray<MentionRef>,
	makeId: MakeId = newBlockId,
): Edit => {
	const block = blocks.find((b) => b.id === id)
	if (block === undefined) {
		return { blocks, caret: { block: id, offset: 0 } }
	}
	const typed = withText(blocks, block, text, refs)
	const at = { block: id, offset: fieldOffset(block, text, caret, refs) }
	return pressEnter(typed, { anchor: at, focus: at }, makeId)
}

/** A new block of `type` under `after` (or at the end), as the `/` menu makes it. */
export const insertBlockAfter = (
	blocks: ReadonlyArray<Block>,
	after: string | null,
	type: BlockType,
	makeId: MakeId = newBlockId,
): Edit => {
	const index = after === null ? blocks.length - 1 : blocks.findIndex((b) => b.id === after)
	const above = blocks[index]
	const line: Block = {
		...paragraph(makeId()),
		content: [{ text: "/" }],
		...(above?.indent === undefined ? {} : { indent: above.indent }),
	}
	const placed = inColumnOf(above, line)
	return applyBlockType(
		[...blocks.slice(0, index + 1), placed, ...blocks.slice(index + 1)],
		{ kind: "slash", block: placed.id, from: 0, query: "" },
		type,
		makeId,
	)
}

/** The block menu's kinds a plain field can make: pictures and files only when the app picks them (`files`). */
export const fieldMenuItems = (
	props: EditorProps,
	trigger: Trigger,
	recent: ReadonlyArray<string> = [],
	from: Reader = {},
) => {
	const items = menuItems(props, trigger, recent, from, props.files === true)
	return props.files === true
		? items
		: items.filter((item) => item._tag !== "Type" || item.item.type !== "image")
}

/**
 * Where a block carried `dy` points down (up when negative) lands: before the block whose middle
 * its own middle is above, or at the end (null); undefined before its row is measured. `boxes`
 * holds each row's top and height. Blocks nested under it travel with it, so they aren't places to land.
 */
export const dropBefore = (
	blocks: ReadonlyArray<Block>,
	boxes: Readonly<Record<string, { readonly y: number; readonly height: number }>>,
	id: string,
	dy: number,
): string | null | undefined => {
	const box = boxes[id]
	if (box === undefined) {
		return undefined
	}
	const carried = new Set(withChildren(blocks, [id]))
	const middle = box.y + box.height / 2 + dy
	const before = blocks.find((b) => {
		if (carried.has(b.id)) {
			return false
		}
		const other = boxes[b.id]
		return other !== undefined && middle < other.y + other.height / 2
	})
	return before?.id ?? null
}

/** What a change to a field's text added: `now` less the start and end it shares with `was`. */
export const pastedPart = (was: string, now: string) => {
	let start = 0
	while (start < was.length && start < now.length && was[start] === now[start]) {
		start += 1
	}
	let end = 0
	while (
		end < was.length - start &&
		end < now.length - start &&
		was[was.length - 1 - end] === now[now.length - 1 - end]
	) {
		end += 1
	}
	return now.slice(start, now.length - end)
}
