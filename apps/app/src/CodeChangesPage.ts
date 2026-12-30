import { BranchReviewDialog } from "./BranchReviewDialog.ts"
import * as stylex from "@stylexjs/stylex"
import { digestOf } from "@kira/board/TextDigest"
import { CodeComment } from "@kira/board/CodeComments"
import type { CodeNotes } from "@kira/board/CodeComments"
import type { CodeSession } from "@kira/board/CodeSessions"
import type { SessionWork } from "@kira/board/MachineWords"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, Mount, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { keptDrawn } from "./Drawn.ts"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import {
	DIFF_LAYOUTS,
	DiffLayout,
	FIRST_LAYOUT,
	KeepDiffLayout,
	layoutNamed,
	ReadDiffLayout,
} from "./CodeDiffLayout.ts"
import {
	byRepo,
	byViewed,
	isViewed,
	CodeThread,
	CommentEdit,
	CommentWords,
	markersOf,
	onLines,
	onWords,
	Place,
	quotedAt,
	removeWord,
	saidBy,
	stateWords,
	stillThere,
	unsent,
} from "./CodeComments.ts"
import { refusalWords } from "./CodeClient.ts"
import { PullWords } from "@kira/wire/Machine"
import { PullCommentsOf } from "./kira/CodeNotes.ts"
import { PullComments } from "./PullComments.ts"
import { HostWork, PushWork, RepoPush, SendComments, SessionPatch, unreadWords } from "./CodeRun.ts"
import {
	PushedLink,
	pushableToPull,
	pushedLinks,
	pushedWords,
	pushesOf,
} from "./CodeSessionState.ts"
import { pullsShown, pushableRepos, withoutPull } from "./CodeLanding.ts"
import { CodeTurns, TurnWork } from "./CodeTurns.ts"
import type { TurnWorked } from "./CodeTurns.ts"
import {
	hostedWorkNote,
	openedOf,
	openedWords,
	workCount,
	workFileWords,
	workKindWords,
	WorkLines,
	workNote,
	workShown,
	workTotal,
} from "./CodeWork.ts"
import type { Opened, WorkShown } from "./CodeWork.ts"
import {
	CodeGet,
	CodeNotesOf,
	EditCodeComment,
	GetMe,
	People,
	readFailed,
	refusedAs,
	SetCodeViewed,
} from "./Kira.ts"
import { settledAs } from "./kira/Edits.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { codeHref, codeSessionHref } from "./routes.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink, buttonStyle } from "./ui/uicontext/components/Button.ts"
import { Checkbox } from "./ui/uicontext/components/Checkbox.ts"
import { Diff } from "./ui/uicontext/components/Diff.ts"
import { languageOfPath } from "./ui/uicontext/components/domain/Syntax.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { Popover, PopoverTrigger } from "./ui/uicontext/components/Popover.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { plural } from "./Plural.ts"
import { stillOpen } from "./StillOpen.ts"

// A session's changes over the whole page: its files at the side, and the one being read beside
// them, its old text next to its new. On a phone the two take turns: the files, then the file
// opened from them, with a way back. Read from where the session's work is, and kept nowhere.
//
// Its lines take comments from whoever reads them (every member a hosted session's, and only its
// person one's on their machine), kept on the board until the session's owner sends them to its
// agent together. Each reader marks the files they have looked at.

type File = SessionWork["files"][number]

/** What is being read: the files, with the first of them shown where there is room; or one opened. */
const Reading = Schema.Union([
	Schema.TaggedStruct("Files", {}),
	Schema.TaggedStruct("File", { path: Schema.String }),
])
type Reading = typeof Reading.Type

const NO_NOTES: CodeNotes = { comments: [], viewed: [] }

/** The file shown: the one opened while the session still changed it, else the first. */
export const fileShown = (files: ReadonlyArray<File>, reading: Reading): File | undefined =>
	(reading._tag === "File" ? files.find((each) => each.path === reading.path) : undefined) ??
	files.at(0)

/** The file a key moves to from `path`: the next or the one before, the first or the last. None past an end. */
export const fileByKey = (
	files: ReadonlyArray<File>,
	path: string,
	key: string,
): File | undefined => {
	const at = files.findIndex((each) => each.path === path)
	switch (key) {
		case "ArrowDown": {
			return files.at(at + 1)
		}
		case "ArrowUp": {
			return at > 0 ? files.at(at - 1) : undefined
		}
		case "Home": {
			return files.at(0)
		}
		case "End": {
			return files.at(-1)
		}
		default: {
			return undefined
		}
	}
}

/** The comments open under a line, or none. */
const Talk = Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	Schema.TaggedStruct("Open", { place: Place }),
])

/** The agent of a session on a machine works, or waits on an answer in the middle of it. */
const isAtWork = ({ life }: Pick<CodeSession, "life">): boolean =>
	life._tag === "Terminal" && (life.standing === "working" || life.standing === "waiting")

