import { TITLE_MOST } from "@kira/board/Values"
import { accessOf, lookingOf, lookingSource } from "../Looking.ts"
import { Command, Component, Mount, Router, Subscription, UiSchema } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { archivedShown, archivingTo, ArchivingField, AS_READ, READ_BACK } from "../Archiving.ts"
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	leavePrompt,
	SAVE_AFTER,
	SAVING,
	SAVE_AT_MOST,
	saveAtMost,
	SAVED,
	saveAfterPause,
	savedFades,
} from "../SaveAfterPause.ts"
import {
	CreateDoc,
	CreateTable,
	MoveDoc,
	Docs,
	RowCardsOf,
	FilesOf,
	EditDoc,
	failureText,
	People,
	peopleOf,
	Projects,
	projectsOf,
	DownloadDoc,
	DiscardDoc,
	DocMentionsOf,
	EditDocBody,
	EditIssue,
	SaveDoc,
	GetMe,
	meOf,
	loadedIssues,
	keyPrefixes,
	prefixShown,
	Issues,
	Thread,
	settledAs,
	UNTITLED,
	UNTITLED_TABLE,
	ReadWebPage,
	StoreFile,
} from "../Kira.ts"
import { DOC_BLOCKS } from "../DocBlocks.ts"
import { CopyLink } from "../CopyLink.ts"
import { StarButton } from "../Stars.ts"
import { linkCopied, NOT_COPIED } from "../Clipboard.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { FollowLink } from "../ui/uicontext/components/app/FollowLink.ts"
import { PointAt, Presence } from "../PulseLine.ts"
import { OpenedByKey } from "./OpenedByKey.ts"
import { KeepDetailsOpen, ReadDetailsOpen } from "./DetailsOpen.ts"
import { DocHistory } from "./History.ts"
import { INSIDE_COMMANDS, InsideKind, insideKindOf, withHrefAt, withLinkAt } from "./Inside.ts"
import { TypedAhead } from "./TypedAhead.ts"
import { Caret, drawnCarets, pointed, present } from "./Carets.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import { currentMatch, FindBar, findIn, inDrawnTable, steppedTo } from "./Find.ts"
import {
	NameFirst,
	record,
	recordActions,
	RecordLayout,
	recordToggle,
	SIDE_KEY,
} from "../RecordPage.ts"
import { AUTOMATE, changeOf, openAutomate } from "../AutomateLink.ts"
import { AskAutomationsOn, RUN_AUTOMATION } from "../AutomationsOnAsked.ts"
import { AppRoute, docHref, docsHref, projectHref, tableHref } from "../routes.ts"
import { Page } from "../ui/uicontext/components/AppFrame.ts"
import { BodyEdited, DocLayout, layoutText } from "@kira/board/Docs"
import { CHART_BLOCK } from "@kira/board/Questions"
import {
	Block,
	fromMarkdown,
	newBlockId,
	Range,
	storedImage,
	toMarkdown,
} from "../ui/uicontext/components/Blocks.ts"
import { PDF } from "@kira/board/Files"
import { Spot } from "@kira/board/Messages"
import { byPlace, foundOf, spotOf } from "../DocComments.ts"
import {
	AS_LINK,
	asLink,
	cardActionOf,
	cardFileOf,
	cardIssueOf,
	cardNumbers,
	cardRowIds,
	docIdOf,
	DOWNLOAD_PDF,
	linkChoices,
	mentionedNumbers,
	OPEN_PDF,
	ownPaths,
	PastedPage,
	soleLink,
	titled,
	toTitle,
	withCards,
	withoutCards,
} from "../DocCards.ts"
import type { CardFile, CardRow } from "../DocCards.ts"
import { DocsOn } from "../DocsOn.ts"
import { ROW_CARDS_A_READ } from "@kira/board/DataTables"
import { DocView } from "../DocView.ts"
import { DocChart } from "../DocChart.ts"
import { DocTable } from "../DocTable.ts"
import { chartsIn, listOf, viewsIn, withCharts, withViews } from "../DocViews.ts"
import { Status, statusLabel, issueKey } from "../Issue.ts"
import { ShareMenu } from "../ShareMenu.ts"
import { ThreadPanel } from "../ThreadPanel.ts"
import { Suggestions } from "./Suggestions.ts"
import { Details } from "./Details.ts"
import { docHead } from "../docHead.stylex.ts"
import { DocCover, DocMark } from "./Look.ts"
import { withIcon } from "./Icon.ts"
import { formatBytes } from "../ui/uicontext/components/domain/Upload.ts"
import { foldedIn, KeepFolds, onlyFolds, ReadFolds, refolded } from "./Folds.ts"
import { DocBacklinks } from "../MentionedIn.ts"
import { MoveTo } from "./MoveTo.ts"
import { Move, movedToast, notMovedToast, whereTo } from "./Moving.ts"
import { OpenPdf, showsPdfs } from "./PdfView.ts"
import { SaveFile } from "./SaveFile.ts"
import { storedFileOf } from "../DescriptionBlocks.ts"
import { going, stopped, Upload, uploadAt } from "./Uploads.ts"
import {
	fileLine,
	fileSrc,
	withBrought,
	withLinks,
	withoutLinks,
	withoutUploads,
} from "./Pictures.ts"
import { bringWebPictures, filesBrought, webPicturesPut } from "../WebPictures.ts"
import { Brought } from "../kira/DesignPictures.ts"
import { docsAbove } from "./Above.ts"
import { visitNoted } from "./Visits.ts"
import { addressToTellApart } from "../Mentions.ts"
import {
	issuePath,
	issueTitlesByKey,
	namedMentions,
	readMentions,
	typedIn,
	withKeys,
	withoutKeys,
	writtenMentions,
} from "./Mentions.ts"
import {
	drawn,
	Held,
	merged,
	lost,
	orderAgreed,
	opsFor,
	withStableIds,
	ownersOf,
	redrawn,
	Sent,
	clashes,
	Clashes,
	sentOf,
	tookOf,
	readWords,
	withTheirs,
	wordsOf,
	wanted,
} from "./Items.ts"
import type { Settled } from "./Items.ts"
import {
	CLEAN,
	holdsReader,
	moved,
	onItsWay,
	savedWords,
	Sync,
	syncAtRest,
	unsent,
} from "./Sync.ts"
import { ArchivedBanner } from "../ArchivedBanner.ts"
import { whenHidden, whenLeaving } from "../WhenHidden.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Editor } from "../ui/uicontext/components/Editor.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { ago } from "../Dates.ts"
import { nowOf, nowSource } from "../Now.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { threadOf } from "../thread/ChannelRead.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "../StillOpen.ts"

// A doc's page: its title, then its text in the block editor. The text is saved whole, a
// moment after the writer stops typing and when they leave the editor, against the digest
// of the text this page last had from the board: if someone else saved in between, nothing
// is overwritten, and the page offers their text.

/** Said while words the reader typed are in a block someone else changed too. */
export const DOC_CLASH =
	"Someone else changed this part while you were typing in it. Your words are here and not saved. Theirs:"

/** Said when the reader moves to leave while their words wait on that choice. */
export const CHOOSE_FIRST =
	"Choose first which words stay: yours are not saved, and leaving this page would drop them."

/** Said when the reader moves to leave while a file is still on its way up: the file would be lost with the page. */
const FILE_UPLOADING =
	"A file is still uploading. The page waits for it to finish; cancel it to leave now."

/** A file of this doc is still on its way up: leaving the page would lose it. */
const uploadingNow = (uploads: ReadonlyArray<Upload>, besides: string | null = null): boolean =>
	uploads.some((each) => each.at._tag === "Sending" && each.block !== besides)

/** Said after the reader took the other's words, over what they had typed. */
export const DOC_LET_GO = "You took their words. Yours were:"

/** Said once when the board will not take what was typed, with the board's own reason before it. */
export const NOT_KEPT = "What you typed here is not saved: copy it before you leave."

/**
 * Said when the board answered a save but would not take some of it: the words stay on the page,
 * unsent, and go again only when the reader presses Retry (or types), never quietly.
 */
export const DOC_REFUSED = `Couldn't save some of what you typed: the board would not take it. ${NOT_KEPT}`

/**
 * The title with words typed in it that the board does not hold.
 *
 * `Typing`: typed over `saw`, the title the page showed as the typing began, and after that the
 * latest of this page's own titles the board took. That, and not the title the page holds as it
 * saves, is what the save says the title was: the page reads again while a person types, so by
 * then it may hold someone else's newer title, and a save checked against that one would replace
 * it without a word to anyone.
 *
 * `NotSaved`: the board refused these words because someone else's title came first. They stay
 * in the field, and the page says so, and nothing sends them on its own: only the person, by
 * changing them and leaving the field (they have been told, so that save goes against the title
 * held then). Clearing the field lets them go.
 */
const TitleTyped = Schema.Union([
	Schema.TaggedStruct("Typing", { words: Schema.String, saw: Schema.String }),
	/** A retry still checks the title the person saw before the failed save. */
	Schema.TaggedStruct("Failed", {
		words: Schema.String,
		saw: Schema.String,
		reason: Schema.String,
	}),
	Schema.TaggedStruct("NotSaved", { words: Schema.String, atWarning: Schema.String }),
])
type TitleTyped = typeof TitleTyped.Type

/** The words now typed: over the title held as the first of them was typed, or still not saved. */
export const typedOver = (typed: TitleTyped | null, words: string, held: string): TitleTyped =>
	typed === null || typed._tag === "Failed"
		? { _tag: "Typing", words, saw: typed?.saw ?? held }
		: { ...typed, words }

/**
 * What a save of the title says it was: the one this page sent that the board has not answered
 * for yet, else the one the words were typed over, else (nothing typed, or the person has been
 * told) the one the page holds.
 */
export const titleWas = (typed: TitleTyped | null, sent: string | null, held: string): string =>
	sent ?? (typed === null || typed._tag === "NotSaved" ? held : typed.saw)

/** Said while a title the board refused is still in the field. */
export const DOC_TITLE_NOT_SAVED =
	"Someone changed this title while you were typing, and theirs is kept. Yours is still in the field, not saved. To replace theirs, change yours and leave the field. To show theirs, empty the field and leave it."

/** The longest wait between two tries of a save, or of the first read, that keeps failing. */
const SAVE_AFTER_MOST = 60_000

/** Whether a doc is as it was made: no name of its own, nothing written, and not put away. */
const unnamed = (doc: {
	readonly title: string
	readonly text: string
	readonly archived: boolean
}) => doc.title === UNTITLED && doc.text.trim() === "" && !doc.archived

/** The most ops one call carries; the board takes no more. */
const OPS_A_CALL = 200

/** The most issues `@` offers for what was typed. */
const MENTIONED_ISSUES = 8

/** Duplicate pressed while typed words are still on their way: the copy would miss them. */
const DUPLICATE_UNSAVED = "Wait until your text is saved, then duplicate it."

// said under the text, dim, for a moment after a save lands
export { SAVED }

/** Whether "Saved" is said now: quiet, or saved (`n` counts the saves, so each one's moment starts over). */
const Said = Schema.Union([
	Schema.TaggedStruct("Quiet", {}),
	Schema.TaggedStruct("Saved", { n: Schema.Int }),
])
const QUIET: typeof Said.Type = { _tag: "Quiet" }

