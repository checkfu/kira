import { an } from "@kira/board/Automations"
import { BotId } from "@kira/board/Bots"
import { UndoRun } from "@kira/board/Sessions"
import type { SessionLine, UndoGroup } from "@kira/board/Sessions"
import { Option, Schema } from "effect"
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { archiveSaid, saidOf } from "../ActivityFeed.ts"
import type { Described } from "../ActivityFeed.ts"
import { ago, DAY, HOUR } from "../Dates.ts"
import type { Actor } from "../Issue.ts"
import { listFields } from "../fields.ts"
import {
	actorsOf,
	Bots,
	botsOf,
	failureText,
	GetMe,
	GroupChangesOf,
	HostedBots,
	HostedBotsShared,
	nameOf,
	People,
	peopleOf,
	PlanGroupUndo,
	PlanSessionUndo,
	prefixShown,
	Projects,
	projectsOf,
	ReviewSession,
	SessionChangesOf,
	SessionsOf,
	UndoChange,
	UndoGroupRun,
	UndoSession,
} from "../Kira.ts"
import { nowOf, nowSource } from "../Now.ts"
import { projectFields } from "../ProjectPage.ts"
import { AppRoute, changesSinceHref, placeHref } from "../routes.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { Badge } from "../ui/uicontext/components/Badge.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { EmptyState } from "../ui/uicontext/components/EmptyState.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { changes, countsOf, facedBot, loading, part, sessionName, sinceText } from "./parts.ts"
import { BotFace } from "./Face.ts"
import { plural } from "../Plural.ts"

// A list of changes that can be put back: one bot's session on a day, everything one person
// or bot changed since a moment, or everything an import brought in. Every change is under
// the issue or project it is on, with Undo for one and Undo all for what still stands.

export const SessionShown = Schema.TaggedStruct("Session", {
	bot: Schema.String,
	day: Schema.String,
})
/** everything one person or bot changed since a moment that still stands */
export const ChangesShown = Schema.TaggedStruct("Changes", {
	by: Schema.String,
	from: Schema.Finite,
})
/** everything an import brought in that still stands */
export const ImportShown = Schema.TaggedStruct("Import", { id: Schema.String })
/** everything one run of an automation changed that still stands */
export const RunShown = Schema.TaggedStruct("Run", { id: Schema.String })
const ChangesShows = Schema.Union([SessionShown, ChangesShown, ImportShown, RunShown])
type ChangesShows = typeof ChangesShows.Type

const ChangesMessage = UiSchema.TaggedEnum({
	ClickedUndo: { seq: Schema.Int },
	ClickedUndoAll: {},
	/** what Undo all would do, line by line: shown until it runs or the preview closes */
	Planned: { plan: UndoRun },
	Ran: { run: UndoRun },
	/** a group undo ran: its key lets it be undone in turn */
	RanGroup: { run: UndoRun, key: Schema.String },
	ClickedUndoThatUndo: {},
	ClickedReviewed: { on: Schema.Boolean },
	CanceledUndoAll: {},
	ConfirmedUndoAll: {},
	Settled: { title: Schema.String, failed: Schema.Boolean },
})

/**
 * The group a page undoes: an import, an automation's run, or who and since when, until never, so
 * the page's question stays the same as it reads again.
 */
const groupOf = (shows: GroupShown): UndoGroup => {
	switch (shows._tag) {
		case "Import":
			return { import: shows.id }
		case "Run":
			return { run: shows.id }
		case "Changes":
			return { by: shows.by, from: shows.from, until: Number.MAX_SAFE_INTEGER }
	}
}

/** What a group page says it lists, and what it says when nothing of it stands. */
const groupWords = (shows: GroupShown, who: string) => {
	switch (shows._tag) {
		case "Import":
			return {
				lists: "What the import brought in",
				none: "Nothing the import brought in still stands.",
			}
		case "Run":
			// a bot step's changes are known to be the run's once it is over (RunReceipts.ts)
			return { lists: "What the run changed", none: "Nothing the run changed still stands." }
		case "Changes":
			return {
				lists: `What ${who} changed since then`,
				none: "Nothing changed since then still stands.",
			}
	}
}