/** The files a turn changed, once they are read: the answer held may still be another turn's. */
const workOfTurn = (
	read: AsyncResult.AsyncResult<TurnWorked, unknown>,
	turn: number,
): SessionWork | null =>
	Option.getOrNull(
		Option.map(
			Option.filter(stillOpen(read), (answer) => answer.turn === turn),
			({ work }) => work,
		),
	)

/** What one turn's files are read against, and that nothing of them is kept. */
const turnNote = (more: number): string =>
	`What changed from when this turn began until the next one did, or until now. It is read from your machine, and not kept.${more > 0 ? ` There are ${more} more files than shown.` : ""}`

/** Where words not yet kept as a comment were being written. */
const placeKey = (place: Place): string => `${place.path}:${place.side}:${place.to}`

const COMMENTS = "session-comments"
const CAN_COMMENT = ["comment"] as const

const Message = UiSchema.TaggedEnum({
	OpenedFile: { path: Schema.String },
	ClickedBack: {},
	PickedLayout: { layout: DiffLayout },
	/** one turn of a machine session to read alone; null for all its changes */
	PickedTurn: { turn: Schema.NullOr(Schema.Int) },
	ReadLayout: { layout: DiffLayout },
	ToggledViewed: { path: Schema.String, mark: Schema.NullOr(Schema.String) },
	/** to comment on some lines, or to read what is said there */
	OpenedLines: { place: Place },
	ClosedLines: {},
	/** a comment not yet kept, so far */
	Edited: { place: Place, edit: Schema.NullOr(CommentEdit) },
	Wrote: { place: Place, text: Schema.String },
	ToggledComments: { open: Schema.Boolean },
	/** from the list of them all: to its file, at its line */
	OpenedComment: { place: Place },
	ClickedDelete: { id: Schema.String },
	ClickedSend: { comments: Schema.Array(CodeComment) },
	/** its owner looked whether what was sent without word arrived */
	ClickedArrived: { arrived: Schema.Boolean },
	/** what was asked of the board or the agent happened, or why it did not */
	Settled: { reason: Schema.NullOr(Schema.String) },
	/** has its machine push what it committed: into a new pull request, or `onto` the one it started from */
	ClickedPush: {
		pushes: Schema.Array(RepoPush),
		as: Schema.UndefinedOr(PullWords),
	},
	Pushed: { words: Schema.String, links: Schema.Array(PushedLink) },
})

/** The page is narrow, below AppShell's NARROW (640px), as on a phone. */
const NARROW = "@container page (max-width: 639px)"

const settled = settledAs((reason) => Message.Settled({ reason }))
const notPushed = (reason: string) => Message.Settled({ reason })
const sent = Command.match({
	onSuccess: () => Message.Settled({ reason: null }),
	onFailure: (reason: string) => Message.Settled({ reason }),
})

const ShownRow = Html.ref("CodeChanges.shown", "button")

const styles = stylex.create({
	// two columns do not fit a phone: the diff shows one, and there is nothing to choose
	layout: { display: { default: null, [NARROW]: "none" } },
	note: {
		margin: 0,
		paddingBlock: space.md,
		paddingInline: space.xl,
		color: color.muted,
		fontSize: font.sm,
	},
	// what could not be read, as the rest of the page's rows are set in
	unread: { paddingBlock: space.md, paddingInline: space.xl },
	panes: {
		flex: 1,
		minHeight: 0,
		display: "grid",
		gridTemplateColumns: {
			default: "minmax(220px, 300px) minmax(0, 1fr)",
			[NARROW]: "minmax(0, 1fr)",
		},
		borderBlockStartWidth: 1,
		borderBlockStartStyle: "solid",
		borderBlockStartColor: color.line,
	},
	// on a phone the files and the file take turns
	away: { display: { default: null, [NARROW]: "none" } },
	files: {
		minHeight: 0,
		overflowY: "auto",
		padding: space.md,
		borderInlineEndWidth: { default: 1, [NARROW]: 0 },
		borderInlineEndStyle: "solid",
		borderInlineEndColor: color.line,
	},
	list: {
		listStyle: "none",
		margin: 0,
		padding: 0,
		display: "flex",
		flexDirection: "column",
		gap: 2,
	},
	// two lines: the file's name and its size, then its folder and what became of it
	row: {
		display: "grid",
		gridTemplateColumns: "minmax(0, 1fr) auto",
		columnGap: space.md,
		alignItems: "baseline",
		width: "100%",
		height: "auto",
		minHeight: 44,
		paddingBlock: space.sm,
		paddingInline: space.md,
		textAlign: "start",
		fontWeight: "inherit",
		borderRadius: corner.control,
	},
	// on a phone the list is alone: nothing beside it says which file this would be
	rowOn: {
		backgroundColor: {
			default: color.selected,
			[NARROW]: { default: "transparent", ":hover": color.hover },
		},
	},
	atEnd: { justifySelf: "end" },
	name: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontFamily: family.mono,
		fontSize: font.sm,
		color: color.fg,
	},
	gone: { textDecorationLine: "line-through", color: color.muted },
	quiet: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.xs,
		color: color.muted,
	},
	file: {
		minHeight: 0,
		minWidth: 0,
		overflowY: "auto",
		padding: { default: space.xl, [NARROW]: space.lg },
		display: "flex",
		flexDirection: "column",
		gap: space.md,
	},
	fileHead: { display: "flex", alignItems: "center", gap: space.md, minHeight: 28 },
	// beside the files there is nothing to go back to
	back: { display: { default: "none", [NARROW]: "inline-flex" } },
	change: { display: "flex", flexDirection: "column", gap: space.lg },
	heading: {
		margin: 0,
		paddingBlock: space.sm,
		paddingInline: space.md,
		fontSize: font.xs,
		fontWeight: 500,
		color: color.muted,
	},
	// every comment, and what sends them
	bar: {
		display: "flex",
		alignItems: "center",
		flexWrap: "wrap",
		gap: space.md,
		paddingBlockEnd: space.md,
		paddingInline: space.xl,
	},
	settle: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: space.sm },
	comments: {
		listStyle: "none",
		margin: 0,
		padding: space.md,
		inlineSize: "min(84vw, 330px)",
		maxBlockSize: "60vh",
		overflowY: "auto",
	},
	comment: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		padding: space.md,
	},
	commentHead: { display: "flex", alignItems: "center", justifyContent: "space-between" },
	where: { minWidth: 0, marginInlineStart: `calc(-1 * ${space.md})`, overflowWrap: "anywhere" },
	unlisted: { minWidth: 0, fontSize: font.sm, overflowWrap: "anywhere" },
	// every file by name, however many: past a few lines they scroll
	unseen: { flexBasis: "100%", maxBlockSize: "6em", overflowY: "auto", overflowWrap: "anywhere" },
	said: { margin: 0, fontSize: font.sm, color: color.muted },
	pushed: { paddingInline: space.xl, paddingBlockEnd: space.md },
	link: { color: color.fg },
	path: { fontFamily: family.mono, fontSize: font.sm, color: color.fg, overflowWrap: "anywhere" },
})