const styles = stylex.create({
	// the comments, set apart from the text above them
	comments: {
		marginBlockStart: 4,
		paddingBlockStart: 28,
		borderBlockStartWidth: 1,
		borderBlockStartStyle: "solid",
		borderBlockStartColor: color.line,
	},
	meta: { margin: 0, marginBlockStart: -8, fontSize: font.base, color: color.muted },
	metaLink: { color: "inherit", textDecoration: { default: "none", ":hover": "underline" } },
	// who else is here: their avatars, before the page's actions
	here: { display: "flex", alignItems: "center", gap: 4, marginInlineEnd: 8 },
	// its icon and its title
	head: { position: "relative", display: "flex", flexDirection: "column", gap: 8 },
	saved: { margin: 0, fontSize: font.base, color: color.muted, minHeight: "1.4em" },
	// words two people changed: the notice, the other's words, and the choice
	// it stays in view while the doc scrolls under it: whoever is typing far down the page (on a
	// phone, anywhere below the title) is the one it speaks to, and nothing of theirs is saved
	// until they choose
	clash: {
		display: "flex",
		flexDirection: "column",
		gap: 8,
		position: "sticky",
		top: 0,
		zIndex: 1,
		paddingBlock: 8,
		backgroundColor: color.panel,
	},
	theirs: {
		margin: 0,
		paddingInlineStart: 12,
		borderInlineStartWidth: 2,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
		fontSize: font.base,
		color: color.muted,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	choices: { display: "flex", gap: 8 },
})

export const DocBodyMessage = UiSchema.TaggedEnum({
	ChangedBlocks: { blocks: Schema.Array(Block) },
	/** Cmd+F: the find bar opens (or, open, takes the focus and its words are chosen) */
	OpenedFind: {},
	TypedFind: { query: Schema.String },
	/** Enter in the bar, or its Next: `back` is Shift+Enter, or Previous */
	SteppedFind: { back: Schema.Boolean },
	ClosedFind: {},
	/** what was typed after `@`: the issues it names are offered with the people and docs */
	QueriedMention: { query: Schema.String },
	SaveDue: {},
	/** whether this opening came from Enter in the docs list */
	/** `typed`: what was typed while this new doc was on its way: it goes in the title */
	Opened: { byKey: Schema.Boolean, typed: Schema.String },
	LeftEditor: {},
	/** the page was hidden: the text and the title go at once, as a hidden page may be discarded */
	PageHidden: {},
	/** the page is closing or being left (`pagehide`, `beforeunload`): the same, as it may never be hidden first */
	PageLeaving: {},
	Leaving: { attempt: Router.Attempt },
	/** the untouched doc was removed on the way out, or kept: the move goes on */
	Discarded: { attempt: Router.Attempt },
	ClickedDownload: {},
	/** what the page lacks should be read: it has no items yet, or the board's text moved on */
	ReadDue: {},
	/** the board answered an edit or a read; null with why it could not */
	/** the board answered a save or a read; `sent` is what a save carried, null for a read */
	Told: {
		told: Schema.NullOr(BodyEdited),
		reason: Schema.NullOr(Schema.String),
		sent: Schema.NullOr(Sent),
		/** the board answered that it will not take this, whenever it is sent: not sent again by itself */
		never: Schema.Boolean,
	},
	/** an earlier version's text was saved as the doc's: the items follow */
	BroughtBack: { body: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	TypedTitle: { title: Schema.String },
	ChangedTitle: { title: Schema.String },
	/** an earlier version's text, read by the side: it goes into the editor to be saved */
	PickedVersion: { text: Schema.String },
	/** the header's comment button: the comments part opens for a first comment, or closes */
	ClickedComment: {},
	ClickedArchive: {},
	/** Full width or Small text turned on or off in More */
	ToggledLayout: { part: Schema.Literals(["wide", "small"]), on: Schema.Boolean },
	/** the change to the layout is made, or the board's reason it is not */
	LayoutSettled: { reason: Schema.NullOr(Schema.String) },
	ClickedRestore: {},
	/** the board answered the page's archive or restore, and the page has read the doc again */
	ArchiveAnswered: { reason: Schema.NullOr(Schema.String) },
	ClickedNewInside: {},
	ClickedAutomate: {},
	ClickedRunAutomation: {},
	/** a new doc with this one's title and text, beside it */
	ClickedDuplicate: {},
	ClickedMove: {},
	/** where it goes was picked, or nothing was */
	PickedPlace: { home: Schema.NullOr(Schema.String) },
	LetGoOfMove: {},
	Moved: { move: Move, to: Schema.String, reason: Schema.NullOr(Schema.String) },
	/** "/" asked for a doc or a table inside this one, on the line `block` */
	AskedInside: { block: Schema.String, kind: InsideKind },
	/** a table just made has the caret in its name */
	TableTookCaret: {},
	/** a chart is to be shown as the text it is drawn from, to be changed */
	EditedChart: { block: Schema.String },
	/** another view of the table on the line `block`: the line keeps its address */
	PickedTableView: { block: Schema.String, href: Schema.String },
	/** a doc made inside waits to open: its link is sent, then, once kept, it opens */
	OpeningStep: {},
	/** it is made, or why not: its link goes on that line */
	MadeInside: {
		block: Schema.String,
		kind: InsideKind,
		id: Schema.NullOr(Schema.String),
		reason: Schema.NullOr(Schema.String),
	},
	/** whether this person keeps the details open, read as the page opens */
	ReadDetails: { open: Schema.Boolean },
	ToggledDetails: {},
	/** the toggles this person left folded, by their items, read as the page opens */
	ReadFolds: { items: Schema.Array(Schema.String) },
	/** a block's link copied from its menu, or not */
	CopiedBlockLink: { copied: Schema.Boolean },
	OpenedHistory: {},
	ClosedHistory: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
	/** typing in the title stopped: it is saved as it stands, with the reader still in it */
	TitleDue: {},
	TitleKept: { sent: Schema.String },
	TitleFailed: { words: Schema.String, saw: Schema.String, reason: Schema.String },
	/** the board kept someone else's title over the one sent: `words` is the one it did not take */
	TitleOvertaken: { words: Schema.String },
	/** the page read the doc's title again: `title` is the one it holds now */
	TitleRead: { title: Schema.String },
	/** the dim "Saved" under the text has been said long enough */
	SavedFaded: {},
	/** "Comment" on the words selected: the next new comment is about them */
	ChoseWords: { range: Range },
	ClearedWords: {},
	/** a comment's words in the text, or its quote in the list, was pressed */
	OpenedComment: { id: Schema.String },
	/** a card, a doc named in the text, or a link Mod+clicked: followed as a link would be */
	Followed: { href: Schema.String },
	/** words in a block someone else changed too: the reader's go in place of the other's */
	KeptMine: {},
	/** Retry, on a save the board would not take: what is unsent goes again */
	ClickedRetry: {},
	/** or the other's are drawn, and the reader's are shown to copy until dismissed */
	TookTheirs: {},
	DismissedMine: {},
	/** a doc made from this page, inside it or as its copy: it opens, or the page says why not */
	Created: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	/** a picture or another file was pasted, dropped or chosen: its block is already in the text */
	AddedFile: {
		block: Schema.String,
		name: Schema.String,
		size: Schema.Finite,
		type: Schema.String,
		preview: Schema.String,
	},
	/** how much of a file has gone up */
	SentFile: { block: Schema.String, loaded: Schema.Finite },
	/** Cancel on a file's card: it stops, and waits there if an undo brings its card back */
	CanceledFile: { block: Schema.String },
	/** Retry on a file that stopped */
	RetriedFile: { block: Schema.String },
	/** who has this doc open now, this person among them */
	Here: { people: Schema.Array(Schema.String) },
	/** this person's caret or selection moved, or left the text */
	MovedCaret: { range: Schema.NullOr(Range) },
	/** where someone else on this doc points now; `at` is whatever their page sent */
	PointedBy: { from: Schema.String, tab: Schema.Finite, at: Schema.Unknown },
	/** one of an issue card's actions was pressed; `issue` is the issue as the card had it */
	PressedCard: {
		block: Schema.String,
		action: Schema.String,
		issue: Schema.NullOr(Schema.Struct({ id: Schema.String, number: Schema.Int, status: Status })),
	},
	/** a PDF's card: read it in a tab of its own */
	OpenedPdf: { file: Schema.String },
	/** an address was pasted on a line of its own: its page is asked whether it may be shown here */
	PastedLink: { href: Schema.String },
	/** what that page said; null when it may not be shown, or could not be read */
	ReadPasted: PastedPage.fields,
	/** what a previewed link's page calls itself; null when it would not say */
	TitledLink: {
		block: Schema.String,
		href: Schema.String,
		title: Schema.NullOr(Schema.String),
	},
	/** the picture or file was stored with the doc's files */
	StoredFile: { block: Schema.String, file: Schema.String },
	/** the pictures of other sites the reader put in, each kept as a file of this doc's or not */
	BroughtPictures: { brought: Schema.Array(Brought) },
	/** or it could not be, with why */
	StoppedFile: { block: Schema.String, reason: Schema.String },
})

/** The doc's More menu: what each item says, and what picking it does. */
const MORE = {
	inside: { _tag: "Item" as const, value: "inside", label: "New doc inside" },
	download: { _tag: "Item" as const, value: "download", label: "Download as markdown" },
	duplicate: { _tag: "Item" as const, value: "duplicate", label: "Duplicate" },
	move: { _tag: "Item" as const, value: "move", label: "Move to…" },
	history: { _tag: "Item" as const, value: "history", label: "History" },
	run: { _tag: "Item" as const, ...RUN_AUTOMATION },
	automate: { _tag: "Item" as const, ...AUTOMATE },
	archive: { _tag: "Item" as const, value: "archive", label: "Archive doc" },
}
/** The two page settings in More: one value each, a check box that says whether it is on. */
const LAYOUT_PARTS = [
	{ part: "wide", label: "Full width" },
	{ part: "small", label: "Small text" },
] as const
const NO_LAYOUT = { wide: false, small: false }
const layoutPart = (value: string) => LAYOUT_PARTS.find(({ part }) => part === value)?.part
const moreMessage = (value: string) =>
	value === MORE.inside.value
		? DocBodyMessage.ClickedNewInside()
		: value === MORE.download.value
			? DocBodyMessage.ClickedDownload()
			: value === MORE.duplicate.value
				? DocBodyMessage.ClickedDuplicate()
				: value === MORE.move.value
					? DocBodyMessage.ClickedMove()
					: value === MORE.history.value
						? DocBodyMessage.OpenedHistory()
						: value === MORE.run.value
							? DocBodyMessage.ClickedRunAutomation()
							: value === MORE.automate.value
								? DocBodyMessage.ClickedAutomate()
								: value === MORE.archive.value
									? DocBodyMessage.ClickedArchive()
									: undefined

/**
 * What leaving the page may do to a doc still untouched. `alone`: nobody else has been on it since
 * this page opened it, so it is removed. `shared`: someone else came, and it is kept for good.
 * `discarding`: it is being removed, and the move goes on when the board has answered.
 */
const Leave = Schema.Literals(["alone", "shared", "discarding"])

/** A doc inside another with no words yet, as the board has it. */
const bareInside = (props: {
	readonly home: string | null
	readonly title: string
	readonly text: string
}): boolean =>
	props.home?.startsWith("doc:") === true && props.title === UNTITLED && props.text.trim() === ""

/** Whether another doc's text names this one; taken as so until the read says otherwise. */
const namedElsewhere = (
	props: Parameters<typeof bareInside>[0],
	mentions: AsyncResult.AsyncResult<{ readonly docs: ReadonlyArray<unknown> }, unknown>,
): boolean =>
	bareInside(props) && !(AsyncResult.isSuccess(mentions) && mentions.value.docs.length === 0)

/**
 * A doc opened here and left as it was made: still "Untitled", nothing in it, nothing on its way,
 * nobody else on it meanwhile, and no other doc's text linking it. Leaving it removes it.
 */
const untouched = (
	model: {
		readonly title: TitleTyped | null
		readonly blocks: ReadonlyArray<Block>
		readonly leave: typeof Leave.Type
		readonly stored: ReadonlyArray<string>
	},
	props: { readonly title: string; readonly archived: boolean },
	named: boolean,
): boolean =>
	!props.archived &&
	!named &&
	model.leave === "alone" &&
	model.stored.length === 0 &&
	(model.title?.words ?? props.title) === UNTITLED &&
	toMarkdown(writtenMentions(model.blocks)).trim() === ""

/** Words as a search reads them: letters and digits, one case, the marks around them gone. */
const plain = (words: string): string =>
	words
		.toLowerCase()
		.replaceAll(/[^\p{L}\p{N}]+/gu, " ")
		.trim()

/**
 * The first of these blocks that holds `line`, found by the line's first words as a notice quotes
 * it, whatever marks or case the text drew them in; undefined when none does.
 */
export const blockHolding = <B extends { readonly textContent: string | null }>(
	blocks: ReadonlyArray<B>,
	line: string,
): B | undefined => {
	const wanted = plain(line).slice(0, 48)
	return wanted === ""
		? undefined
		: blocks.find((block) => plain(block.textContent ?? "").includes(wanted))
}

/** How many times, and how far apart, the editor is looked at for the line while it is drawn. */
const LOOKS = 40
const LOOK_EVERY = "150 millis"

/**
 * Scrolls the block holding `line` to the middle of the page and lets it glow a moment, once the
 * editor has drawn it: the text arrives after the page, so it looks until it is there, then gives up
 * and leaves the doc at its top.
 */
const revealLine = (line: string) =>
	Effect.gen(function* () {
		if (typeof document === "undefined") {
			return
		}
		for (let look = 0; look < LOOKS; look += 1) {
			const found = blockHolding(
				Array.from(document.querySelector<HTMLElement>('[aria-label="Doc text"]')?.children ?? []),
				line,
			)
			if (found !== undefined) {
				found.scrollIntoView({ block: "center", behavior: "smooth" })
				found.animate(
					[{ backgroundColor: "rgba(255, 200, 0, 0.35)" }, { backgroundColor: "transparent" }],
					{ duration: 2200, easing: "ease-out" },
				)
				return
			}
			yield* Effect.sleep(LOOK_EVERY)
		}
	})

const TitleField = Html.ref("DocBody.title", "textarea")
const FindField = Html.ref("DocBody.find", "input")
/** Where the page's "…" is: what takes the focus back when Move to… is put away. */
const MoreSpot = Html.ref("DocBody.more", "span")
const SideTop = Html.ref("DocBody.side", "div")

/** Asks, once as the page starts, whether this doc was opened with Enter from the docs list. */
const AskOpened = AppCommand.make("DocBody.AskOpened", { args: { id: Schema.String } }, ({ id }) =>
	Effect.gen(function* () {
		const opened = yield* OpenedByKey
		const ahead = yield* Effect.service(TypedAhead)
		return DocBodyMessage.Opened({ byKey: opened.take(id), typed: ahead.take(id) })
	}),
)

export const DocBody = Html.component({
	name: "DocBody",
	reads: { looking: lookingSource, locale: localeSource, now: nowSource },
	props: Schema.Struct({
		id: Schema.String,
		title: Schema.String,
		text: Schema.String,
		/** the digest of `text`, as the board has it */
		body: Schema.String,
		/** the emoji over its title and the id of the picture across its top; none when left out */
		icon: Schema.optional(Schema.NullOr(Schema.String)),
		cover: Schema.optional(Schema.NullOr(Schema.String)),
		/** its width and text size; narrow and full-size when left out */
		layout: Schema.optional(DocLayout),
		/** how many times the board's text has changed: it only goes up (Docs.ts, `edits`) */
		edits: Schema.Int,
		archived: Schema.Boolean,
		/** archived itself, not put away with a doc above it: it can be restored here */
		restorable: Schema.Boolean,
		/** who started it, by name */
		by: Schema.String,
		/** the bot that last wrote its text, and when; null when a person did */
		kept: Schema.optional(Schema.NullOr(Schema.Struct({ name: Schema.String, at: Schema.Finite }))),
		/** its text's words are from outside the team: a bot marked so wrote them last */
		outside: Schema.optional(Schema.Boolean),
		/** its project's name: its own at the top, its top's under a doc */
		project: Schema.NullOr(Schema.String),
		/** where that project opens */
		projectHref: Schema.NullOr(Schema.String),
		/** the project it names itself; a doc under something names none of its own */
		projectId: Schema.NullOr(Schema.String),
		/** at the top: under no issue and no doc, so its project can be changed here */
		top: Schema.Boolean,
		/** what it sits under, by name, and where that opens */
		under: Schema.NullOr(Schema.Struct({ label: Schema.String, href: Schema.String })),
		/** the issue or the row of a table it is on, and where that opens: named under its title */
		on: Schema.NullOr(Schema.Struct({ label: Schema.String, href: Schema.String })),
		/** what it sits under, as the board names it; null at the top */
		home: Schema.NullOr(Schema.String),
		/** the row of a table it is on, itself or with the docs above it */
		row: Schema.optional(Schema.NullOr(Schema.String)),
		/** this site's address: a line that is a link to one of its issues or docs draws as a card */
		site: Schema.String,
		/**
		 * A line of the text to show the reader first: a notice that named them in it opens the doc
		 * with that line scrolled into view. Left out, the doc opens at its top.
		 */
		reveal: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({
		blocks: Schema.Array(Block),
		/** the find bar: open or not, the words last asked, and which match is the current one */
		find: Schema.Struct({ open: Schema.Boolean, query: Schema.String, at: Schema.Int }).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed({ open: false, query: "", at: 0 })),
		),
		/** what was last typed after `@` */
		mentionQuery: Schema.String,
		/** the address last pasted on a line of its own, and where its page may be shown from */
		pasted: Schema.NullOr(PastedPage).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** what this page holds of the board's items; null until they are first read */
		held: Schema.NullOr(Held),
		/** the board's edit count this page first read the doc at: its typing begins a line of its own */
		opened: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** which item each block belongs to; a block not here is new */
		owners: Schema.Record(Schema.String, Schema.String),
		/** each item's words when the page and the board last agreed: a block that still says them is untouched */
		agreed: Schema.Record(Schema.String, Schema.String),
		/** the items whose toggles this person has folded, as this browser keeps them; null until read */
		folded: Schema.NullOr(Schema.Array(Schema.String)),
		/** the board's edit count the last read was asked at: one that failed is not asked again for it */
		asked: Schema.Int,
		/** Move to… is open, in place of the "…" it was picked from */
		placing: Schema.Boolean,
		/** the board answered that the reader's text met a newer one: said once, quietly */
		met: Schema.Boolean,
		/** where the text here stands against the board: clean, unsent, or with one ask on its way */
		sync: Sync,
		/** whether a save just landed: "Saved" is said, dim, for a moment after (`n` counts saves) */
		said: Said.pipe(Schema.withDecodingDefaultKey(Effect.succeed(QUIET))),
		/** counts changes to the text: the wait before a save starts over at each */
		tick: Schema.Int,
		/** counts links put in for a table or doc the reader picked from "/": each is a step of theirs to undo */
		placed: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
		/**
		 * how long the save waits, in milliseconds: longer after each try that did not get through,
		 * and none for the rest of what one call could not carry
		 */
		wait: Schema.Int,
		/** the board will not take what is here: nothing is sent again until the reader types */
		stopped: Schema.Boolean,
		/** a move to another page that waits for the text to be saved: run again once it is, let go if the save fails */
		leaving: Schema.NullOr(Router.Attempt),
		error: Schema.NullOr(Schema.String),
		title: Schema.NullOr(TitleTyped),
		/** the title this page sent that its props do not say yet: what the next save is against */
		titleSent: Schema.NullOr(Schema.String),
		/** the words chosen for a new comment */
		spot: Schema.NullOr(Spot),
		/** the comment whose words are marked strongest */
		comment: Schema.NullOr(Schema.String),
		/** the items the reader and someone else both changed, with the other's words: see `clashes` */
		clash: Clashes,
		/** the reader's words for the items where they took the other's: shown until dismissed */
		letGo: Schema.NullOr(Schema.String),
		/**
		 * How many times Comments was pressed on this visit. Once pressed, the comments part is open
		 * though the doc has no comment yet; each press puts the cursor in its field, in view (on a
		 * long doc the field is far below the button, and a press that only opened it showed nothing).
		 */
		commentAsks: Schema.Int,
		/** the pictures this page stored: drawn at once, before the doc's files are read again */
		stored: Schema.Array(Schema.String),
		/** the files on their way up, and those that stopped: each one's card says which */
		uploads: Schema.Array(Upload).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** the issue card whose statuses are offered: its block */
		card: Schema.NullOr(Schema.String),
		/** the chart shown as its text, while it is being written: its block */
		chart: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** who has this doc open now, as the workspace last said */
		here: Schema.Array(Schema.String),
		/** whether leaving may remove the doc, should it still be untouched */
		leave: Leave,
		/** where the others on this doc are in its text: one for each of their tabs */
		carets: Schema.Array(Caret),
		/** whether the details show beside the text (under it on a phone) */
		details: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** whether the doc's history shows, over the page */
		history: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** a doc made inside this one, to open once the line that links it is kept */
		opening: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** a table made here, whose name takes the caret: until it has, or the writer typed on in the doc */
		unnamed: Schema.NullOr(
			Schema.Union([
				Schema.TaggedStruct("Asked", { block: Schema.String }),
				Schema.TaggedStruct("Made", { table: Schema.String }),
			]),
		).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** the page's own archive or restore, while it is on its way */
		archiving: ArchivingField,
		/** the blocks the reader's last edit changed: a key in them is drawn as typed until they edit elsewhere */
		typing: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	}),
	message: DocBodyMessage,
	// Back, forward and a reload start no call again: nothing is on its way, no move away waits
	// for one, and who is here is heard afresh
	restore: (model) => ({
		...model,
		sync: syncAtRest(model.sync),
		said: QUIET,
		leaving: null,
		here: [],
		carets: [],
		archiving: AS_READ,
		find: { ...model.find, open: false },
	}),
	queries: {
		// the doc's comments (the panel under the text reads the same)
		thread: { query: Thread, args: ({ props }) => ({ homeType: "doc" as const, home: props.id }) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		docs: { query: Docs, args: () => ({ filter: {} }) },
		projects: { query: Projects, args: () => ({}) },
		// the doc's files: a picture in the text is drawn only when it is one of them
		files: { query: FilesOf, args: ({ props }) => ({ homeType: "doc" as const, home: props.id }) },
		// the rows the text names as cards, the same way
		rowCards: {
			query: RowCardsOf,
			args: ({ props, model }) => {
				const ids = cardRowIds(model.blocks, props.site).toSorted()
				return ids.length === 0 ? undefined : { ids: ids.slice(0, ROW_CARDS_A_READ) }
			},
		},
		// the issues `@` offers for what was typed after it, by key or words: archived ones too, so
		// one named is found and can say it is archived
		mentionHits: {
			query: Issues,
			args: ({ model }) =>
				model.mentionQuery.trim() === ""
					? undefined
					: { filter: { text: model.mentionQuery.trim(), archived: true } },
			debounce: "150 millis",
		},
		// whether another doc's text names this one, while it is a doc inside another with nothing in
		// it: leaving such a doc removes it only when no line is left pointing at it
		mentions: {
			query: DocMentionsOf,
			args: ({ props }) => (bareInside(props) ? { id: props.id } : undefined),
		},
		// the issues the text names as cards, all in one read; none named, nothing read
		cards: {
			query: Issues,
			args: ({ props, model }) => {
				// and those named in its words, for their titles
				const numbers = [
					...new Set([...cardNumbers(model.blocks, props.site), ...mentionedNumbers(model.blocks)]),
				].toSorted((a, b) => a - b)
				return numbers.length === 0
					? undefined
					: { filter: { numbers: numbers.slice(0, 100), archived: true } }
			},
		},
	},
}).make({
	onPropsChange: (props, previous) =>
		props.title === previous.title ? undefined : DocBodyMessage.TitleRead({ title: props.title }),
	init: ($) =>
		$.set({
			blocks: readMentions(fromMarkdown($.props.text)),
			find: { open: false, query: "", at: 0 },
			mentionQuery: "",
			pasted: null,
			uploads: [],
			held: null,
			opened: null,
			owners: {},
			agreed: {},
			folded: null,
			asked: 0,
			met: false,
			sync: CLEAN,
			said: QUIET,
			tick: 0,
			placed: 0,
			placing: false,
			wait: SAVE_AFTER,
			stopped: false,
			leaving: null,
			error: null,
			title: null,
			titleSent: null,
			spot: null,
			comment: null,
			clash: {},
			letGo: null,
			commentAsks: 0,
			details: false,
			history: false,
			opening: null,
			unnamed: null,
			stored: [],
			card: null,
			chart: null,
			here: [],
			leave: "alone",
			carets: [],
			archiving: AS_READ,
			typing: [],
		}).run(AskOpened.make({ id: $.props.id })),
	subscriptions: ($) => {
		const sync = $.model.sync
		const typed = unsent(sync)
		const reveal = $.props.reveal
		// the items are read when the page opens, and again whenever the board's text has changed more
		// times than the page holds; one the board refused is not asked again for the same count
		const unread =
			$.model.held === null || ($.props.edits > $.model.held.seq && $.props.edits > $.model.asked)
		return [
			// Cmd+F or Ctrl+F opens the doc's own find bar, except from a table drawn in the doc and under a
			// dialog: there it is the browser's. ⌘. ("Show or hide the side panel") shows or hides the
			// details, as their button in the bar does
			HtmlSubscription.onDocument(
				"keydown",
				({ key, ctrl, meta, shift, alt, composing, defaultPrevented, modal }) =>
					composing || defaultPrevented || modal || !(ctrl || meta) || shift || alt
						? undefined
						: key === SIDE_KEY
							? DocBodyMessage.ToggledDetails()
							: key.toLowerCase() === "f" && !inDrawnTable()
								? DocBodyMessage.OpenedFind()
								: undefined,
				{ preventDefault: true },
			),
			$.model.placing &&
				($.props.archived || accessOf($.queries.me, $.queries.people) !== "member") &&
				Subscription.make("doc-move-closed", "", () =>
					Stream.succeed(DocBodyMessage.LetGoOfMove()),
				),
			// a notice that named the reader in a line opens the doc at it, once the text is drawn
			reveal !== undefined &&
				Subscription.make("doc-reveal", `${$.props.id}:${reveal}`, () =>
					Stream.fromEffect(revealLine(reveal)).pipe(Stream.drain),
				),
			// this page is on the doc for as long as it shows it, and hears who else is
			!$.props.archived &&
				Subscription.make("here", $.props.id, () =>
					Stream.unwrap(
						Effect.map(Effect.service(Presence), (presence) => presence.on($.props.id)),
					).pipe(Stream.map((people) => DocBodyMessage.Here({ people }))),
				),
			!$.props.archived &&
				Subscription.make("points", $.props.id, () =>
					Stream.unwrap(
						Effect.map(Effect.service(Presence), (presence) => presence.points($.props.id)),
					).pipe(Stream.map((point) => DocBodyMessage.PointedBy(point))),
				),
			unread &&
				!onItsWay(sync) &&
				Subscription.make("doc-read", `${$.model.held === null}:${$.props.edits}`, () =>
					$.model.wait > SAVE_AFTER
						? // the last ask failed: asked again after the wait, which grows with each failure
							Stream.fromEffect(
								Effect.as(Effect.sleep(`${$.model.wait} millis`), DocBodyMessage.ReadDue()),
							)
						: Stream.succeed(DocBodyMessage.ReadDue()),
				),
			// "Saved" fades a moment after the save it says landed; another save starts the moment over
			$.model.said._tag === "Saved" &&
				savedFades(`doc-saved:${$.model.said.n}`, () => DocBodyMessage.SavedFaded()),
			// the title, the same: saved when typing in it stops
			// (not words the board refused: those wait for the person)
			$.model.title?._tag === "Typing" &&
				saveAfterPause("doc-title", $.model.title.words, () => DocBodyMessage.TitleDue()),
			// one wait, started over at each change to the text: the save goes when typing stops
			// (not while the board refuses it for good: that waits for the reader)
			// (nor while some of it waits on the reader's choice: that goes when they choose)
			typed &&
				sync._tag !== "Met" &&
				!$.model.stopped &&
				Subscription.make("doc-save", `${$.model.tick}:${$.model.wait}`, () =>
					Stream.fromEffect(Effect.sleep(`${$.model.wait} millis`)).pipe(
						Stream.map(() => DocBodyMessage.SaveDue()),
					),
				),
			// and typing that never pauses is saved at the longest wait: one wait for the whole run of
			// unsent words, not started over by a key; it ends when they are sent. A save that did not
			// get through waits as long as its back-off says instead.
			sync._tag === "Dirty" &&
				!$.model.stopped &&
				$.model.wait === SAVE_AFTER &&
				saveAtMost("doc-save-at-most", SAVE_AT_MOST, () => DocBodyMessage.SaveDue()),
			// and at once when the reader looks away or closes the page, the title too
			// (the page hidden is also the last moment before it closes)
			(typed || $.model.title?._tag === "Typing") && whenHidden(DocBodyMessage.PageHidden()),
			(typed || $.model.title?._tag === "Typing") &&
				whenLeaving("doc-page-leaving", DocBodyMessage.PageLeaving()),
			// a move to another page waits until the text is kept
			// (words that wait on a choice hold it too: leaving is the one way they can still go)
			// and so does one left untouched, while it is removed
			(holdsReader(sync) ||
				uploadingNow($.model.uploads) ||
				untouched($.model, $.props, namedElsewhere($.props, $.queries.mentions))) &&
				Router.blocked(`doc:${$.props.id}`, (attempt) => DocBodyMessage.Leaving({ attempt })),
			// a doc made inside opens once the line that links it is kept: one step sends it, the next,
			// when nothing is unsent, opens
			$.model.opening !== null &&
				Subscription.make("doc-opening", `${$.model.opening}:${holdsReader(sync)}`, () =>
					Stream.succeed(DocBodyMessage.OpeningStep()),
				),
			// and a reload or a closed tab is asked about by the browser, only while it would lose words
			(holdsReader(sync) || uploadingNow($.model.uploads)) &&
				Subscription.make("doc-leave-prompt", "", () => leavePrompt),
		]
	},
	update: ($, message) => {
		const settled = settledAs((reason) => DocBodyMessage.Settled({ reason }))
		// shown at once, sent once: see Archiving.ts
		const archive = (archived: boolean) => {
			const to = archivingTo($.model.archiving, $.props.id, archived)
			return to === null
				? $.model
				: $.evolve({ error: null, archiving: to }).run(
						EditDoc.make({ id: $.props.id, field: "archived", was: !archived, to: archived }).pipe(
							settledAs((reason) => DocBodyMessage.ArchiveAnswered({ reason })),
							Command.afterRefetch(READ_BACK),
						),
					)
		}
		const toldOf = (sent: Sent | null) =>
			Command.match({
				onSuccess: (answer: BodyEdited) =>
					DocBodyMessage.Told({ told: answer, reason: null, sent, never: false }),
				onFailure: (failure: Parameters<typeof failureText>[0]) =>
					DocBodyMessage.Told({
						told: null,
						reason: failureText(failure),
						sent,
						// a line that is down, or a board that could not answer just now, may yet take it
						never: failure._tag === "Refused" && failure.tag !== "Unavailable",
					}),
			})
		/** the answer to a read: it carried nothing */
		const told = toldOf(null)
		/**
		 * Sends what the reader changed, as ops on the items their blocks belong to; `leaving` is a
		 * move to another page that waits on it. Blocks nobody touched send nothing, so another
		 * person's edit to them is not written over.
		 */
		/**
		 * A move held for a file on its way up goes on once none is: said no more, and run now if
		 * nothing is unsent (else the words are saved at once, and the save lets it go). `step` is
		 * what the file's end does to the page; `block` is the file just done.
		 */
		type Step = ReturnType<typeof $.evolve>
		const released = (step: Step, block: string) => {
			const held = $.model.leaving
			if (held === null || uploadingNow($.model.uploads, block)) {
				return step
			}
			const said = { error: $.model.error === FILE_UPLOADING ? null : $.model.error }
			// words not saved yet go now, and the move goes on once they are kept; with none, it goes on at once
			return unsent($.model.sync)
				? save(held, step.evolve(said), block)
				: step
						.evolve({ ...said, leaving: null })
						.run(Router.Retry.make({ attempt: held }).pipe(Command.asNoop))
		}

		const save = (
			leaving: typeof $.model.leaving = $.model.leaving,
			/** what else this update does, which the save is added to */
			base: Step = $.evolve({}),
			/** the file that has just ended: not one still going */
			besides: string | null = null,
		) => {
			const held = $.model.held
			const sync = $.model.sync
			// a move that waited on this save goes on, unless a file is still on its way up
			const letGo = (fields: Parameters<typeof $.evolve>[0]) =>
				leaving === null || uploadingNow($.model.uploads, besides)
					? base.evolve({ ...fields, leaving })
					: base
							.evolve({ ...fields, leaving: null })
							.run(Router.Retry.make({ attempt: leaving }).pipe(Command.asNoop))
			// one ask at a time: the move waits with what is on its way
			if (onItsWay(sync)) {
				return base.evolve({ leaving })
			}
			// words that wait on the reader's choice are not sent by a move away: the move stays,
			// and the page says what it waits on
			if (sync._tag === "Met") {
				return base.evolve({
					leaving: null,
					error: leaving === null ? $.model.error : CHOOSE_FIRST,
				})
			}
			// nothing to send: a move that waited on it goes on
			if (sync._tag === "Clean") {
				return letGo({})
			}
			// or nothing read yet to send it against
			if (sync._tag !== "Dirty" || held === null) {
				return base.evolve({ leaving: null })
			}
			const want = wanted(withoutUploads($.model.blocks), $.model.owners, held)
			// ids from the ops themselves: the same words sent again after a lost answer are the same ops
			const ops = withStableIds(held.seq, opsFor(held, want, newBlockId))
			const owners = ownersOf(want)
			if (ops.length === 0) {
				return letGo({ sync: moved(sync, { _tag: "NothingToSend" }), owners })
			}
			return base
				.evolve({
					// more than one call's worth: the rest goes with the next
					sync: moved(sync, { _tag: "SaveSent", more: ops.length > OPS_A_CALL }),
					error: null,
					leaving,
					owners,
				})
				.run(
					EditDocBody.make({
						id: $.props.id,
						since: held.seq,
						...($.model.opened === null ? {} : { opened: $.model.opened }),
						ops: ops.slice(0, OPS_A_CALL),
						// what it carries goes with it: a block is agreed with the board only once the
						// board answers that it took it
					}).pipe(toldOf(sentOf(ops, want, OPS_A_CALL))),
				)
		}
		/**
		 * Saves the title when it is not the one the board has, as far as this page knows. The
		 * field keeps the words (`stay`) while the reader is still in it.
		 */
		const titleSave = (title: string, stay: boolean) => {
			const to = title.trim()
			const typed = stay ? $.model.title : null
			const was = titleWas($.model.title, $.model.titleSent, $.props.title)
			return to === "" || to === ($.model.titleSent ?? $.props.title)
				? null
				: {
						fields: { title: typed, titleSent: to },
						call: EditDoc.make({
							id: $.props.id,
							field: "title",
							was,
							to,
						}).pipe(
							Command.match({
								onSuccess: () => DocBodyMessage.TitleKept({ sent: to }),
								onFailure: (failure) =>
									failure._tag === "Refused" && failure.tag === "Changed"
										? DocBodyMessage.TitleOvertaken({ words: to })
										: DocBodyMessage.TitleFailed({
												words: title,
												saw: was,
												reason: failureText(failure),
											}),
							}),
						),
					}
		}
		/** The text as leaving the editor sends it, and a title being typed as a pause sends it. */
		const sentAtOnce = () => {
			const title = $.model.title?._tag === "Typing" ? titleSave($.model.title.words, true) : null
			return title === null ? save() : save().evolve(title.fields).run(title.call)
		}
		/** Sends a file up, saying how far it has got as it goes. */
		const sent = ({ block, name, type, preview }: Upload) =>
			StoreFile.make({
				block,
				homeType: "doc",
				home: $.props.id,
				file: { name, type, uri: preview },
			}).pipe(
				Command.match({
					onSuccess: (step) =>
						step._tag === "Sending"
							? DocBodyMessage.SentFile({ block, loaded: step.loaded })
							: DocBodyMessage.StoredFile({ block, file: step.id }),
					onFailure: (failure) =>
						DocBodyMessage.StoppedFile({ block, reason: failureText(failure) }),
				}),
			)
		const named = (title: string, stay: boolean) => {
			const send = titleSave(title, stay)
			return send === null
				? $.evolve({ title: stay ? $.model.title : null })
				: $.evolve(send.fields).run(send.call)
		}
		return DocBodyMessage.match(message, {
			// a card is drawn, never kept: the model holds the line it was drawn from
			// (nor is the link that stands in for a picture this doc does not hold)
			QueriedMention: ({ query }) => $.evolve({ mentionQuery: query }),
			ChangedBlocks: ({ blocks }) => {
				const next = ownPaths(
					withoutCards(
						withoutLinks(
							withoutKeys(blocks, $.model.blocks, prefixShown($.queries.me)),
							$.model.blocks,
						),
					),
					$.model.blocks,
					$.props.site,
				)
				const changed = typedIn(next, $.model.blocks)
				const edited = $.evolve({
					blocks: next,
					typing: (typing) => (changed.length === 0 ? typing : changed),
					// a chart being typed stays text until the caret leaves it
					chart: (chart) =>
						next.find((block) => block.language === CHART_BLOCK && changed.includes(block.id))
							?.id ?? chart,
					sync: (sync) => moved(sync, { _tag: "Typed" }),
					// a move held by a save that is long in coming is let go by typing on: it would take
					// the reader away in the middle of a word, whenever the board is back
					leaving: (leaving) => (changed.length > 0 && onItsWay($.model.sync) ? null : leaving),
					// nor does a table's name take the caret from words already begun below it
					unnamed: (unnamed) => (changed.length > 0 ? null : unnamed),
					wait: SAVE_AFTER,
					stopped: false,
					tick: (tick) => tick + 1,
				})
				const previewed = toTitle($.model.blocks, next)
				const titling =
					previewed === undefined
						? edited
						: edited.run(
								ReadWebPage.make({ url: previewed.href }).pipe(
									Command.map(({ title }) => DocBodyMessage.TitledLink({ ...previewed, title })),
								),
							)
				const put = webPicturesPut($.model.blocks, next)
				const typed =
					put.length === 0
						? titling
						: titling.run(
								bringWebPictures("doc", $.props.id, put).pipe(
									Command.map((brought) => DocBodyMessage.BroughtPictures({ brought })),
								),
							)
				const items = foldedIn(blocks, $.model.owners)
				const before = $.model.folded
				// nothing is kept until what was kept is read: it would be written over
				if (before === null || items.join(" ") === before.join(" ")) {
					return typed
				}
				// a fold is no edit of the doc: it is drawn and kept, with nothing to save
				const shown = onlyFolds($.model.blocks, next) ? $.evolve({ blocks: next }) : typed
				return shown
					.evolve({ folded: items })
					.run(KeepFolds.make({ id: $.props.id, items }).pipe(Command.asNoop))
			},
			PastedLink: ({ href }) =>
				$.evolve({ pasted: { href, frame: null } }).run(
					ReadWebPage.make({ url: href }).pipe(
						Command.map(({ frame }) => DocBodyMessage.ReadPasted({ href, frame })),
					),
				),
			// an answer about an address pasted before this one is too late to offer anything
			ReadPasted: ({ href, frame }) =>
				$.model.pasted?.href === href ? $.evolve({ pasted: { href, frame } }) : $.model,
			TitledLink: ({ block, href, title }) =>
				title === null
					? $.model
					: $.evolve({
							blocks: (blocks) => titled(blocks, block, href, title),
							// a step of its own to undo: the address comes back as the card's words
							placed: (placed) => placed + 1,
							sync: (sync) => moved(sync, { _tag: "Typed" }),
							wait: SAVE_AFTER,
							stopped: false,
							tick: (tick) => tick + 1,
						}),
			ReadFolds: ({ items }) =>
				$.evolve({
					folded: items,
					blocks: (blocks) =>
						$.model.held === null ? blocks : refolded(blocks, $.model.owners, items),
				}),
			Here: ({ people }) => {
				const mine = meOf($.queries.me)?.email
				return $.evolve({
					here: people,
					carets: (carets) => present(carets, people),
					leave: (leave) =>
						leave === "alone" && people.some((email) => email !== mine) ? "shared" : leave,
				})
			},
			MovedCaret: ({ range }) =>
				$.evolve({
					// the caret in another line: the chart that was text is drawn again
					chart: (chart) => (range === null || range.focus.block === chart ? chart : null),
				}).run(PointAt.make({ id: $.props.id, at: range }).pipe(Command.asNoop)),
			PointedBy: (point) => $.evolve({ carets: (carets) => pointed(carets, point) }),
			PressedCard: ({ block, action, issue }) => {
				if (action === AS_LINK) {
					return $.evolve({
						blocks: (blocks) => blocks.map((each) => (each.id === block ? asLink(each) : each)),
						// the reader's own step: one Cmd+Z shows the page again
						placed: (placed) => placed + 1,
						sync: (sync) => moved(sync, { _tag: "Typed" }),
						wait: SAVE_AFTER,
						stopped: false,
						tick: (tick) => tick + 1,
					})
				}
				const asked = cardActionOf(action)
				if (asked === "offer") {
					return $.evolve({ card: block })
				}
				// the issue changes, not the doc: its card is drawn from the issue as it is then
				return asked === undefined || issue === null
					? $.evolve({ card: null })
					: $.evolve({ card: null }).run(
							EditIssue.make({
								id: issue.id,
								number: issue.number,
								field: "status",
								was: issue.status,
								to: asked,
							}).pipe(settled),
						)
			},
			AddedFile: ({ block, name, size, type, preview }) => {
				const upload = { block, name, size, type, preview, at: going(0) }
				return $.evolve({
					error: null,
					uploads: (uploads) => [...uploads.filter((each) => each.block !== block), upload],
				}).run(sent(upload))
			},
			SentFile: ({ block, loaded }) =>
				$.evolve({ uploads: (uploads) => uploadAt(uploads, block, going(loaded)) }),
			CanceledFile: ({ block }) =>
				released(
					$.evolve({ uploads: (uploads) => uploadAt(uploads, block, stopped("Canceled")) }).run(
						Command.interrupt(StoreFile, { block }),
					),
					block,
				),
			RetriedFile: ({ block }) => {
				const upload = $.model.uploads.find((each) => each.block === block)
				return upload === undefined
					? $.model
					: $.evolve({ uploads: (uploads) => uploadAt(uploads, block, going(0)) }).run(sent(upload))
			},
			// a file's card says why it stopped, and offers it again; a picture has no card to say it on
			StoppedFile: ({ block, reason }) =>
				released(
					$.model.blocks.some((each) => each.id === block && each.type === "image")
						? $.evolve({
								blocks: (blocks) => blocks.filter((each) => each.id !== block),
								uploads: (uploads) => uploads.filter((each) => each.block !== block),
								error: reason,
							})
						: $.evolve({ uploads: (uploads) => uploadAt(uploads, block, stopped(reason)) }),
					block,
				),
			// the block names the stored file now: that is text to save. A picture is drawn in the
			// text; any other file is a link, drawn as its card
			StoredFile: ({ block, file }) => {
				const upload = $.model.uploads.find((each) => each.block === block)
				if (upload === undefined) {
					return $.model
				}
				// its block was deleted meanwhile: one an undo brings back says so, and offers it again
				return !$.model.blocks.some((each) => each.id === block)
					? released(
							$.evolve({ uploads: (uploads) => uploadAt(uploads, block, stopped("Canceled")) }),
							block,
						)
					: $.evolve({
							blocks: (blocks) =>
								blocks.some((each) => each.id === block && each.type === "image")
									? storedImage(blocks, block, fileSrc(file))
									: fileLine(blocks, block, { id: file, name: upload.name }),
							uploads: (uploads) => uploads.filter((each) => each.block !== block),
							stored: (stored) => [...stored, file],
							sync: (sync) => moved(sync, { _tag: "Typed" }),
							wait: SAVE_AFTER,
							stopped: false,
							tick: (tick) => tick + 1,
						})
			},
			BroughtPictures: ({ brought }) => {
				const files = filesBrought(brought)
				return !$.model.blocks.some((each) => files.has(each.image?.src ?? ""))
					? $.model
					: $.evolve({
							blocks: (blocks) => withBrought(blocks, files),
							stored: (stored) => [...stored, ...files.values()],
							sync: (sync) => moved(sync, { _tag: "Typed" }),
							wait: SAVE_AFTER,
							stopped: false,
							tick: (tick) => tick + 1,
						})
			},
			SaveDue: () => save(),
			// opened with Enter from the docs list: the caret goes to the title, as on a new doc
			Opened: ({ byKey, typed }) =>
				typed !== ""
					? // typed before the page was there: it is the start of the title, and the caret is after it
						$.evolve({
							title: (was) => typedOver(was, typed, $.model.titleSent ?? $.props.title),
						}).run(HtmlCommand.focus(TitleField, () => Component.noop))
					: byKey
						? $.run(HtmlCommand.focus(TitleField, () => Component.noop))
						: $.model,
			LeftEditor: () => save(),
			// the bar is drawn by the time the focus goes to it: commands run after the view
			OpenedFind: () =>
				$.evolve({ find: { ...$.model.find, open: true } })
					.run(HtmlCommand.focus(FindField, () => Component.noop))
					.run(HtmlCommand.select(FindField, () => Component.noop)),
			// new words start from the first match
			TypedFind: ({ query }) => $.evolve({ find: { ...$.model.find, query, at: 0 } }),
			SteppedFind: ({ back }) =>
				$.evolve({
					find: {
						...$.model.find,
						at: steppedTo(findIn($.model.blocks, $.model.find.query).length, $.model.find.at, back),
					},
				}),
			ClosedFind: () => $.evolve({ find: { ...$.model.find, open: false } }),
			// the text as leaving the editor sends it, and a title being typed as a pause sends it
			PageHidden: () => sentAtOnce(),
			// the page was left before it was hidden: the same send
			PageLeaving: () => sentAtOnce(),
			ChoseWords: ({ range }) => {
				const spot = spotOf($.model.blocks, range)
				// the block's item, when the board has it: a block just typed has none yet
				const item =
					spot === undefined ? undefined : $.model.owners[$.model.blocks[spot.at]?.id ?? ""]
				const known = $.model.held?.items.some((held) => held.id === item) === true
				return $.evolve({
					spot:
						spot === undefined
							? null
							: { ...spot, ...(item !== undefined && known ? { item } : {}) },
				})
			},
			// sent, or let go of: the comments part stays as if it had been opened by its button. A doc's first
			// comment is not read yet, and the box would go for a moment and take the caret with it
			ClearedWords: () => $.evolve({ spot: null, commentAsks: (times) => Math.max(times, 1) }),
			ClickedRetry: () =>
				$.evolve({
					error: null,
					sync: (sync) => moved(sync, { _tag: "Typed" }),
					tick: (tick) => tick + 1,
					wait: SAVE_AFTER,
					stopped: false,
				}),
			KeptMine: () =>
				$.evolve({
					clash: {},
					error: null,
					sync: (sync) => moved(sync, { _tag: "Chose" }),
					tick: (tick) => tick + 1,
					wait: SAVE_AFTER,
					stopped: false,
				}),
			TookTheirs: () => {
				const held = $.model.held
				const items = Object.keys($.model.clash)
				if (held === null || items.length === 0) {
					return $.evolve({ clash: {} })
				}
				const page = withTheirs($.model.blocks, $.model.owners, held, items)
				return $.evolve({
					letGo: wordsOf($.model.blocks, $.model.owners, items),
					blocks: page.blocks,
					owners: page.owners,
					clash: {},
					error: null,
					sync: (sync) => moved(sync, { _tag: "Chose" }),
					tick: (tick) => tick + 1,
					wait: SAVE_AFTER,
					stopped: false,
				})
			},
			DismissedMine: () => $.evolve({ letGo: null }),
			OpenedComment: ({ id }) => $.evolve({ comment: (open) => (open === id ? null : id) }),
			OpenedPdf: ({ file }) => $.run(OpenPdf.make({ file }).pipe(Command.asNoop)),
			Followed: ({ href }) => {
				const file = storedFileOf(href)
				return file === undefined
					? $.run(FollowLink.make({ href }).pipe(Command.asNoop))
					: $.run(SaveFile.make({ file }).pipe(Command.asNoop))
			},
			// moving to another page waits for the save: the move is run again once the text is kept
			// a doc opened and left untouched is removed on the way out: a New doc pressed by mistake
			// leaves no empty "Untitled" behind (the board keeps it if its maker is someone else, or
			// anything was done in it)
			Leaving: ({ attempt }) =>
				// a file still on its way up goes with the page: the move waits for it, and says so
				uploadingNow($.model.uploads)
					? $.evolve({ leaving: attempt, error: FILE_UPLOADING })
					: !holdsReader($.model.sync) &&
						  untouched($.model, $.props, namedElsewhere($.props, $.queries.mentions))
						? $.evolve({ leave: "discarding" }).run(
								DiscardDoc.make({ id: $.props.id }).pipe(
									Command.match({
										onSuccess: () => DocBodyMessage.Discarded({ attempt }),
										onFailure: () => DocBodyMessage.Discarded({ attempt }),
									}),
								),
							)
						: save(attempt),
			Discarded: ({ attempt }) => $.run(Router.Retry.make({ attempt }).pipe(Command.asNoop)),
			// the text as it is here now, with the docs inside it read and added by the command
			ClickedDownload: () =>
				$.run(
					DownloadDoc.make({
						id: $.props.id,
						name: `${$.props.title}.md`,
						text: toMarkdown(writtenMentions($.model.blocks), { lossless: true }),
					}).pipe(settled),
				),
			ReadDue: () =>
				onItsWay($.model.sync)
					? $.model
					: $.evolve({
							sync: (sync) => moved(sync, { _tag: "ReadSent" }),
							asked: $.props.edits,
						}).run(
							EditDocBody.make({
								id: $.props.id,
								since: $.model.held?.seq ?? 0,
								ops: [],
							}).pipe(told),
						),
			Told: ({ told: answer, reason, sent, never }) => {
				if (answer === null) {
					// not written: the text stays here, to be sent again
					const sync = moved($.model.sync, {
						_tag: "Failed",
						clash: Object.keys($.model.clash).length > 0,
					})
					// what others wrote could not be read just now: the page stands as it was, and asks again
					const isLate = sent === null && !never && $.model.held !== null
					return $.evolve({
						sync,
						asked: (asked) => (isLate ? 0 : asked),
						// what it carried, and what was typed while it was on its way, is unsent: the
						// wait for a save starts over here, so it goes again with no keystroke needed
						tick: (tick) => (unsent(sync) ? tick + 1 : tick),
						// each try that did not get through waits twice as long as the last, so a page
						// left open does not ask the board every second and a half for as long as it is
						wait: (wait) => Math.min(Math.max(wait, SAVE_AFTER) * 2, SAVE_AFTER_MOST),
						// and one the board will never take is not sent again until the reader types
						stopped: never && unsent(sync),
						leaving: null,
						opening: null,
						error: isLate
							? $.model.error
							: never && unsent(sync) && reason !== null
								? `${reason} ${NOT_KEPT}`
								: reason,
					})
				}
				const now = merged($.model.held ?? { seq: 0, items: [] }, answer)
				// the first read draws the items; after it, only what the reader has not touched moves
				// the words the board took are agreed now: a block that still says them is
				// untouched. Words it did not take (they met newer ones) are still the
				// reader's alone, and stay on the page to go again.
				const agreed = new Map(
					Object.entries({
						...$.model.agreed,
						...(sent === null ? {} : tookOf(sent, answer.outcomes)),
					}),
				)
				// (an empty doc is typed in before its first read: those words are no item's yet, and
				// stay, first, with whatever the board has)
				const read =
					$.model.held === null && !unsent($.model.sync)
						? drawn(now.items)
						: redrawn(
								$.model.blocks,
								$.model.owners,
								agreed,
								orderAgreed($.model.held, sent, answer.outcomes),
								now,
							)
				// as this person left its toggles, when the items are first here to fold
				const page =
					$.model.held === null
						? { ...read, blocks: refolded(read.blocks, read.owners, $.model.folded ?? []) }
						: read
				// a block the reader changed that someone else changed too: neither's words are
				// written over the other's until the reader chooses
				const settled: Settled =
					$.model.held === null
						? { clash: {}, blocks: page.blocks }
						: clashes(page.blocks, page.owners, agreed, now, $.model.clash)
				const clash = settled.clash
				const clashing = Object.keys(clash).length > 0
				// an op of a sitting that ended: the board said the whole body, and what the reader
				// typed is still in their blocks, to go again against it
				const met = answer.outcomes.includes("Changed")
				const refused = lost($.model.held, now, sent, answer.outcomes)
				// words the board would not take are not kept: they stay unsent, and wait for Retry
				const answered = moved($.model.sync, { _tag: "Answered", met, clash: clashing })
				const sync = refused ? moved(answered, { _tag: "Typed" }) : answered
				// a save that leaves nothing unsent is said, for a moment
				const landed = $.model.sync._tag === "Saving" && sync._tag === "Clean"
				const next = $.evolve({
					sync,
					said: (said) =>
						landed ? { _tag: "Saved", n: said._tag === "Saved" ? said.n + 1 : 1 } : said,
					held: now,
					opened: (opened) => opened ?? now.seq,
					blocks: settled.blocks,
					owners: page.owners,
					agreed: Object.fromEntries(now.items.map((item) => [item.id, item.content])),
					// (words that clash are asked about, by their own notice: this one would say less)
					met: (before) => before || (met && !clashing),
					clash,
					wait: sent?.order === null && !met && !clashing && !refused ? 0 : SAVE_AFTER,
					stopped: refused,
					// words still unsent once it is answered (they met newer ones, were typed while it
					// was on its way, or are more than one call carries) go by themselves: the wait
					// for a save starts over here, with no keystroke needed
					tick: (tick) => (unsent(sync) ? tick + 1 : tick),
					// (the first read is in: what was said while it could not be is over)
					error: refused ? DOC_REFUSED : $.model.held === null ? null : $.model.error,
					// a move away does not wait on words only Retry sends
					leaving: refused ? null : $.model.leaving,
					opening: refused || clashing ? null : $.model.opening,
				})
				// words still unsent: the wait for them has just started over, and a move waits on
				if (refused || unsent(sync) || $.model.leaving === null || uploadingNow($.model.uploads)) {
					return next
				}
				// all kept: the block lifts in this update, and the move the save held goes on
				return next
					.evolve({ leaving: null })
					.run(Router.Retry.make({ attempt: $.model.leaving }).pipe(Command.asNoop))
			},
			// an earlier version comes back as a save of its text: one line of history, undone like
			// any. The board turns it into ops on the items that differ, and the page reads them.
			PickedVersion: ({ text: found }) =>
				$.model.sync._tag !== "Clean"
					? $.evolve({
							history: false,
							error: "Wait until your text is saved, then bring the version back.",
						})
					: // the history closes: what came back is the text on the page
						$.evolve({
							history: false,
							sync: (sync) => moved(sync, { _tag: "RestoreSent" }),
							error: null,
						}).run(
							SaveDoc.make({ id: $.props.id, was: $.props.body, text: found, back: true }).pipe(
								Command.match({
									onSuccess: (doc) => DocBodyMessage.BroughtBack({ body: doc.body, reason: null }),
									onFailure: (failure) =>
										DocBodyMessage.BroughtBack({ body: null, reason: failureText(failure) }),
								}),
							),
						),
			BroughtBack: ({ body, reason }) =>
				body === null
					? // not brought back: the page says why, and a move that waited on it is let go, as
						// with a save that fails. Kept, it would take the reader away at some later save.
						$.evolve({
							sync: (sync) => moved(sync, { _tag: "RestoreFailed" }),
							leaving: null,
							error: reason,
						})
					: $.evolve({ sync: (sync) => moved(sync, { _tag: "Restored" }) }).run(
							EditDocBody.make({
								id: $.props.id,
								since: $.model.held?.seq ?? 0,
								ops: [],
							}).pipe(told),
						),
			ClickedComment: () => $.evolve({ commentAsks: (times) => times + 1 }),
			TypedTitle: ({ title }) =>
				$.evolve({
					title: (typed) => typedOver(typed, title, $.model.titleSent ?? $.props.title),
				}),
			// A change event on blur can be for words already refused during a pause.
			ChangedTitle: ({ title }) =>
				$.model.title?._tag === "NotSaved" &&
				title.trim() !== "" &&
				title.trim() === $.model.title.atWarning
					? $.model
					: named(title, false),
			// a pause in typing saves it too, and leaves the field as the reader has it: a title
			// typed and then lost to a reload was never sent
			TitleDue: () =>
				$.model.title?._tag === "Typing" ? named($.model.title.words, true) : $.model,
			TitleKept: ({ sent }) =>
				$.evolve({
					titleSent: (last) => (last === $.props.title ? null : last),
					// the board has this page's title now: what is typed on is typed over it
					title: (typed) => (typed?._tag === "Typing" ? { ...typed, saw: sent } : typed),
				}),
			TitleFailed: ({ words, saw, reason }) => {
				const { title, titleSent } = $.model
				if (titleSent !== words.trim()) {
					return $.model
				}
				return $.evolve({
					titleSent: null,
					title:
						title !== null && title.words !== words
							? { _tag: "Typing", words: title.words, saw }
							: { _tag: "Failed", words, saw, reason },
				})
			},
			// theirs is kept and shown; the words refused go back in the field, or the newer ones
			// if the reader has typed on since
			TitleOvertaken: ({ words }) =>
				$.evolve({
					titleSent: null,
					title: (typed) => {
						const draft = typed?.words ?? words
						return { _tag: "NotSaved", words: draft, atWarning: draft.trim() }
					},
				}),
			// the title this page sent is the one it holds: the next save is against what it holds
			TitleRead: ({ title }) => $.evolve({ titleSent: (sent) => (sent === title ? null : sent) }),
			// archived at once, and the reader stays: the page says so and offers Restore, as an issue's does
			ClickedArchive: () => archive(true),
			ToggledLayout: ({ part, on }) => {
				const now = $.props.layout ?? NO_LAYOUT
				return $.run(
					EditDoc.make({
						id: $.props.id,
						field: "layout",
						was: layoutText(now),
						to: layoutText({ ...now, [part]: on }),
					}).pipe(settledAs((reason) => DocBodyMessage.LayoutSettled({ reason }))),
				)
			},
			LayoutSettled: ({ reason }) =>
				reason === null
					? $.model
					: $.send(
							ToastProvider,
							showToast({
								id: "doc:layout",
								title: "Couldn't change the page",
								description: reason,
								variant: "danger",
							}),
						),
			ClickedRunAutomation: () =>
				$.run(Command.asNoop(AskAutomationsOn.make({ of: { on: "doc", record: $.props.id } }))),
			ClickedAutomate: () => $.run(openAutomate(changeOf("doc", $.props.id))),
			ClickedNewInside: () =>
				$.evolve({ error: null }).run(
					CreateDoc.make({
						doc: {
							title: UNTITLED,
							home: `doc:${$.props.id}`,
						},
					}).pipe(
						Command.match({
							onSuccess: (doc) => DocBodyMessage.Created({ id: doc.id, reason: null }),
							onFailure: (failure) =>
								DocBodyMessage.Created({ id: null, reason: failureText(failure) }),
						}),
					),
				),
			// its text as the board has it, so only once what was typed is saved: comments, suggestions
			// and history stay with this one. It sits where this one does: in its home, or at the top
			// in its project.
			ReadDetails: ({ open }) => $.evolve({ details: open }),
			// on a phone they open under the text: they come into view, however long the doc is
			CopiedBlockLink: ({ copied }) =>
				$.send(
					ToastProvider,
					showToast({
						id: "copy:block",
						title: copied ? linkCopied("the block") : NOT_COPIED,
						variant: copied ? "success" : "danger",
					}),
				),
			ToggledDetails: () => {
				const open = !$.model.details
				const next = $.evolve({ details: open }).run(
					KeepDetailsOpen.make({ open }).pipe(Command.asNoop),
				)
				return open
					? next.run(
							HtmlCommand.scrollIntoView(SideTop, () => Component.noop, { block: "nearest" }),
						)
					: next
			},
			OpenedHistory: () => $.evolve({ history: true }),
			ClosedHistory: () => $.evolve({ history: false }),
			AskedInside: ({ block, kind }) => {
				const made = Command.match({
					onSuccess: (answer: string | { readonly id: string }) =>
						DocBodyMessage.MadeInside({
							block,
							kind,
							id: typeof answer === "string" ? answer : answer.id,
							reason: null,
						}),
					onFailure: (failure: Parameters<typeof failureText>[0]) =>
						DocBodyMessage.MadeInside({ block, kind, id: null, reason: failureText(failure) }),
				})
				const asking = $.evolve({ error: null })
				return kind === "doc"
					? asking.run(
							CreateDoc.make({ doc: { title: UNTITLED, home: `doc:${$.props.id}` } }).pipe(made),
						)
					: asking
							.evolve({ unnamed: { _tag: "Asked", block } })
							.run(CreateTable.make({ title: UNTITLED_TABLE, doc: $.props.id }).pipe(made))
			},
			// the link is text to save. A doc opens to be written, once that is kept (OpeningStep). A
			// table's rows show on the line, so the writer stays
			MadeInside: ({ block, kind, id, reason }) => {
				if (id === null) {
					return $.evolve({ error: reason })
				}
				const link =
					kind === "doc"
						? { href: docHref(id), label: UNTITLED }
						: { href: tableHref(id), label: UNTITLED_TABLE }
				const placed = $.evolve({
					blocks: (blocks) => withLinkAt(blocks, block, link, newBlockId),
					// the editor takes this as the reader's own step: one Cmd+Z takes the link out
					placed: (placed) => placed + 1,
					sync: (sync) => moved(sync, { _tag: "Typed" }),
					wait: SAVE_AFTER,
					stopped: false,
					tick: (tick) => tick + 1,
				})
				return placed.evolve(
					kind === "doc"
						? { opening: id }
						: {
								unnamed: (asked) =>
									asked?._tag === "Asked" && asked.block === block
										? { _tag: "Made", table: id }
										: asked,
							},
				)
			},
			TableTookCaret: () => $.evolve({ unnamed: null }),
			EditedChart: ({ block }) => $.evolve({ chart: block }),
			PickedTableView: ({ block, href }) =>
				$.evolve({
					blocks: (blocks) => withHrefAt(blocks, block, href),
					// the reader's own step, as a link made here is: one Cmd+Z goes back to the view before
					placed: (placed) => placed + 1,
					sync: (sync) => moved(sync, { _tag: "Typed" }),
					wait: SAVE_AFTER,
					stopped: false,
					tick: (tick) => tick + 1,
				}),
			OpeningStep: () => {
				const id = $.model.opening
				return id === null
					? $.model
					: holdsReader($.model.sync)
						? save()
						: $.evolve({ opening: null }).run(
								Router.push(AppRoute, AppRoute.Doc({ params: { id } })).pipe(
									Command.as(DocBodyMessage.Settled({ reason: null })),
								),
							)
			},
			ClickedMove: () => $.evolve({ error: null, placing: true }),
			LetGoOfMove: () =>
				$.evolve({ placing: false }).run(HtmlCommand.focus(MoreSpot, () => Component.noop)),
			PickedPlace: ({ home }) => {
				const move: Move = {
					id: $.props.id,
					from: {
						home: $.props.home,
						project: $.props.home === null ? $.props.projectId : null,
					},
					to: { home, project: null },
				}
				const to = whereTo(
					move.to,
					Option.getOrElse(stillOpen($.queries.docs), () => []),
					[],
				)
				return $.evolve({ placing: false }).run(
					MoveDoc.make(move).pipe(
						settledAs((reason) => DocBodyMessage.Moved({ move, to, reason })),
					),
				)
			},
			Moved: ({ move, to, reason }) =>
				$.set($.model).send(
					ToastProvider,
					reason === null ? movedToast(move, $.props.title, to) : notMovedToast(reason),
				),
			ClickedDuplicate: () =>
				$.model.sync._tag !== "Clean"
					? $.evolve({ error: DUPLICATE_UNSAVED })
					: $.evolve({ error: null }).run(
							CreateDoc.make({
								doc: {
									// a title has room for 256 characters: a long one gives up its end
									title: `${$.props.title.slice(0, 251).trimEnd()} copy`,
									text: $.props.text,
									copyOf: $.props.id,
									// the docs inside it too, as a copy of a folder has what is in it
									inside: true,
									home: $.props.home,
									...($.props.home === null ? { project: $.props.projectId } : {}),
								},
							}).pipe(
								Command.match({
									onSuccess: (doc) => DocBodyMessage.Created({ id: doc.id, reason: null }),
									onFailure: (failure) =>
										DocBodyMessage.Created({ id: null, reason: failureText(failure) }),
								}),
							),
						),
			Created: ({ id, reason }) =>
				id === null
					? $.evolve({ error: reason })
					: $.run(
							Router.push(AppRoute, AppRoute.Doc({ params: { id } })).pipe(
								Command.as(DocBodyMessage.Settled({ reason: null })),
							),
						),
			ClickedRestore: () => archive(false),
			ArchiveAnswered: ({ reason }) => $.evolve({ archiving: AS_READ, error: reason }),
			Settled: ({ reason }) => $.evolve({ error: reason }),
			SavedFaded: () => $.evolve({ said: QUIET }),
		})
	},
	view: (h, model) => {
		// as the page shows it: archived at once, while its own archive is on its way (and so
		// archived itself, restorable here)
		const archived = archivedShown(model.archiving, h.props.id, h.props.archived)
		// a viewer reads it as an archived one is read, without being told it is
		const props = {
			...h.props,
			archived: archived || lookingOf(h),
			restorable: archived && (h.props.archived ? h.props.restorable : true),
		}
		// a doc with words is not typed in until its items are here: a block must belong to one.
		// An empty one is, at once: a new doc's first words are no item's, and the read keeps them
		const readOnly = props.archived || (model.held === null && props.text.trim() !== "")
		// its actions sit at the end of the page's bar, as an issue's and a project's do
		// the others who have this doc open, by name; this person's own tabs are not others
		const mine = meOf(h.queries.me)?.email
		const now = nowOf(h)
		const charts = chartsIn(model.blocks, model.chart)
		const others = model.here
			.filter((email) => email !== mine)
			.map((email) => ({
				id: email,
				name: peopleOf(h.queries.people).find((person) => person.email === email)?.name ?? email,
			}))
		// a record's star, its link and its "…" stand beside the breadcrumb; the others at the doc, and
		// the thread, are the end of the bar
		// the star and the "…" stand beside the breadcrumb; the link, who is here and the thread are
		// the end of the bar
		const beside = recordActions(h, "Doc", [
			// a doc of one's own to come back to: listed in the Home sidebar's Favorites
			!props.archived &&
				StarButton(h, { key: `star:${props.id}`, props: { type: "doc", id: props.id } }),
			// the rest waits behind one quiet button, last in the bar; an archived doc can only be
			// downloaded, until it is restored
			h.span
				.ref(MoreSpot)
				.attrs({ tabindex: "-1" })
				.children(
					model.placing && !props.archived
						? MoveTo(h, {
								key: "move",
								props: { id: props.id, home: props.home, label: "More", size: "md" },
								onEmit: {
									Placed: ({ home }) => DocBodyMessage.PickedPlace({ home }),
									LetGo: () => DocBodyMessage.LetGoOfMove(),
								},
							})
						: Menu(h, {
								key: "more",
								props: {
									label: "More",
									iconOnly: true,
									emphasis: "ghost",
									size: "md",
									align: "end",
									entries: props.archived
										? [MORE.download, MORE.history]
										: [
												MORE.inside,
												MORE.download,
												MORE.duplicate,
												MORE.move,
												MORE.history,
												{ _tag: "Separator" as const },
												...LAYOUT_PARTS.map(({ part, label }) => ({
													_tag: "Checkbox" as const,
													value: part,
													label,
													checked: (props.layout ?? NO_LAYOUT)[part],
												})),
												{ _tag: "Separator" as const },
												MORE.run,
												MORE.automate,
												{ _tag: "Separator" as const },
												MORE.archive,
											],
								},
								onEmit: only({
									RequestedPick: ({ value }) => moreMessage(value),
									RequestedToggle: ({ value, checked }) => {
										const part = layoutPart(value)
										return part === undefined
											? undefined
											: DocBodyMessage.ToggledLayout({ part, on: checked })
									},
								}),
							}),
				),
		])
		const actions = recordActions(h, "Doc view", [
			others.length > 0 &&
				h.div.attrs({ role: "group", "aria-label": "Also here", ...sx(styles.here) }).children(
					others.map((who) =>
						h.span
							.key(who.id)
							.attrs({ title: who.name })
							.children(Avatar(h, who, 20)),
					),
				),
			CopyLink(h, {
				key: `copy:${props.id}`,
				props: { href: docHref(props.id), label: "Copy doc link", of: props.title },
			}),
			!props.archived &&
				ShareMenu(h, {
					key: `share:${props.id}`,
					props: {
						rows: [],
						outside: { kind: "doc", id: props.id },
						words: { title: props.title, text: props.text, digest: props.body },
						...(charts.length === 0
							? {}
							: {
									warning:
										"Its charts are shown with the workspace’s numbers of this moment. People in them are numbered, not named.",
								}),
						doubt:
							charts.length > 0 && props.outside === true
								? {
										confirms: props.body,
										words:
											"Show its charts too. A bot that had read words from outside the team chose them, so look at them first.",
									}
								: null,
					},
				}),
			// an archived doc keeps it, so the bar does not shift: its comments are read there, and the
			// thread says why it takes no new one
			Button(h, { size: "sm", emphasis: "ghost" })
				.on("click", DocBodyMessage.ClickedComment())
				.children("Comments"),
			recordToggle(
				h,
				{
					icon: "panel",
					on: model.details,
					label: model.details ? "Hide details" : "Show details",
					title: model.details
						? "Hide details"
						: "Show details: its project, its parent and what links to it",
					tone: "accent",
				},
				DocBodyMessage.ToggledDetails(),
			),
		])
		const prefix = prefixShown(h.queries.me)
		const people = peopleOf(h.queries.people)
		// whom `@` offers: members, not someone invited or removed
		const members = people.filter((person) => person.state === "active")
		// the named issues as they are now; undefined until the read answers, and with no card to draw
		// each issue named in the words, by key: drawn with its title
		const issueTitles = issueTitlesByKey(
			h.queries.cards._tag === "Success" ? loadedIssues(h.queries.cards) : [],
			keyPrefixes(h.queries.me),
		)
		const cards =
			h.queries.cards._tag === "Success"
				? new Map(
						loadedIssues(h.queries.cards).map((issue) => [
							issue.number,
							{
								number: issue.number,
								key: issueKey(prefix, issue),
								title: issue.title,
								detail: [
									issue.archived ? "Archived" : statusLabel[issue.status],
									people.find((person) => person.email === issue.assignee)?.name,
								]
									.filter((part) => part !== undefined)
									.join(" · "),
								...(issue.archived || props.archived
									? {}
									: { change: { id: issue.id, status: issue.status } }),
							},
						]),
					)
				: undefined
		// the other docs a line may name, from the list the sidebar already holds
		const projects = projectsOf(h.queries.projects)
		const listed = h.queries.docs._tag === "Success" ? h.queries.docs.value : []
		// each doc's title now: a doc named in the text is drawn by it, after a rename too
		const titles = new Map(listed.map((doc) => [doc.id, doc.title === "" ? "Untitled" : doc.title]))
		const icons = new Map(
			listed.flatMap((doc) => (doc.icon === null ? [] : [[doc.id, doc.icon] as const])),
		)
		const docCards =
			h.queries.docs._tag === "Success"
				? new Map(
						h.queries.docs.value.map((doc) => {
							const project = projects.find((each) => each.id === doc.project)?.title
							return [
								doc.id,
								{
									title: withIcon(doc.icon, doc.title),
									...(project === undefined ? {} : { detail: project }),
								},
							]
						}),
					)
				: undefined
		const rowCards: ReadonlyMap<string, CardRow> | undefined =
			h.queries.rowCards._tag === "Success"
				? new Map(
						h.queries.rowCards.value.map((row) => [
							row.id,
							{
								title: row.name === "" ? `A row of ${row.tableTitle}` : row.name,
								detail: row.status === null ? row.tableTitle : `${row.tableTitle} · ${row.status}`,
							},
						]),
					)
				: undefined
		// each open comment that names words, with where those words are in the text now
		const thread = threadOf(h.queries.thread)
		const files = Option.getOrElse(stillOpen(h.queries.files), () => []).filter(
			(file) => !file.archived,
		)
		const pictures = new Set([
			...model.stored,
			...files.filter((file) => file.kind.startsWith("image/")).map((file) => file.id),
		])
		const inPage = showsPdfs() ? ("page" as const) : ("card" as const)
		// one just stored is a card at once, so the editor takes it as its own upload and keeps undo
		const fileCards = new Map<string, CardFile>([
			...model.stored.map((id) => [id, {}] as const),
			...files.map(
				(file) =>
					[
						file.id,
						{
							name: file.name,
							size: formatBytes(file.size),
							...(file.kind === PDF ? { pdf: inPage } : {}),
						},
					] as const,
			),
		])
		const places = thread.flatMap((message) =>
			message.parent !== null || message.spot === null || message.archived || message.resolved
				? []
				: [
						{
							id: message.id,
							found: foundOf(model.blocks, model.owners, message.spot),
							count:
								1 + thread.filter((reply) => reply.parent === message.id && !reply.archived).length,
						},
					],
		)
		const clashing = Object.keys(model.clash).length > 0
		const icon = props.icon ?? null
		const cover = props.cover ?? null
		const matches = model.find.open ? findIn(model.blocks, model.find.query) : []
		const current = currentMatch(matches.length, model.find.at)
		const header = [
			h.div.attrs(sx(styles.head, docHead)).children(
				DocMark(h, {
					key: `mark:${props.id}`,
					props: { id: props.id, icon, cover, archived: props.archived },
				}),
				h.textarea
					.ref(TitleField)
					.attrs({
						"aria-label": "Title",
						"data-page-title": props.id,
						rows: "1",
						// an archived doc is read, not written: Restore first
						readonly: props.archived ? "" : undefined,
						...sx(record.field, record.title),
					})
					.onMount(NameFirst({ unnamed: unnamed(props) }))
					// what is typed; else the title this page sent, which its props say only once the doc is read again
					.value(model.title?.words ?? model.titleSent ?? props.title)
					.on("input", ({ value }) => DocBodyMessage.TypedTitle({ title: value }))
					.on("change", ({ value }) => DocBodyMessage.ChangedTitle({ title: value })),
			),
			h.p
				.attrs(sx(styles.meta))
				.onMount(ReadDetailsOpen().pipe(Mount.map((open) => DocBodyMessage.ReadDetails({ open }))))
				.children(
					props.project === null ? `By ${props.by}` : `By ${props.by} · ${props.project}`,
					props.on !== null && " · ",
					props.on !== null &&
						h.a.attrs({ href: props.on.href, ...sx(styles.metaLink) }).children(props.on.label),
					charts.length > 0 &&
						props.kept !== undefined &&
						props.kept !== null &&
						` · Kept by ${props.kept.name}, last changed ${ago(props.kept.at, now)}`,
				),
			visitNoted(h, props.id),
			h.span
				.attrs({ hidden: "" })
				.onMount(
					ReadFolds({ id: props.id }).pipe(
						Mount.map((items) => DocBodyMessage.ReadFolds({ items })),
					),
				),
			DocBacklinks(h, { key: `backlinks:${props.id}`, props: { id: props.id } }),
			clashing &&
				h.div
					.key("clash")
					.attrs({ role: "status", ...sx(styles.clash) })
					.children(
						InlineNotice(h, { tone: "info", text: DOC_CLASH }),
						...Object.entries(model.clash).map(([item, theirs]) =>
							// as the page reads them: what is quoted here is not edited here
							h.blockquote
								.key(`theirs:${item}`)
								.attrs(sx(styles.theirs))
								.children(readWords(theirs)),
						),
						h.div
							.attrs(sx(styles.choices))
							.children(
								Button(h, { size: "sm", emphasis: "outline" })
									.on("click", DocBodyMessage.KeptMine())
									.children("Keep mine"),
								Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", DocBodyMessage.TookTheirs())
									.children("Take theirs"),
							),
					),
			model.letGo !== null &&
				h.div
					.key("let-go")
					.attrs({ role: "status", ...sx(styles.clash) })
					.children(
						InlineNotice(h, { tone: "info", text: DOC_LET_GO }),
						h.blockquote.attrs(sx(styles.theirs)).children(model.letGo),
						h.div
							.attrs(sx(styles.choices))
							.children(
								Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", DocBodyMessage.DismissedMine())
									.children("Dismiss"),
							),
					),
			model.met &&
				!clashing &&
				InlineNotice(h, {
					tone: "info",
					text: "This doc changed while you were typing. It was read again, and your words were kept.",
				}),
			model.error !== null &&
				InlineNotice(h, {
					tone: "danger",
					text: model.error,
					// a save that will not go by itself: the reader sends it again
					...(model.stopped && unsent(model.sync)
						? {
								action: Button(h, { size: "sm", emphasis: "outline" })
									.on("click", DocBodyMessage.ClickedRetry())
									.children("Retry"),
							}
						: {}),
				}),
			model.title?._tag === "Failed" &&
				InlineNotice(h, {
					tone: "danger",
					...(model.title.words.trim().length > TITLE_MOST
						? { text: `Shorten the title to ${TITLE_MOST} characters or fewer.` }
						: {
								text: model.title.reason,
								action: Button(h, { size: "sm", emphasis: "outline" })
									.on("click", DocBodyMessage.ChangedTitle({ title: model.title.words }))
									.children("Retry title"),
							}),
				}),
			model.title?._tag === "NotSaved" &&
				InlineNotice(h, { tone: "danger", text: DOC_TITLE_NOT_SAVED }),
			// what waits for an answer is over the text, not behind the details: gone once answered
			Suggestions(h, {
				key: `suggestions:${props.id}`,
				props: { doc: props.id, archived: props.archived || lookingOf(h) },
			}),
			model.find.open &&
				FindBar(h, {
					field: FindField,
					query: model.find.query,
					at: current,
					count: matches.length,
					typed: (query) => DocBodyMessage.TypedFind({ query }),
					step: (back) => DocBodyMessage.SteppedFind({ back }),
					close: DocBodyMessage.ClosedFind(),
				}),
		]
		const editor = () =>
			Editor(h, {
				key: `editor:${props.id}`,
				props: {
					id: `doc-${props.id}`,
					label: "Doc text",
					blocks: namedMentions(
						withKeys(
							withLinks(
								withViews(
									withCards(
										withCharts(model.blocks, model.chart),
										props.site,
										{ issues: cards, docs: docCards, rows: rowCards, files: fileCards },
										(number) => `${prefix}-${number}`,
										// an archived doc is read, not acted from
										props.archived ? undefined : model.card,
										!props.archived,
									),
									props.site,
								),
								pictures,
							),
							prefix,
							model.typing,
						),
						people,
						titles,
						issueTitles,
						icons,
						new Map(projects.map((project) => [project.id, project.title])),
					),
					// the find bar's places in the text, the one it is on apart from the rest
					...(matches.length > 0
						? {
								found: matches.map((place, at) => ({
									range: {
										anchor: { block: place.block, offset: place.from },
										focus: { block: place.block, offset: place.to },
									},
									current: at === current,
								})),
							}
						: {}),
					// @ names a member: the text keeps their address, and the board tells them. @ and [[
					// name another doc, and @ a project: the text keeps a link to it
					mentions: !props.archived,
					// @ also reads a date in plain words ("friday", "dec 25"), from the minute it is now; a doc
					// keeps it as a link to its day (Mentions.ts)
					...(now === null
						? {}
						: { dates: { now: new Date(Math.floor(now / 60_000) * 60_000).toISOString() } }),
					// while the issues for what was typed are on their way, the menu says so, not "No results"
					mentionsLoading:
						model.mentionQuery.trim() !== "" &&
						(AsyncResult.isInitial(h.queries.mentionHits) ||
							AsyncResult.isWaiting(h.queries.mentionHits)),
					mentionOptions: [
						...members.map((person) => {
							const detail = addressToTellApart(person, members)
							return {
								kind: "person",
								id: person.email,
								label: person.name,
								...(detail === undefined ? {} : { detail }),
							}
						}),
						...(h.queries.mentionHits._tag === "Success" ? loadedIssues(h.queries.mentionHits) : [])
							// those not archived first
							.toSorted((a, b) => Number(a.archived) - Number(b.archived))
							.slice(0, MENTIONED_ISSUES)
							.map((issue) => {
								const key = issueKey(prefix, issue)
								return {
									kind: "issue",
									id: key,
									label: `${key} ${issue.title}`,
									href: issuePath(key),
									detail: issue.archived ? "Archived issue" : "Issue",
								}
							}),
						...listed
							.filter((doc) => doc.kind === "doc" && !doc.archived && doc.id !== props.id)
							.map((doc) => ({
								kind: "page",
								id: doc.id,
								label: titles.get(doc.id) ?? "Untitled",
								href: docHref(doc.id),
								...(doc.icon === null ? {} : { icon: doc.icon }),
								detail: "Doc",
							})),
						...projects
							.filter((project) => !project.archived)
							.map((project) => ({
								kind: "project",
								id: project.id,
								label: project.title,
								href: projectHref(project.id),
								detail: "Project",
							})),
					],
					readOnly,
					emptyPlaceholder: "Write something, or press / for blocks",
					// only what markdown reads back as the same block: see DocBlocks
					blockTypes: DOC_BLOCKS,
					columns: true,
					pageTitle: props.id,
					commands: INSIDE_COMMANDS,
					linkChoices: linkChoices(model.pasted),
					files: true,
					uploads: model.uploads.map(({ block, size, at }) =>
						at._tag === "Sending"
							? { block, size, loaded: at.loaded }
							: { block, size, loaded: 0, failed: at.reason },
					),
					placed: model.placed,
					// a block is found again by its item: the board keeps that, not the id it was typed under
					blockLink: `${props.site}${docHref(props.id)}`,
					blockAnchors: model.owners,
					actions: props.archived ? [] : [{ id: "comment", label: "Comment", icon: "chat" }],
					comments: places.flatMap(({ id, found, count }) =>
						found._tag === "Words" ? [{ id, range: found.range, count }] : [],
					),
					activeComment: model.comment,
					carets: drawnCarets(
						model.carets,
						(email) => people.find((person) => person.email === email)?.name ?? email,
					),
				},
				// each line that is a filtered list's link, drawn live over its block, read as the reader
				slots: {
					databases: [
						...charts.map((chart) =>
							DocChart(h, {
								key: `chart:${chart.block}`,
								props: { ...chart, readOnly, unconfirmed: props.outside === true },
								onEmit: {
									RequestedText: () => DocBodyMessage.EditedChart({ block: chart.block }),
								},
							}),
						),
						...viewsIn(model.blocks, props.site).map((view) =>
							view.table !== null
								? DocTable(h, {
										// another view of it is the same table: what was chosen with keeps the caret
										key: `table:${view.block}:${view.table}`,
										props: {
											block: view.block,
											label: view.label,
											href: view.href,
											table: view.table,
											view: view.tableView,
											readOnly,
											unnamed: model.unnamed?._tag === "Made" && model.unnamed.table === view.table,
										},
										onEmit: only({
											RequestedView: ({ href }) =>
												DocBodyMessage.PickedTableView({ block: view.block, href }),
											TookCaret: () => DocBodyMessage.TableTookCaret(),
										}),
									})
								: DocView(h, {
										key: `view:${view.block}:${view.href}`,
										props: {
											block: view.block,
											label: view.label,
											href: view.href,
											list: view.list,
											project: view.project,
											chosen: view.chosen,
											saved: view.saved,
										},
									}),
						),
					],
				},
				onEmit: only({
					RequestedChange: ({ blocks }) => DocBodyMessage.ChangedBlocks({ blocks }),
					RequestedPickCommand: ({ command, block }) => {
						const kind = insideKindOf(command)
						return kind === undefined ? undefined : DocBodyMessage.AskedInside({ block, kind })
					},
					RequestedQueryMention: ({ query }) => DocBodyMessage.QueriedMention({ query }),
					RequestedLinkChoices: ({ href }) => DocBodyMessage.PastedLink({ href }),
					ChangedSelection: ({ range }) => DocBodyMessage.MovedCaret({ range }),
					RequestedEmbedAction: ({ block, action }) => {
						const at = model.blocks.find((each) => each.id === block)
						const file = at === undefined ? undefined : cardFileOf(at, props.site)
						if (file !== undefined) {
							return action === OPEN_PDF
								? DocBodyMessage.OpenedPdf({ file })
								: action === DOWNLOAD_PDF
									? DocBodyMessage.Followed({ href: fileSrc(file) })
									: undefined
						}
						const number = at === undefined ? undefined : cardIssueOf(at, props.site)
						const change = number === undefined ? undefined : cards?.get(number)?.change
						return DocBodyMessage.PressedCard({
							block,
							action,
							issue:
								number === undefined || change === undefined
									? null
									: { id: change.id, number, status: change.status },
						})
					},
					RequestedUpload: ({ block, name, size, type, preview }) =>
						DocBodyMessage.AddedFile({ block, name, size, type, preview }),
					RequestedCancelUpload: ({ block }) => DocBodyMessage.CanceledFile({ block }),
					RequestedRetryUpload: ({ block }) => DocBodyMessage.RetriedFile({ block }),
					Blurred: () => DocBodyMessage.LeftEditor(),
					RequestedAction: ({ action, range }) =>
						action === "comment" ? DocBodyMessage.ChoseWords({ range }) : undefined,
					RequestedOpenComment: ({ comment }) => DocBodyMessage.OpenedComment({ id: comment }),
					RequestedOpenLink: ({ href }) => DocBodyMessage.Followed({ href }),
					CopiedBlockLink: ({ copied }) => DocBodyMessage.CopiedBlockLink({ copied }),
					// a person named has no page to open; a doc named does
					RequestedOpenMention: ({ mention }) =>
						mention.href === undefined
							? undefined
							: DocBodyMessage.Followed({ href: mention.href }),
				}),
			})
		// A preview swallows a writer's first click and keys. Keep it for failed reads and readers.
		const loading = !props.archived && readOnly && model.wait === SAVE_AFTER
		const body = [
			...header,
			loading
				? h.p.attrs({ role: "status", ...sx(styles.meta) }).children("Loading doc text…")
				: editor(),
			// the docs and tables inside it, each a link: the sidebar's tree is not beside it on a phone,
			// nor at hand when the doc is opened from a link
			DocsOn(h, {
				key: `inside:${props.id}`,
				props: {
					homeType: "doc",
					home: props.id,
					row: props.row,
					readOnly: props.archived,
					shown: model.blocks.flatMap((block) => {
						const only = soleLink(block)
						const id =
							only === undefined
								? undefined
								: (docIdOf(only.href, props.site) ?? listOf(only.href, props.site)?.table)
						return id === undefined || id === null ? [] : [id]
					}),
				},
			}),
			// a doc is a page: its comments are there once it has some, or when asked for
			(model.commentAsks > 0 ||
				model.spot !== null ||
				thread.some((message) => !message.archived)) &&
				h.div.attrs(sx(styles.comments)).children(
					ThreadPanel(h, {
						key: `comments:${props.id}`,
						props: {
							homeType: "doc",
							home: props.id,
							archived: props.archived,
							spot: model.spot,
							gone: places.flatMap(({ id, found }) => (found._tag === "Gone" ? [id] : [])),
							changed: places.flatMap(({ id, found }) => (found._tag === "Block" ? [id] : [])),
							order: byPlace(places, (place) => place.found).map((place) => place.id),
							open: model.comment,
							asked: model.commentAsks,
						},
						onEmit: (event) =>
							event._tag === "OpenedSpot"
								? DocBodyMessage.OpenedComment({ id: event.id })
								: DocBodyMessage.ClearedWords(),
					}),
				),
			h.p.attrs({ role: "status", ...sx(styles.saved) }).children(
				// (between the calls of one long save it is still being saved)
				unsent(model.sync) && model.wait === 0
					? SAVING
					: savedWords(model.sync) || (model.said._tag === "Saved" ? SAVED : ""),
			),
			DocHistory(h, {
				key: `history:${props.id}`,
				props: {
					id: props.id,
					open: model.history,
					body: props.body,
					text: props.text,
					archived: props.archived,
					held: onItsWay(model.sync),
				},
				onEmit: {
					PickedVersion: ({ text: found }) => DocBodyMessage.PickedVersion({ text: found }),
					Closed: () => DocBodyMessage.ClosedHistory(),
				},
			}),
		]
		const side = [
			h.div.ref(SideTop).children(
				Details(h, {
					key: `details:${props.id}`,
					props: {
						id: props.id,
						archived: props.archived,
						project: props.project,
						projectHref: props.projectHref,
						projectId: props.projectId,
						top: props.top,
						under: props.under,
						home: props.home,
					},
				}),
			),
		]
		return Page(
			h,
			{
				trail: [
					{ label: "Docs", href: docsHref() },
					// the docs it sits inside, as the sidebar nests it
					...docsAbove(h.queries.docs._tag === "Success" ? h.queries.docs.value : [], props.id).map(
						(above) => ({ label: withIcon(above.icon, above.title), href: docHref(above.id) }),
					),
					{
						// words the board refused are not the doc's title: it goes by the one kept
						label: withIcon(icon, model.title?._tag === "Typing" ? model.title.words : props.title),
						href: docHref(props.id),
					},
				],
				beside,
				actions,
				// the side goes under the text when the page is too narrow for both
				contained: true,
			},
			RecordLayout(h, {
				id: props.id,
				kind: "doc",
				banner:
					archived &&
					ArchivedBanner(h, {
						what: "doc",
						...(props.restorable
							? { restore: { pressed: DocBodyMessage.ClickedRestore() } }
							: { cameWith: "an archived doc above it" }),
					}),
				cover:
					cover === null
						? null
						: DocCover(h, {
								key: `cover:${props.id}`,
								props: { id: props.id, cover, archived: props.archived },
							}),
				main: body,
				side,
				asked: model.details ? "open" : "closed",
				wide: (props.layout ?? NO_LAYOUT).wide,
				small: (props.layout ?? NO_LAYOUT).small,
				readOnly: props.archived,
			}),
		)
	},
})
