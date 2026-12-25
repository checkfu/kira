import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import type { Looks } from "./Looking.ts"
import { keptAs } from "./Drafts.ts"
import { keptDrawn } from "./Drawn.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { dayLabel } from "./Dates.ts"
import { ownPresses } from "./ui/uicontext/components/OwnKeys.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { lostWordsToast } from "./LostWords.ts"
import { AttachmentsOn } from "./AttachmentsOn.ts"
import { DocsOn } from "./DocsOn.ts"
import { HOOK_EVENTS } from "@kira/board/HookEvents"
import type { HookHeard } from "@kira/board/HookEvents"
import { REFUSALS } from "@kira/board/Refused"
import { Command, Component, Head, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Day } from "@kira/board/Values"
import { FrameIcon, Page } from "./ui/uicontext/components/AppFrame.ts"
import { otherSide, record, RecordLayout, sideKey, SideField, sideToggle } from "./RecordPage.ts"
import type { Side } from "./RecordPage.ts"
import { SkeletonList } from "./ui/uicontext/components/Skeleton.ts"
import { RecordKey } from "./ui/uicontext/components/RecordMarks.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { touch } from "./ui/uicontext/components/Touch.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { ProjectActions } from "./ProjectActions.ts"
import { ArchivedBanner } from "./ArchivedBanner.ts"
import type { ActivityLine, Actor, Person } from "./Issue.ts"
import { issueKey } from "./Issue.ts"
import type { DetailedProject, ProjectChange } from "./Project.ts"
import { percentOf, progressOf } from "./Project.ts"
import {
	pickedProjectChange,
	ProjectPickerKey,
	ProjectPickers,
	projectFields,
} from "./ProjectPickers.ts"
import { activityLines, historyRead } from "./ActivityFeed.ts"
import type { HistoryRead } from "./ActivityFeed.ts"
import { DescriptionOn } from "./DescriptionOn.ts"
import { leavePrompt, oneLine, saveAfterPause } from "./SaveAfterPause.ts"
import { whenHidden } from "./WhenHidden.ts"
import { quiet } from "./QuietRow.ts"
import { NOT_A_REPO } from "./RepoCheck.ts"
import { statusField } from "./fields.ts"
import { GlyphView } from "./ui/uicontext/components/Glyph.ts"
import { OPEN } from "@kira/board/Issues"
import { repoFrom, repoName } from "@kira/board/Projects"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { CodeHostSettings } from "./CodeRun.ts"
import type { HostThing } from "./CodeRun.ts"
import type { IssueListed } from "@kira/board/Issues"
import type { LinkShown } from "@kira/board/Links"
import { ProjectMilestones } from "./ProjectMilestones.ts"
import { ProjectCoding } from "./ProjectCoding.ts"
import { ProjectTabs } from "./ProjectTabs.ts"
import { AppRoute, projectIssuesHref, issueHref, automationHref, channelHref } from "./routes.ts"
import { stillOpen } from "./StillOpen.ts"