/** The pages that show a group's changes. */
type GroupShown = Extract<ChangesShows, { readonly _tag: "Changes" | "Import" | "Run" }>

const isGroup = (shows: ChangesShows): shows is GroupShown => shows._tag !== "Session"

/** The records a person archives and restores, by type, as a line names them; a doc by its kind. */
const ARCHIVED_WHAT = {
	doc: (line) => (line.home?.kind === "" || line.home === null ? "doc" : line.home.kind),
	table: () => "table",
	row: () => "row",
	channel: () => "channel",
	automation: () => "automation",
} satisfies Readonly<Record<string, (line: SessionLine) => string>>

/** A line's type is one of the records archived and restored. */
const isArchivedType = (type: string): type is keyof typeof ARCHIVED_WHAT =>
	Object.hasOwn(ARCHIVED_WHAT, type)

/** A line on something other than an issue or project itself, in words. */
export const otherSaid = (line: SessionLine): string => {
	// "an automation", "a code session": the type's own name, with its article
	const what = an(line.type.replaceAll("_", " "))
	const archived = isArchivedType(line.type) ? ARCHIVED_WHAT[line.type] : undefined
	switch (line.field) {
		case "created":
			// what is said (a message, an update) is posted; anything else is made
			return line.type === "link"
				? "added a link"
				: line.type === "message" || line.type === "update"
					? `posted ${what}`
					: `made ${what}`
		case "archived":
			// a record is archived and restored; what is said on one (a message) is taken back
			return archived !== undefined
				? archiveSaid(line.now, archived(line))
				: line.now === true
					? `took back ${what}`
					: `put back ${what}`
		default:
			return `edited ${what}`
	}
}

/** What a change did, in words, on any record. */
export const changeSaid = (
	line: SessionLine,
	issue: Described,
	project: Described,
	actors: ReadonlyArray<Actor>,
): string =>
	line.type === "issue"
		? saidOf(line, issue, actors)
		: line.type === "project"
			? saidOf(line, project, actors)
			: otherSaid(line)

/** The place a change is on, by name: "KIR-12 Login fails", "Launch". */
export const homeName = (home: NonNullable<SessionLine["home"]>, prefix: string): string =>
	home.type === "issue" && home.number !== null
		? `${prefix}-${home.number} ${home.title}`
		: home.title

/**
 * A group's heading: its record's name, a link to the record's own page when it has one. With
 * no record, it is erased since only when it really is; otherwise this page can't show where.
 */
const homeHeading = <M>(
	h: Html.H<M>,
	group: ReturnType<typeof groupsOf>[number],
	prefix: string,
) => {
	const { home } = group
	if (home === null) {
		return h.span
			.attrs(sx(part.home))
			.children(group.lines.some((line) => line.gone) ? "Erased since" : "Can't be shown here")
	}
	const name = homeName(home, prefix)
	const href = placeHref(prefix, home)
	return href === undefined
		? h.span.attrs(sx(part.home)).children(name)
		: h.a.attrs({ href, ...sx(part.home) }).children(name)
}

/** Lines in groups, one per issue or project, in the order each was first touched. */
const groupsOf = (lines: ReadonlyArray<SessionLine>) => {
	const groups = new Map<string, { home: SessionLine["home"]; lines: Array<SessionLine> }>()
	for (const line of lines) {
		const key =
			line.home === null ? `gone:${line.type}:${line.record}` : `${line.home.type}:${line.home.id}`
		const group = groups.get(key) ?? { home: line.home, lines: [] }
		group.lines.push(line)
		groups.set(key, group)
	}
	return [...groups.values()]
}

/**
 * The Bots app: what connected bots did, a day at a time, and what was
 * refused. A session opens to every change it made, under the issue or project
 * each is on, with Undo for one and Undo all for what still stands.
 */
type Ending = UndoRun["lines"][number]

/**
 * Where Undo all stands, one at a time: not asked, its preview open while the plan is worked
 * out, the preview open with its plan, or run, with how each line ended.
 */
