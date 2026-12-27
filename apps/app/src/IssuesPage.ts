import { LoadingShape, PageLoading } from "./PageLoading.ts"
import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { accessOf, lookingOf, lookingSource } from "./Looking.ts"
import { keptDrawn } from "./Drawn.ts"
import { listToolbar, NewInHeader, newInHeaderLabel } from "./ListToolbar.ts"
import { docsNamed, issuesNamed } from "./Naming.ts"
import { LIST_ROW } from "./Density.ts"
import { nowOf, nowSource } from "./Now.ts"
import { REFUSALS } from "@kira/board/Refused"
import { Command, Component, Head, Router, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { IssueFilter } from "@kira/board/Issues"
import { keyFor, ownPresses } from "./ui/uicontext/components/OwnKeys.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Value } from "./ui/uicontext/components/domain/Record.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { copyOfAction, ISSUE_COPIES } from "./IssueCopyKeys.ts"
import { archivedOnce, archivedToast, onUndoArchive } from "./ArchivedToast.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import {
	anyChosen,
	Chosen,
	FilterBar,
	isNot,
	FilterChips,
	FilterField,
	FilterMenu,
	nothingChosen,
	withoutField,
	picked,
} from "./FilterBar.ts"
import { BOARD_COLUMNS, IssueBoard } from "./IssueBoard.ts"
import { IssueCalendar } from "./IssueCalendar.ts"
import { ViewLayout } from "@kira/board/IssueLayouts"
import type { LAYOUTS_IN_ADDRESS } from "@kira/board/IssueLayouts"
import { OpenRows } from "./OpenRows.ts"
import { changeOf, listAccess, listFields, LIST_FIELD_KEYS, toItem, today } from "./fields.ts"
import type { Status as StatusType } from "./Issue.ts"
import { Day, Status, issueKey } from "./Issue.ts"
import type { Writing } from "./NewIssue.ts"
import {
	afterFiled,
	writesMore,
	askRepeat,
	repeatsNext,
	Then,
	closeDraft,
	discardDraft,
	openDraft,
	fileable,
	savingOf,
	writingAgain,
	LabelAnswer,
	dueOn,
	labelAnswered,
	makeLabel,
	copiedToast,
	filedToast,
	onOpenFiled,
	openFiled,
	labelsMissed,
	putPickedLabels,
	closedDraft,
	draftAtRest,
	DraftSchema,
	NewIssueDialog,
	onUndoTemplate,
	pickTemplate,
	restoreTemplate,
	TemplateAnswer,
	templateToast,
	filingFailure,
	newIssueOf,
	parentChoices,
	pick,
	draftShown,
	fileFromAnywhere,
	NewIssueTitle,
	writing,
	toDescription,
	caretInDescription,
	describedAs,
	PictureAnswer,
	pictureAnswered,
	picturesPasted,
	uploadPictures,
	NamingAt,
	namingIn,
} from "./NewIssue.ts"
import { closedPicker, openPicker, PickerKey } from "./IssuePickers.ts"
import { fieldOf } from "./kira/Edits.ts"
import type { ManyEdit } from "./kira/Edits.ts"
import type { PaletteEntry, PaletteState as PaletteStateType } from "./ActionsPalette.ts"
import {
	ActionsPalette,
	openPalette,
	PaletteField,
	labelsOf,
	ownEntries,
	paletteEntries,
	paletteRuns,
	PaletteState,
	together,
} from "./ActionsPalette.ts"
import { CopyText } from "./Clipboard.ts"
import { OpenTab } from "./OpenTab.ts"
import { starredOf } from "./Stars.ts"
import { rowMenu, rowPick } from "./issue/RowMenu.ts"
import { arrivingInside, lazyPage } from "./LazyPage.ts"
import { sameFilter, searchOf } from "./ListAddress.ts"
import { DisplayPanel, ISSUE_PROPERTIES } from "./DisplayPanel.ts"
import { DisplayKept, KeepDisplay, ReadDisplay } from "./DisplayKept.ts"
import {
	GROUPINGS,
	groupingOf,
	LAYOUTS,
	ORDERINGS,
	orderingOf,
	readOf,
	shownOf,
} from "./ListDisplay.ts"
import {
	MINE_TABS,
	mineHome,
	PLAIN_DISPLAY,
	View as SavedView,
	ViewGrouping,
	ViewOrdering,
} from "@kira/board/Views"
import { AppRoute, issueHref, projectHref } from "./routes.ts"
import type { MineTab } from "@kira/board/Views"
import type { ListSearch } from "./routes.ts"
import { differences, SavedViews } from "./SavedViews.ts"
import { ProjectTabs, projectUnavailable } from "./ProjectTabs.ts"
import { ProjectActions } from "./ProjectActions.ts"
import {
	countsOf,
	setIssueLabels,
	SetStar,
	settledAs,
	StarsOf,
	hasMoreIssues,
	moreIssuesComing,
	loadedIssues,
	totalOf,
	IssueTemplatesOf,
	liveProjectsOf,
	projectsOf,
	failureText,
	FileIssue,
	CopyIssue,
	DownloadIssues,
	ReorderIssue,
	GetMe,
	People,
	peopleOf,
	Projects,
	ProjectGet,
	IssueCounts,
	Docs,
	Issues,
	NOT_LOADED,
	readFailed,
	prefixShown,
	Bots,
	HostedBots,
	nextLabelColor,
	ALL_LABELS,
	LabelsOf,
	CyclesOf,
	MilestonesOf,
	botsOf,
} from "./Kira.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { PillRow } from "./ui/uicontext/components/PillRow.ts"
import type { RecordListColumn } from "./ui/uicontext/components/RecordList.core.ts"
import { PickerSearch } from "./PropertyPickers.ts"
import { focusOpened, pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import { filterKey, NEW_ISSUE_KEY, ISSUE_LIST_KEYS } from "./issue/Keys.ts"
import { countIn, KeepWalk, walkFrom } from "./issue/Walk.ts"
import { filterOf, mineFilter, NONE, statusesOn } from "@kira/board/ChosenFilter"
import { onNewIssueAsked } from "./NewIssueAsked.ts"
import { onNarrow } from "./Narrow.ts"
import { failedToast } from "./Toasts.ts"
import { stillOpen } from "./StillOpen.ts"

const settings = (view: SavedView) => ({
	tab: view.tab,
	chosen: view.chosen,
	grouping: view.grouping ?? null,
	ordering: view.ordering ?? null,
	display: view.display ?? PLAIN_DISPLAY,
	layout: view.layout,
})

const IssuesPageMessage = UiSchema.TaggedEnum({
	ChoseTab: { tab: Schema.Literals(["all", "active", "backlog"]) },
	/** a pill of the Issues page: its address changes, and the page follows */
	ChosePill: { pill: Schema.Literals(["assigned", "created", "subscribed", "activity", "all"]) },
	/** the address names another filter than it did: a link, Back, or the list's own choice arriving */
	ChangedAddress: { chosen: Chosen },
	ViewChanged: { before: SavedView, layout: ViewLayout },
	ChangedComposer: { open: Schema.Boolean },
	ComposedInGroup: { group: Schema.String },
	UpdatedTitle: { title: Schema.String },
	UpdatedDescription: { description: Schema.String, caret: Schema.NullOr(Schema.Int) },
	PastedPictures: { pictures: Schema.Array(Schema.instanceOf(globalThis.File)) },
	/** a pasted picture went up, or didn't */
	AnsweredPicture: { answer: PictureAnswer },
	/** the caret moved in the new issue's description, or the list of what is named there did */
	MovedNaming: { at: NamingAt },
	/** one was taken from that list: its words are in the description, the caret after them */
	TookName: { description: Schema.String, caret: Schema.Int },
	EnteredNewTitle: {},
	OpenedPicker: { key: PickerKey },
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	PickedChoice: { value: Schema.String },
	/** a due day picked in the New issue form's date picker, or null when it was cleared */
	PickedDue: { day: Schema.NullOr(Day) },
	/** a pick in the New issue form's Templates menu */
	PickedTemplate: { value: Schema.String },
	/** the board's answer to a template kept or removed from it */
	AnsweredTemplate: { answer: TemplateAnswer },
	/** Undo on a removed template's notice */
	UndoneTemplate: { id: Schema.String, name: Schema.String },
	/** the board's answer to a label typed into the labels menu and made for the draft */
	AnsweredLabel: { answer: LabelAnswer },
	MakeRowLabel: { label: Schema.String, items: Schema.Array(Schema.String) },
	MadeRowLabel: { answer: LabelAnswer, items: Schema.Array(Schema.String) },
	SubmittedNewIssue: {},
	PickedThen: { then: Then },
	Discarded: {},
	CreatedIssue: {
		id: Schema.String,
		number: Schema.Int,
		title: Schema.String,
		/** the labels the issue was answered with */
		labels: Schema.Array(Schema.String),
	},
	/** the picked labels, put on an issue that was filed without them; why not, or null */
	LabelsPut: { key: Schema.String, reason: Schema.NullOr(Schema.String) },
	FailedCreateIssue: { reason: Schema.String },
	/** the rows just filed have stood out long enough: they look as the others do again */
	FreshFaded: {},
	/** Open on a filed issue's notice: its key */
	OpenedFiled: { key: Schema.String },
	/** a row dropped before another (null: last) in the manual order, and why that did not come of it */
	RequestedReorder: { item: Schema.String, before: Schema.NullOr(Schema.String) },
	ReorderSettled: { reason: Schema.NullOr(Schema.String) },
	/** a copy of an issue was made, or why it was not */
	CopiedIssue: { id: Schema.String, number: Schema.Int, title: Schema.String },
	FailedCopy: { reason: Schema.String },
	RequestedEdits: {
		edits: Schema.Array(
			Schema.Struct({
				request: Schema.String,
				item: Schema.String,
				key: Schema.String,
				value: Value,
			}),
		),
	},
	RequestedAction: { action: Schema.String, items: Schema.Array(Schema.String) },
	/** a row's menu opened, for that issue or for every selected one */
	OpenedRowMenu: { items: Schema.Array(Schema.String) },
	/** a favorite put on or taken off from a row's menu: why not, or null */
	StarSettled: { reason: Schema.NullOr(Schema.String) },
	ClosedPalette: {},
	TypedPalette: { query: Schema.String },
	MovedPalette: { highlight: Schema.Int },
	ChosePalette: { id: Schema.String },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
	EditSettled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	/** how each issue of a change to many ended; an archive's notice with Undo once all have answered */
	ManySettled: {
		settled: Schema.Array(
			Schema.Struct({ request: Schema.String, reason: Schema.NullOr(Schema.String) }),
		),
		archived: Schema.Boolean,
	},
	/** Undo, on the notice of issues just archived */
	UndoneArchive: { issues: Schema.Array(Schema.Struct({ id: Schema.String, number: Schema.Int })) },
	RequestedMore: {},
	RetriedMore: {},
	/** a row is being opened, among the rows shown: its page goes on to the others */
	OpenedIssue: { item: Schema.String, among: Schema.Array(Schema.String) },
	OpenedFilter: {},
	/** a chip's value was pressed: the menu opens on that field */
	OpenedFilterField: { field: FilterField },
	ClosedFilter: {},
	TypedFilter: { query: Schema.String },
	PickedFilter: { value: Schema.String },
	RemovedFilter: { field: FilterField },
	/** every filter taken off at once: the way back from a list they leave empty */
	ClearedFilters: {},
	ChoseLayout: { layout: ViewLayout },
	ChoseGrouping: { value: Schema.String },
	ChoseOrdering: { value: Schema.String },
	ChoseSubGrouping: { value: Schema.String },
	/** sub-issues, or groups with no rows, shown or left out */
	/** Display's Download as CSV, and what came of it */
	AskedCsv: {},
	CsvSaved: { reason: Schema.NullOr(Schema.String) },
	ToggledShown: { key: Schema.Literals(["subIssues", "emptyGroups"]) },
	/** a property pressed off or on in Display: the rows show it or leave it out */
	ToggledProperty: { key: Schema.String },
	/** what this browser kept of the Display choices, read as the page opens */
	ReadDisplay: { kept: Schema.NullOr(DisplayKept) },
	/** a group or a parent of the list was folded or unfolded: these are the folded ones */
	Folded: { folded: Schema.Array(Schema.String) },
	/** the window turned as narrow as the frame's phone layout, or wide again */
	ChangedWidth: { narrow: Schema.Boolean },
})

/** The outcomes with the answer to one request put in its place: kept, or refused for a reason. */
const answered = (
	outcomes: ReadonlyArray<Outcome>,
	request: string,
	reason: string | null,
): ReadonlyArray<Outcome> =>
	outcomes.map((outcome) =>
		outcome.request !== request
			? outcome
			: reason === null
				? accepted(request)
				: refused(request, reason),
	)

/**
 * What to say of the last change made to several issues at once, when the board refused any of
 * it: how many were not changed, and why. Null when the last thing done was not such a change,
 * is still on its way, or was all kept. The list says a refusal of an edit made in it; a change
 * from the actions is not the list's, so the page says it.
 */
export const bulkRefusal = (outcomes: ReadonlyArray<Outcome>): string | null => {
	const batch = /^bulk:.*:(\d+)$/u.exec(outcomes.at(-1)?.request ?? "")?.[1]
	if (batch === undefined) {
		return null
	}
	const made = outcomes.filter((outcome) =>
		new RegExp(`^bulk:.*:${batch}$`, "u").test(outcome.request),
	)
	const refusedOnes = made.flatMap((outcome) =>
		outcome._tag === "Refused" ? [outcome.reason] : [],
	)
	const first = refusedOnes[0]
	if (first === undefined || made.some((outcome) => outcome._tag === "Pending")) {
		return null
	}
	const count =
		made.length === 1
			? "This issue was not changed."
			: `${refusedOnes.length} of ${made.length} issues were not changed.`
	return refusedOnes.every((reason) => reason === first)
		? `${count} ${first}`
		: `${count} The first: ${first}`
}

// only Triage shows them: they bring an automation's whole form
const TriageRules = lazyPage("TriageRules", () =>
	import("./TriageRules.ts").then((module) => module.TriageRules),
)

/** How long the row of an issue just filed stays tinted before it fades back, in milliseconds. */
const FRESH_FOR = 5000

/** While rows are marked as just filed: a few seconds after the newest, they are let go. */
const freshFades = <M>(fresh: ReadonlyArray<string>, faded: () => M) =>
	fresh.length === 0
		? []
		: [
				Subscription.make("fresh", fresh.join(" "), () =>
					Stream.fromEffect(Effect.sleep(`${FRESH_FOR} millis`)).pipe(Stream.map(faded)),
				),
			]

const fileIssue = (draft: Writing) => {
	return FileIssue.make({
		issue: newIssueOf(draft),
	}).pipe(
		Command.match({
			onSuccess: (issue) =>
				IssuesPageMessage.CreatedIssue({
					id: issue.id,
					number: issue.number,
					title: issue.title,
					labels: issue.labels,
				}),
			onFailure: (failure) =>
				IssuesPageMessage.FailedCreateIssue({ reason: filingFailure(failure) }),
		}),
	)
}

type Tab = "all" | "active" | "backlog"

/** The pills of the Issues page, in order: what is mine in four ways, then the workspace's whole list. */
const PILLS: ReadonlyArray<{ readonly pill: MineTab | "all"; readonly label: string }> = [
	{ pill: "assigned", label: "Assigned" },
	{ pill: "created", label: "Created" },
	{ pill: "subscribed", label: "Subscribed" },
	{ pill: "activity", label: "Activity" },
	{ pill: "all", label: "All" },
]

const TABS: ReadonlyArray<{ readonly tab: Tab; readonly label: string }> = [
	{ tab: "all", label: "All issues" },
	{ tab: "active", label: "Active" },
	{ tab: "backlog", label: "Backlog" },
]

/** Whether the page shows a board: Triage is always a list. */
const onBoard = (list: IssueList, layout: ViewLayout) => layout === "board" && list !== "triage"

/** Whether the page shows a month by due day: Triage is always a list. */
const onCalendar = (list: IssueList, layout: ViewLayout) =>
	layout === "calendar" && list !== "triage"

/** Which issues the page lists: a project's, or every one. */
const within = (project: string | null) => (project === null ? {} : { project })

/** The lists the page shows: every issue, the ones assigned to me, or triage. */
const IssueList = Schema.Literals(["all", "mine", "triage"])
type IssueList = typeof IssueList.Type

/** What an empty list says: a board with issues still has lists with none. */
const EMPTY = {
	all: {
		title: "No issues yet",
		hint: "An issue is one piece of work: file the first.",
		create: "New issue",
	},
	project: {
		title: "No issues in this project yet",
		hint: "File the first one for it.",
		create: "New issue",
	},
	mine: { title: "Nothing is assigned to you", hint: "Issues assigned to you show here." },
	triage: {
		title: "Nothing to triage",
		hint: "Issues filed here wait for a yes or a no.",
	},
	/** any list, saved view or not, once a filter leaves nothing: the way back is Clear filters */
	filtered: { title: "No issues match these filters." },
} as const

/**
 * Which words an empty list says: a filter that leaves nothing says so, whatever the list;
 * otherwise the list's own words, and the first-run ones only on a list with nothing to narrow.
 */
const emptyOf = (list: IssueList, project: string | null, chosen: Chosen) =>
	anyChosen(chosen) ? "filtered" : project === null ? list : "project"

const TITLES: Record<IssueList, string> = { all: "Issues", mine: "Issues", triage: "Triage" }

/** What Triage is, said at its top for someone who meets it first. */
export const TRIAGE_SAYS = "New issues wait here until someone accepts them."

/**
 * The filter a list reads with, before its tab: undefined while "mine" waits
 * to know who I am.
 */
const listFilter = (
	props: {
		readonly project: string | null
		readonly list: IssueList
		readonly mine?: MineTab | undefined
	},
	me: AsyncResult.AsyncResult<{ readonly email: string }, unknown>,
	chosen: Chosen,
	/** Display's "Sub-issues", off: only the issues that are nobody's sub-issue, unless a parent was asked for */
	subIssues = true,
): IssueFilter | undefined => {
	// what the reader chose narrows the list; what the list itself is (a project, mine, triage) holds
	const base = {
		...filterOf(chosen, new Date()),
		...within(props.project),
		...(subIssues || chosen.parent.length > 0 ? {} : { parent: null }),
	}
	switch (props.list) {
		case "all":
			return base
		case "triage":
			return { ...base, statuses: ["triage"] }
		case "mine": {
			if (!AsyncResult.isSuccess(me)) {
				return undefined
			}
			return { ...base, ...mineFilter(props.mine ?? "assigned", me.value.email) }
		}
	}
}

/** What the page shows, undefined until it is known: who I am for "mine", and the kept Display. */
const filterShown = ({
	props,
	model,
	queries,
}: {
	readonly props: Parameters<typeof listFilter>[0]
	readonly model: {
		readonly display: "unread" | "read"
		readonly chosen: Chosen
		readonly subIssues: boolean
	}
	readonly queries: { readonly me: Parameters<typeof listFilter>[1] }
}) =>
	model.display === "unread"
		? undefined
		: listFilter(props, queries.me, model.chosen, model.subIssues)

/** What the list is read by, its tab with it: undefined while the page does not know what it shows. */
const readBy = (page: {
	readonly props: Parameters<typeof listFilter>[0]
	readonly model: {
		readonly display: "unread" | "read"
		readonly tab: "all" | "active" | "backlog"
		readonly chosen: Chosen
		readonly subIssues: boolean
		readonly grouping: ViewGrouping | null
		readonly ordering: ViewOrdering | null
	}
	readonly queries: { readonly me: Parameters<typeof listFilter>[1] }
}) => {
	const { props, model } = page
	const filter = filterShown(page)
	// triage is one status, oldest first; the other lists take the tab's statuses
	const statuses =
		props.list === "triage" || props.list === "mine"
			? filter?.statuses
			: statusesOn(model.tab, filter?.statuses)
	return filter === undefined
		? undefined
		: {
				...(props.list === "triage"
					? { order: "oldest" as const }
					: readOf(model.grouping, model.ordering)),
				filter: { ...filter, ...(statuses === undefined ? {} : { statuses }) },
			}
}

const styles = stylex.create({
	/** Triage's one line on what it is, where the other lists keep their views */
	says: { margin: 0, paddingInline: 4, color: color.muted, fontSize: font.base },

	list: {
		flexGrow: 1,
		minHeight: 0,
		display: "flex",
		flexDirection: "column",
	},
})

/** The issues the person has as favorites, by id. */
const starredIssues = (stars: Parameters<typeof starredOf>[0]): ReadonlySet<string> =>
	new Set(starredOf(stars).flatMap((star) => (star.type === "issue" ? [star.id] : [])))

/** The labels an edit of the labels field asks for; nothing when its value is not a list of them. */
const labelIds = (value: Value): ReadonlyArray<string> | undefined =>
	value === null
		? []
		: Array.isArray(value)
			? value.filter((each): each is string => typeof each === "string")
			: undefined

const IssuesPageShown = Html.component({
	name: "IssuesPage",
	// the pieces' words: kira's, from the shell; and its time, for what an SLA leaves
	reads: {
		looking: lookingSource,
		locale: localeSource,
		now: nowSource,
	},
	/** The project whose issues to list, or null for every issue. */
	props: Schema.Struct({
		project: Schema.NullOr(Schema.String),
		list: IssueList,
		/** from the address (`?tab=created`): which of the personal page's pills is lit; Assigned when left out */
		mine: Schema.optional(Schema.Literals(MINE_TABS)),
		/** from the address (`?view=board`), so a link and a reload keep it */
		layout: ViewLayout,
		/** the tab's title of what is open over this list by its own address, as Settings is */
		over: Schema.optional(Schema.String),
		/** the list's own name, a saved view's: its heading and tab title in place of the list's */
		named: Schema.optional(Schema.String),
		/**
		 * the filter in the address (`?status=todo`): the list starts with it and follows it. Left out
		 * where the address has no say: Triage's, and Settings' over this list
		 */
		chosen: Schema.optional(Chosen),
		/** the saved view this page shows: the list starts as it was saved */
		view: Schema.optional(SavedView),
	}),
	model: Schema.Struct({
		tab: Schema.Literals(["all", "active", "backlog"]),
		viewConflict: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		draft: DraftSchema,
		/** how many times pictures were pasted into its description: tells one paste's uploads from another's */
		pastes: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
		fresh: Schema.Array(Schema.String),
		outcomes: Schema.Array(Outcome),
		palette: Schema.NullOr(PaletteState),
		/** the issues a row's menu was last opened for: its entries are the ones for them */
		menuFor: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		chosen: Chosen,
		filterMenu: FilterMenu,
		/**
		 * Whether this browser's kept Display has been read: nothing is asked of the board before, or
		 * the list would be read once as it starts and again as its person left it
		 */
		display: Schema.Literals(["unread", "read"]).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed("read" as const)),
		),
		/** how the rows show: null is the list's own (by status; by priority, then number) */
		grouping: Schema.NullOr(ViewGrouping),
		ordering: Schema.NullOr(ViewOrdering),
		/** a second grouping inside each group; a list that shows sub-issues; groups kept with no rows */
		subGrouping: Schema.NullOr(ViewGrouping).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		subIssues: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
		emptyGroups: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** the groups and parents folded in the list, kept by this browser as Display is */
		folded: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** the properties pressed off in Display, on this page only */
		hidden: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** the frame is narrow: the toolbar's Filter and Display are icons (Narrow.ts) */
		narrow: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	}),
	message: IssuesPageMessage,
	// a row filed before the page was left is not new when it comes back
	restore: (model) => ({ ...model, draft: draftAtRest(model.draft), fresh: [] }),
	queries: {
		preferences: ownKeysQuery,
		me: { query: GetMe, args: () => ({}) },
		// what an "@" or "#" in a new issue's description names
		mentioned: {
			query: Issues,
			args: ({ model }) => issuesNamed(namingIn(model.draft)?.query ?? null),
			debounce: "150 millis",
		},
		docs: {
			query: Docs,
			args: ({ model }) => docsNamed(namingIn(model.draft)?.query ?? null),
		},
		// what the New issue form's parent picker offers: issues whose title or key holds what was typed
		candidates: {
			query: Issues,
			args: ({ model }) =>
				model.draft._tag === "Writing" && model.draft.picker?.key === "parent"
					? { filter: { text: model.draft.picker.query }, order: "newest" as const }
					: undefined,
		},
		// the workspace's templates, read while the New issue form is open
		templates: {
			query: IssueTemplatesOf,
			args: ({ model }) => (draftShown(model.draft) ? {} : undefined),
		},
		// A page at a time, in the order the list shows them: more as the reader scrolls.
		issues: {
			query: Issues,
			// the board reads its own columns, the calendar its own month
			args: (page) =>
				onBoard(page.props.list, page.props.layout) ||
				onCalendar(page.props.list, page.props.layout)
					? undefined
					: readBy(page),
		},
		// What each group's header says: the list holds only its first pages.
		counts: {
			query: IssueCounts,
			args: ({ props, model, queries }) => {
				const filter = filterShown({ props, model, queries })
				return filter === undefined ? undefined : { filter }
			},
		},
		detail: {
			query: ProjectGet,
			args: ({ props }) => (props.project === null ? undefined : { id: props.project }),
		},
		projects: { query: Projects, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		// the faces of the ones made in kira
		hosted: { query: HostedBots, args: () => ({}) },
		labels: { query: LabelsOf, args: () => ALL_LABELS },
		// every project's milestones: the groups of a list grouped by milestone
		milestones: { query: MilestonesOf, args: () => ({}) },
		cycles: { query: CyclesOf, args: () => ({}) },
		stars: { query: StarsOf, args: () => ({}) },
	},
}).make({
	init: ($) =>
		$.set({
			tab: $.props.view?.tab ?? ("all" as const),
			viewConflict: false,
			draft: closedDraft,
			pastes: 0,
			fresh: [],
			outcomes: [],
			palette: null,
			menuFor: [],
			chosen: $.props.view?.chosen ?? $.props.chosen ?? nothingChosen,
			filterMenu: null,
			// a saved view has its own
			display: $.props.view === undefined ? "unread" : "read",
			grouping: $.props.view?.grouping ?? null,
			ordering: $.props.view?.ordering ?? null,
			subGrouping: $.props.view?.display?.subGrouping ?? null,
			subIssues: $.props.view?.display?.subIssues ?? true,
			emptyGroups: $.props.view?.display?.emptyGroups ?? false,
			hidden: $.props.view?.display?.hidden ?? [],
			folded: [],
			narrow: false,
		}).run(
			ReadDisplay.make({}).pipe(Command.map((kept) => IssuesPageMessage.ReadDisplay({ kept }))),
		),
	onPropsChange: (props, previous) => {
		if (props.view !== undefined && previous.view !== undefined) {
			return differences(previous.view, settings(props.view)).length === 0
				? undefined
				: IssuesPageMessage.ViewChanged({ before: previous.view, layout: previous.layout })
		}
		return props.view !== undefined ||
			props.chosen === undefined ||
			(previous.chosen !== undefined && sameFilter(props.chosen, previous.chosen))
			? undefined
			: IssuesPageMessage.ChangedAddress({ chosen: props.chosen })
	},
	subscriptions: ($) => [
		onNarrow((narrow) => IssuesPageMessage.ChangedWidth({ narrow })),
		$.model.palette !== null &&
			accessOf($.queries.me, $.queries.people) !== "member" &&
			Subscription.make("close-actions", "", () =>
				Stream.succeed(IssuesPageMessage.ClosedPalette()),
			),
		// C starts a new issue in the list's own dialog, which marks the row it files; not where the
		// list only stands behind another page (an issue, Settings), whose C is the shell's
		...($.props.over === undefined &&
		!AsyncResult.isInitial($.queries.preferences) &&
		($.props.project === null || AsyncResult.isSuccess($.queries.detail))
			? [
					pageKeys(
						ownPresses(ownKeysOf($), [
							{ ...NEW_ISSUE_KEY, message: IssuesPageMessage.ChangedComposer({ open: true }) },
							...fileFromAnywhere($.model.draft, IssuesPageMessage.SubmittedNewIssue()),
							// F opens the Filter menu at its fields, as a press on Filter does
							...ISSUE_LIST_KEYS.map(({ id, key }) => ({
								id,
								key,
								message: IssuesPageMessage.OpenedFilter(),
							})),
						]),
					),
					// Open on a filed issue's notice, heard where this list files them, as C is
					onOpenFiled((key) => IssuesPageMessage.OpenedFiled({ key })),
					onUndoTemplate((id, name) => IssuesPageMessage.UndoneTemplate({ id, name })),
					// Undo on the notice of an archive made here
					onUndoArchive((issues) => IssuesPageMessage.UndoneArchive({ issues })),
					// Search's New issue: as C
					onNewIssueAsked(IssuesPageMessage.ChangedComposer({ open: true })),
				]
			: []),
		// the row just filed is tinted, then let go: the list fades it back
		...freshFades($.model.fresh, () => IssuesPageMessage.FreshFaded()),
	],
	update: ($, message) => {
		const inProject = $.props.project
		const loaded = () => loadedIssues($.queries.issues)
		const people = () => peopleOf($.queries.people)
		const me = () => (AsyncResult.isSuccess($.queries.me) ? $.queries.me.value : undefined)
		const selectedIssues = (items: ReadonlyArray<string>) =>
			loaded().filter((issue) => items.includes(issue.id))
		const bulkRequest = (id: string) => `bulk:${id}:${$.model.outcomes.length}`
		const focusPalette = HtmlCommand.focus(PaletteField, () => Component.noop)
		const palette = (part: Partial<PaletteStateType>) =>
			$.evolve({ palette: (p) => (p === null ? null : { ...p, ...part }) })
		/** runs a command of the palette's, or the same one from a row's menu, on these issues */
		const carriedOut = (
			does: Exclude<PaletteEntry["does"], { readonly step: unknown }>,
			items: ReadonlyArray<string>,
		) => {
			const runs = paletteRuns(
				does,
				// named by the row and by how many edits this page has made: the list of outcomes only grows
				selectedIssues(items).map((shown) => ({
					shown,
					request: bulkRequest(shown.id),
				})),
				prefixShown($.queries.me),
			)
			return $.evolve({
				palette: null,
				outcomes: (o) => [...o, ...runs.flatMap(({ requests }) => requests.map(pending))],
			}).run(...runs.map(({ run }) => run))
		}
		/** a pick of the page's own entries in a row's menu, for the issues it was open on */
		const fromRowMenu = (action: string, items: ReadonlyArray<string>) => {
			const issues = selectedIssues(items)
			const pick = Option.getOrUndefined(rowPick(action, issues, starredIssues($.queries.stars)))
			switch (pick?._tag) {
				case undefined:
					return $.model
				case "Command":
					return carriedOut(pick.does, items)
				case "Star":
					return $.run(
						...issues.map(({ id }) =>
							SetStar.make({ type: "issue", id, on: pick.on }).pipe(
								settledAs((reason) => IssuesPageMessage.StarSettled({ reason })),
							),
						),
					)
				case "Copy":
					return $.run(
						...issues.slice(0, 1).map(({ id }) =>
							CopyIssue.make({ from: id }).pipe(
								Command.match({
									onSuccess: (issue) =>
										IssuesPageMessage.CopiedIssue({
											id: issue.id,
											number: issue.number,
											title: issue.title,
										}),
									onFailure: (failure) =>
										IssuesPageMessage.FailedCopy({ reason: failureText(failure) }),
								}),
							),
						),
					)
				case "OpenTab":
					return $.run(
						...issues
							.slice(0, 1)
							.map((issue) => OpenTab.make({ href: issueHref(prefixShown($.queries.me), issue) })),
					)
			}
		}
		const draft = (change: (d: Writing) => Writing) =>
			$.evolve({ draft: (d) => (d._tag === "Writing" ? change(d) : d) })
		// the dialog opens with the caret in its title, in this same turn (`focusOpened`); a group's own
		// New issue files in that group's status, kept text or not
		const opens = (fresh: Writing, status?: StatusType) => {
			const opened = $.evolve({
				draft: (d) => {
					const { chosen } = $.model
					// the one milestone or cycle the list is narrowed to, where it is one and not "is not"
					const only = (field: "milestone" | "cycle") => {
						const [value] = chosen[field]
						return value === undefined || value === NONE || isNot(chosen, field) ? null : value
					}
					const next = openDraft(d, {
						...fresh,
						milestone: inProject === null ? fresh.milestone : only("milestone"),
						cycle: only("cycle"),
					})
					return status !== undefined && next._tag === "Writing" ? { ...next, status } : next
				},
			})
			return draftShown($.model.draft) ? opened : opened.run(focusOpened(NewIssueTitle))
		}
		/**
		 * The list's address for a layout and a filter, put in place of the one there: replaced, never
		 * pushed, so choosing filters leaves one step in the history. A saved view keeps its own
		 * address, with only the layout riding on it.
		 */
		const addressed = (layout: ViewLayout, chosen: Chosen) => {
			const search: ListSearch & {
				readonly view?: (typeof LAYOUTS_IN_ADDRESS)[number]
				readonly tab?: MineTab
			} = {
				...(layout === "list" ? {} : { view: layout }),
				...($.props.mine !== undefined && $.props.mine !== "assigned" ? { tab: $.props.mine } : {}),
				...searchOf(chosen),
			}
			const { project, list, view } = $.props
			return Router.replace(
				AppRoute,
				view !== undefined
					? AppRoute.View({ params: { id: view.id }, search: { layout } })
					: project !== null
						? AppRoute.ProjectIssues({ params: { id: project }, search })
						: list === "mine"
							? AppRoute.MyIssues({ search })
							: list === "triage"
								? AppRoute.Triage()
								: AppRoute.Issues({ search }),
			).pipe(Command.asNoop)
		}
		const readdress = (layout: ViewLayout, chosen: Chosen) => $.run(addressed(layout, chosen))
		// a Display choice, kept by this browser for every list
		const kept = (change: Partial<DisplayKept>) => {
			const next = {
				hidden: $.model.hidden,
				grouping: $.model.grouping,
				ordering: $.model.ordering,
				subGrouping: $.model.subGrouping,
				subIssues: $.model.subIssues,
				emptyGroups: $.model.emptyGroups,
				folded: $.model.folded,
				...change,
			}
			const evolved = $.evolve(change)
			return $.props.view === undefined
				? evolved.run(KeepDisplay.make({ kept: next }).pipe(Command.asNoop))
				: evolved
		}
		return IssuesPageMessage.match(message, {
			ViewChanged: ({ before, layout }) => {
				const view = $.props.view
				if (view === undefined) {
					return $.model
				}
				const { tab, chosen, grouping, ordering, hidden, subGrouping, subIssues, emptyGroups } =
					$.model
				const local = {
					tab,
					chosen,
					grouping,
					ordering,
					display: { hidden, subGrouping, subIssues, emptyGroups },
				}
				if (differences(view, { ...local, layout: $.props.layout }).length === 0) {
					return $.evolve({ viewConflict: false })
				}
				if (differences(before, { ...local, layout }).length !== 0) {
					return $.evolve({ viewConflict: true })
				}
				const next = settings(view)
				return $.evolve({
					tab: next.tab,
					chosen: next.chosen,
					grouping: next.grouping,
					ordering: next.ordering,
					...next.display,
					viewConflict: false,
				})
			},
			ChoseTab: ({ tab }) => $.evolve({ tab }),
			ChosePill: ({ pill }) =>
				$.run(
					Router.push(
						AppRoute,
						pill === "all"
							? AppRoute.Issues({ search: searchOf($.model.chosen) })
							: AppRoute.MyIssues({
									search: {
										...(pill === "assigned" ? {} : { tab: pill }),
										...searchOf($.model.chosen),
									},
								}),
					).pipe(Command.asNoop),
				),
			// a choice made here is in the list already when its address comes back, its menu still open
			ChangedAddress: ({ chosen }) =>
				sameFilter(chosen, $.model.chosen) ? $.model : $.evolve({ chosen, filterMenu: null }),
			// the layout lives in the address: choosing one replaces it, and the page follows
			ChoseLayout: ({ layout }) => readdress(layout, $.model.chosen),
			// a saved view has its own display: what a person picks on it is not kept for the lists
			ChoseGrouping: ({ value }) => kept({ grouping: groupingOf(value) ?? null }),
			ChoseOrdering: ({ value }) => kept({ ordering: orderingOf(value) ?? null }),
			ChoseSubGrouping: ({ value }) => kept({ subGrouping: groupingOf(value) ?? null }),
			AskedCsv: () => {
				const read = readBy($)
				return read === undefined
					? $.model
					: $.run(
							DownloadIssues.make({
								...read,
								name:
									$.props.named ??
									projectsOf($.queries.projects).find(({ id }) => id === $.props.project)?.title ??
									"Issues",
								hidden: $.model.hidden,
							}).pipe(
								Command.match({
									onSuccess: () => IssuesPageMessage.CsvSaved({ reason: null }),
									onFailure: (failure) =>
										IssuesPageMessage.CsvSaved({ reason: failureText(failure) }),
								}),
							),
						)
			},
			CsvSaved: ({ reason }) =>
				reason === null
					? $.model
					: $.send(
							ToastProvider,
							failedToast("issues-csv", "Couldn't download the issues", reason),
						),
			ToggledShown: ({ key }) =>
				key === "subIssues"
					? kept({ subIssues: !$.model.subIssues })
					: kept({ emptyGroups: !$.model.emptyGroups }),
			Folded: ({ folded }) => kept({ folded }),
			ToggledProperty: ({ key }) =>
				kept({
					hidden: $.model.hidden.includes(key)
						? $.model.hidden.filter((each) => each !== key)
						: [...$.model.hidden, key],
				}),
			ReadDisplay: ({ kept }) =>
				kept === null || $.props.view !== undefined
					? $.evolve({ display: "read" })
					: $.evolve({
							display: "read",
							hidden: kept.hidden,
							grouping: kept.grouping,
							ordering: kept.ordering,
							subGrouping: kept.subGrouping,
							subIssues: kept.subIssues,
							emptyGroups: kept.emptyGroups,
							folded: kept.folded,
						}),
			ChangedWidth: ({ narrow }) => $.evolve({ narrow }),
			FreshFaded: () => $.evolve({ fresh: [] }),
			OpenedFiled: ({ key }) => $.run(openFiled(key)),
			RequestedReorder: ({ item, before }) =>
				$.run(
					ReorderIssue.make({ id: item, before }).pipe(
						settledAs((reason) => IssuesPageMessage.ReorderSettled({ reason })),
					),
				),
			ReorderSettled: ({ reason }) =>
				reason === null
					? $.model
					: $.send(ToastProvider, failedToast("reorder", "Couldn't move it", reason)),
			CopiedIssue: ({ id, number, title }) =>
				$.send(
					ToastProvider,
					copiedToast(id, issueKey(prefixShown($.queries.me), { number }), title),
				),
			FailedCopy: ({ reason }) =>
				$.send(ToastProvider, failedToast("copy-issue", "Couldn't make a copy", reason)),
			OpenedFilter: () => $.evolve({ filterMenu: { step: "fields", query: "" } }),
			OpenedFilterField: ({ field }) => $.evolve({ filterMenu: { step: field, query: "" } }),
			ClosedFilter: () => $.evolve({ filterMenu: null }),
			TypedFilter: ({ query }) =>
				$.evolve({ filterMenu: (menu) => (menu === null ? null : { ...menu, query }) }),
			PickedFilter: ({ value }) => {
				const next = picked($.model.filterMenu, $.model.chosen, value)
				const moved = $.evolve({ filterMenu: next.menu, chosen: next.chosen })
				return next.chosen === $.model.chosen
					? moved
					: moved.run(addressed($.props.layout, next.chosen))
			},
			RemovedFilter: ({ field }) => {
				const chosen = withoutField($.model.chosen, field)
				return $.evolve({ chosen }).run(addressed($.props.layout, chosen))
			},
			ClearedFilters: () =>
				$.evolve({ chosen: nothingChosen }).run(addressed($.props.layout, nothingChosen)),
			// Triage's own New issue files in Triage, where its page says new issues wait
			ChangedComposer: ({ open }) =>
				!open || lookingOf($)
					? $.evolve({ draft: closeDraft })
					: $.props.list === "triage"
						? opens(writing("triage", inProject), "triage")
						: opens(writing("backlog", inProject)),
			// a group's own New issue: what was kept is taken up again, in that group's status
			ComposedInGroup: ({ group }) => {
				const decoded = Schema.decodeUnknownOption(Status)(group)
				const status = decoded._tag === "Some" ? decoded.value : "backlog"
				return opens(writing(status, inProject), status)
			},
			Discarded: () => $.evolve({ draft: discardDraft }),
			UpdatedTitle: ({ title }) => draft((d) => ({ ...d, title })),
			UpdatedDescription: ({ description, caret }) =>
				draft((d) => describedAs(d, description, caret)),
			PastedPictures: ({ pictures }) => {
				if ($.model.draft._tag !== "Writing") {
					return $.model
				}
				const pastes = $.model.pastes + 1
				const draft = picturesPasted($.model.draft, pastes, pictures)
				return $.evolve({ draft, pastes }).run(
					caretInDescription(draft.naming.caret ?? draft.description.length),
					...uploadPictures(pastes, pictures, (answer) =>
						IssuesPageMessage.AnsweredPicture({ answer }),
					),
				)
			},
			AnsweredPicture: ({ answer }) => $.evolve({ draft: (d) => pictureAnswered(d, answer) }),
			MovedNaming: ({ at }) => draft((d) => ({ ...d, naming: at })),
			TookName: ({ description, caret }) =>
				draft((d) => describedAs(d, description, caret)).run(caretInDescription(caret)),
			EnteredNewTitle: () => $.run(toDescription()),
			OpenedPicker: ({ key }) =>
				draft((d) => ({ ...d, picker: openPicker(key) })).run(focusOpened(PickerSearch)),
			ClosedPicker: () => draft((d) => ({ ...d, picker: closedPicker })),
			TypedQuery: ({ query }) =>
				draft((d) => ({ ...d, picker: d.picker === null ? null : { ...d.picker, query } })),
			PickedChoice: ({ value }) => {
				const d = $.model.draft
				if (d._tag !== "Writing") {
					return $.model
				}
				const picked = pick(d, value, labelsOf($.queries.labels), parentChoices($.queries))
				const drafted = $.evolve({ draft: picked.draft })
				return picked._tag === "Make"
					? drafted.run(
							makeLabel(picked.label, (answer) => IssuesPageMessage.AnsweredLabel({ answer })),
						)
					: drafted
			},
			PickedDue: ({ day }) => $.evolve({ draft: (d) => dueOn(d, day) }),
			PickedTemplate: ({ value }) => {
				const d = $.model.draft
				if (d._tag !== "Writing") {
					return $.model
				}
				const picked = pickTemplate(
					d,
					value,
					AsyncResult.isSuccess($.queries.templates) ? $.queries.templates.value : [],
					{ projects: liveProjectsOf($.queries.projects), labels: labelsOf($.queries.labels) },
					(answer) => IssuesPageMessage.AnsweredTemplate({ answer }),
				)
				return $.evolve({ draft: picked.draft }).run(...picked.commands)
			},
			AnsweredTemplate: ({ answer }) => $.send(ToastProvider, templateToast(answer)),
			UndoneTemplate: ({ id, name }) =>
				$.run(
					restoreTemplate(id, name, (answer) => IssuesPageMessage.AnsweredTemplate({ answer })),
				),
			AnsweredLabel: ({ answer }) => $.evolve({ draft: (d) => labelAnswered(d, answer) }),
			PickedThen: ({ then }) =>
				$.evolve({ draft: (d) => (d._tag === "Writing" ? { ...d, then } : d) }),
			SubmittedNewIssue: () => {
				const d = fileable($.model.draft)
				if (d === undefined) {
					return $.model
				}
				return $.evolve({ draft: savingOf(d) }).run(fileIssue(d))
			},
			CreatedIssue: ({ id, number, title, labels }) => {
				const key = issueKey(prefixShown($.queries.me), { number })
				const picked = $.model.draft._tag === "Saving" ? $.model.draft.labels : []
				// the row stays marked, as a new project's does, so it can be found once the toast is
				// gone; only the newest
				const told = $.evolve({ draft: afterFiled, fresh: [id] }).send(
					ToastProvider,
					filedToast(id, key, title),
				)
				// with Create more on, the caret is back in the title, for the next one
				const again = writesMore($.model.draft) ? told.run(focusOpened(NewIssueTitle)) : told
				const filed = repeatsNext($.model.draft) ? again.run(askRepeat(id, title)) : again
				// filed without the labels picked: they go on now, or it says so
				return labelsMissed(picked, labels)
					? filed.run(
							putPickedLabels({ id, number, labels }, picked, (reason) =>
								IssuesPageMessage.LabelsPut({ key, reason }),
							),
						)
					: filed
			},
			LabelsPut: ({ key, reason }) =>
				reason === null
					? $.model
					: $.send(
							ToastProvider,
							failedToast(`labels:${key}`, `Filed ${key} without its labels`, reason),
						),
			FailedCreateIssue: ({ reason }) =>
				$.evolve({
					draft: (d) => (d._tag === "Saving" ? writingAgain(d, reason) : d),
				}),
			RequestedAction: ({ action, items }) => {
				const copy = copyOfAction(action)
				return action === "actions"
					? $.evolve({ palette: openPalette(items) }).run(focusPalette)
					: copy !== undefined
						? carriedOut({ copy }, items)
						: fromRowMenu(action, items)
			},
			OpenedRowMenu: ({ items }) => $.evolve({ menuFor: items }),
			StarSettled: ({ reason }) =>
				reason === null ? $.model : $.send(ToastProvider, failedToast("star", reason)),
			ClosedPalette: () => $.evolve({ palette: null }),
			CopySettled: ({ title, copied }) =>
				$.send(
					ToastProvider,
					showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
				),
			TypedPalette: ({ query }) => palette({ query, highlight: 0 }),
			MovedPalette: ({ highlight }) => palette({ highlight }),
			ChosePalette: ({ id }) => {
				const open = $.model.palette
				if (open === null) {
					return $.model
				}
				const entry = paletteEntries(
					open,
					selectedIssues(open.items),
					people(),
					me(),
					liveProjectsOf($.queries.projects),
					labelsOf($.queries.labels),
					botsOf($.queries.bots, $.queries.hosted),
					Option.getOrElse(stillOpen($.queries.cycles), () => []),
				).find((e) => e.id === id)
				if (entry === undefined) {
					return $.model
				}
				if ("step" in entry.does) {
					return palette({ step: entry.does.step, query: "", highlight: 0 }).run(focusPalette)
				}
				return carriedOut(entry.does, open.items)
			},
			MakeRowLabel: ({ label, items }) =>
				$.run(
					makeLabel({ name: label, color: nextLabelColor(labelsOf($.queries.labels)) }, (answer) =>
						IssuesPageMessage.MadeRowLabel({ answer, items }),
					),
				),
			MadeRowLabel: ({ answer, items }) =>
				answer._tag === "Kept"
					? carriedOut({ label: answer.id }, items)
					: $.send(ToastProvider, failedToast("new-label", answer.reason)),
			RequestedEdits: ({ edits }) => {
				const outcomes: Array<Outcome> = []
				const relabels: Array<ReturnType<typeof setIssueLabels>> = []
				const changes: Array<ManyEdit> = []
				for (const { request, item, key, value } of edits) {
					const change = changeOf(key, value)
					const labels = key === "labels" ? labelIds(value) : undefined
					const shown = loaded().find((issue) => issue.id === item)
					if (change === undefined && labels === undefined) {
						outcomes.push(refused(request, "That value can't be set here."))
					} else if (shown === undefined) {
						outcomes.push(refused(request, REFUSALS.NotFound))
					} else {
						outcomes.push(pending(request))
						if (labels !== undefined) {
							relabels.push(setIssueLabels(request, shown, labels))
						} else {
							const { field, to } = fieldOf(change ?? {})
							const { id, number } = shown
							changes.push({ request, id, number, field, was: shown[field], to })
						}
					}
				}
				// one act, one change: a single undo takes it back from every issue
				return $.evolve({ outcomes: (o) => [...o, ...outcomes] }).run(
					...relabels,
					...together(changes, false).map(({ run }) => run),
				)
			},
			RequestedMore: () =>
				hasMoreIssues($.queries.issues) ? $.set($.model).loadMore("issues") : $.model,
			RetriedMore: () => $.set($.model).loadMore("issues"),
			OpenedIssue: ({ item, among }) => {
				const read = readBy($)
				return $.run(
					KeepWalk.make({
						walk: walkFrom(item, among, loaded(), {
							more: hasMoreIssues($.queries.issues),
							...(read === undefined
								? {}
								: { ...countIn($.queries.counts, read.filter.statuses), list: read }),
						}),
					}).pipe(Command.asNoop),
				)
			},
			EditSettled: ({ request, reason }) =>
				$.evolve({ outcomes: (o) => answered(o, request, reason) }),
			ManySettled: ({ settled, archived: archiving }) => {
				const outcomes = settled.reduce(
					(each, { request, reason }) => answered(each, request, reason),
					$.model.outcomes,
				)
				const last = settled.at(-1)?.request
				const archived =
					!archiving || last === undefined
						? []
						: loadedIssues($.queries.issues).filter(({ id }) =>
								archivedOnce(outcomes, last).includes(id),
							)
				const [first] = archived
				const kept = $.evolve({ outcomes: () => outcomes })
				return first === undefined
					? kept
					: kept.send(
							ToastProvider,
							archivedToast(archived, issueKey(prefixShown($.queries.me), first)),
						)
			},
			UndoneArchive: ({ issues }) => {
				const edits = issues.map(({ id, number }) => ({
					request: bulkRequest(id),
					id,
					number,
					field: "archived" as const,
					was: true,
					to: false,
				}))
				return $.evolve({
					outcomes: (o) => [...o, ...edits.map(({ request }) => pending(request))],
				}).run(...together(edits, false).map(({ run }) => run))
			},
		})
	},
	head: ({ props, queries }) => [
		Head.title(
			props.over !== undefined
				? props.over
				: props.project === null
					? (props.named ?? TITLES[props.list])
					: `${projectsOf(queries.projects).find((p) => p.id === props.project)?.title ?? "Project"} · Issues`,
		),
	],
	view: keptDrawn((h, model) => {
		// Rows and shortcuts load together. A key can mean a different action until both arrive.
		if (AsyncResult.isInitial(h.queries.preferences)) {
			return PageLoading(h, "issues", LoadingShape.List())
		}
		const looking = lookingOf(h)
		const inProject = h.props.project
		const project = AsyncResult.isSuccess(h.queries.detail)
			? h.queries.detail.value.project
			: undefined
		if (inProject !== null && project === undefined) {
			return projectUnavailable(h, h.queries.detail)
		}
		const projects = liveProjectsOf(h.queries.projects)
		const boardFilter = filterShown({ props: h.props, model, queries: h.queries })
		// the list's saved views: on a narrow frame its icon alone
		const savedViews = (trigger: "menu" | "save" = "menu") =>
			SavedViews(h, {
				key: trigger === "save" ? "save-view" : "saved-views",
				props: {
					home:
						h.props.project ??
						(h.props.list === "mine" ? mineHome(h.props.mine ?? "assigned") : "all"),
					current: h.props.view ?? null,
					conflict: model.viewConflict,
					tab: model.tab,
					chosen: model.chosen,
					layout: h.props.layout,
					grouping: model.grouping,
					ordering: model.ordering,
					display: {
						hidden: model.hidden,
						subGrouping: model.subGrouping,
						subIssues: model.subIssues,
						emptyGroups: model.emptyGroups,
					},
					...(trigger === "save" ? { trigger } : model.narrow ? { iconOnly: true } : {}),
				},
			})
		const issues = loadedIssues(h.queries.issues)
		const moreFailed =
			AsyncResult.isSuccess(h.queries.issues) && h.queries.issues.value.more._tag === "Failed"
		const cycles = AsyncResult.isSuccess(h.queries.cycles) ? h.queries.cycles.value : []
		// what the filter reads its fields and values from: the menu and the chips both
		const filterData = {
			chosen: model.chosen,
			people: peopleOf(h.queries.people),
			projects: projectsOf(h.queries.projects),
			bots: botsOf(h.queries.bots, h.queries.hosted),
			labels: AsyncResult.isSuccess(h.queries.labels) ? h.queries.labels.value : [],
			milestones: AsyncResult.isSuccess(h.queries.milestones) ? h.queries.milestones.value : [],
			cycles,
			parents: issues
				.filter((issue) => issue.subIssues > 0)
				.map((issue) => ({
					value: issue.id,
					label: `${issueKey(prefixShown(h.queries.me), issue)} ${issue.title}`,
				})),
			fixed: [
				...(h.props.list === "triage" ? (["status"] as const) : []),
				...(h.props.list === "mine" ? (["assignee"] as const) : []),
				...(h.props.project === null ? [] : (["project"] as const)),
			],
		}
		// Filter and Display: round buttons at the end of the row. A project's page puts them on its
		// tabs' row, so it has one row; any other list has its own under the title
		const toolbarEnd = h.div
			.attrs(sx(listToolbar.end, model.narrow && listToolbar.endNarrow))
			.children(
				FilterBar(h, {
					shortcut: filterKey(ownKeysOf(h)),
					...filterData,
					menu: model.filterMenu,
					messages: {
						opened: IssuesPageMessage.OpenedFilter(),
						closed: IssuesPageMessage.ClosedFilter(),
						typed: (query) => IssuesPageMessage.TypedFilter({ query }),
						picked: (value) => IssuesPageMessage.PickedFilter({ value }),
						removed: (field) => IssuesPageMessage.RemovedFilter({ field }),
					},
				}),
				// Project lists have tabs where the wide workspace list puts the saved view menu.
				h.props.list !== "triage" &&
					(model.narrow || inProject !== null) &&
					h.props.view !== undefined &&
					savedViews(),
				// Display: the layout first, then grouping (a board's columns are its groups), the
				// order and the properties each row shows
				h.props.list !== "triage" &&
					DisplayPanel(h, {
						key: "display",
						props: {
							layouts: LAYOUTS,
							layout: h.props.layout,
							groupings: GROUPINGS.filter(
								(each) => each.value !== "cycle" || cycles.length > 0 || model.grouping === "cycle",
							),
							orderings: ORDERINGS,
							groupingStarts: "status",
							orderingStarts: "priority",
							grouping: model.grouping,
							ordering: model.ordering,
							subGrouping: model.subGrouping,
							shows: [
								{ key: "subIssues", label: "Sub-issues", on: model.subIssues, starts: true },
								{ key: "emptyGroups", label: "Empty groups", on: model.emptyGroups, starts: false },
							],
							groups:
								!onBoard(h.props.list, h.props.layout) && !onCalendar(h.props.list, h.props.layout),
							properties: ISSUE_PROPERTIES,
							hidden: model.hidden,
							csv: true,
						},
						onEmit: only({
							ChoseDisplay: ({ choice, value }) =>
								choice === "layout"
									? IssuesPageMessage.ChoseLayout({
											layout: LAYOUTS.find((each) => each.value === value)?.value ?? "list",
										})
									: choice === "grouping"
										? IssuesPageMessage.ChoseGrouping({ value })
										: choice === "subGrouping"
											? IssuesPageMessage.ChoseSubGrouping({ value })
											: IssuesPageMessage.ChoseOrdering({ value }),
							ToggledProperty: ({ key }) => IssuesPageMessage.ToggledProperty({ key }),
							AskedCsv: () => IssuesPageMessage.AskedCsv(),
							ToggledShown: ({ key }) => IssuesPageMessage.ToggledShown({ key }),
						}),
					}),
			)
		const empty = emptyOf(h.props.list, inProject, model.chosen)
		const words = EMPTY[empty]
		const offered = looking && "create" in words ? { title: words.title } : words
		return Page(
			h,
			{
				trail:
					inProject === null
						? [{ label: h.props.named ?? TITLES[h.props.list] }]
						: [
								{ label: "Projects", href: AppRoute.Projects.href() },
								{ label: project?.title ?? "Project", href: projectHref(inProject) },
								{ label: "Issues" },
							],
				// a project's tab keeps the project's own actions, as its other tabs do
				beside:
					project !== undefined &&
					ProjectActions(h, {
						key: `beside:${project.id}`,
						props: {
							id: project.id,
							title: project.title,
							archived: project.archived,
							part: "start",
						},
					}),
				actions: [
					project !== undefined &&
						ProjectActions(h, {
							key: `actions:${project.id}`,
							props: {
								id: project.id,
								title: project.title,
								archived: project.archived,
								part: "end",
							},
						}),
					!looking &&
						NewIssueDialog(
							h,
							model.draft,
							peopleOf(h.queries.people),
							botsOf(h.queries.bots, h.queries.hosted),
							projects,
							AsyncResult.isSuccess(h.queries.labels) ? h.queries.labels.value : [],
							{
								opened: (open) => IssuesPageMessage.ChangedComposer({ open }),
								typedTitle: (title) => IssuesPageMessage.UpdatedTitle({ title }),
								typedDescription: (description, caret) =>
									IssuesPageMessage.UpdatedDescription({ description, caret }),
								pasted: (pictures) => IssuesPageMessage.PastedPictures({ pictures }),
								naming: (at) => IssuesPageMessage.MovedNaming({ at }),
								named: (description, caret) => IssuesPageMessage.TookName({ description, caret }),
								enteredTitle: IssuesPageMessage.EnteredNewTitle(),
								openedPicker: (key) => IssuesPageMessage.OpenedPicker({ key }),
								closedPicker: IssuesPageMessage.ClosedPicker(),
								typedQuery: (query) => IssuesPageMessage.TypedQuery({ query }),
								picked: (value) => IssuesPageMessage.PickedChoice({ value }),
								pickedDue: (day) => IssuesPageMessage.PickedDue({ day }),
								pickedTemplate: (value) => IssuesPageMessage.PickedTemplate({ value }),
								submitted: IssuesPageMessage.SubmittedNewIssue(),
								pickedThen: (then) => IssuesPageMessage.PickedThen({ then }),
								discarded: IssuesPageMessage.Discarded(),
							},
							h.queries,
							(dialog) =>
								dialog.trigger(NewInHeader(h)).children(...newInHeaderLabel(h, "New issue")),
						),
				],
			},
			inProject !== null &&
				ProjectTabs(h, inProject, "issues", totalOf(h.queries.counts) ?? issues.length, toolbarEnd),
			// one row under the title: the views at the start; the filter and the layout at the end. On a
			// narrow frame the tabs alone at the start, then Filter and Display as icons: Display holds
			// the saved views and the layout, so nothing takes a row of its own
			inProject === null &&
				h.div.attrs(sx(listToolbar.bar, model.narrow && listToolbar.barNarrow)).children(
					h.props.list === "triage" && h.p.attrs(sx(styles.says)).children(TRIAGE_SAYS),
					h.props.list === "triage" &&
						TriageRules(h, {
							key: "triage-rules",
							props: {},
							// its button's own place in the bar, so nothing moves as it comes
							fallback: (result) =>
								AsyncResult.isInitial(result)
									? Button(h, { size: "sm", emphasis: "ghost" }).disabled(true).children("Rules")
									: arrivingInside(h)(result),
						}),
					h.props.list !== "triage" &&
						h.div.attrs(sx(listToolbar.start, model.narrow && listToolbar.startNarrow)).children(
							// one Tab stop: the arrow keys move between the views and pick one
							h.props.project === null && h.props.view === undefined
								? // the workspace's own pages: what is mine in four ways, and the whole list
									PillRow(h, {
										key: "issues",
										label: "Issues",
										value: h.props.list === "all" ? "all" : (h.props.mine ?? "assigned"),
										options: PILLS.map(({ pill, label }) => ({ value: pill, label })),
										onChange: (value) =>
											IssuesPageMessage.ChosePill({
												pill: PILLS.find((each) => each.pill === value)?.pill ?? "assigned",
											}),
									})
								: h.props.list !== "mine" &&
										PillRow(h, {
											key: "views",
											label: "Views",
											value: model.tab,
											options: TABS.map(({ tab, label }) => ({ value: tab, label })),
											onChange: (value) =>
												IssuesPageMessage.ChoseTab({
													tab: TABS.find((each) => each.tab === value)?.tab ?? "all",
												}),
										}),
							!model.narrow && h.props.view !== undefined && savedViews(),
						),
					toolbarEnd,
				),
			model.viewConflict &&
				InlineNotice(h, {
					tone: "info",
					text: "This view changed elsewhere. Save your changes as a new view or reload to see the latest version.",
				}),
			// what is chosen, in a row of its own under the toolbar
			FilterChips(h, {
				...filterData,
				removed: (field) => IssuesPageMessage.RemovedFilter({ field }),
				reopened: (field) => IssuesPageMessage.OpenedFilterField({ field }),
				added: IssuesPageMessage.OpenedFilter(),
				cleared: IssuesPageMessage.ClearedFilters(),
				// Save keeps the list as the views menu's Save view does: the same dialog, the same view
				save: h.props.list === "triage" ? null : savedViews("save"),
				saved: h.props.view?.chosen,
			}),
			onBoard(h.props.list, h.props.layout)
				? boardFilter === undefined
					? null
					: IssueBoard(h, {
							props: {
								filter: boardFilter,
								// each column in the order Display picked: a column is one status
								order: readOf(null, model.ordering).order,
								hidden: model.hidden,
								statuses: BOARD_COLUMNS.filter(
									(status) =>
										(statusesOn(model.tab, undefined)?.includes(status) ?? true) &&
										(boardFilter.statuses?.includes(status) ?? true),
								),
							},
						})
				: onCalendar(h.props.list, h.props.layout)
					? boardFilter === undefined
						? null
						: IssueCalendar(h, { props: { filter: boardFilter } })
					: h.div.attrs(sx(styles.list)).children(
							moreFailed &&
								InlineNotice(h, {
									tone: "danger",
									text: "Couldn't load the rest of the issues.",
									action: Button(h, { size: "sm" })
										.on("click", IssuesPageMessage.RetriedMore())
										.children("Retry"),
								}),
							bulkRefusal(model.outcomes) !== null &&
								InlineNotice(h, { tone: "danger", text: bulkRefusal(model.outcomes) ?? "" }),
							// A selection and its open editors belong to one level of access.
							RecordList(h, {
								key: looking ? "read" : "edit",
								props: {
									ownKeys: ownKeysOf(h),
									pageKeys: true,
									rowHeight: LIST_ROW,
									label: "Issues",
									records: issues.map(toItem(prefixShown(h.queries.me), today(), nowOf(h))),
									...(boardFilter === undefined
										? {}
										: { asked: JSON.stringify([boardFilter, model.ordering]) }),
									more: moreFailed ? "failed" : moreIssuesComing(h.queries.issues),
									// the counts are by status: they head a group only when the groups are statuses
									...(countsOf(h.queries.counts) === undefined ||
									shownOf(model.grouping, model.ordering).groupBy !== "status" ||
									h.props.list === "triage"
										? {}
										: { totals: countsOf(h.queries.counts) }),
									loading: AsyncResult.isInitial(h.queries.issues),
									fields: listAccess(
										listFields(
											peopleOf(h.queries.people),
											projectsOf(h.queries.projects),
											botsOf(h.queries.bots, h.queries.hosted),
											AsyncResult.isSuccess(h.queries.labels) ? h.queries.labels.value : [],
											issues,
											AsyncResult.isSuccess(h.queries.milestones) ? h.queries.milestones.value : [],
											cycles,
										),
										looking,
									),
									view:
										h.props.list === "triage"
											? { groupBy: "status", sort: [{ key: "priority", direction: "asc" }] }
											: shownOf(model.grouping, model.ordering, model),
									columns: columnsShown(model.hidden, [
										{ key: "priority", at: "start", iconOnly: true },
										{ key: "status", at: "start", iconOnly: true },
										// each label a dot and its name, as wide as they are; on a phone, as many as fit
										// the second line's start, then "+N"
										{ key: "labels", own: true, quiet: true },
										{ key: "estimate", iconOnly: true },
										// the cells a row often leaves empty come before the project, so what ends a wide row
										// is the same four things in the same order: label(s), the project (left out in a
										// project's own list), the assignee, the dates
										{ key: "subIssues" },
										{ key: "delegate", iconOnly: true },
										...(inProject === null ? [{ key: "project", own: true, quiet: true }] : []),
										{ key: "assignee", iconOnly: true, quiet: true },
										// the time an SLA leaves it, while one does
										{ key: "sla", glyph: "clock" },
										// a calendar tells the due day from the day it was filed; on a phone both dates end
										// the second line, just before the people
										{ key: "due", glyph: "calendar", trail: true },
										// the day it was filed ends the row, beside the due day; on a phone only where
										// there is no due day
										{ key: "created", trail: true, narrowYieldsTo: "due" },
									]),
									...(looking ? { selectable: false } : { shortcuts: LIST_FIELD_KEYS }),
									actions: [
										...(looking ? [] : [{ id: "actions", label: "Actions" }]),
										// their keys act on the focused row; the Actions palette offers the same
										...ISSUE_COPIES.map(({ id, shortcut, label, keys }) => ({
											id,
											label,
											key: keyFor(ownKeysOf(h), shortcut, keys),
											keyOnly: true,
										})),
									],
									menu: rowMenu(
										issues.filter((issue) => model.menuFor.includes(issue.id)),
										starredIssues(h.queries.stars),
										looking,
									),
									barFields: false,
									prefixAt: 1,
									noPeekButton: true,
									// a group's heading adds up its points, while the column is shown
									...(model.hidden.includes("estimate")
										? {}
										: { sums: { key: "estimate", one: "pt", other: "pts" } }),
									// by hand, a row is dragged to where it goes: one order for everyone
									reorderable: model.ordering === "manual" && !looking,
									...(looking ? {} : { create: "New issue" }),
									noun: { one: "issue", other: "issues" },
									empty: readFailed(h.queries.issues)
										? { title: "Couldn't load the issues", hint: NOT_LOADED, art: "statuses" }
										: {
												...offered,
												art: "statuses",
												...("create" in offered
													? { createKey: keyFor(ownKeysOf(h), NEW_ISSUE_KEY.id, NEW_ISSUE_KEY.key) }
													: {}),
											},
									fresh: model.fresh,
									folded: model.folded,
									outcomes: model.outcomes,
								},
								slots: {
									empty: readFailed(h.queries.issues)
										? NotLoaded(h, { key: "not-loaded", props: { what: "the issues" } })
										: empty === "filtered"
											? EmptyState(h, {
													title: EMPTY.filtered.title,
													density: "compact",
													actions: Button(h, { size: "sm" })
														.on("click", IssuesPageMessage.ClearedFilters())
														.children("Clear filters"),
												})
											: null,
								},
								onEmit: only({
									RequestedNewChoice: ({ label, items }) =>
										IssuesPageMessage.MakeRowLabel({ label, items }),
									RequestedEdits: ({ edits }) => IssuesPageMessage.RequestedEdits({ edits }),
									RequestedReorder: (drop) => IssuesPageMessage.RequestedReorder(drop),
									RequestedAction: ({ action, items }) =>
										IssuesPageMessage.RequestedAction({ action, items }),
									OpenedMenu: ({ items }) => IssuesPageMessage.OpenedRowMenu({ items }),
									RequestedMore: () => IssuesPageMessage.RequestedMore(),
									Folded: ({ collapsed }) => IssuesPageMessage.Folded({ folded: collapsed }),
									Opened: (opened) => IssuesPageMessage.OpenedIssue(opened),
									RequestedCreate: ({ group }) =>
										IssuesPageMessage.ComposedInGroup({ group: group ?? "" }),
								}),
							}),
						),
			// open work is one place: the rows assigned to the person follow their issues
			h.props.list === "mine" && h.props.project === null
				? OpenRows(h, { key: "open-rows", props: {} })
				: null,
			model.palette === null || looking
				? null
				: ActionsPalette(
						h,
						model.palette,
						ownEntries(
							ownKeysOf(h),
							paletteEntries(
								model.palette,
								issues.filter((issue) => model.palette?.items.includes(issue.id)),
								peopleOf(h.queries.people),
								AsyncResult.isSuccess(h.queries.me) ? h.queries.me.value : undefined,
								projects,
								labelsOf(h.queries.labels),
								botsOf(h.queries.bots, h.queries.hosted),
								cycles,
							),
						),
						{
							closed: IssuesPageMessage.ClosedPalette(),
							typed: (query) => IssuesPageMessage.TypedPalette({ query }),
							moved: (highlight) => IssuesPageMessage.MovedPalette({ highlight }),
							chose: (id) => IssuesPageMessage.ChosePalette({ id }),
						},
					),
		)
	}),
})

/** The columns a list draws: those whose property is not pressed off in Display. */
const columnsShown = <C extends RecordListColumn>(
	hidden: ReadonlyArray<string>,
	columns: ReadonlyArray<C>,
): ReadonlyArray<C> => columns.filter((column) => !hidden.includes(column.key))

/** The list, with the clipboard its copy commands use. */
export const IssuesPage = IssuesPageShown.pipe(
	Component.provide(CopyText.layer),
	Component.provide(OpenTab.layer),
)
