import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import { keptAs } from "./Drafts.ts"
import { keptDrawn } from "./Drawn.ts"
import { nowOf, nowSource } from "./Now.ts"
import { LoadingShape, PageLoading } from "./PageLoading.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { AttachmentsOn } from "./AttachmentsOn.ts"
import { DescriptionOn } from "./DescriptionOn.ts"
import { leavePrompt, oneLine, saveAfterPause } from "./SaveAfterPause.ts"
import { whenHidden } from "./WhenHidden.ts"
import { DocsOn } from "./DocsOn.ts"
import { IssueDelegateState } from "./IssueDelegateState.ts"
import { IssueCodeSessions } from "./IssueCodeSessions.ts"
import { IssuePullRequests } from "./IssuePullRequests.ts"
import type { PullRequest } from "@kira/board/PullRequests"
import type { Repeating } from "@kira/board/Repeats"
import { MentionedIn } from "./MentionedIn.ts"
import { REFUSALS } from "@kira/board/Refused"
import { TITLE_MOST } from "@kira/board/Values"
import { Command, Component, Head, Router, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Kbd } from "./ui/uicontext/components/Kbd.ts"
import { quiet } from "./QuietRow.ts"
import {
	otherSide,
	record,
	recordActions,
	RecordLayout,
	sideKey,
	SideField,
	sideToggle,
} from "./RecordPage.ts"
import type { Side } from "./RecordPage.ts"
import { archivedToast, onUndoArchive } from "./ArchivedToast.ts"
import { onRelationAsked } from "./RelationAsked.ts"
import { copying, ISSUE_COPIES } from "./IssueCopyKeys.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { besideSource } from "./ui/uicontext/components/Beside.ts"
import { BackOr, FollowLink } from "./ui/uicontext/components/app/FollowLink.ts"
import { focusOpened, pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import { PickerSearch, slaFact } from "./PropertyPickers.ts"
import type { OwnKeys, OwnPageKey } from "./ui/uicontext/components/OwnKeys.ts"
import { keyFor, ownPresses } from "./ui/uicontext/components/OwnKeys.ts"
import { listFields, originalField, parentField, today } from "./fields.ts"
import { CopyText } from "./Clipboard.ts"
import { lostWordsToast } from "./LostWords.ts"
import { CopyLink } from "./CopyLink.ts"
import { StarButton } from "./Stars.ts"
import { recordMore } from "./RecordMore.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { touch } from "./ui/uicontext/components/Touch.ts"
import { color, corner, font } from "./ui/uicontext/components/tokens.stylex.ts"
import type { ActivityLine, Actor, DetailedIssue, IssueChange, Person } from "./Issue.ts"
import { Day, dueStanding, issueKey, START_SESSION } from "./Issue.ts"
import {
	closedPicker,
	IssuePickers,
	labelPick,
	labelSent,
	labelSettled,
	NewLabel,
	noNewLabel,
	openPicker,
	PickerKey,
	PickerState,
	pickedChange,
	pickingIssue,
} from "./IssuePickers.ts"
import {
	editIssue,
	setIssueLabels,
	actorsOf,
	Bots,
	HostedBots,
	ALL_LABELS,
	LabelsOf,
	CyclesOf,
	MilestonesOf,
	BotNames,
	CONTACTS_A_READ,
	Contacts,
	peopleOf,
	People,
	archiveIssue,
	restoreIssue,
	EditIssue,
	failureText,
	GetMe,
	Projects,
	projectsOf,
	IssueGet,
	IssuePlace,
	Issues,
	loadedIssues,
	readFailed,
	prefixShown,
	refusedAs,
	WorkspacePrefixOf,
	SetLink,
	botsOf,
	settledAs,
	CopyIssue,
	ON_ITS_PAGE,
	ActivityPages,
} from "./Kira.ts"
import { copiedToast, onOpenFiled, openFiled } from "./NewIssue.ts"
import type { BotChoice, CycleListed, Label, MilestoneListed } from "./Kira.ts"
import type { LinkShown, NewLink } from "@kira/board/Links"
import { LinksPanel, linkFrom, linkOf, repeatsWay } from "./LinksPanel.ts"
import type { Project } from "./Project.ts"
import type { SubIssue, IssueRef } from "@kira/board/Issues"
import { IssueStop } from "@kira/board/IssuePlace"
import type { PlaceInList } from "@kira/board/IssuePlace"
import { activityLines, historyRead } from "./ActivityFeed.ts"
import type { HistoryRead } from "./ActivityFeed.ts"
import { repeatsWords } from "./RepeatForm.ts"
import { AppRoute, automationHref, issueHref, issueRoute, projectIssuesHref } from "./routes.ts"
import { RecordActivity } from "./RecordActivity.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { IssueRemoval } from "./issue/Removal.ts"
import { SubIssues } from "./issue/SubIssues.ts"
import { EscapeFocus, escapeDoes } from "./issue/Escape.ts"
import { ISSUE_PAGE_KEYS, TRIAGE_MOVES } from "./issue/Keys.ts"
import {
	IssueWalk,
	KeepWalk,
	listOf,
	PageWalk,
	ReadWalk,
	unreadWalk,
	walkPlace,
	WalkSteps,
} from "./issue/Walk.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { failedToast } from "./Toasts.ts"
import { stillOpen } from "./StillOpen.ts"

/**
 * Back to where the issue was opened from: the list, the inbox, a doc. Opened straight from its
 * address, with nothing before it here, it goes to the issue list.
 */
const leaveIssue = BackOr.make({ href: AppRoute.Issues.href() })

/**
 * The name of the write that makes a label typed into the labels menu: the name stays in the
 * menu's search until its answer says it was kept, so a refusal leaves it there to send again.
 */
const OF_A_NEW_LABEL = "new-label"

/** How long a new label's answer waits for the labels to be read again, at most. */
const READ_BACK = "5 seconds"

const IssuePageMessage = UiSchema.TaggedEnum({
	/** ⌘.: the Properties shown, or put away */
	ToggledSide: {},
	/** the reader wants what happened before the lines shown */
	AskedEarlier: {},
	/** Escape, and where focus was: `escapeDoes` says whether it goes back, lets go of the focus, or waits */
	PressedEscape: { focus: EscapeFocus },
	/** a move out of Triage: into the backlog, declined (canceled), or a duplicate of another issue */
	Triaged: { move: Schema.Literals(["accept", "decline", "duplicate"]) },
	TypedTitle: { id: Schema.String, title: Schema.String },
	ChangedTitle: { id: Schema.String, title: Schema.String },
	/** the board kept someone else's title over the one sent: `words` is the one it did not take */
	TitleOvertaken: { id: Schema.String, words: Schema.String },
	/** typing in the title paused: what is typed is saved, and stays in the field as typed */
	TitlePaused: { id: Schema.String },
	TitleNotKept: {
		id: Schema.String,
		was: Schema.String,
		words: Schema.String,
		reason: Schema.String,
		archived: Schema.Boolean,
	},
	/** Enter in the title: a title has one line, and the description is next */
	EnteredTitle: {},
	/** a coding session is to be started on this issue: Code's start, with the issue in it */
	ClickedStartSession: { key: Schema.String },
	OpenedPicker: { key: PickerKey },
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	PickedChoice: { id: Schema.String, value: Schema.String },
	/** a due day picked in its date picker, or null when it was cleared */
	PickedDue: { id: Schema.String, day: Schema.NullOr(Day) },
	EditSettled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	/** this issue archived, or why not: the notice with Undo */
	ArchiveSettled: {
		request: Schema.String,
		reason: Schema.NullOr(Schema.String),
		id: Schema.String,
		number: Schema.Int,
	},
	/** Undo, on the notice of this issue just archived */
	UndoneArchive: { issues: Schema.Array(Schema.Struct({ id: Schema.String, number: Schema.Int })) },
	/** Make a copy: asked, made (its number and title), or refused */
	ClickedMakeCopy: {},
	CopiedIssue: { id: Schema.String, number: Schema.Int, title: Schema.String },
	FailedCopy: { reason: Schema.String },
	/** Open, on the notice of a copy just made */
	OpenedFiled: { key: Schema.String },
	ClickedCopy: { text: Schema.String, title: Schema.String },
	/** a copy key: the issue's link, ID or git branch name */
	PressedCopy: { copy: Schema.Literals(["link", "id", "branch"]) },
	ClickedArchive: { id: Schema.String, archived: Schema.Boolean },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
	ClickedUnlink: { id: Schema.String },
	LinkSettled: { reason: Schema.NullOr(Schema.String) },
	/** the list this tab last opened an issue from */
	ReadWalked: { walk: IssueWalk },
	/** to the next issue of its list, or the one before */
	Stepped: { by: Schema.Literals([1, -1]) },
	/** the list now stands at `to`: its page opens */
	StepKept: { to: IssueStop },
})
type IssuePageMessage = typeof IssuePageMessage.Type

/** What changes an issue, or opens what changes it: none of it is taken while it is archived. */
const ARCHIVED_REFUSES: ReadonlySet<IssuePageMessage["_tag"]> = new Set([
	"Triaged",
	"TypedTitle",
	"ChangedTitle",
	"OpenedPicker",
	"PickedChoice",
	"PickedDue",
	"ClickedUnlink",
])

/** The list the issue shown has its place in; none beside a list that has its own j and k. */
const placeAsked = (page: {
	readonly props: { readonly number: number | null; readonly beside?: boolean | undefined }
	readonly model: { readonly walk: PageWalk }
	readonly queries: { readonly detail: Detail }
}) =>
	page.props.beside === true
		? undefined
		: listOf(
				page.model.walk,
				page.props.number,
				Option.getOrUndefined(issueOf(page.queries.detail)),
			)

/** Where the issue shown stands in its list. */
const placeOf = (
	page: Parameters<typeof placeAsked>[0] & {
		readonly queries: { readonly place: AsyncResult.AsyncResult<PlaceInList, unknown> }
	},
) =>
	page.props.beside === true
		? walkPlace(unreadWalk, null, undefined, undefined)
		: walkPlace(
				page.model.walk,
				page.props.number,
				placeAsked(page),
				Option.getOrUndefined(stillOpen(page.queries.place)),
			)

/**
 * Whether the key a page was opened by has letters the workspace never had: its prefix now, or one
 * it had, names its issues; any other is no issue here. False until the prefixes are read.
 */
const hadNever = (
	letters: string | undefined,
	prefixes: AsyncResult.AsyncResult<
		{ readonly prefix: string; readonly former: ReadonlyArray<string> },
		unknown
	>,
) => {
	const had = Option.getOrUndefined(stillOpen(prefixes))
	return (
		letters !== undefined &&
		had !== undefined &&
		letters !== had.prefix &&
		!had.former.includes(letters)
	)
}

// The prefix read follows workspace changes even while identity stays cached.
const pagePrefix = (queries: {
	readonly prefixes: Parameters<typeof hadNever>[1]
	readonly me: Parameters<typeof prefixShown>[0]
}) => Option.getOrUndefined(stillOpen(queries.prefixes))?.prefix ?? prefixShown(queries.me)

/** The page's own container: where focus goes when Escape lets go of a field or a control. */
const PageRoot = Html.ref("IssuePage.root", "div")

/**
 * Escape pressed on something on the page that does not take the key itself: a field (editable)
 * or a control such as a property's button. Escape on the page itself is the page keys' row.
 */
const escapeWithin = ({ key, editable, composing }: Html.KeyPayload) =>
	key === "Escape" && !composing
		? IssuePageMessage.PressedEscape({ focus: editable ? "field" : "control" })
		: undefined

/**
 * A title with words typed in it that the board does not hold.
 *
 * `Typing`: typed over `saw`, the title the page showed as the typing began. That, and not the
 * title the page holds as the field is left, is what the save says the title was: the page reads
 * again while a person types, so by then it may hold someone else's newer title, and a save
 * checked against that one would replace it without a word to anyone.
 *
 * `NotSaved`: the board refused these words because someone else's title came first. They stay
 * in the field, and the page says so, until the person changes them and leaves the field (they
 * have been told, so that save goes against the title held then) or clears the field.
 */
const TitleTyped = Schema.Union([
	Schema.TaggedStruct("Typing", { words: Schema.String, saw: Schema.String }),
	Schema.TaggedStruct("NotSaved", { words: Schema.String }),
])
type TitleTyped = typeof TitleTyped.Type

/** The words now typed: over the title held as the first of them was typed, or still not saved. */
export const typedOver = (typed: TitleTyped | undefined, words: string, held: string): TitleTyped =>
	typed === undefined ? { _tag: "Typing", words, saw: held } : { ...typed, words }

/** What a save of the title says it was; see `TitleTyped`. */
export const titleWas = (typed: TitleTyped | undefined, held: string): string =>
	typed?._tag === "Typing" ? typed.saw : held

/** The issue whose title is being typed in, if one is. */
const typingIn = (
	typing: Readonly<Record<string, { readonly title?: TitleTyped | undefined }>>,
): string | undefined =>
	Object.entries(typing).find(([, { title }]) => title?._tag === "Typing")?.[0]

/** Whether a title typed would be lost to a reload: typed and not sent, or refused. */
export const titleUnsent = (typed: TitleTyped | undefined): boolean =>
	typed !== undefined &&
	(typed._tag === "NotSaved" || (oneLine(typed.words) !== "" && oneLine(typed.words) !== typed.saw))

/** Said while a title the board refused is still in the field. */
export const TITLE_NOT_SAVED =
	"Someone changed this title while you were typing, and theirs is kept. Yours is still in the field, not saved. To replace theirs, change yours and leave the field. To show theirs, empty the field and leave it."

/** A page too narrow for its properties beside it. */

const styles = stylex.create({
	// the page's own container, laid out as the page it holds; focus resting here shows no ring
	root: { display: "flex", flexDirection: "column", minHeight: 0, height: "100%", outline: "none" },
	// only hears the keys pressed inside the page: it draws nothing of its own
	within: { display: "contents" },
	// an issue in Triage: what it can become, on one line above its title. SEEN across the apps:
	// a card is outlined, not filled
	triage: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: 8,
		paddingBlock: 8,
		paddingInline: 12,
		marginBlockEnd: 12,
		borderRadius: corner.card,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	// on a narrow screen it heads its own line and the moves share the next
	triageSays: {
		flexBasis: { default: "auto", "@media (max-width: 520px)": "100%" },
		marginInlineEnd: "auto",
		fontSize: font.base,
		color: color.muted,
	},
	triageMove: { gap: 6 },
	// a touch screen has no keys to press
	triageKey: {
		display: { default: "inline-flex", "@media (hover: none) and (pointer: coarse)": "none" },
	},
	description: { fontSize: font.prose, lineHeight: 1.6, minHeight: 120 },

	link: { color: color.fg, textDecoration: { default: "none", ":hover": "underline" } },
	inset: { paddingInline: 8 },
	related: {
		display: "flex",
		flexDirection: "column",
		gap: 4,
		marginBlockStart: 28,
		fontSize: font.base,
	},
})

const choiceOf = (prefix: string, issue: IssueRef) => ({
	id: issue.id,
	label: `${issueKey(prefix, issue)} ${issue.title}`,
})

const refLink = (h: Html.H<IssuePageMessage>, prefix: string, issue: IssueRef, inset = false) =>
	h.a
		.attrs({ href: issueHref(prefix, issue), ...sx(styles.link, inset && styles.inset) })
		.children(`${issueKey(prefix, issue)} ${issue.title}`)

const setLink = (link: NewLink, on: boolean) =>
	SetLink.make({ link, on }).pipe(settledAs((reason) => IssuePageMessage.LinkSettled({ reason })))

export const IssuePage = Html.component({
	name: "IssuePage",
	// the pieces' words: kira's, from the shell
	reads: {
		looking: lookingSource,
		locale: localeSource,
		now: nowSource,
		beside: besideSource,
	},
	props: Schema.Struct({
		number: Schema.NullOr(Schema.Int),
		/** the letters of the key it was opened by: no issue here unless the workspace has had them */
		prefix: Schema.optional(Schema.String),
		/** drawn beside a list with its own j and k (the inbox): it has no place in another */
		beside: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({
		picker: PickerState,
		typing: Schema.Record(Schema.String, Schema.Struct({ title: Schema.optional(TitleTyped) })),
		error: Schema.NullOr(Schema.String),
		/** how many times Enter in the title has sent the reader on to the description */
		starts: Schema.Int,
		/** a label typed into the labels menu, on its way to the board; none in a page from before */
		making: NewLabel.pipe(Schema.withDecodingDefaultKey(Effect.succeed(noNewLabel))),
		/** the list it was opened from; not read in a page from before */
		walk: PageWalk.pipe(Schema.withDecodingDefaultKey(Effect.succeed(unreadWalk))),
		/** its Properties, shown or put away by ⌘. */
		side: SideField,
		/** the issue whose history the reader has gone back in, past its newest lines */
		wentBackIn: Schema.NullOr(Schema.String).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
	}),
	message: IssuePageMessage,
	// a label that was on its way has no answer coming to a page brought back from history
	restore: (model) => ({ ...model, making: noNewLabel }),
	queries: {
		preferences: ownKeysQuery,
		me: { query: GetMe, args: () => ({}) },
		// the prefixes the workspace has had: any of them names its issues
		prefixes: { query: WorkspacePrefixOf, args: () => ({}) },
		// The page is named by the issue's number, archived or not.
		detail: {
			query: IssueGet,
			args: ({ props }) => (props.number === null ? undefined : { number: props.number }),
		},
		earlier: {
			query: ActivityPages,
			args: ({ model, queries }) => {
				const id = Option.getOrUndefined(issueOf(queries.detail))?.id
				return id !== undefined && id === model.wentBackIn
					? { type: "issue" as const, id }
					: undefined
			},
			dropPrevious: true,
		},
		// how many its list holds, and what is around it there
		place: {
			query: IssuePlace,
			args: ({ props, model, queries }) => {
				const list = placeAsked({ props, model, queries })
				return props.number === null || list === undefined
					? undefined
					: { number: props.number, ...list }
			},
		},
		projects: { query: Projects, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		// the faces of the ones made in kira
		hosted: { query: HostedBots, args: () => ({}) },
		labels: { query: LabelsOf, args: () => ALL_LABELS },
		// the milestones of the issue's project, once it is read and has one
		milestones: {
			query: MilestonesOf,
			args: ({ queries }) => {
				const project = Option.getOrUndefined(issueOf(queries.detail))?.project
				return project === null || project === undefined ? undefined : { project }
			},
		},
		cycles: { query: CyclesOf, args: () => ({}) },
		// every member's bots, by name: someone else's bot is named like your own
		named: { query: BotNames, args: () => ({}) },
		// the people outside the team, by name: who wrote what an import brought in
		contacts: { query: Contacts, args: () => ({ take: CONTACTS_A_READ }) },
		// what "Parent" and "Duplicate of" offer: issues whose title or key holds what was typed
		candidates: {
			query: Issues,
			args: ({ model }) =>
				model.picker !== null && pickingIssue(model.picker.key)
					? { filter: { text: model.picker.query }, order: "newest" as const }
					: undefined,
		},
	},
})
	.make({
		init: ($) =>
			$.set({
				picker: closedPicker,
				typing: {},
				error: null,
				starts: 0,
				wentBackIn: null,
				making: noNewLabel,
				walk: unreadWalk,
				side: "shown",
			}).run(ReadWalk.make({}).pipe(Command.map((walk) => IssuePageMessage.ReadWalked({ walk })))),
		// the page's keys, from the table the keys sheet lists: the field and Triage keys not while a
		// picker is open; Escape on the page itself (nothing focused), which `escapeDoes` reads with
		// whether a picker is open
		subscriptions: ($) => [
			pageKeys(
				ownPresses(ownKeysOf($), [
					...ISSUE_PAGE_KEYS.flatMap(
						({ id, key, act, edits }): ReadonlyArray<OwnPageKey<IssuePageMessage>> =>
							act._tag === "Escape"
								? [{ key, message: IssuePageMessage.PressedEscape({ focus: "page" }) }]
								: act._tag === "Step"
									? $.model.picker === null && placeOf($)._tag === "InAList"
										? [{ id, key, message: IssuePageMessage.Stepped({ by: act.by }) }]
										: []
									: $.model.picker !== null ||
										  (edits && Option.getOrUndefined(issueOf($.queries.detail))?.archived === true)
										? []
										: [
												{
													id,
													key,
													message:
														act._tag === "Field"
															? IssuePageMessage.OpenedPicker({ key: act.field })
															: IssuePageMessage.Triaged({ move: act.move }),
												},
											],
					),
					// beside a list (the inbox), the page that holds it has the side panel
					...($.props.beside === true ? [] : [sideKey(IssuePageMessage.ToggledSide())]),
					// copy keys read the issue, so an archived one has them too
					// (a letter pressed with Shift comes as a capital)
					...ISSUE_COPIES.flatMap(({ key, copy, shortcut }) =>
						[key, key.toUpperCase()].map((each) => ({
							id: shortcut,
							key: each,
							mod: true,
							shift: true,
							message: IssuePageMessage.PressedCopy({ copy }),
						})),
					),
				]),
			),
			// a title typed in is saved when typing pauses, not only when its field is left
			...Object.entries($.model.typing).flatMap(([id, { title }]) =>
				title?._tag === "Typing"
					? [
							saveAfterPause(`issue-title:${id}`, title.words, () =>
								IssuePageMessage.TitlePaused({ id }),
							),
						]
					: [],
			),
			// and at once when the page is hidden (one title is typed in at a time)
			typingIn($.model.typing) !== undefined &&
				whenHidden(IssuePageMessage.TitlePaused({ id: typingIn($.model.typing) ?? "" })),
			// and a reload or a closed tab is asked about while a title typed is not kept
			Object.values($.model.typing).some(({ title }) => titleUnsent(title)) &&
				Subscription.make("issue-title-leave", "", () => leavePrompt),
			// Open on the notice of a copy made from this page
			onOpenFiled((key) => IssuePageMessage.OpenedFiled({ key })),
			onUndoArchive((issues) => IssuePageMessage.UndoneArchive({ issues })),
			// Search's Add relation…, as the ⋯ menu's
			onRelationAsked(IssuePageMessage.OpenedPicker({ key: "link" })),
		],
		update: ($, message) => {
			const save = (_id: string, change: IssueChange) => {
				const shown = Option.getOrUndefined(issueOf($.queries.detail))
				if (shown === undefined) {
					return $.evolve({ error: REFUSALS.NotFound })
				}
				// the description is written by its own field (DescriptionOn), never from here
				const { description: _, ...rest } = change
				return $.evolve({ picker: closedPicker, error: null }).run(
					editIssue(ON_ITS_PAGE, shown, rest),
				)
			}
			const titled = (id: string, title: TitleTyped) =>
				$.evolve({ typing: (t) => ({ ...t, [id]: { ...t[id], title } }) })
			const doneTyping = (id: string, key: "title") => (t: typeof $.model.typing) => {
				const { [key]: _, ...rest } = t[id] ?? {}
				return { ...t, [id]: rest }
			}
			/**
			 * Saves the title typed, as one line, against the title it was typed over. Leaving the
			 * field (`stay` false) shows the issue's own title again; a pause in typing (`stay` true)
			 * keeps the words as typed, now typed over the title just sent. A title already sent, or
			 * an empty one, sends nothing.
			 */
			const sendTitle = (id: string, words: string, stay: boolean) => {
				const line = oneLine(words)
				const typed = $.model.typing[id]?.title
				const left = stay ? $.evolve({}) : $.evolve({ typing: doneTyping(id, "title") })
				if (line === "" || (typed?._tag === "Typing" && line === typed.saw)) {
					return left
				}
				const shown = Option.getOrUndefined(issueOf($.queries.detail))
				if (shown === undefined) {
					return left.evolve({ error: REFUSALS.NotFound })
				}
				const was = titleWas(typed, shown.title)
				return (stay ? titled(id, { _tag: "Typing", words, saw: line }) : left)
					.evolve({ picker: closedPicker, error: null })
					.run(
						EditIssue.make({
							id: shown.id,
							number: shown.number,
							field: "title",
							was,
							to: line,
						}).pipe(
							Command.match({
								onSuccess: () =>
									IssuePageMessage.EditSettled({ request: ON_ITS_PAGE, reason: null }),
								onFailure: (failure) => {
									if (failure._tag === "Refused" && failure.tag === "Changed") {
										return IssuePageMessage.TitleOvertaken({ id, words: line })
									}
									const archived = failure._tag === "Refused" && failure.tag === "Archived"
									const reason = failureText(failure)
									return IssuePageMessage.TitleNotKept({ id, was, words: line, reason, archived })
								},
							}),
						),
					)
			}
			// an archived issue takes no change: nothing opens a picker, picks, moves it or unlinks it
			if (
				ARCHIVED_REFUSES.has(message._tag) &&
				(lookingOf($) || Option.getOrUndefined(issueOf($.queries.detail))?.archived === true)
			) {
				return $.evolve({ picker: closedPicker })
			}
			// a picker opens with the caret in its search, in this same turn: S, P, A, M and 3 open one
			const opensPicker = (key: PickerKey) => {
				const opened = $.evolve({ picker: openPicker(key) })
				return $.model.picker?.key === key ? opened : opened.run(focusOpened(PickerSearch))
			}
			return IssuePageMessage.match(message, {
				AskedEarlier: () => {
					const id = Option.getOrUndefined(issueOf($.queries.detail))?.id ?? null
					return $.model.wentBackIn === id
						? $.set($.model).loadMore("earlier")
						: $.evolve({ wentBackIn: id })
				},
				ToggledSide: () => $.evolve({ side: otherSide($.model.side) }),
				Triaged: ({ move }) => {
					const shown = Option.getOrUndefined(issueOf($.queries.detail))
					if (shown === undefined || shown.status !== "triage") {
						return $.model
					}
					return move === "duplicate"
						? opensPicker("original")
						: save(shown.id, { status: move === "accept" ? "backlog" : "canceled" })
				},
				PressedEscape: ({ focus }) => {
					const does = escapeDoes(focus, $.model.picker !== null)
					return does === "leave"
						? // beside a list, back to the list: the page before this may be another row's
							$.reads.beside === undefined
							? $.run(leaveIssue.pipe(Command.asNoop))
							: $.run(FollowLink.make({ href: $.reads.beside.back.href }).pipe(Command.asNoop))
						: does === "blur"
							? $.run(
									HtmlCommand.focus(PageRoot, () => Component.noop, {
										preventScroll: true,
									}),
								)
							: $.model
				},
				TypedTitle: ({ id, title }) => {
					const shown = Option.getOrUndefined(issueOf($.queries.detail))
					return shown === undefined
						? $.model
						: titled(id, typedOver($.model.typing[id]?.title, title, shown.title))
				},
				// leaving the title saves it and shows the issue's own again
				ChangedTitle: ({ id, title }) => sendTitle(id, title, false),
				// a pause in typing saves it too, and leaves the field as the person has it
				// (not over someone else's newer title: leaving the field asks the board, which says so)
				TitlePaused: ({ id }) => {
					const typed = $.model.typing[id]?.title
					const held = Option.getOrUndefined(issueOf($.queries.detail))?.title
					return typed?._tag === "Typing" && held === typed.saw
						? sendTitle(id, typed.words, true)
						: $.model
				},
				TitleNotKept: ({ id, was, words, reason, archived }) => {
					const typed = $.model.typing[id]?.title
					const latest = oneLine(typed?.words ?? "")
					const lost = (text: string) =>
						lostWordsToast({ id: `issue:${id}:title`, what: "the title", words: text, reason })
					if (archived) {
						const cleared = $.evolve({ typing: doneTyping(id, "title") }).send(
							ToastProvider,
							lost(words),
						)
						return latest !== "" && latest !== words
							? cleared.send(ToastProvider, lost(latest))
							: cleared
					}
					// A newer edit may have started over the optimistic title that just rolled back.
					const kept =
						typed?._tag === "Typing" && typed.saw === words
							? titled(id, { ...typed, saw: was })
							: $.evolve({})
					return latest === words
						? kept.evolve({ error: reason })
						: kept.send(ToastProvider, lost(words))
				},
				// theirs is kept and shown; the words refused go back in the field, or the newer
				// ones if the person has typed on since
				TitleOvertaken: ({ id, words }) =>
					titled(id, { _tag: "NotSaved", words: $.model.typing[id]?.title?.words ?? words }),
				EnteredTitle: () => $.evolve({ starts: (n) => n + 1 }),
				OpenedPicker: ({ key }) => opensPicker(key),
				ClosedPicker: () => $.evolve({ picker: closedPicker }),
				TypedQuery: ({ query }) =>
					$.evolve({ picker: (p) => (p === null ? null : { ...p, query }) }),
				PickedChoice: ({ id, value }) => {
					const key = $.model.picker?.key
					// the menu of ways to link: the way picked opens its search
					if (key === "link") {
						return value === "blocks" || value === "blocked_by" || value === "relates"
							? $.evolve({ picker: openPicker(value) })
							: $.evolve({ picker: closedPicker })
					}
					if (repeatsWay(key, value)) {
						return $.model
					}
					if (key === "blocks" || key === "blocked_by" || key === "relates") {
						const link = linkFrom(id, key, value)
						return link === undefined
							? $.evolve({ picker: closedPicker })
							: $.evolve({ picker: closedPicker, error: null }).run(setLink(link, true))
					}
					// a label picked goes on, or comes off when it was there; a name typed is made first
					if (key === "labels") {
						const shown = Option.getOrUndefined(issueOf($.queries.detail))
						if (shown === undefined) {
							return $.evolve({ error: REFUSALS.NotFound })
						}
						const pick = labelPick(
							shown.labels,
							value,
							$.model.picker,
							AsyncResult.isSuccess($.queries.labels) ? $.queries.labels.value : [],
							$.model.making,
						)
						// a name typed is on its way at once; its answer waits for the labels to be read
						// again, so the board's label takes its place in one step
						return pick._tag === "Nothing"
							? $.model
							: pick._tag === "Make"
								? $.evolve({ error: null, ...labelSent($.model.picker, pick.label) }).run(
										setIssueLabels(OF_A_NEW_LABEL, shown, shown.labels, pick.label).pipe(
											Command.afterRefetch(READ_BACK),
										),
									)
								: $.evolve({ error: null }).run(setIssueLabels(ON_ITS_PAGE, shown, pick.to))
					}
					const change = pickedChange($.model.picker?.key ?? null, value)
					return change === undefined ? $.evolve({ picker: closedPicker }) : save(id, change)
				},
				PickedDue: ({ id, day }) => save(id, { due: day }),
				ClickedCopy: ({ text, title }) => $.run(CopyText.make({ text, title })),
				PressedCopy: ({ copy }) => {
					const shown = Option.getOrUndefined(issueOf($.queries.detail))
					return shown === undefined
						? $.model
						: $.run(CopyText.make(copying(copy, pagePrefix($.queries), shown)))
				},
				ClickedArchive: ({ archived }) => {
					const shown = Option.getOrUndefined(issueOf($.queries.detail))
					return shown === undefined
						? $.evolve({ error: REFUSALS.NotFound })
						: $.evolve({ error: null }).run(
								archived ? restoreIssue(ON_ITS_PAGE, shown) : archiveIssue(ON_ITS_PAGE, shown),
							)
				},
				CopySettled: ({ title, copied }) =>
					$.send(
						ToastProvider,
						showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
					),
				ClickedMakeCopy: () => {
					const shown = Option.getOrUndefined(issueOf($.queries.detail))
					return shown === undefined
						? $.evolve({ error: REFUSALS.NotFound })
						: $.run(
								CopyIssue.make({ from: shown.id }).pipe(
									Command.match({
										onSuccess: (issue) =>
											IssuePageMessage.CopiedIssue({
												id: issue.id,
												number: issue.number,
												title: issue.title,
											}),
										onFailure: (failure) =>
											IssuePageMessage.FailedCopy({ reason: failureText(failure) }),
									}),
								),
							)
				},
				ClickedStartSession: ({ key }) =>
					$.run(
						Router.push(AppRoute, AppRoute.CodeFromIssue({ params: { key } })).pipe(Command.asNoop),
					),
				CopiedIssue: ({ id, number, title }) =>
					$.send(
						ToastProvider,
						copiedToast(id, issueKey(pagePrefix($.queries), { number }), title),
					),
				FailedCopy: ({ reason }) =>
					$.send(ToastProvider, failedToast("copy-issue", "Couldn't make a copy", reason)),
				OpenedFiled: ({ key }) => $.run(openFiled(key)),
				ArchiveSettled: ({ reason, id, number }) =>
					reason === null
						? $.send(
								ToastProvider,
								archivedToast([{ id, number }], issueKey(pagePrefix($.queries), { number })),
							)
						: $.evolve({ error: reason }),
				UndoneArchive: ({ issues }) =>
					$.evolve({ error: null }).run(...issues.map((issue) => restoreIssue(ON_ITS_PAGE, issue))),
				EditSettled: ({ request, reason }) => {
					// a new label answered: the board's label takes its place, or its name goes back in the
					// labels menu's search to send again
					const told =
						request === OF_A_NEW_LABEL
							? $.evolve(labelSettled($.model.picker, $.model.making, reason === null))
							: $.evolve({})
					return reason === null ? told : told.evolve({ error: reason })
				},
				ClickedUnlink: ({ id }) => {
					const shown = Option.getOrUndefined(issueOf($.queries.detail))
					const link = linksOf($.queries.detail).links.find((each) => each.id === id)
					return shown === undefined || link === undefined
						? $.model
						: $.evolve({ error: null }).run(setLink(linkOf(shown.id, link), false))
				},
				LinkSettled: ({ reason }) => $.evolve({ error: reason }),
				ReadWalked: ({ walk }) => $.evolve({ walk }),
				Stepped: ({ by }) => {
					const place = placeOf($)
					const to = place._tag === "OnItsOwn" ? null : by === 1 ? place.next : place.previous
					return to === null
						? $.model
						: $.run(
								KeepWalk.make({ walk: to.walk }).pipe(
									Command.as(IssuePageMessage.StepKept({ to: to.to })),
								),
							)
				},
				// in place of this one in the history: back, and Escape, still go to the list
				StepKept: ({ to }) =>
					$.run(
						Router.replace(AppRoute, issueRoute(pagePrefix($.queries), to)).pipe(Command.asNoop),
					),
			})
		},
		head: ({ props, queries }) => [
			Head.title(
				Option.getOrUndefined(issueOf(queries.detail))?.title ??
					(props.number === null
						? "Issue"
						: issueKey(pagePrefix(queries), { number: props.number })),
			),
		],
		view: keptDrawn((h, model) => {
			const issue = issueOf(h.queries.detail)
			const prefix = pagePrefix(h.queries)
			if (
				(Option.isNone(issue) &&
					(h.props.number === null || refusedAs(h.queries.detail, "NotFound"))) ||
				hadNever(h.props.prefix, h.queries.prefixes)
			) {
				return NoSuchPage(h, { key: "no-such-issue", props: { what: "issue" } })
			}
			const place = placeOf({ props: h.props, model, queries: h.queries })
			const page = Page(
				h,
				{
					contained: true,
					...(Option.isSome(issue)
						? (() => {
								const [star, copy, more] = issueActions(
									h,
									prefix,
									issue.value,
									linksOf(h.queries.detail).repeats,
									lookingOf(h),
								)
								// the star and the "…" beside the breadcrumb, the link at the end of the bar
								return {
									beside: recordActions(h, "Issue", [star, more]),
									// then its place in its list
									actions: [
										recordActions(h, "Issue link", [copy]),
										h.props.beside !== true &&
											sideToggle(h, model.side, IssuePageMessage.ToggledSide()),
										place._tag === "InAList" &&
											WalkSteps(
												h,
												place,
												{
													next: keyFor(ownKeysOf(h), "move.next", "j"),
													previous: keyFor(ownKeysOf(h), "move.previous", "k"),
												},
												(by) => IssuePageMessage.Stepped({ by }),
											),
									],
								}
							})()
						: {}),
					// the title stands in full right under the bar: on a narrow frame the trail leaves it out
					titleBelow: true,
					trail: [
						{ label: "Issues", href: AppRoute.Issues.href() },
						// where it lives: the project it is in, back to that project's issues
						...Option.match(issue, {
							onNone: () => [],
							onSome: (loaded) => {
								const project = projectsOf(h.queries.projects).find(
									(each) => each.id === loaded.project,
								)
								return project === undefined
									? []
									: [{ label: project.title, href: projectIssuesHref(project.id) }]
							},
						}),
						{
							label: Option.match(issue, {
								onNone: () =>
									h.props.number === null ? "Issue" : issueKey(prefix, { number: h.props.number }),
								onSome: (loaded) => `${issueKey(prefix, loaded)} ${loaded.title}`,
							}),
						},
					],
				},
				Option.match(issue, {
					onNone: () =>
						readFailed(h.queries.detail)
							? NotLoaded(h, { key: "not-loaded", props: { what: "this issue", page: true } })
							: PageLoading(h, "this issue", LoadingShape.Issue()),
					onSome: (loaded) =>
						issueView(
							h,
							prefix,
							keptAs(h.queries.me, `description:issue:${loaded.id}`),
							// a viewer reads it as an archived one is read, without being told it is
							{ ...loaded, archived: loaded.archived || lookingOf(h) },
							loaded.archived,
							lookingOf(h),
							model,
							peopleOf(h.queries.people),
							actorsOf(h.queries.people, h.queries.bots, h.queries.named, h.queries.contacts),
							historyRead(Option.getOrUndefined(stillOpen(h.queries.detail)), h.queries.earlier),
							projectsOf(h.queries.projects),
							linksOf(h.queries.detail),
							loadedIssues(h.queries.candidates).filter((other) => other.id !== loaded.id),
							botsOf(h.queries.bots, h.queries.hosted),
							AsyncResult.isSuccess(h.queries.labels) ? h.queries.labels.value : [],
							AsyncResult.isSuccess(h.queries.milestones) ? h.queries.milestones.value : [],
							AsyncResult.isSuccess(h.queries.cycles) ? h.queries.cycles.value : [],
							nowOf(h),
							ownKeysOf(h),
						),
				}),
			)
			// the page's own container takes focus off a field or control (Escape); the keys pressed on
			// what is inside it come to `escapeWithin` unless that thing takes them itself
			return h.div
				.ref(PageRoot)
				.attrs({ tabindex: "-1", ...sx(styles.root) })
				.children(
					h.div
						.attrs(sx(styles.within))
						.on("keydown", escapeWithin, { preventDefault: true })
						.children(page),
				)
		}),
	})
	.pipe(Component.provide(CopyText.layer))

type Detail = AsyncResult.AsyncResult<
	{
		readonly issue: DetailedIssue
		readonly history: ReadonlyArray<ActivityLine>
		readonly earlier: number | null
		readonly original: IssueRef | null
		readonly duplicates: ReadonlyArray<IssueRef>
		readonly parent: IssueRef | null
		readonly subIssues: ReadonlyArray<SubIssue>
		readonly links: ReadonlyArray<LinkShown>
		readonly pullRequests: ReadonlyArray<PullRequest>
		readonly repeats: Repeating | null
		readonly named: ReadonlyArray<IssueRef>
	},
	{ readonly _tag: string }
>

interface Links {
	readonly original: IssueRef | null
	readonly duplicates: ReadonlyArray<IssueRef>
	readonly parent: IssueRef | null
	readonly subIssues: ReadonlyArray<SubIssue>
	/** what it blocks, is blocked by, and relates to, on and off */
	readonly links: ReadonlyArray<LinkShown>
	/** the pull requests that say they fix it */
	readonly pullRequests: ReadonlyArray<PullRequest>
	/** the automation that files it again */
	readonly repeats: Repeating | null
	/** the issues its history names as what it duplicated or was under, now or before */
	readonly named: ReadonlyArray<IssueRef>
}
const NO_LINKS: Links = {
	original: null,
	duplicates: [],
	parent: null,
	subIssues: [],
	links: [],
	pullRequests: [],
	repeats: null,
	named: [],
}
const linksOf = (detail: Detail): Links =>
	Option.match(stillOpen(detail), { onNone: () => NO_LINKS, onSome: (d) => d })

const issueOf = (detail: Detail): Option.Option<DetailedIssue> =>
	Option.map(stillOpen(detail), ({ issue }) => issue)

/**
 * What the bar of an issue's page offers, at every width: its star, Copy issue link, and More,
 * which names the rest (follow, copy its key or branch, archive).
 */
const issueActions = (
	h: Html.H<IssuePageMessage>,
	prefix: string,
	issue: DetailedIssue,
	/** what files it again, where it repeats */
	repeats: Repeating | null,
	looking: boolean,
) => {
	const key = issueKey(prefix, issue)
	return [
		StarButton(h, { key: `star:${issue.id}`, props: { type: "issue", id: issue.id } }),
		CopyLink(h, {
			key: `link:${issue.id}`,
			props: { href: issueHref(prefix, issue), label: "Copy issue link", of: key },
		}),
		recordMore(h, {
			key: `more:${issue.id}`,
			follow: { type: "issue", id: issue.id },
			groups: [
				[
					{
						value: "key",
						label: "Copy issue ID",
						does: IssuePageMessage.ClickedCopy(copying("id", prefix, issue)),
					},
					{
						value: "branch",
						label: "Copy git branch name",
						does: IssuePageMessage.ClickedCopy(copying("branch", prefix, issue)),
					},
				],
				looking || issue.archived
					? []
					: [
							{ ...START_SESSION, does: IssuePageMessage.ClickedStartSession({ key }) },
							// the way to link another issue, named here as well as by its icon
							{
								value: "relation",
								label: "Add relation…",
								does: IssuePageMessage.OpenedPicker({ key: "link" }),
							},
							{ runsOn: { on: "issue", record: issue.id } },
							// one that repeats already says so in its details, with the way to change how
							...(repeats?.on === true ? [] : [{ repeats: { id: issue.id, title: issue.title } }]),
						],
				looking
					? []
					: [
							{
								value: "copy",
								label: "Make a copy",
								does: IssuePageMessage.ClickedMakeCopy(),
							},
							{
								value: "archive",
								label: issue.archived ? "Restore issue" : "Archive issue",
								does: IssuePageMessage.ClickedArchive({ id: issue.id, archived: issue.archived }),
							},
						],
			],
		}),
	]
}

const issueView = (
	h: Html.H<IssuePageMessage>,
	prefix: string,
	draft: { readonly draftKey?: string },
	/** archived here too when the reader may only look */
	issue: DetailedIssue,
	archived: boolean,
	looking: boolean,
	model: {
		readonly picker: PickerState
		readonly making: NewLabel
		readonly error: string | null
		readonly starts: number
		readonly typing: Readonly<Record<string, { readonly title?: TitleTyped | undefined }>>
		readonly side: Side
	},
	people: ReadonlyArray<Person>,
	actors: ReadonlyArray<Actor>,
	past: HistoryRead,
	projects: ReadonlyArray<Project>,
	links: Links,
	candidates: ReadonlyArray<IssueRef>,
	bots: ReadonlyArray<BotChoice>,
	labels: ReadonlyArray<Label>,
	milestones: ReadonlyArray<MilestoneListed>,
	cycles: ReadonlyArray<CycleListed>,
	/** the shell's shared time, for "5m ago" */
	now: number | null,
	/** the keys the reader changed */
	ownKeys: OwnKeys | undefined,
) =>
	RecordLayout(h, {
		id: issue.id,
		kind: "issue",
		hidden: model.side === "hidden",
		readOnly: issue.archived,
		banner: IssueRemoval(h, {
			key: `removal:${issue.id}`,
			props: {
				id: issue.id,
				number: issue.number,
				name: issueKey(prefix, issue),
				archived,
			},
			onEmit: {
				RequestedRestore: () => IssuePageMessage.ClickedArchive({ id: issue.id, archived: true }),
			},
		}),
		head: [
			links.parent !== null &&
				h.p.attrs(sx(record.archived)).children("Sub-issue of ", refLink(h, prefix, links.parent)),
			links.original !== null &&
				h.p
					.attrs(sx(record.archived))
					.children("Duplicate of ", refLink(h, prefix, links.original)),
			issue.status === "triage" &&
				h.div
					.key("triage")
					.attrs({ role: "group", "aria-label": "Triage", ...sx(styles.triage) })
					.children(
						h.span.attrs(sx(styles.triageSays)).children("In Triage"),
						...TRIAGE_MOVES.map(({ id, key, move, label }) =>
							Button(h, { size: "sm", emphasis: "outline", style: styles.triageMove })
								.key(move)
								.attrs({ disabled: issue.archived ? "" : undefined })
								.on("click", IssuePageMessage.Triaged({ move }))
								.children(
									label,
									h.span
										.attrs(sx(styles.triageKey))
										.children(Kbd(h, keyFor(ownKeys, id, key), { size: "sm" })),
								),
						),
					),
			h.textarea
				.attrs({
					"aria-label": "Title",
					maxlength: String(TITLE_MOST),
					rows: "1",
					// an archived issue is read, not written: Restore first
					readonly: issue.archived ? "" : undefined,
					...sx(record.field, record.title),
				})
				.value(model.typing[issue.id]?.title?.words ?? issue.title)
				.on("input", ({ value }) => IssuePageMessage.TypedTitle({ id: issue.id, title: value }))
				.on("change", ({ value }) => IssuePageMessage.ChangedTitle({ id: issue.id, title: value }))
				// Enter ends the title and goes on to the description; leaving the field keeps it, and
				// Escape leaves it (the page only on a second press)
				.on(
					"keydown",
					({ key, shift, composing }) =>
						composing
							? undefined
							: key === "Enter" && !shift
								? IssuePageMessage.EnteredTitle()
								: key === "Escape"
									? IssuePageMessage.PressedEscape({ focus: "field" })
									: undefined,
					{ preventDefault: true },
				),
		],
		main: [
			// the description, then what is on the issue: each part a line of its own once it
			// holds something, and one small control in the last row until then
			h.div.attrs(sx(quiet.row)).children(
				DescriptionOn(h, {
					key: `description:${issue.id}`,
					props: {
						home: { _tag: "Issue", id: issue.id, number: issue.number },
						text: issue.description,
						quiet: true,
						starts: model.starts,
						readOnly: issue.archived,
						...draft,
					},
				}),
				AttachmentsOn(h, {
					key: `attachments:${issue.id}`,
					props: { homeType: "issue", home: issue.id, readOnly: issue.archived, quiet: true },
				}),
				DocsOn(h, {
					key: `docs:${issue.id}`,
					props: { homeType: "issue", home: issue.id, readOnly: issue.archived, quiet: true },
				}),
				MentionedIn(h, {
					key: `mentioned:${issue.id}`,
					props: { id: issue.id, number: issue.number },
				}),
				// where the work stands, when the bot given the issue works on it in a chat of its own
				IssueDelegateState(h, {
					key: `delegate:${issue.id}`,
					props: { issue: issue.id, bot: issue.delegate },
				}),
				IssueCodeSessions(h, {
					key: `code:${issue.id}`,
					props: { issue: issue.id, issueKey: issueKey(prefix, issue), archived: issue.archived },
				}),
				IssuePullRequests(h, links.pullRequests),
				LinksPanel(h, {
					quiet: true,
					prefix,
					issue,
					links: links.links,
					candidates,
					projects,
					state: model.picker,
					messages: {
						opened: (key) => IssuePageMessage.OpenedPicker({ key }),
						closed: IssuePageMessage.ClosedPicker(),
						typed: (query) => IssuePageMessage.TypedQuery({ query }),
						picked: (value) => IssuePageMessage.PickedChoice({ id: issue.id, value }),
					},
					unlink: (link) => IssuePageMessage.ClickedUnlink({ id: link.id }),
				}),
				SubIssues(h, {
					key: `sub-issues:${issue.id}`,
					props: {
						prefix,
						parent: issue.id,
						archived: issue.archived,
						subIssues: links.subIssues,
					},
				}),
			),
			model.error !== null &&
				InlineNotice(h, { tone: "danger", text: model.error, comesIntoView: true }),
			model.typing[issue.id]?.title?._tag === "NotSaved" &&
				InlineNotice(h, { tone: "danger", text: TITLE_NOT_SAVED }),
			// one stream: what changed and what was said, in the order it happened, then the composer
			RecordActivity(h, {
				key: `activity:${issue.id}`,
				props: {
					type: "issue",
					id: issue.id,
					archived,
					earlier: past.earlier,
					lines: activityLines({
						activity: past.history,
						actors,
						record: {
							what: "issue",
							fields: [
								// a line names the issue it was about, whatever the issue points at now; first,
								// as a line reads the first field of its key and the list's parent is a column
								parentField([...links.named, ...past.named].map((one) => choiceOf(prefix, one))),
								originalField([...links.named, ...past.named].map((one) => choiceOf(prefix, one))),
								// the milestones too: a line that moved it names the milestone, as its picker does
								...listFields(people, projects, bots, labels, [], milestones, cycles),
							],
						},
						links: links.links,
						prefix,
						undo: !looking,
						goBack: !looking,
					}),
				},
				onEmit: { AskedEarlier: () => IssuePageMessage.AskedEarlier() },
			}),
		],
		side: [
			IssuePickers(h, {
				status: issue.status,
				priority: issue.priority,
				assignee: issue.assignee,
				project: issue.project,
				estimate: issue.estimate,
				milestones: { milestone: issue.milestone, of: milestones },
				cycles: { cycle: issue.cycle, of: cycles },
				delegation: { delegate: issue.delegate, bots },
				due: {
					day: issue.due,
					standing: dueStanding(issue, today()),
					picked: (day) => IssuePageMessage.PickedDue({ id: issue.id, day }),
				},
				facts: now === null ? [] : slaFact(issue.slaBy ?? null, now),
				labelling: { held: issue.labels, labels, making: model.making },
				related: {
					parent: links.parent === null ? null : choiceOf(prefix, links.parent),
					original: links.original === null ? null : choiceOf(prefix, links.original),
					candidates: candidates.map((other) => choiceOf(prefix, other)),
				},
				people,
				projects: projects.filter((project) => !project.archived || project.id === issue.project),
				state: model.picker,
				messages: {
					opened: (key) => IssuePageMessage.OpenedPicker({ key }),
					closed: IssuePageMessage.ClosedPicker(),
					typed: (query) => IssuePageMessage.TypedQuery({ query }),
					picked: (value) => IssuePageMessage.PickedChoice({ id: issue.id, value }),
				},
				look: "rows",
				access: issue.archived ? "reads" : "changes",
			}),
			links.repeats !== null &&
				h.div
					.key("repeats")
					.attrs(sx(styles.related))
					.children(
						h.h2.attrs(sx(record.sideLabel)).children("Repeats"),
						h.a
							.attrs({
								href: automationHref(links.repeats.automation),
								...sx(touch.target, styles.link, styles.inset),
							})
							.children(
								`${repeatsWords(links.repeats.trigger, links.repeats.apart)}${links.repeats.on ? "" : " (off)"}`,
							),
					),
			links.duplicates.length > 0 &&
				h.div
					.attrs(sx(styles.related))
					.children(
						h.h2.attrs(sx(record.sideLabel)).children("Duplicates"),
						...links.duplicates.map((other) => refLink(h, prefix, other, true)),
					),
		],
	})