const UndoAll = Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	Schema.TaggedStruct("Planning", {}),
	Schema.TaggedStruct("Planned", { plan: UndoRun }),
	Schema.TaggedStruct("Ran", {
		run: UndoRun,
		/** the key of a group undo just run, while it can still be undone from here */
		undone: Schema.NullOr(Schema.String),
	}),
])
type UndoAll = typeof UndoAll.Type

const CLOSED: UndoAll = { _tag: "Closed" }

/** The lines a preview marks ahead of time, or a run marked: none while there is neither. */
const endingsOf = (undo: UndoAll): UndoRun["lines"] => {
	switch (undo._tag) {
		case "Closed":
		case "Planning":
			return []
		case "Planned":
			return undo.plan.lines
		case "Ran":
			return undo.run.lines
	}
}

/** How a line will end in the open preview, or how it ended once Undo all ran. */
const endingOf = (undo: UndoAll, seq: number): Ending | undefined =>
	endingsOf(undo).find((line) => line.seq === seq)

/** The preview's words: what it says, what its button says, and whether the button can be used. */
const previewOf = (undo: UndoAll) => {
	switch (undo._tag) {
		case "Closed":
		case "Ran":
			return { open: false, says: WORKING_OUT, confirm: "Undo all", can: false }
		case "Planning":
			return { open: true, says: WORKING_OUT, confirm: "Undo all", can: false }
		case "Planned":
			return {
				open: true,
				says: planSentence(undo.plan),
				confirm: `Put back ${undo.plan.undone}`,
				can: undo.plan.undone > 0,
			}
	}
}

/** A line's end, worded for the preview ("will be") or for after the run. */
const endingMark = <M>(h: Html.H<M>, ending: Ending, ahead: boolean) =>
	ending.outcome === "reverted"
		? Badge(h, { size: "sm", tone: "success", emphasis: "soft" }).children(
				ahead ? "Will be put back" : "Put back",
			)
		: Badge(h, {
				size: "sm",
				tone: ending.outcome === "conflict" ? "warning" : "neutral",
				emphasis: "outline",
			})
				.attrs({ title: ending.why ?? undefined })
				// the board's reason on hover: the line already shows what is there now
				.children(ending.outcome === "conflict" ? "Changed since" : "Can't be put back")
const WORKING_OUT = "Working out what can be put back…"

/** The preview in one sentence: what goes back, and what is left and why. */
const planSentence = (plan: UndoRun) => {
	const conflicts = plan.lines.filter((line) => line.outcome === "conflict").length
	const cannot = plan.lines.filter((line) => line.outcome === "cannot").length
	const left = [
		...(conflicts > 0 ? [`${changes(conflicts)} someone has changed since`] : []),
		...(cannot > 0 ? [`${changes(cannot)} nothing can put back`] : []),
	]
	return [
		plan.undone === 0
			? "Nothing here can be put back."
			: `${changes(plan.undone)} will be put back, newest first.`,
		...(left.length > 0
			? [
					`Left as ${conflicts + cannot === 1 ? "it is" : "they are"}: ${left.join(", and ")}. Each is marked in the list.`,
				]
			: []),
		"The undo is recorded, and can be undone in turn.",
	].join(" ")
}