/** What still needs doing: the statuses Overview lists. */
const OPEN_SHOWN = 8
import type { Channel } from "@kira/board/Channels"
import type { Automation } from "@kira/board/Automations"
import { automateHref, inProject } from "./AutomateLink.ts"
import { ButtonLink } from "./ui/uicontext/components/Button.ts"
import { standingDot } from "./AutomationWords.ts"
import {
	actorsOf,
	AutomationsOf,
	BotNames,
	Bots,
	Contacts,
	CONTACTS_A_READ,
	countsOf,
	editProject,
	EditProject,
	failureText,
	GetMe,
	IssueCounts,
	Issues,
	loadedIssues,
	ON_ITS_PAGE,
	People,
	peopleOf,
	prefixShown,
	ProjectChannels,
	ProjectGet,
	Projects,
	readFailed,
	refusedAs,
	settledAs,
	totalOf,
	ActivityPages,
} from "./Kira.ts"
import { RecordActivity } from "./RecordActivity.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { pickerEmpty, pickerIcon, PickerSearch, pickerTrigger } from "./PropertyPickers.ts"
import { ProjectCloud } from "./ProjectCloud.ts"
import { ProjectChatApp } from "./ProjectChatApp.ts"
import { ProjectRepoAccess, Secrets } from "./ProjectSecrets.ts"
import { focusOpened, pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"

/** Where the page draws the project's properties: the pills under its name, and the side column. */
const PickersAt = Schema.Literals(["pills", "side"])
type PickersAt = typeof PickersAt.Type

/** The picker that is open and what was typed in it, and which of the two places it opened from. */
const OpenPicker = Schema.NullOr(
	Schema.Struct({
		// a page kept in the browser's history by an earlier build had the side column alone
		at: PickersAt.pipe(Schema.withDecodingDefaultKey(Effect.succeed("side" as const))),
		key: ProjectPickerKey,
		query: Schema.String,
	}),
)
type OpenPicker = typeof OpenPicker.Type

const ProjectPageMessage = UiSchema.TaggedEnum({
	/** ⌘.: the Properties shown, or put away */
	ToggledSide: {},
	/** the reader wants what happened before the lines shown */
	AskedEarlier: {},
	TypedTitle: { title: Schema.String },
	ChangedTitle: { title: Schema.String },
	/** Enter in the name: a name has one line, and the description is next */
	EnteredTitle: {},
	OpenedPicker: { at: PickersAt, key: ProjectPickerKey },
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	PickedChoice: { value: Schema.String },
	PickedDay: { key: Schema.Literals(["start", "target"]), day: Schema.NullOr(Day) },
	/** the repository's row was pressed: its address is edited in its place */
	ClickedRepo: {},
	/** Escape in the repository's field: what was typed goes, and the row comes back */
	CanceledRepo: {},
	/** the repository's field was left: with nothing typed that waits, the row comes back */
	LeftRepo: {},
	TypedRepo: { repo: Schema.String },
	/** the board kept someone else's name or repository: these words were not saved */
	Overtaken: { field: Schema.Literals(["title", "repo"]), words: Schema.String },
	/** typing in the name paused: what is typed is saved, and stays in the field as typed */
	TitlePaused: {},
	/** the save a pause sent was not kept: `was` is the name it was typed over again */
	TitleNotKept: { was: Schema.String, reason: Schema.String },
	/** a name or a repository typed was not kept, and its field no longer holds it */
	WordsLost: {
		field: Schema.Literals(["title", "repo"]),
		words: Schema.String,
		reason: Schema.String,
	},
	ChangedRepo: { repo: Schema.String },
	EditSettled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	/** Restore, in the archived project's banner */
	ClickedRestore: {},
	/**
	 * A day picked past the project's other date was kept, and the board took the other date to
	 * it, as a project never ends before it starts: the page says so, since the person moved one.
	 */
	TookAlong: { field: Schema.Literals(["start", "target"]), day: Day },
})
type ProjectPageMessage = typeof ProjectPageMessage.Type

/** The project's other date, which a day picked past it takes along. */
const otherDay = { start: "target", target: "start" } as const

/** What the page says when a picked day took the other date along to it. */
const tookAlongSaid = (field: "start" | "target", day: Day) =>
	`${field === "start" ? "Start date" : "Target date"} moved to ${dayLabel(day)} so the project doesn't end before it starts.`

/** A page too narrow for its properties beside it. */

/**
 * A name or a repository with words typed in it that the board does not hold.
 *
 * `Typing`: typed over `saw`, what the page showed as the typing began. That, and not what the
 * page holds as the field is left, is what the save says it was: the page reads again while a
 * person types, so by then it may hold someone else's newer words, and a save checked against
 * those would replace them without a word to anyone.
 *
 * `NotSaved`: the board refused these words because someone else's came first. They stay in the
 * field, and the page says so, until the person changes them and leaves the field (they have
 * been told, so that save goes against what is held then) or clears the field.
 */
const Typed = Schema.Union([
	Schema.TaggedStruct("Typing", { words: Schema.String, saw: Schema.NullOr(Schema.String) }),
	Schema.TaggedStruct("NotSaved", { words: Schema.String }),
])
type Typed = typeof Typed.Type

/** The words now typed: over what was held as the first of them was typed, or still not saved. */
export const typedOver = (typed: Typed | undefined, words: string, held: string | null): Typed =>
	typed === undefined ? { _tag: "Typing", words, saw: held } : { ...typed, words }

/** What a save says the field was; see `Typed`. */
export const wasOf = (typed: Typed | undefined, held: string | null): string | null =>
	typed?._tag === "Typing" ? typed.saw : held

/** Whether a name typed would be lost to a reload: typed and not sent, or refused. */
const titleUnsent = (typed: Typed | undefined): boolean =>
	typed !== undefined &&
	(typed._tag === "NotSaved" || (oneLine(typed.words) !== "" && oneLine(typed.words) !== typed.saw))

/** Said while a name or repository the board refused is still in its field. */
export const NOT_SAVED = {
	title:
		"Someone changed this name while you were typing, and theirs is kept. Yours is still in the field, not saved. To replace theirs, change yours and leave the field. To show theirs, empty the field and leave it.",
	repo: "Someone changed this repository while you were typing, and theirs is kept. Yours is still in the field, not saved. To replace theirs, change yours and leave the field.",
} as const

/** The repository in the properties: a row like the others, or its address being edited there. */
const RepoRow = Schema.Literals(["row", "editing"])

/** The repository's field, given the keyboard when its row is pressed. */
const RepoField = Html.ref("ProjectPage.repo", "input")

/** A repository's address as its row shows it: without the scheme every one of them has. */
const repoWords = (repo: string) => repo.replace(/^https?:\/\//u, "")

// a page too narrow for a column of properties, as the record layout has it
const NARROW_PAGE = "@container page (max-width: 759px)"

const styles = stylex.create({
	limitNote: { margin: 0, paddingInline: 8, fontSize: font.sm, color: color.muted },
	// on a narrow page the properties are chips on wrapping lines: this one's line is set off from
	// the one above it as those are from each other
	repo: {
		display: "grid",
		// a long address ends in an ellipsis, not past the page
		gridTemplateColumns: "minmax(0, 1fr)",
		justifyItems: { default: "stretch", [NARROW_PAGE]: "start" },
		marginBlockStart: { default: 0, [NARROW_PAGE]: 6 },
	},
	repoWords: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	// beside its mark: the shared field is as wide as the page and gives no way
	name: { flexGrow: 1, flexShrink: 1, flexBasis: 0, width: "auto", minWidth: 0 },
	// its mark beside its name, level with the name's first line however many it takes
	named: { display: "flex", alignItems: "flex-start", gap: 10 },
	mark: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: 30,
		height: 30,
		borderRadius: 6,
		backgroundColor: color.hover,
		color: color.muted,
	},
	progress: {
		display: "flex",
		flexDirection: "column",
		gap: 10,
		padding: 16,
		borderRadius: 10,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	progressHead: {
		display: "flex",
		alignItems: "baseline",
		justifyContent: "space-between",
		fontSize: font.base,
	},
	openList: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	openIssue: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		height: 30,
		paddingInline: 6,
		marginInline: -6,
		borderRadius: 6,
		color: color.fg,
		textDecoration: "none",
		fontSize: font.base,
		backgroundColor: { default: "transparent", ":hover": color.hover },
	},
	openKey: { color: color.muted, flexShrink: 0 },
	openTitle: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	/** an issue's name, as a list and a board write it */
	openName: { fontSize: font.sm, fontWeight: 500 },
	openEmpty: { margin: 0, color: color.muted, fontSize: font.base },
	progressTitle: { margin: 0, fontSize: font.base, fontWeight: 600, color: color.fg },
	progressLink: {
		color: { default: color.muted, ":hover": color.fg },
		textDecoration: "none",
		fontSize: font.base,
	},
	bar: {
		height: 6,
		borderRadius: 999,
		backgroundColor: color.hover,
		overflow: "hidden",
	},
	fill: { height: "100%", borderRadius: 999, backgroundColor: color.accent },
	counts: { display: "flex", gap: 20, fontSize: font.base, color: color.muted },
	count: { display: "flex", flexDirection: "column", gap: 2 },
	countValue: { color: color.fg, fontWeight: 600, fontVariantNumeric: "tabular-nums" },
})

const fillWidth = stylex.create({
	at: (percent: number) => ({ width: `${percent}%` }),
})

/** What a repository's webhook doesn't send kira, in words. */
interface HookSaid {
	readonly repo: string
	readonly words: string
}

/** What the webhook of each of its repositories doesn't send kira, in words: only those with something to say. */
const hooksOf = (detail: Detail): ReadonlyArray<HookSaid> =>
	Option.match(stillOpen(detail), {
		onNone: () => [],
		onSome: ({ project, hook, moreHooks = [] }) =>
			[
				...(project.repo === null || hook === undefined ? [] : [{ repo: project.repo, hook }]),
				...moreHooks,
			].flatMap(({ repo, hook: heard }) => {
				const words = hookWords(heard, moreHooks.length === 0 ? "this repository" : repoName(repo))
				return words === null ? [] : [{ repo, words }]
			}),
	})

type Detail = AsyncResult.AsyncResult<
	{
		readonly project: DetailedProject
		readonly history: ReadonlyArray<ActivityLine>
		readonly earlier: number | null
		readonly links: ReadonlyArray<LinkShown>
		readonly hook?: HookHeard
		readonly moreHooks?: ReadonlyArray<{ readonly repo: string; readonly hook: HookHeard }>
		readonly answers?: string | null
	},
	unknown
>

/** what coding sessions need (base branch, setup, spend, saved prompts) is for a project of Code, or a project that already has a repository */
const codes = (project: DetailedProject): boolean => project.code || project.repo !== null

/** Who alone sets where its sessions run, when that is not who is looking; null when it is, or is not known. */
const answersOther = (detail: Detail, me: Parameters<typeof prefixShown>[0]): string | null => {
	const answers = Option.getOrUndefined(stillOpen(detail))?.answers ?? null
	const email = Option.getOrUndefined(stillOpen(me))?.email
	return email === undefined || answers === email ? null : answers
}

/** Said where its sessions' settings stand, to someone who may not change them: who does. */
const whoGives = (
	project: Pick<DetailedProject, "lead" | "environment" | "vaults" | "cloud">,
	answers: string | null,
	people: ReadonlyArray<Person>,
): string | undefined => {
	if (answers === null) {
		return undefined
	}
	const name = people.find(({ email }) => email === answers)?.name ?? "someone who has left"
	const gives = [project.environment, project.vaults, project.cloud].some(
		(each) => each !== null && each !== undefined,
	)
	return `Only ${name}, who ${project.lead === null ? "made" : "leads"} this project, sets where its code runs and the passwords, keys, access and secrets its sessions get${gives ? ", and who leads it" : ""}.`
}

const projectOf = (detail: Detail): Option.Option<DetailedProject> =>
	Option.map(stillOpen(detail), ({ project }) => project)

const linksOf = (detail: Detail): ReadonlyArray<LinkShown> =>
	Option.match(stillOpen(detail), { onNone: () => [], onSome: (d) => d.links })

/** A project's fields, as its activity words them. */
/** Under the rows with the time limit: it counts as it stands when a session is looked at, not when it began. */
export const TIME_LIMIT_NOTE =
	"A session is ended at the time limit, as it stands when it is looked at: a shorter one can end a long run at once."

/** What a repository's webhook doesn't send kira, and what to do about it; null when it sends it all. */
const hookWords = (heard: HookHeard, from: string): string | null => {
	if (heard._tag === "All") {
		return null
	}
	const names = heard.events.map((event) => HOOK_EVENTS[event]).join(", ")
	return heard._tag === "Missing"
		? `GitHub doesn't send kira these events from ${from}: ${names}. Until they are ticked in its webhook, nothing of them reaches a session.`
		: `kira hasn't heard these events from ${from} yet: ${names}. If one has happened there, check that the repository has a webhook to kira with all of them ticked.`
}

export const ProjectPage = Html.component({
	name: "ProjectPage",
	// the pieces' words: kira's, from the shell
	reads: { looking: lookingSource, locale: localeSource },
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		picker: OpenPicker,
		typing: Schema.Struct({
			title: Schema.optional(Typed),
			repo: Schema.optional(Typed),
		}),
		error: Schema.NullOr(Schema.String),
		/** how many times Enter in the name has sent the reader on to the description */
		starts: Schema.Int,
		// a page kept in the browser's history by an earlier build has none: the row
		repoRow: RepoRow.pipe(Schema.withDecodingDefaultKey(Effect.succeed("row" as const))),
		/** its Properties, shown or put away by ⌘. */
		side: SideField,
		/** the project whose history the reader has gone back in, past its newest lines */
		wentBackIn: Schema.NullOr(Schema.String).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
	}),
	message: ProjectPageMessage,
	queries: {
		preferences: ownKeysQuery,
		projects: { query: Projects, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		detail: { query: ProjectGet, args: ({ props }) => ({ id: props.id }) },
		earlier: {
			query: ActivityPages,
			args: ({ model, queries }) => {
				const id = Option.getOrUndefined(projectOf(queries.detail))?.id
				return id !== undefined && id === model.wentBackIn
					? { type: "project" as const, id }
					: undefined
			},
			dropPrevious: true,
		},
		// only a project that codes has host pickers to fill: no other asks, so none fails where no host is set up
		host: {
			query: CodeHostSettings,
			args: ({ queries }) => (Option.exists(projectOf(queries.detail), codes) ? {} : undefined),
		},
		channels: { query: ProjectChannels, args: ({ props }) => ({ project: props.id }) },
		automations: { query: AutomationsOf, args: () => ({}) },
		open: {
			query: Issues,
			args: ({ props }) => ({
				filter: { project: props.id, statuses: OPEN },
				order: "board" as const,
			}),
		},
		// How many of the project's issues have each status: its progress, without its issues.
		counts: { query: IssueCounts, args: ({ props }) => ({ filter: { project: props.id } }) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		// every member's bots, by name: someone else's bot is named like your own
		named: { query: BotNames, args: () => ({}) },
		// the people outside the team, by name: who wrote what an import brought in
		contacts: { query: Contacts, args: () => ({ take: CONTACTS_A_READ }) },
	},
}).make({
	init: () => ({
		picker: null,
		typing: {},
		error: null,
		starts: 0,
		wentBackIn: null,
		repoRow: "row" as const,
		side: "shown" as const,
	}),
	subscriptions: ($) => {
		const title = $.model.typing.title
		return [
			pageKeys(ownPresses(ownKeysOf($), [sideKey(ProjectPageMessage.ToggledSide())])),
			// a name typed in is saved when typing pauses, not only when its field is left
			title?._tag === "Typing" &&
				saveAfterPause("project-title", title.words, () => ProjectPageMessage.TitlePaused()),
			// and at once when the page is hidden
			title?._tag === "Typing" && whenHidden(ProjectPageMessage.TitlePaused()),
			// and a reload or a closed tab is asked about while it is not kept
			titleUnsent(title) && Subscription.make("project-title-leave", "", () => leavePrompt),
		]
	},
	update: ($, message) => {
		const shown = () => Option.getOrUndefined(projectOf($.queries.detail))
		const save = (change: ProjectChange) => {
			const project = shown()
			if (project === undefined) {
				return $.evolve({ error: REFUSALS.NotFound })
			}
			// the description is written by its own field (DescriptionOn), never from here
			const { description: _, ...rest } = change
			return $.evolve({ picker: null, error: null }).run(editProject(ON_ITS_PAGE, project, rest))
		}
		/**
		 * Writes a name or a repository typed in its field: against what the page showed as
		 * the typing began, so someone else's newer words are not replaced unseen.
		 */
		const write = (field: "title" | "repo", to: string | null) => {
			const project = shown()
			if (project === undefined) {
				return $.evolve({ error: REFUSALS.NotFound })
			}
			return $.evolve({
				picker: null,
				error: null,
				typing: ({ [field]: _, ...t }) => t,
			}).run(
				EditProject.make({
					id: project.id,
					field,
					was: wasOf($.model.typing[field], project[field]),
					to,
				}).pipe(
					Command.match({
						onSuccess: () => ProjectPageMessage.EditSettled({ request: ON_ITS_PAGE, reason: null }),
						onFailure: (failure) =>
							failure._tag === "Refused" && failure.tag === "Changed" && to !== null
								? ProjectPageMessage.Overtaken({ field, words: to })
								: to === null
									? ProjectPageMessage.EditSettled({
											request: ON_ITS_PAGE,
											reason: failureText(failure),
										})
									: ProjectPageMessage.WordsLost({
											field,
											words: to,
											reason: failureText(failure),
										}),
					}),
				),
			)
		}
		return ProjectPageMessage.match(message, {
			AskedEarlier: () => {
				const id = Option.getOrUndefined(projectOf($.queries.detail))?.id ?? null
				return $.model.wentBackIn === id
					? $.set($.model).loadMore("earlier")
					: $.evolve({ wentBackIn: id })
			},
			ToggledSide: () => $.evolve({ side: otherSide($.model.side) }),
			TypedTitle: ({ title }) => {
				const project = shown()
				return project === undefined
					? $.model
					: $.evolve({
							typing: (t) => ({ ...t, title: typedOver(t.title, title, project.title) }),
						})
			},
			// theirs is kept and shown; the words refused go back in the field, or the newer
			// ones if the person has typed on since
			Overtaken: ({ field, words }) =>
				$.evolve({
					typing: (t) => ({
						...t,
						[field]: { _tag: "NotSaved" as const, words: t[field]?.words ?? words },
					}),
				}),
			EnteredTitle: () => $.evolve({ starts: (n) => n + 1 }),
			ChangedTitle: ({ title }) => {
				const line = oneLine(title)
				const typed = $.model.typing.title
				const done = $.evolve({ typing: ({ title: _, ...t }) => t })
				// nothing, or the name this page already sent: nothing more to send
				return line === "" || (typed?._tag === "Typing" && line === typed.saw)
					? done
					: write("title", line)
			},
			// a pause in typing saves the name too, and leaves the field as the person has it
			TitlePaused: () => {
				const typed = $.model.typing.title
				const project = shown()
				if (typed?._tag !== "Typing" || project === undefined) {
					return $.model
				}
				const line = oneLine(typed.words)
				const was = typed.saw ?? project.title
				// not over someone else's newer name: leaving the field asks the board, which says so
				return line === "" || line === was || project.title !== was
					? $.model
					: $.evolve({
							typing: (t) => ({ ...t, title: { ...typed, saw: line } }),
							error: null,
						}).run(
							EditProject.make({ id: project.id, field: "title", was, to: line }).pipe(
								Command.match({
									onSuccess: () =>
										ProjectPageMessage.EditSettled({ request: ON_ITS_PAGE, reason: null }),
									onFailure: (failure) =>
										failure._tag === "Refused" && failure.tag === "Changed"
											? ProjectPageMessage.Overtaken({ field: "title", words: line })
											: // a project archived meanwhile shows its name as text: no field is left to hold it
												failure._tag === "Refused" && failure.tag === "Archived"
												? ProjectPageMessage.WordsLost({
														field: "title",
														words: line,
														reason: failureText(failure),
													})
												: ProjectPageMessage.TitleNotKept({ was, reason: failureText(failure) }),
								}),
							),
						)
			},
			WordsLost: ({ field, words, reason }) =>
				$.evolve({ typing: ({ [field]: _, ...t }) => t }).send(
					ToastProvider,
					lostWordsToast({
						id: `project:${$.props.id}:${field}`,
						what: field === "title" ? "the name" : "the repository",
						words,
						reason,
					}),
				),
			TitleNotKept: ({ was, reason }) =>
				$.evolve({
					typing: (t) =>
						t.title?._tag === "Typing" ? { ...t, title: { ...t.title, saw: was } } : t,
					error: reason,
				}),
			OpenedPicker: ({ at, key }) =>
				$.evolve({ picker: { at, key, query: "" } }).run(focusOpened(PickerSearch)),
			ClosedPicker: () => $.evolve({ picker: null }),
			TypedQuery: ({ query }) => $.evolve({ picker: (p) => (p === null ? null : { ...p, query }) }),
			PickedChoice: ({ value }) => {
				const change = pickedProjectChange(
					$.model.picker?.key ?? null,
					value,
					shown()?.vaults ?? null,
					shown()?.members ?? null,
				)
				return change === undefined ? $.evolve({ picker: null }) : save(change)
			},
			// the answer is the project as kept: when the other date isn't what the page showed,
			// the pick took it along
			PickedDay: ({ key, day }) => {
				const project = shown()
				if (project === undefined) {
					return $.evolve({ error: REFUSALS.NotFound })
				}
				const other = otherDay[key]
				return $.evolve({ picker: null, error: null }).run(
					EditProject.make({ id: project.id, field: key, was: project[key], to: day }).pipe(
						Command.match({
							onSuccess: (kept) => {
								const moved = kept[other]
								return moved !== null && moved !== project[other]
									? ProjectPageMessage.TookAlong({ field: other, day: moved })
									: ProjectPageMessage.EditSettled({ request: ON_ITS_PAGE, reason: null })
							},
							onFailure: (failure) =>
								ProjectPageMessage.EditSettled({
									request: ON_ITS_PAGE,
									reason: failureText(failure),
								}),
						}),
					),
				)
			},
			// what is typed is the page's own until it is saved, so a redraw meanwhile keeps it
			TypedRepo: ({ repo }) => {
				const project = shown()
				return project === undefined
					? $.model
					: $.evolve({
							typing: (t) => ({ ...t, repo: typedOver(t.repo, repo, project.repo) }),
						})
			},
			// an address that is saved, or none, puts the row back; one that is not an address
			// stays in the field, to be put right
			ChangedRepo: ({ repo }) => {
				const typed = { typing: ({ repo: _, ...t }: typeof $.model.typing) => t }
				const done = $.evolve({ ...typed, repoRow: "row" as const })
				if (repo.trim() === "") {
					return shown()?.repo === null
						? done
						: write("repo", null).evolve({ repoRow: "row" as const })
				}
				const address = repoFrom(repo)
				if (address === undefined) {
					return $.evolve({ error: NOT_A_REPO })
				}
				return address === shown()?.repo
					? done
					: write("repo", address).evolve({ repoRow: "row" as const })
			},
			ClickedRepo: () =>
				$.evolve({ repoRow: "editing" as const }).run(
					HtmlCommand.focus(RepoField, () => Component.noop),
				),
			CanceledRepo: () =>
				$.evolve({
					repoRow: "row" as const,
					typing: ({ repo: _, ...t }) => t,
					error: (error) => (error === NOT_A_REPO ? null : error),
				}),
			LeftRepo: () =>
				$.model.typing.repo === undefined ? $.evolve({ repoRow: "row" as const }) : $.model,
			TookAlong: ({ field, day }) =>
				$.send(
					ToastProvider,
					showToast({ id: `took-along:${field}`, title: tookAlongSaid(field, day) }),
				),
			ClickedRestore: () => {
				const project = shown()
				return project === undefined || !project.archived
					? $.model
					: $.evolve({ error: null }).run(
							EditProject.make({ id: project.id, field: "archived", was: true, to: false }).pipe(
								settledAs((reason) =>
									ProjectPageMessage.EditSettled({ request: ON_ITS_PAGE, reason }),
								),
							),
						)
			},
			EditSettled: ({ reason }) => (reason === null ? $.evolve({}) : $.evolve({ error: reason })),
		})
	},
	head: ({ queries }) => [
		Head.title(Option.getOrUndefined(projectOf(queries.detail))?.title ?? "Project"),
	],
	view: keptDrawn((h, model) => {
		const project = projectOf(h.queries.detail)
		if (Option.isNone(project) && refusedAs(h.queries.detail, "NotFound")) {
			return NoSuchPage(h, { key: "no-such-project", props: { what: "project" } })
		}
		const byStatus = countsOf(h.queries.counts) ?? {}
		return Page(
			h,
			{
				contained: true,
				...(Option.isSome(project)
					? {
							beside: ProjectActions(h, {
								key: `beside:${project.value.id}`,
								props: {
									id: project.value.id,
									title: project.value.title,
									archived: project.value.archived,
									part: "start",
								},
							}),
							actions: [
								ProjectActions(h, {
									key: `actions:${project.value.id}`,
									props: {
										id: project.value.id,
										title: project.value.title,
										archived: project.value.archived,
										part: "end",
									},
								}),
								sideToggle(h, model.side, ProjectPageMessage.ToggledSide()),
							],
						}
					: {}),
				trail: [
					{ label: "Projects", href: AppRoute.Projects.href() },
					{
						label: Option.match(project, {
							onNone: () => "Project",
							onSome: (loaded) => loaded.title,
						}),
					},
				],
			},
			ProjectTabs(h, h.props.id, "overview", totalOf(h.queries.counts) ?? 0),
			Option.match(project, {
				onNone: () =>
					readFailed(h.queries.detail)
						? NotLoaded(h, { key: "not-loaded", props: { what: "this project", page: true } })
						: SkeletonList(h, { label: "Loading this project", count: 4 }),
				onSome: (loaded) =>
					projectView(
						h,
						keptAs(h.queries.me, `description:project:${loaded.id}`),
						// a viewer reads it as an archived one is read, without being told it is
						{ ...loaded, archived: loaded.archived || lookingOf(h) },
						loaded.archived,
						lookingOf(h),
						model,
						peopleOf(h.queries.people),
						actorsOf(h.queries.people, h.queries.bots, h.queries.named, h.queries.contacts),
						historyRead(Option.getOrUndefined(stillOpen(h.queries.detail)), h.queries.earlier),
						linksOf(h.queries.detail),
						hooksOf(h.queries.detail),
						prefixShown(h.queries.me),
						byStatus,
						loadedIssues(h.queries.open),
						Option.getOrUndefined(stillOpen(h.queries.host)),
						Option.getOrElse(stillOpen(h.queries.channels), () => []),
						Option.getOrElse(stillOpen(h.queries.automations), () => []).filter(
							(automation) => automation.project === h.props.id,
						),
						AsyncResult.isInitial(h.queries.open),
						answersOther(h.queries.detail, h.queries.me),
					),
			}),
		)
	}),
})

/** The issues still to do in the project, the first few, each linked. */
const openView = (
	h: Html.H<ProjectPageMessage>,
	projectId: string,
	open: ReadonlyArray<IssueListed>,
	prefix: string,
	loading: boolean,
) =>
	h.section.attrs({ "aria-labelledby": "open-heading", ...sx(styles.progress) }).children(
		h.div
			.attrs(sx(styles.progressHead))
			.children(
				h.h2.attrs({ id: "open-heading", ...sx(styles.progressTitle) }).children("Open issues"),
				h.a
					.attrs({ href: projectIssuesHref(projectId), ...sx(touch.target, styles.progressLink) })
					.children("All issues →"),
			),
		loading && open.length === 0
			? SkeletonList(h, { label: "Loading the open issues", shape: "rows", count: 3 })
			: open.length === 0
				? h.p.attrs(sx(styles.openEmpty)).children("Nothing open.")
				: h.ul.attrs(sx(styles.openList)).children(
						...open.slice(0, OPEN_SHOWN).map((issue) => {
							const glyph = statusField.options?.find(
								(option) => option.value === issue.status,
							)?.glyph
							return h.li
								.key(issue.id)
								.children(
									h.a
										.attrs({ href: issueHref(prefix, issue), ...sx(styles.openIssue) })
										.children(
											glyph === undefined ? null : GlyphView(h, glyph, 14),
											RecordKey(h, issueKey(prefix, issue)),
											h.span.attrs(sx(styles.openTitle, styles.openName)).children(issue.title),
										),
								)
						}),
					),
	)

/** The channels about this project, each a link: only when one names it. */
const channelsView = (h: Html.H<ProjectPageMessage>, channels: ReadonlyArray<Channel>) =>
	channels.length > 0 &&
	h.section
		.attrs({ "aria-labelledby": "channels-heading", ...sx(styles.progress) })
		.children(
			h.div
				.attrs(sx(styles.progressHead))
				.children(
					h.h2.attrs({ id: "channels-heading", ...sx(styles.progressTitle) }).children("Channels"),
				),
			h.ul
				.attrs(sx(styles.openList))
				.children(
					...channels.map((channel) =>
						h.li
							.key(channel.id)
							.children(
								h.a
									.attrs({ href: channelHref(channel.id), ...sx(styles.openIssue) })
									.children(
										h.span.attrs(sx(styles.openKey)).children("#"),
										h.span.attrs(sx(styles.openTitle)).children(channel.title),
									),
							),
					),
				),
		)

/** The project's automations, each a link saying whether it is on: only when it has any. */
const automationsView = (
	h: Html.H<ProjectPageMessage>,
	project: DetailedProject,
	automations: ReadonlyArray<Automation>,
) =>
	automations.length > 0 &&
	h.section.attrs({ "aria-labelledby": "automations-heading", ...sx(styles.progress) }).children(
		h.div.attrs(sx(styles.progressHead)).children(
			h.h2
				.attrs({ id: "automations-heading", ...sx(styles.progressTitle) })
				.children("Automations"),
			!project.archived &&
				ButtonLink(h, automateHref(inProject(project.id)), {
					size: "sm",
					emphasis: "ghost",
				}).children("New automation"),
		),
		h.ul
			.attrs(sx(styles.openList))
			.children(
				...automations.map((automation) =>
					h.li
						.key(automation.id)
						.children(
							h.a
								.attrs({ href: automationHref(automation.id), ...sx(styles.openIssue) })
								.children(
									h.span.attrs(sx(styles.openKey)).children(standingDot(automation)),
									h.span.attrs(sx(styles.openTitle)).children(automation.title),
								),
						),
				),
			),
	)

const progressView = (
	h: Html.H<ProjectPageMessage>,
	project: DetailedProject,
	byStatus: Readonly<Record<string, number>>,
) => {
	const progress = progressOf(byStatus)
	const percent = percentOf(progress)
	const started = (byStatus["in_progress"] ?? 0) + (byStatus["in_review"] ?? 0)
	return h.section
		.attrs({ "aria-labelledby": "progress-heading", ...sx(styles.progress) })
		.children(
			h.div
				.attrs(sx(styles.progressHead))
				.children(
					h.h2.attrs({ id: "progress-heading", ...sx(styles.progressTitle) }).children("Progress"),
				),
			h.div
				.attrs({
					role: "progressbar",
					"aria-valuemin": "0",
					"aria-valuemax": "100",
					"aria-valuenow": String(percent),
					"aria-label": `${percent}% done`,
					...sx(styles.bar),
				})
				.children(h.div.attrs(sx(styles.fill, fillWidth.at(percent)))),
			h.div
				.attrs(sx(styles.counts))
				.children(
					count(h, "Scope", String(progress.total)),
					count(h, "Started", String(started)),
					count(h, "Completed", `${progress.done} · ${percent}%`),
				),
		)
}

const count = (h: Html.H<ProjectPageMessage>, label: string, value: string) =>
	h.div
		.attrs(sx(styles.count))
		.children(h.span.children(label), h.span.attrs(sx(styles.countValue)).children(value))

/** The project's properties as pickers in one of their two places: open in the one it was opened from. */
const pickersOf = (
	project: DetailedProject,
	people: ReadonlyArray<Person>,
	picker: OpenPicker,
	at: PickersAt,
) => ({
	status: project.status,
	priority: project.priority,
	lead: project.lead,
	members: project.members ?? null,
	start: project.start,
	target: project.target,
	people,
	place: at,
	state: picker?.at === at ? picker : null,
	messages: {
		opened: (key: ProjectPickerKey) => ProjectPageMessage.OpenedPicker({ at, key }),
		closed: ProjectPageMessage.ClosedPicker(),
		typed: (query: string) => ProjectPageMessage.TypedQuery({ query }),
		picked: (value: string) => ProjectPageMessage.PickedChoice({ value }),
		dated: (key: "start" | "target", day: Day | null) => ProjectPageMessage.PickedDay({ key, day }),
	},
})

const projectView = (
	h: Html.H<ProjectPageMessage> & Looks,
	draft: { readonly draftKey?: string },
	/** archived here too when the reader may only look */
	project: DetailedProject,
	archived: boolean,
	looking: boolean,
	model: {
		readonly picker: OpenPicker
		readonly error: string | null
		readonly starts: number
		readonly repoRow: "row" | "editing"
		readonly side: Side
		readonly typing: {
			readonly title?: Typed | undefined
			readonly repo?: Typed | undefined
		}
	},
	people: ReadonlyArray<Person>,
	actors: ReadonlyArray<Actor>,
	past: HistoryRead,
	links: ReadonlyArray<LinkShown>,
	/** what its repositories' webhooks don't send */
	hooks: ReadonlyArray<HookSaid>,
	prefix: string,
	byStatus: Readonly<Record<string, number>>,
	open: ReadonlyArray<IssueListed>,
	/** what the agents' host has for the project to pick; none where no host is set up */
	host:
		| { readonly environments: ReadonlyArray<HostThing>; readonly vaults: ReadonlyArray<HostThing> }
		| undefined,
	/** the channels that name the project */
	channels: ReadonlyArray<Channel>,
	automations: ReadonlyArray<Automation>,
	/** whether the open issues are still on their way: their empty words wait for the answer */
	loadingOpen: boolean,
	/** who alone sets where its sessions run and what they are given, for a reader who is not them */
	answers: string | null,
) => {
	const coding = codes(project)
	// a viewer or an archived project is told so already, and changes nothing here
	const closed = project.archived ? undefined : whoGives(project, answers, people)
	return RecordLayout(h, {
		id: project.id,
		kind: "project",
		hidden: model.side === "hidden",
		readOnly: project.archived,
		banner:
			archived &&
			ArchivedBanner(h, {
				what: "project",
				restore: { pressed: ProjectPageMessage.ClickedRestore() },
			}),
		head: [
			h.div.attrs(sx(styles.named)).children(
				h.span
					.attrs({ "aria-hidden": "true", ...sx(styles.mark) })
					.children(FrameIcon(h, "cube", 18)),
				h.textarea
					.attrs({
						"aria-label": "Project name",
						rows: "1",
						// an archived project is read, not written: Restore first
						readonly: project.archived ? "" : undefined,
						...sx(record.field, record.title, styles.name),
					})
					.value(model.typing.title?.words ?? project.title)
					.on("input", ({ value }) => ProjectPageMessage.TypedTitle({ title: value }))
					.on("change", ({ value }) => ProjectPageMessage.ChangedTitle({ title: value }))
					// Enter ends the name and goes on to the description; leaving the field keeps it
					.on(
						"keydown",
						({ key, shift, composing }) =>
							key === "Enter" && !shift && !composing
								? ProjectPageMessage.EnteredTitle()
								: undefined,
						{ preventDefault: true },
					),
			),
		],
		main: [
			// the description, then what is on the project: each part a line of its own once it
			// holds something, and one small control in the last row until then
			h.div.attrs(sx(quiet.row)).children(
				DescriptionOn(h, {
					key: `description:${project.id}`,
					props: {
						home: { _tag: "Project", id: project.id },
						text: project.description,
						quiet: true,
						starts: model.starts,
						readOnly: project.archived,
						...draft,
					},
				}),
				AttachmentsOn(h, {
					key: `attachments:${project.id}`,
					props: { homeType: "project", home: project.id, readOnly: project.archived, quiet: true },
				}),
				DocsOn(h, {
					key: `docs:${project.id}`,
					props: {
						homeType: "project",
						home: project.id,
						readOnly: project.archived,
						quiet: true,
					},
				}),
			),
			model.error !== null &&
				InlineNotice(h, { tone: "danger", text: model.error, comesIntoView: true }),
			model.typing.title?._tag === "NotSaved" &&
				InlineNotice(h, { tone: "danger", text: NOT_SAVED.title }),
			model.typing.repo?._tag === "NotSaved" &&
				InlineNotice(h, { tone: "danger", text: NOT_SAVED.repo }),
			progressView(h, project, byStatus),
			openView(h, project.id, open, prefix, loadingOpen),
			ProjectMilestones(h, {
				key: `milestones:${project.id}`,
				props: { project: project.id, archived: project.archived },
			}),
			channelsView(h, channels),
			automationsView(h, project, automations),
			coding &&
				ProjectCoding(h, {
					key: `coding:${project.id}`,
					props: { project: project.id, archived: project.archived },
				}),
			// one stream: what changed and what was said, in the order it happened, then the composer
			RecordActivity(h, {
				key: `activity:${project.id}`,
				props: {
					type: "project",
					id: project.id,
					archived,
					earlier: past.earlier,
					lines: activityLines({
						activity: past.history,
						actors,
						record: { what: "project", fields: projectFields(people) },
						links,
						prefix,
						undo: !looking,
						goBack: !looking,
					}),
				},
				onEmit: { AskedEarlier: () => ProjectPageMessage.AskedEarlier() },
			}),
		],
		side: [
			ProjectPickers(h, {
				...pickersOf(project, people, model.picker, "side"),
				look: "rows",
				parts: "properties",
			}),
			// where its code is kept: a pull request there moves the issues of this project that it fixes,
			// and coding sessions of the project work on it. A row like the others; pressed, its
			// address is edited in its place
			h.div.attrs(sx(styles.repo)).children(
				model.repoRow === "editing" || model.typing.repo !== undefined
					? Input(h, { size: "sm" })
							.ref(RepoField)
							.attrs({
								type: "url",
								inputmode: "url",
								autocomplete: "off",
								spellcheck: "false",
								"aria-label": "Repository",
								placeholder: "https://github.com/owner/name",
								...(project.archived ? { disabled: "" } : {}),
							})
							.value(model.typing.repo?.words ?? project.repo ?? "")
							.on("input", ({ value }) => ProjectPageMessage.TypedRepo({ repo: value }))
							.on("change", ({ value }) => ProjectPageMessage.ChangedRepo({ repo: value }))
							.on("blur", ProjectPageMessage.LeftRepo())
							.on("keydown", ({ key }) =>
								key === "Escape" ? ProjectPageMessage.CanceledRepo() : undefined,
							)
					: h.button
							.attrs({
								type: "button",
								// the words shown say an empty one already: "Repository", not "Repository: Repository"
								"aria-label":
									project.repo === null ? "Repository" : `Repository: ${repoWords(project.repo)}`,
								title:
									project.repo ??
									"Where this project's code is kept. Pull requests there can move its issues.",
								...(project.archived ? { disabled: "" } : {}),
								...pickerTrigger("rows"),
							})
							.on("click", ProjectPageMessage.ClickedRepo())
							.children(
								h.span
									.attrs(pickerIcon(project.repo === null))
									.children(FrameIcon(h, "branch", 14)),
								h.span
									.attrs(sx(styles.repoWords))
									.children(
										project.repo === null
											? h.span.attrs(pickerEmpty(true)).children("Repository")
											: repoWords(project.repo),
									),
							),
			),
		],
		// where its coding sessions run and the keys they get: there only with a host to pick from and
		// a repository for those sessions to work on. A narrow page keeps them under everything else
		...(coding
			? {
					setup: [
						// what never comes from a repository is neither sent to a session nor shown
						...(host === undefined ? [] : hooks).map(({ repo, words }) =>
							h.p
								.key(`hook:${repo}`)
								.attrs(sx(styles.limitNote))
								.children(
									words,
									" ",
									h.a
										.attrs({
											href: `${repo}/settings/hooks`,
											target: "_blank",
											rel: "noopener noreferrer",
											"data-outside": "",
											...sx(touch.target),
										})
										.children("Open its webhooks"),
								),
						),
						closed !== undefined && h.p.attrs(sx(styles.limitNote)).children(closed),
						...(host === undefined || project.repo === null
							? []
							: (
									[
										[
											["environment", "vaults"],
											"given",
											closed === undefined ? "changes" : "reads",
										],
										[["session_hours", "merge_method"], "setup", "changes"],
									] as const
								).map(([only, place, access]) =>
									ProjectPickers(h, {
										...pickersOf(project, people, model.picker, "side"),
										look: "rows",
										parts: "host",
										only,
										// its menus are its own: the properties above have theirs under "side"
										place,
										access,
										host: {
											environment: project.environment,
											vaults: project.vaults,
											sessionHours: project.session_hours ?? null,
											mergeMethod: project.merge_method ?? null,
											environments: host.environments,
											vaultsToPick: host.vaults,
										},
									}),
								)),
						// what the time limit means, under those rows: it is read when a session is looked at
						host !== undefined &&
							project.repo !== null &&
							h.p.attrs(sx(styles.limitNote)).children(TIME_LIMIT_NOTE),
						// what each of its sessions' machines has, and how it reaches out: its lead's to set
						ProjectCloud(h, {
							key: `cloud:${project.id}`,
							props: {
								id: project.id,
								archived: project.archived,
								stored: project.cloud ?? null,
								picked: (project.environment ?? null) !== null,
								closed,
							},
						}),
						// the token its sessions use for the repository, and the secrets they may use: the lead's to set
						host !== undefined &&
							project.repo !== null &&
							ProjectRepoAccess(h, {
								key: `repo-access:${project.id}`,
								props: { id: project.id, archived: project.archived, repo: project.repo, closed },
							}),
						host !== undefined &&
							project.repo !== null &&
							Secrets(h, {
								key: `secrets:${project.id}`,
								props: { of: "projects", id: project.id, archived: project.archived, closed },
							}),
						// each member's own private conversation in the team's chat app, which starts a session of the project
						host !== undefined &&
							ProjectChatApp(h, {
								key: `chat-app:${project.id}`,
								props: { id: project.id, title: project.title, archived: project.archived },
							}),
					],
				}
			: {}),
	})
}