/** A path in two: its name, and the folder it is in ("" at the top). */
export const pathParts = (path: string) => {
	const at = path.lastIndexOf("/")
	return { folder: at === -1 ? "" : path.slice(0, at), name: path.slice(at + 1) }
}

export const CodeChangesPage = Html.component({
	name: "CodeChangesPage",
	reads: { looking: lookingSource, locale: localeSource },
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		reading: Reading,
		/** the turn being read alone, of its owner's session on a machine */
		turn: Schema.NullOr(Schema.Int),
		layout: DiffLayout,
		talk: Talk,
		edits: Schema.Record(Schema.String, Schema.NullOr(CommentEdit)),
		drafts: Schema.Record(Schema.String, Schema.String),
		/** the list of every comment is open */
		listing: Schema.Boolean,
		asked: Asked,
		/** what its machine's push came to, and each pull request's address where it gave one */
		pushed: Schema.NullOr(Schema.Struct({ words: Schema.String, links: Schema.Array(PushedLink) })),
	}),
	message: Message,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		people: { query: People, args: () => ({}) },
		// what is said of its changes, to whoever reads them: one on a machine answers only its person
		notes: {
			query: CodeNotesOf,
			args: ({ props }) => ({ session: props.id }),
		},
		written: { query: PullCommentsOf, args: ({ props }) => ({ session: props.id }) },
		me: { query: GetMe, args: () => ({}) },
		detail: { query: CodeGet, args: ({ props }) => ({ id: props.id }) },
		// what one on the agents' host changed: read again when the session itself moved on
		work: {
			query: HostWork,
			args: ({ props, queries }) =>
				Option.getOrUndefined(
					Option.flatMap(stillOpen(queries.detail), ({ session }) =>
						session.machine === null
							? Option.some({ id: props.id, rests: session.updatedAt })
							: Option.none(),
					),
				),
		},
		// what one turn changed, read from its machine while that turn is picked
		turnWork: {
			query: TurnWork,
			args: ({ props, model, queries }) =>
				Option.getOrUndefined(
					Option.flatMap(stillOpen(queries.detail), ({ session }) =>
						model.turn === null
							? Option.none()
							: Option.some({
									id: props.id,
									turn: model.turn,
									changed: session.updatedAt,
									working: isAtWork(session),
								}),
					),
				),
		},
		// the file being read: asked of the host, or of the machine of the person whose session it is
		patch: {
			query: SessionPatch,
			args: ({ props, model, queries }) => {
				const detail = Option.getOrUndefined(stillOpen(queries.detail))
				const me = Option.getOrUndefined(stillOpen(queries.me))
				if (detail === undefined) {
					return undefined
				}
				const hosted = detail.session.machine === null
				const { turn } = model
				const work =
					turn === null
						? hosted
							? Option.getOrNull(stillOpen(queries.work))
							: detail.work
						: workOfTurn(queries.turnWork, turn)
				const { viewed } = Option.getOrElse(stillOpen(queries.notes), () => NO_NOTES)
				const { toReview, viewed: done } = byViewed(work?.files ?? [], turn === null ? viewed : [])
				// in the order the page lists them
				const listed = byRepo(toReview, detail.session.repos).flatMap(({ files }) => files)
				const file = fileShown([...listed, ...done], model.reading)
				return file === undefined || (!hosted && detail.session.owner !== me?.email)
					? undefined
					: {
							id: props.id,
							path: file.path,
							hosted,
							changed: detail.session.updatedAt,
							...(file.mark === undefined ? {} : { mark: file.mark }),
							...(turn === null ? {} : { turn }),
						}
			},
		},
	},
}).make({
	init: () => ({
		reading: { _tag: "Files" },
		turn: null,
		layout: FIRST_LAYOUT,
		talk: { _tag: "Closed" },
		drafts: {},
		edits: {},
		listing: false,
		asked: IDLE,
		pushed: null,
	}),
	update: ($, message) =>
		Message.match(message, {
			// the caret goes with the file, so the arrows go on from it
			OpenedFile: ({ path }) =>
				$.evolve({
					reading: { _tag: "File", path },
					talk: { _tag: "Closed" },
					listing: false,
				}).run(HtmlCommand.focus(ShownRow, () => Component.noop)),
			ClickedBack: () => $.evolve({ reading: { _tag: "Files" } }),
			PickedLayout: ({ layout }) =>
				$.evolve({ layout }).run(KeepDiffLayout.make({ layout }).pipe(Command.asNoop)),
			ReadLayout: ({ layout }) => $.evolve({ layout }),
			PickedTurn: ({ turn }) =>
				$.evolve({
					turn,
					reading: { _tag: "Files" },
					talk: { _tag: "Closed" },
					listing: false,
				}),
			// the file stays open, whichever list it goes to
			ToggledViewed: ({ path, mark }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ reading: { _tag: "File", path }, asked: BUSY }).run(
							SetCodeViewed.make({ session: $.props.id, path, mark }).pipe(settled),
						),
			ClickedPush: ({ pushes, as }) => {
				if (isBusy($.model.asked)) {
					return $.model
				}
				const { id } = $.props
				return $.evolve({ asked: BUSY, pushed: null }).run(
					PushWork.make({ id, pushes, as }).pipe(
						Command.match({
							onSuccess: (work) =>
								work.failed === null
									? Message.Pushed({ words: pushedWords(work), links: pushedLinks(work) })
									: notPushed(`${pushedWords(work)} ${work.failed}`),
							onFailure: notPushed,
						}),
					),
				)
			},
			Pushed: (pushed) =>
				$.evolve({ asked: IDLE, pushed: { words: pushed.words, links: pushed.links } }),
			OpenedLines: ({ place }) => $.evolve({ talk: { _tag: "Open", place } }),
			ClosedLines: () => $.evolve({ talk: { _tag: "Closed" } }),
			Edited: ({ place, edit }) =>
				$.evolve({ edits: (edits) => ({ ...edits, [placeKey(place)]: edit }) }),
			Wrote: ({ place, text }) =>
				$.evolve({ drafts: (drafts) => ({ ...drafts, [placeKey(place)]: text }) }),
			ToggledComments: ({ open }) => $.evolve({ listing: open }),
			OpenedComment: ({ place }) =>
				$.evolve({
					reading: { _tag: "File", path: place.path },
					talk: { _tag: "Open", place },
					listing: false,
				}),
			ClickedDelete: ({ id }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							EditCodeComment.make({ id, field: "archived", was: false, to: true }).pipe(settled),
						),
			// one press at a time: the next waits for what became of this one
			ClickedSend: ({ comments }) =>
				isBusy($.model.asked) ||
				Object.values($.model.edits).some(
					(edit) => edit !== null && comments.some((comment) => comment.id === edit.id),
				)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							SendComments.make({
								id: $.props.id,
								reviewed: Object.fromEntries(comments.map((c) => [c.id, digestOf(c.text)])),
							}).pipe(sent),
						),
			ClickedArrived: ({ arrived }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							SendComments.make({
								id: $.props.id,
								reviewed: {},
								settle: arrived ? "arrived" : "not_arrived",
							}).pipe(sent),
						),
			Settled: ({ reason }) => $.evolve({ asked: ended(reason) }),
		}),
	head: ($) => {
		const title = Option.getOrUndefined(stillOpen($.queries.detail))?.session.title ?? ""
		return [Head.title(title === "" ? "Changes" : `Changes: ${title}`)]
	},
	view: keptDrawn((h, model) => {
		if (refusedAs(h.queries.detail, "NotFound")) {
			return NoSuchPage(h, { key: "missing-session", props: { what: "session" } })
		}
		const detail = Option.getOrUndefined(stillOpen(h.queries.detail))
		const me = Option.getOrUndefined(stillOpen(h.queries.me))
		const session = detail?.session
		const hosted = session !== undefined && session.machine === null
		const looking = lookingOf(h)
		// a viewer reads their own as anyone else's
		const mine = !looking && session !== undefined && session.owner === me?.email
		const reads =
			hosted || mine || (looking && session !== undefined && session.owner === me?.email)
		// who reads its changes writes on them, and marks what they looked at
		const writes = reads && !looking
		const hostWork = Option.getOrNull(stillOpen(h.queries.work))
		const { turn } = model
		const turnWork = turn === null ? null : workOfTurn(h.queries.turnWork, turn)
		const turnFailed = turn !== null && readFailed(h.queries.turnWork)
		const work: WorkShown =
			session === undefined
				? { _tag: "none" }
				: turn !== null
					? turnWork === null || turnWork.files.length === 0
						? { _tag: "none" }
						: { _tag: "files", work: turnWork }
					: workShown(hosted ? null : session.place, hosted ? hostWork : (detail?.work ?? null))
		// a comment is on a line of all the changes: one turn's are read without them
		const notes =
			turn === null ? Option.getOrElse(stillOpen(h.queries.notes), () => NO_NOTES) : NO_NOTES
		const people = Option.getOrElse(stillOpen(h.queries.people), () => [])
		const groups = byViewed(work._tag === "files" ? work.work.files : [], notes.viewed)
		const toReview = byRepo(groups.toReview, session?.repos)
		const files = [...toReview.flatMap((each) => each.files), ...groups.viewed]
		const waiting = unsent(notes.comments)
		const busy = isBusy(model.asked)
		const failure = failureOf(model.asked)
		const shown = fileShown(files, model.reading)
		const failed = readFailed(h.queries.detail) || (hosted && readFailed(h.queries.work))
		const reading =
			session === undefined || (hosted && AsyncResult.isInitial(h.queries.work))
				? !failed
				: turn !== null && turnWork === null && !turnFailed

		const row = (file: File) => {
			const { folder, name } = pathParts(file.path)
			const on = file.path === shown?.path
			const said = notes.comments.filter((comment) => comment.path === file.path).length
			const saidWords = said === 0 ? "" : plural(said, "comment")
			const button = Button(h, {
				size: "sm",
				emphasis: "ghost",
				style: [styles.row, on && styles.rowOn],
			})
				.attrs({
					"aria-label": `${workFileWords(file)}${said === 0 ? "" : `, ${saidWords}`}`,
					"aria-current": on ? "true" : undefined,
					title: file.path,
				})
				.on("click", Message.OpenedFile({ path: file.path }))
				.on(
					"keydown",
					({ key }) => {
						const to = fileByKey(files, file.path, key)
						return to === undefined ? undefined : Message.OpenedFile({ path: to.path })
					},
					{ preventDefault: true },
				)
				.children(
					h.span.attrs(sx(styles.name, file.kind === "removed" && styles.gone)).children(name),
					file.lines === null
						? h.span.attrs(sx(styles.quiet, styles.atEnd)).children("not counted")
						: h.span
								.attrs(sx(styles.atEnd))
								.children(
									WorkLines(h, { additions: file.lines.added, deletions: file.lines.removed }),
								),
					h.span.attrs(sx(styles.quiet)).children(folder),
					h.span
						.attrs(sx(styles.quiet, styles.atEnd))
						.children(said === 0 ? workKindWords(file) : `${workKindWords(file)}, ${saidWords}`),
				)
			return h.li.key(file.path).children(on ? button.ref(ShownRow) : button)
		}

		/** Files under what they are: to look at still, or looked at. Nothing for none. */
		const group = (id: string, title: string, inIt: ReadonlyArray<File>) =>
			inIt.length > 0 &&
			h.section
				.key(id)
				.attrs({ "aria-labelledby": `changes-${id}` })
				.children(
					h.h2
						.attrs({ id: `changes-${id}`, ...sx(styles.heading) })
						.children(`${title} ${inIt.length}`),
					h.ul.attrs(sx(styles.list)).children(inIt.map(row)),
				)

		const over =
			session !== undefined && (session.life._tag === "Ended" || session.life._tag === "Closed")
		const sends = mine && !over
		const pullComments = Option.getOrUndefined(stillOpen(h.queries.written))?.comments ?? []
		// between two turns, or once it is over: never under an agent at work
		const atRest =
			session !== undefined &&
			(over || (session.life._tag === "Terminal" && session.life.standing === "idle"))
		// the pull request its commits go to: the one it started from, or the one opened for its branch
		const from = pushableToPull(session)
		const pulls = pullsShown(session, detail?.pullRequests ?? [])
		const [pull] = pulls
		const goesTo = from?.number ?? pull?.number
		// its machine opened one, and the code host has not told of it yet
		const justOpened = (model.pushed?.links.length ?? 0) > 0
		const repos = session?.repos?.map(({ name }) => name)
		const pushable = pushableRepos(session, pulls)
		const left = withoutPull(
			session,
			files.map(({ path }) => path),
			pulls,
		)
		/** Whether a pull request is still to be opened, for a repository it changed. */
		const opens = !justOpened && (repos === undefined ? goesTo === undefined : left.length > 0)
		const editing = (id: string) => Object.values(model.edits).some((edit) => edit?.id === id)
		const blocked = waiting.find((comment) => editing(comment.id))
		/** One comment among all of them: where it is, who wrote what, and what became of it. */
		const listed = (comment: CodeComment) => {
			const { name } = pathParts(comment.path)
			const where = `${name}, ${onWords(comment)}`
			const became = stateWords(comment)
			const { path, side, from, to } = comment
			return h.li
				.key(comment.id)
				.attrs(sx(styles.comment))
				.children(
					h.div.attrs(sx(styles.commentHead)).children(
						comment.on === "lines"
							? Button(h, { size: "sm", emphasis: "ghost", style: styles.where })
									.attrs({ title: path })
									.on("click", Message.OpenedComment({ place: { path, side, from, to } }))
									.children(where)
							: files.some((file) => file.path === path)
								? Button(h, { size: "sm", emphasis: "ghost", style: styles.where })
										.attrs({ title: path })
										.on("click", Message.OpenedFile({ path }))
										.children(where)
								: // a file these changes do not list has nothing to open
									h.span.attrs({ title: path, ...sx(styles.unlisted) }).children(where),
						writes &&
							comment.state._tag !== "Sending" &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.attr("aria-label", `${removeWord(comment)} the comment on ${where}`)
								.on("click", Message.ClickedDelete({ id: comment.id }))
								.children(removeWord(comment)),
					),
					CommentWords(h, comment),
					h.p
						.attrs(sx(styles.said))
						.children([saidBy(people, comment), ...(became === null ? [] : [became])].join(" · ")),
					comment.review !== null &&
						comment.state._tag === "Draft" &&
						sends &&
						h.div.children(
							Button(h, { size: "sm" })
								.attr("aria-label", `Send the comment on ${where} to the agent`)
								.disabled(busy || editing(comment.id))
								.on("click", Message.ClickedSend({ comments: [comment] }))
								.children("Send to the agent"),
						),
				)
		}

		/** Every comment on the session's changes, and for its owner the button that sends them. */
		const unknown = waiting.filter((comment) => comment.state._tag === "Sending").length
		const commentsBar =
			notes.comments.length > 0 &&
			h.div.attrs(sx(styles.bar)).children(
				[
					PopoverTrigger(h, {
						target: COMMENTS,
						style: buttonStyle({ size: "sm", emphasis: "ghost" }),
					}).children(plural(notes.comments.length, "comment")),
					Popover(h, {
						id: COMMENTS,
						open: model.listing,
						onToggle: (open) => Message.ToggledComments({ open }),
						label: "Comments on these changes",
						children: [h.ul.attrs(sx(styles.comments)).children(notes.comments.map(listed))],
					}),
				],
				mine &&
					waiting.length > 0 &&
					(over
						? h.span
								.attrs(sx(styles.said))
								.children("The session ended, so its agent takes no comments.")
						: Button(h, { size: "sm", tone: "accent" })
								.disabled(busy || blocked !== undefined)
								.on("click", Message.ClickedSend({ comments: waiting }))
								.children(`Send ${plural(waiting.length, "comment")} to the agent`)),
				sends &&
					blocked !== undefined &&
					Button(h, { size: "sm", emphasis: "ghost" })
						.on(
							"click",
							Message.OpenedComment({
								place: {
									path: blocked.path,
									from: blocked.from,
									to: blocked.to,
									side: blocked.side,
								},
							}),
						)
						.children("Save or cancel your edit before sending."),
				// asked only once the answer did not come: while a press is on its way nobody is late
				mine &&
					unknown > 0 &&
					!busy &&
					h.div
						.attrs({
							role: "group",
							"aria-label": "Comments not known to have arrived",
							...sx(styles.settle),
						})
						.children(
							h.span
								.attrs(sx(styles.said))
								.children(
									`${plural(unknown, "was", "were")} sent without word of arriving. Look at what the agent was told.`,
								),
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", Message.ClickedArrived({ arrived: true }))
								.children(unknown === 1 ? "It arrived" : "They arrived"),
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", Message.ClickedArrived({ arrived: false }))
								.children(unknown === 1 ? "It did not" : "They did not"),
						),
			)

		/** The file being read: its change, or why there is none to draw. */
		const fileRead = (file: File) => {
			// an answer for another file is the last one's, held until this one's is here
			const answer = Option.getOrUndefined(
				Option.filter(
					stillOpen(h.queries.patch),
					(answered) => answered.path === file.path && (answered.turn ?? null) === turn,
				),
			)
			const opened: Opened =
				answer !== undefined
					? openedOf(file.path, answer.patch)
					: readFailed(h.queries.patch)
						? {
								_tag: "Failed",
								path: file.path,
								why: Option.getOrElse(
									Option.map(AsyncResult.error(h.queries.patch), unreadWords),
									() => "It could not be read. Try again in a moment.",
								),
							}
						: { _tag: "Loading", path: file.path }
			if (opened._tag === "Shown") {
				const here = notes.comments.filter((comment) => comment.path === file.path)
				// on lines that still read as they did; the others are told apart below
				const placed = here.filter((comment) => stillThere(comment, opened))
				// written at the code host, on the change as a whole: a turn's lines are not its lines
				const written = turn === null ? onLines(pullComments, file.path, opened) : []
				const onFile = here.filter((comment) => comment.on === "file")
				const moved = here.filter(
					(comment) => comment.on === "lines" && !stillThere(comment, opened),
				)
				const open =
					model.talk._tag === "Open" && model.talk.place.path === file.path
						? model.talk.place
						: null
				return h.div.attrs(sx(styles.change)).children(
					Diff(h, {
						key: `change:${turn ?? "all"}:${file.path}`,
						props: {
							id: `${h.props.id}:${file.path}`,
							agentId: `code-change:${h.props.id}`,
							before: opened.before,
							after: opened.after,
							title: file.path,
							language: languageOfPath(file.path),
							layout: model.layout,
							...(writes && turn === null ? { can: CAN_COMMENT } : {}),
							comments: markersOf([...placed, ...written]),
							openComment:
								open === null
									? null
									: {
											side: open.side,
											line: open.to,
											...(open.from === open.to ? {} : { from: open.from }),
										},
						},
						onEmit: only({
							RequestedComment: ({ side, line, from = line }) =>
								Message.OpenedLines({ place: { path: file.path, side, from, to: line } }),
							// its marker opens the line, and shuts it again
							OpenedComment: ({ comment }) => {
								const first =
									placed.find(({ side, to }) => `${side}:${to}` === comment) ??
									written
										.filter(({ side, to }) => `${side}:${to}` === comment)
										.map(({ side, to }) => ({ side, from: to, to }))[0]
								return first === undefined || (open?.side === first.side && open.to === first.to)
									? Message.ClosedLines()
									: Message.OpenedLines({
											place: {
												path: file.path,
												side: first.side,
												from: first.from,
												to: first.to,
											},
										})
							},
						}),
						slots: {
							thread:
								open === null
									? null
									: h.div.children(
											turn === null &&
												open.side === "after" &&
												PullComments(h, {
													key: `written:${placeKey(open)}`,
													props: {
														session: h.props.id,
														sends,
														on: { path: file.path, line: open.to },
													},
												}),
											CodeThread(h, {
												key: `thread:${placeKey(open)}:${open.from}`,
												props: {
													session: h.props.id,
													place: open,
													quoted: quotedAt(opened, open),
													comments: placed.filter(
														({ side, to }) => side === open.side && to === open.to,
													),
													draft: model.drafts[placeKey(open)] ?? "",
													edit: model.edits[placeKey(open)] ?? null,
													me: me?.email ?? null,
													sends,
													writes,
												},
												onEmit: {
													Edited: ({ edit }) => Message.Edited({ place: open, edit }),
													Wrote: ({ text }) => Message.Wrote({ place: open, text }),
													Closed: () => Message.ClosedLines(),
													AskedToSend: ({ comment }) =>
														Message.ClickedSend({ comments: [comment] }),
												},
											}),
										),
						},
					}),
					onFile.length > 0 &&
						h.section
							.attrs({ "aria-label": "Comments on the whole file" })
							.children(
								h.h3.attrs(sx(styles.heading)).children("On the whole file"),
								h.ul.attrs(sx(styles.list)).children(onFile.map(listed)),
							),
					moved.length > 0 &&
						h.section
							.attrs({ "aria-label": "Comments on code that changed since" })
							.children(
								h.h3.attrs(sx(styles.heading)).children("On code that changed since"),
								h.ul.attrs(sx(styles.list)).children(moved.map(listed)),
							),
				)
			}
			return h.div.children(
				h.span.attrs(sx(styles.path)).children(file.path),
				h.p
					.attrs({ role: opened._tag === "Failed" ? "alert" : "status", ...sx(styles.said) })
					.children(openedWords(opened, hosted)),
			)
		}

		const total = work._tag === "files" ? workTotal(work.work) : { additions: 0, deletions: 0 }
		return Page(
			h,
			{
				contained: true,
				trail: [
					{ label: "Code", href: codeHref() },
					{ label: session?.title ?? "Session", href: codeSessionHref(h.props.id) },
					{ label: "Changes" },
				],
				actions: SegmentedControl(h, {
					key: "layout",
					label: "Layout",
					size: "sm",
					style: styles.layout,
					value: model.layout,
					options: DIFF_LAYOUTS,
					onChange: (value) => Message.PickedLayout({ layout: layoutNamed(value) }),
				}),
			},
			h.p
				.attrs(sx(styles.note))
				.onMount(ReadDiffLayout().pipe(Mount.map((layout) => Message.ReadLayout({ layout }))))
				.children(
					work._tag === "files" && [
						`${workCount(work.work)} ${workCount(work.work) === 1 ? "file" : "files"} `,
						WorkLines(h, total),
						" ",
						turn !== null
							? turnNote(work.work.more)
							: hosted
								? hostedWorkNote(work.work)
								: workNote(work, mine),
					],
					work._tag === "unread" && workNote(work, mine),
					reading && "Reading what it changed…",
				),
			session !== undefined &&
				!hosted &&
				mine &&
				!session.archived &&
				session.place?._tag === "Worktree" &&
				(session.life._tag === "Terminal" || session.life._tag === "Closed") &&
				CodeTurns(h, {
					key: "turns",
					props: {
						session: h.props.id,
						changed: session.updatedAt,
						picked: turn,
						working: isAtWork(session),
					},
					onEmit: { Picked: ({ turn: to }) => Message.PickedTurn({ turn: to }) },
				}),
			turn === null &&
				mine &&
				!hosted &&
				session?.place?._tag === "Worktree" &&
				!session.archived &&
				h.div.attrs(sx(styles.bar)).children(
					BranchReviewDialog(h, {
						key: "review",
						props: {
							session: h.props.id,
							...(repos === undefined ? {} : { repos }),
							label: "Review branch changes",
							commit: atRest,
							publish: false,
							disabled: false,
						},
						onEmit: () => undefined,
					}),
					atRest &&
						(pull === undefined ||
							left.length > 0 ||
							pulls.some(({ state }) => state === "open")) &&
						BranchReviewDialog(h, {
							key: "publish",
							props: {
								session: h.props.id,
								...(pushable === undefined ? {} : { repos: pushable }),
								label: isBusy(model.asked)
									? "Working…"
									: repos !== undefined
										? opens
											? "Open pull requests"
											: "Push to its pull requests"
										: goesTo !== undefined
											? `Push to pull request #${goesTo}`
											: justOpened
												? "Push to its pull request"
												: "Open a pull request",
								publish: true,
								words: opens,
								disabled: isBusy(model.asked),
							},
							onEmit: {
								Publish: ({ reviewed, as }) =>
									Message.ClickedPush({ pushes: pushesOf(reviewed, session, from !== null), as }),
							},
						}),
				),
			model.pushed !== null &&
				h.p.attrs({ role: "status", ...sx(styles.said, styles.pushed) }).children(
					model.pushed.words,
					model.pushed.links.map(({ url, label }) =>
						h.span.key(url).children(
							" ",
							h.a
								.attrs({
									href: url,
									target: "_blank",
									rel: "noopener noreferrer",
									"data-outside": "",
									...sx(styles.link),
								})
								.children(label),
						),
					),
				),
			turn === null && commentsBar,
			turnFailed &&
				InlineNotice(h, {
					tone: "danger",
					style: styles.unread,
					text: Option.getOrElse(
						Option.map(AsyncResult.error(h.queries.turnWork), unreadWords),
						() => "That turn could not be read. Try again in a moment.",
					),
				}),
			turn === null &&
				readFailed(h.queries.notes) &&
				InlineNotice(h, {
					tone: "danger",
					style: styles.unread,
					text: "Its comments could not be read. Try again in a moment.",
				}),
			failure !== null && InlineNotice(h, { tone: "danger", style: styles.unread, text: failure }),
			hosted &&
				readFailed(h.queries.work) &&
				InlineNotice(h, {
					tone: "danger",
					style: styles.unread,
					text: Option.getOrElse(
						Option.map(AsyncResult.error(h.queries.work), refusalWords),
						() => "",
					),
				}),
			failed
				? NotLoaded(h, { key: "not-loaded", props: { what: "its changes", page: true } })
				: shown === undefined
					? !reading &&
						work._tag === "none" &&
						!turnFailed &&
						EmptyState(h, {
							title: turn === null ? "No changes yet" : "This turn changed no files",
							placement: "page",
							hint:
								turn === null
									? "What its agent changes shows here once its turn ends."
									: "Pick another turn, or all changes.",
							actions: ButtonLink(h, codeSessionHref(h.props.id), { size: "sm" }).children(
								"Back to the session",
							),
						})
					: h.div.attrs(sx(styles.panes)).children(
							h.nav
								.attrs({
									"aria-label": "Files this session changed",
									...sx(styles.files, model.reading._tag === "File" && styles.away),
								})
								.children(
									...(reads && turn === null
										? [
												...toReview.map(({ id, title, files }) => group(id, title, files)),
												group("viewed", "Viewed", groups.viewed),
											]
										: [h.ul.attrs(sx(styles.list)).children(files.map(row))]),
								),
							h.section
								.attrs({
									"aria-label": `The change to ${shown.path}`,
									...sx(styles.file, model.reading._tag === "Files" && styles.away),
								})
								.children(
									h.div.attrs(sx(styles.fileHead)).children(
										Button(h, { size: "sm", emphasis: "ghost", style: styles.back })
											.on("click", Message.ClickedBack())
											.children("Back to the files"),
										writes &&
											shown.mark !== undefined &&
											Checkbox(h, {
												key: `viewed:${shown.path}`,
												checked: isViewed(shown, notes.viewed),
												disabled: busy,
												label: "Viewed",
												onToggle: (on) =>
													Message.ToggledViewed({
														path: shown.path,
														mark: on ? (shown.mark ?? null) : null,
													}),
											}),
									),
									reads
										? fileRead(shown)
										: h.p.attrs(sx(styles.said)).children(workNote(work, false)),
								),
						),
		)
	}),
})