export const Changes = Html.component({
	name: "BotChanges",
	// the shell's clock: this screen says how long ago things were
	reads: { now: nowSource },
	props: Schema.Struct({ shows: ChangesShows }),
	model: Schema.Struct({
		undo: UndoAll,
	}),
	message: ChangesMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		sessions: { query: SessionsOf, args: () => ({ take: 100 }) },
		// a session's bot, for its face: asked only on a session's page
		hosted: {
			query: HostedBots,
			args: ({ props }) => (props.shows._tag === "Session" ? {} : undefined),
		},
		shared: {
			query: HostedBotsShared,
			args: ({ props }) => (props.shows._tag === "Session" ? {} : undefined),
		},
		changes: {
			query: SessionChangesOf,
			args: ({ props }) =>
				props.shows._tag === "Session" ? { bot: props.shows.bot, day: props.shows.day } : undefined,
		},
		group: {
			query: GroupChangesOf,
			args: ({ props }) => (isGroup(props.shows) ? { group: groupOf(props.shows) } : undefined),
		},
	},
}).make({
	init: () => ({ undo: CLOSED }),
	head: ({ props, queries }) => {
		const shows = props.shows
		if (shows._tag === "Changes") {
			return [Head.title(`Changes since ${sinceText(shows.from)}`)]
		}
		if (shows._tag === "Import") {
			return [Head.title("What an import brought in")]
		}
		if (shows._tag === "Run") {
			return [Head.title("What a run changed")]
		}
		const session = Option.getOrUndefined(AsyncResult.value(queries.sessions))?.find(
			(each) => each.bot === shows.bot && each.day === shows.day,
		)
		return [Head.title(`${session?.client ?? "Session"} · ${shows.day}`)]
	},
	update: ($, message) => {
		const undo = $.model.undo
		const previewing = undo._tag === "Planning" || undo._tag === "Planned"
		/** a run's answer: how each line ended, unless a new preview is open, which stays */
		const ran = (run: UndoRun, undone: string | null) =>
			$.evolve({ undo: previewing ? undo : { _tag: "Ran", run, undone } })
		const settled = Command.match({
			onSuccess: (run: UndoRun) => ChangesMessage.Ran({ run }),
			onFailure: (failure: Parameters<typeof failureText>[0]) =>
				ChangesMessage.Settled({ title: failureText(failure), failed: true }),
		})
		return ChangesMessage.match(message, {
			ClickedUndo: ({ seq }) =>
				$.run(
					UndoChange.make({ seq }).pipe(
						Command.match({
							onSuccess: () => ChangesMessage.Settled({ title: "Put back.", failed: false }),
							onFailure: (failure) =>
								ChangesMessage.Settled({ title: failureText(failure), failed: true }),
						}),
					),
				),
			ClickedUndoAll: () => {
				const shows = $.props.shows
				const planned = Command.match({
					onSuccess: (plan: UndoRun) => ChangesMessage.Planned({ plan }),
					onFailure: (failure: Parameters<typeof failureText>[0]) =>
						ChangesMessage.Settled({ title: failureText(failure), failed: true }),
				})
				const opening = $.evolve({ undo: { _tag: "Planning" } })
				return shows._tag === "Session"
					? opening.run(PlanSessionUndo.make({ bot: shows.bot, day: shows.day }).pipe(planned))
					: isGroup(shows)
						? opening.run(PlanGroupUndo.make({ group: groupOf(shows) }).pipe(planned))
						: $.model
			},
			// a plan that comes back after the preview closed is dropped with it
			Planned: ({ plan }) =>
				undo._tag === "Planning" ? $.evolve({ undo: { _tag: "Planned", plan } }) : $.model,
			Ran: ({ run }) =>
				ran(run, null).send(
					ToastProvider,
					showToast({
						id: `bots:ran:${run.undone}:${run.left}`,
						title:
							run.left === 0
								? `Put back ${plural(run.undone, "change")}.`
								: `Put back ${run.undone}; ${run.left} left as ${run.left === 1 ? "it is" : "they are"}.`,
						variant: "success",
					}),
				),
			RanGroup: ({ run, key }) =>
				ran(run, run.undone > 0 ? key : null).send(
					ToastProvider,
					showToast({
						id: `bots:group:${key}`,
						title:
							run.left === 0
								? `Put back ${changes(run.undone)}.`
								: `Put back ${run.undone}; ${run.left} left as ${run.left === 1 ? "it is" : "they are"}.`,
						variant: "success",
					}),
				),
			ClickedUndoThatUndo: () =>
				undo._tag !== "Ran" || undo.undone === null
					? $.model
					: $.evolve({ undo: CLOSED }).run(
							UndoGroupRun.make({ group: { undo: undo.undone } }).pipe(
								Command.match({
									onSuccess: ({ run }) =>
										ChangesMessage.Settled({
											title: `Undid that undo: ${changes(run.undone)} as ${run.undone === 1 ? "it was" : "they were"} again.`,
											failed: false,
										}),
									onFailure: (failure) =>
										ChangesMessage.Settled({ title: failureText(failure), failed: true }),
								}),
							),
						),
			ClickedReviewed: ({ on }) => {
				const shows = $.props.shows
				return shows._tag !== "Session"
					? $.model
					: $.run(
							ReviewSession.make({ bot: BotId.make(shows.bot), day: shows.day, on }).pipe(
								Command.match({
									onSuccess: () =>
										ChangesMessage.Settled({
											title: on ? "Marked reviewed." : "Marked not reviewed.",
											failed: false,
										}),
									onFailure: (failure) =>
										ChangesMessage.Settled({ title: failureText(failure), failed: true }),
								}),
							),
						)
			},
			CanceledUndoAll: () => (previewing ? $.evolve({ undo: CLOSED }) : $.model),
			ConfirmedUndoAll: () => {
				const shows = $.props.shows
				// only a preview with its plan can be confirmed: its button is off until then
				if (undo._tag !== "Planned") {
					return $.model
				}
				const closing = $.evolve({ undo: CLOSED })
				return shows._tag === "Session"
					? closing.run(UndoSession.make({ bot: shows.bot, day: shows.day }).pipe(settled))
					: isGroup(shows)
						? closing.run(
								UndoGroupRun.make({ group: groupOf(shows) }).pipe(
									Command.match({
										onSuccess: ({ run, key }) => ChangesMessage.RanGroup({ run, key }),
										onFailure: (failure) =>
											ChangesMessage.Settled({ title: failureText(failure), failed: true }),
									}),
								),
							)
						: closing
			},
			Settled: ({ title, failed }) =>
				$.send(
					ToastProvider,
					showToast({ id: `bots:${title}`, title, variant: failed ? "danger" : "success" }),
				),
		})
	},
	view: (h, model) => {
		const shows = h.props.shows
		const now = nowOf(h)
		const people = peopleOf(h.queries.people)
		const actors = actorsOf(h.queries.people, h.queries.bots)
		const sessions = Option.getOrUndefined(AsyncResult.value(h.queries.sessions))
		const sessionsHref = AppRoute.Bots.href()
		const session =
			shows._tag === "Session"
				? sessions?.find((each) => each.bot === shows.bot && each.day === shows.day)
				: undefined
		const who = shows._tag === "Changes" ? nameOf(actors, shows.by) : ""
		const ranAs =
			shows._tag === "Run"
				? (Option.getOrUndefined(AsyncResult.value(h.queries.group))?.[0]?.run ?? undefined)
				: undefined
		const title =
			shows._tag === "Changes"
				? `${who} since ${sinceText(shows.from)}`
				: shows._tag === "Import"
					? "What an import brought in"
					: shows._tag === "Run"
						? ranAs === undefined
							? "What a run changed"
							: `What ${ranAs.title}, run ${ranAs.number} changed`
						: // a session's day is cut at UTC, not the reader's midnight: the title says so
							session === undefined
							? `${shows.day} (UTC)`
							: `${sessionName(session, actors)} · ${shows.day} (UTC)`
		const preview = previewOf(model.undo)
		const read = isGroup(shows) ? h.queries.group : h.queries.changes
		const lines = Option.getOrUndefined(AsyncResult.value(read))
		// a day this bot changed nothing: an address kept or typed, as the list never offers one
		const nothing = shows._tag === "Session" && session === undefined && lines?.length === 0
		const prefix = prefixShown(h.queries.me)
		const issueRecord: Described = {
			what: "issue",
			fields: listFields(people, projectsOf(h.queries.projects), botsOf(h.queries.bots)),
		}
		const projectRecord: Described = { what: "project", fields: projectFields(people) }
		const lineView = (line: SessionLine) => {
			const said = changeSaid(line, issueRecord, projectRecord, actors)
			// put back since, by anyone: it stays in the session, struck through
			const undone = line.undoes === null && !line.standing
			const ending = endingOf(model.undo, line.seq)
			return h.li
				.key(String(line.seq))
				.attrs(sx(part.line))
				.children(
					h.span
						.attrs(sx(part.lineText, undone && part.undone))
						.children(
							line.undoes === null ? said : `${said}, undoing an earlier change`,
							` · ${ago(line.at, now)}`,
						),
					ending !== undefined && endingMark(h, ending, model.undo._tag === "Planned"),
					line.standing &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ "aria-label": `Undo: ${said}`, title: "Undo this change" })
							.on("click", ChangesMessage.ClickedUndo({ seq: line.seq }))
							.children("Undo"),
				)
		}
		return Page(
			h,
			{ trail: [{ label: "Sessions", href: sessionsHref }, { label: title }] },
			PageColumn(
				h,
				{ style: part.body },
				isGroup(shows) &&
					h.div.attrs(sx(part.head)).children(
						h.p
							.attrs(sx(part.lede, part.lineText))
							.children(
								`${groupWords(shows, who).lists} that still stands${lines === undefined ? "" : `: ${changes(lines.length)}`}. Undo all puts back each, newest first; a change someone has made since is left as it is.`,
							),
						// the spans count back from the shared time: offered once it has been read
						...(shows._tag !== "Changes" || now === null
							? []
							: (
									[
										["Last hour", HOUR],
										["Last day", DAY],
										["Last week", 7 * DAY],
									] as const
								).map(([label, span]) =>
									ButtonLink(h, changesSinceHref(shows.by, now - span), {
										size: "sm",
										emphasis: "ghost",
									}).children(label),
								)),
						model.undo._tag === "Ran" &&
							model.undo.undone !== null &&
							Button(h, { size: "sm", emphasis: "outline" })
								.on("click", ChangesMessage.ClickedUndoThatUndo())
								.children("Undo that undo"),
						lines !== undefined &&
							lines.length > 0 &&
							Button(h, { size: "sm", emphasis: "outline" })
								.on("click", ChangesMessage.ClickedUndoAll())
								.children(`Undo all ${lines.length}`),
					),
				shows._tag === "Session" &&
					!nothing &&
					h.div.attrs(sx(part.head)).children(
						// the bot whose day this is, by its face, as everywhere else
						BotFace(h, {
							bot: facedBot(shows.bot, [
								...Option.getOrElse(AsyncResult.value(h.queries.hosted), () => []),
								...Option.getOrElse(AsyncResult.value(h.queries.shared), () => []),
							]),
							size: "md",
						}),
						h.p
							.attrs(sx(part.lede, part.lineText))
							.children(
								session === undefined
									? "Everything this bot changed that day."
									: `${countsOf(session)}. Undo all puts back what still stands; a change someone has made since is left as it is.`,
							),
						session !== undefined &&
							Button(h, { size: "sm", emphasis: session.reviewed ? "ghost" : "outline" })
								.attrs({ "aria-pressed": session.reviewed ? "true" : "false" })
								.on("click", ChangesMessage.ClickedReviewed({ on: !session.reviewed }))
								.children(session.reviewed ? "Reviewed" : "Mark reviewed"),
						session !== undefined &&
							session.standing > 0 &&
							Button(h, { size: "sm", emphasis: "outline" })
								.on("click", ChangesMessage.ClickedUndoAll())
								.children(`Undo all ${session.standing}`),
					),
				lines === undefined
					? loading(h, read)
					: nothing
						? EmptyState(h, {
								title: "No changes that day",
								hint: "What a bot changes shows on the day it changed it, by UTC.",
								actions: ButtonLink(h, sessionsHref, { size: "sm" }).children("All sessions"),
							})
						: lines.length === 0
							? h.p
									.attrs(sx(part.empty))
									.children(
										isGroup(shows) ? groupWords(shows, who).none : "This session changed nothing.",
									)
							: groupsOf(lines).map((group, index) =>
									h.section
										.key(String(index))
										.attrs(sx(part.group))
										.children(
											homeHeading(h, group, prefix),
											h.ul.attrs(sx(part.list)).children(group.lines.map(lineView)),
										),
								),
			),
			ConfirmDialog(h, {
				key: "undo-session",
				open: preview.open,
				title: `Undo all from ${title}?`,
				description: preview.says,
				confirmLabel: preview.confirm,
				confirmDisabled: !preview.can,
				onCancel: ChangesMessage.CanceledUndoAll(),
				onConfirm: ChangesMessage.ConfirmedUndoAll(),
			}),
		)
	},
})
