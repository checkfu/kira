import { lookingOf, lookingSource, looksOnly } from "../Looking.ts"
import { an } from "@kira/board/Automations"
import { GroupPreview, UndoRun } from "@kira/board/Sessions"
import type { SessionLine, UndoGroup } from "@kira/board/Sessions"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { archiveSaid, saidOf } from "../ActivityFeed.ts"
import type { Described } from "../ActivityFeed.ts"
import { ago, DAY, HOUR } from "../Dates.ts"
import { channelName } from "../Chat.ts"
import type { Actor } from "../Issue.ts"
import { listFields } from "../fields.ts"
import {
	actorsOf,
	AutomationOf,
	Bots,
	botsOf,
	failureText,
	GetMe,
	GroupChangesOf,
	nameOf,
	People,
	peopleOf,
	PlanGroupUndo,
	prefixShown,
	Projects,
	projectsOf,
	refusedAs,
	UndoChange,
	UndoGroupRun,
} from "../Kira.ts"
import { NoSuchPage } from "../NoSuchPage.ts"
import { nowOf, nowSource } from "../Now.ts"
import { projectFields } from "../ProjectPickers.ts"
import { capitalized } from "../ScheduleWords.ts"
import {
	AppRoute,
	automationHref,
	automationRunHref,
	automationsHref,
	changesSinceHref,
	placeHref,
} from "../routes.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { Badge } from "../ui/uicontext/components/Badge.ts"
import { Button, ButtonLabel, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { changes, loading, part, sinceText } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

// A list of changes that can be put back: everything one person or bot changed since a moment,
// everything an import brought in, or everything one run of an automation changed. Every change is
// under the issue or project it is on, with Undo for one and Undo all for what still stands.

/** everything one person or bot changed since a moment that still stands */
export const ChangesShown = Schema.TaggedStruct("Changes", {
	by: Schema.String,
	from: Schema.Finite,
})
/** everything an import brought in that still stands */
export const ImportShown = Schema.TaggedStruct("Import", { id: Schema.String })
/** everything one run of an automation changed that still stands, a page of Automations */
export const RunShown = Schema.TaggedStruct("Run", {
	/** the automation's id */
	automation: Schema.String,
	/** which of its runs, by its number, as the address says it */
	number: Schema.String,
})
const ChangesShows = Schema.Union([ChangesShown, ImportShown, RunShown])
type ChangesShows = typeof ChangesShows.Type

/** The lines a group shows before it is asked for the rest. */
const LINES_SHOWN = 20

const ChangesMessage = UiSchema.TaggedEnum({
	/** a long group's other lines, by its key */
	ShowedAll: { group: Schema.String },
	ClickedUndo: { seq: Schema.Int },
	ClickedUndoAll: {},
	/** what Undo all would do, line by line: shown until it runs or the preview closes */
	Planned: { request: Schema.Int, plan: GroupPreview },
	GroupFailed: { request: Schema.Int, title: Schema.String },
	Navigated: {},
	/** a group undo ran: its key lets it be undone in turn */
	RanGroup: { request: Schema.Int, run: UndoRun, key: Schema.String },
	ClickedUndoThatUndo: {},
	CanceledUndoAll: {},
	ConfirmedUndoAll: {},
	Settled: { title: Schema.String, failed: Schema.Boolean },
})

/**
 * The group a page undoes: an import, an automation's run, or who and since when, until never, so
 * the page's question stays the same as it reads again.
 */
const groupOf = (shows: ChangesShows): UndoGroup => {
	switch (shows._tag) {
		case "Import":
			return { import: shows.id }
		case "Run":
			return { run: `${shows.automation}.${shows.number}` }
		case "Changes":
			return { by: shows.by, from: shows.from, until: Number.MAX_SAFE_INTEGER }
	}
}

/** What a group page says it lists, and what it says when nothing of it stands. */
const groupWords = (shows: ChangesShows, who: string) => {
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

/**
 * Where a group page is, before its own name: an import under Settings, a run under its automation
 * in Automations, anyone's changes in Bots. A run's automation is named once it is read.
 */
const trailOf = (
	shows: ChangesShows,
	automation: string | undefined,
): ReadonlyArray<{ readonly label: string; readonly href: string }> => {
	switch (shows._tag) {
		case "Import":
			return [
				{ label: "Import", href: AppRoute.SettingsSection.href({ params: { section: "import" } }) },
			]
		case "Run":
			return [
				{ label: "Automations", href: automationsHref() },
				...(automation === undefined
					? []
					: [{ label: automation, href: automationHref(shows.automation) }]),
				{ label: `Run ${shows.number}`, href: automationRunHref(shows.automation, shows.number) },
			]
		case "Changes":
			return [{ label: "Bots", href: AppRoute.Bots.href() }]
	}
}

/** The records a person archives and restores, by type, as a line names them; a doc by its kind. */
const ARCHIVED_WHAT = {
	doc: (line) => (line.home?.kind === "" || line.home === null ? "doc" : line.home.kind),
	table: () => "table",
	row: () => "row",
	channel: () => "channel",
	automation: () => "automation",
	dashboard: () => "dashboard",
	label: () => "label",
	skill: () => "skill",
	shared_note: () => "shared note",
	template: () => "template",
} satisfies Readonly<Record<string, (line: SessionLine) => string>>

/** A line's type is one of the records archived and restored. */
const isArchivedType = (type: string): type is keyof typeof ARCHIVED_WHAT =>
	Object.hasOwn(ARCHIVED_WHAT, type)

/** A record's type as a person says it: "automation", "code session". */
const typeWord = (type: string): string =>
	type === "hosted_bot" ? "bot" : type.replaceAll("_", " ")

/** A line on something other than an issue or project itself, in words. */
export const otherSaid = (line: SessionLine): string => {
	const archived = isArchivedType(line.type) ? ARCHIVED_WHAT[line.type] : undefined
	const what = an(archived?.(line) ?? typeWord(line.type))
	switch (line.field) {
		case "created":
			// what is said (a message, an update) is posted; anything else is made
			return line.type === "link"
				? "added a link"
				: line.type === "message" || line.type === "update"
					? `posted ${what}`
					: `made ${what}`
		case "archived":
			// a cycle's page has Delete, and its undo
			if (line.type === "cycle") {
				return line.now === true ? `deleted ${what}` : `restored ${what}`
			}
			// a record is archived and restored; what is said on one (a message) is taken back
			return archived !== undefined
				? archiveSaid(line.now, archived(line))
				: line.now === true
					? `took back ${what}`
					: `put back ${what}`
		case "closed":
			// a cycle is closed once its last day has passed, and can be opened again
			return line.now === true ? `closed ${what}` : `opened ${what} again`
		case "title":
		case "name":
			return typeof line.now === "string"
				? `renamed ${what} to “${line.now}”`
				: `took ${what}'s name away`
		case "body":
			return `edited ${what}'s text`
		case "icon":
		case "cover":
			return `changed ${what}'s ${line.field}`
		case "home":
			return `moved ${what}`
		case "said":
			return `wrote in ${what}`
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

/**
 * The place a change is on, by name: "KIR-12 Login fails", "Launch", "# general", or a direct
 * conversation's people, "Ada Lovelace, Sam Lee".
 */
export const homeName = (home: NonNullable<SessionLine["home"]>, prefix: string): string =>
	home.type === "issue" && home.number !== null
		? `${prefix}-${home.number} ${home.title}`
		: home.type === "channel" && home.kind !== "direct"
			? channelName(home.title)
			: home.title

/**
 * A group's heading: its record's name, a link to the record's own page when it has one. One that
 * is erased says so; one with no name a reader is told (a connection) is said by what it is.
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
			.children(
				group.lines.some((line) => line.gone)
					? "Erased since"
					: capitalized(typeWord(group.lines[0]?.type ?? "")),
			)
	}
	const name = homeName(home, prefix)
	const href = placeHref(prefix, home)
	return href === undefined
		? h.span.attrs(sx(part.home)).children(name)
		: h.a.attrs({ href, ...sx(part.home) }).children(name)
}

/** Where a line is listed: under its record, and a row's under its table with the others. */
const listedUnder = (home: SessionLine["home"]): SessionLine["home"] =>
	home?.type === "row" && home.table !== null
		? { ...home, type: "table", id: home.table, kind: "table", table: null }
		: home

/** Lines in groups, one per issue, project or table, in the order each was first touched. */
const groupsOf = (lines: ReadonlyArray<SessionLine>) => {
	const groups = new Map<
		string,
		{ key: string; home: SessionLine["home"]; lines: Array<SessionLine> }
	>()
	for (const line of lines) {
		const home = listedUnder(line.home)
		const key = home === null ? `gone:${line.type}:${line.record}` : `${home.type}:${home.id}`
		const group = groups.get(key) ?? { key, home, lines: [] }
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
 * out, the preview open with its plan, running, or run, with how each line ended.
 */
const UndoAll = Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	Schema.TaggedStruct("Planning", {}),
	Schema.TaggedStruct("Planned", { plan: GroupPreview }),
	Schema.TaggedStruct("Running", {}),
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
		case "Running":
			return []
		case "Planned":
			return undo.plan.run.lines
		case "Ran":
			return undo.run.lines
	}
}

/** How a line will end in the open preview, or how it ended once Undo all ran. */
const endingOf = (undo: UndoAll, seq: number): Ending | undefined =>
	endingsOf(undo).find((line) => line.seq === seq)

/** A group's lines shown: its first, until all are asked for, and any that will not go back or did not. */
const shownOf = (
	model: { readonly undo: UndoAll; readonly whole: ReadonlyArray<string> },
	group: ReturnType<typeof groupsOf>[number],
) => {
	if (model.whole.includes(group.key) || group.lines.length <= LINES_SHOWN) {
		return group.lines
	}
	const left = new Set(
		endingsOf(model.undo).flatMap((line) => (line.outcome === "reverted" ? [] : [line.seq])),
	)
	return group.lines.filter((line, at) => at < LINES_SHOWN || left.has(line.seq))
}

/** The preview's words: what it says, what its button says, and whether the button can be used. */
const previewOf = (undo: UndoAll) => {
	switch (undo._tag) {
		case "Closed":
		case "Running":
		case "Ran":
			return { open: false, says: WORKING_OUT, confirm: "Undo all", can: false }
		case "Planning":
			return { open: true, says: WORKING_OUT, confirm: "Undo all", can: false }
		case "Planned":
			return {
				open: true,
				says: planSentence(undo.plan.run),
				confirm: `Put back ${undo.plan.run.undone}`,
				can: undo.plan.run.undone > 0,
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
	reads: { looking: lookingSource, now: nowSource },
	props: Schema.Struct({ shows: ChangesShows }),
	model: Schema.Struct({
		undo: UndoAll,
		request: Schema.Int,
		/** the long groups shown whole */
		whole: Schema.Array(Schema.String),
	}),
	message: ChangesMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		/** a run's automation, for its name: none for any other group */
		automation: {
			query: AutomationOf,
			args: ({ props }) =>
				props.shows._tag === "Run" ? { id: props.shows.automation } : undefined,
		},
		group: {
			query: GroupChangesOf,
			// the board answers it to a member alone, so it waits for who is reading
			args: ({ props, queries }) =>
				AsyncResult.isInitial(queries.me) ||
				AsyncResult.isInitial(queries.people) ||
				looksOnly(queries.me, queries.people)
					? undefined
					: { group: groupOf(props.shows) },
		},
	},
}).make({
	init: () => ({ undo: CLOSED, request: 0, whole: [] }),
	onPropsChange: (props, previous) =>
		JSON.stringify(props.shows) === JSON.stringify(previous.shows)
			? undefined
			: ChangesMessage.Navigated(),
	head: ({ props }) => {
		const shows = props.shows
		if (shows._tag === "Changes") {
			return [Head.title(`Changes since ${sinceText(shows.from)}`)]
		}
		if (shows._tag === "Import") {
			return [Head.title("What an import brought in")]
		}
		return [Head.title(`What run ${shows.number} changed`)]
	},
	update: ($, message) => {
		const undo = $.model.undo
		const previewing = undo._tag === "Planning" || undo._tag === "Planned"
		const active = $.model.request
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
			ShowedAll: ({ group }) => $.evolve({ whole: [...$.model.whole, group] }),
			Navigated: () => $.evolve({ request: active + 1, undo: CLOSED, whole: [] }),
			ClickedUndoAll: () => {
				const request = active + 1
				return $.evolve({ request, undo: { _tag: "Planning" } }).run(
					PlanGroupUndo.make({ group: groupOf($.props.shows) }).pipe(
						Command.match({
							onSuccess: (plan) => ChangesMessage.Planned({ request, plan }),
							onFailure: (failure) =>
								ChangesMessage.GroupFailed({ request, title: failureText(failure) }),
						}),
					),
				)
			},
			Planned: ({ plan, request }) =>
				request === active && undo._tag === "Planning"
					? $.evolve({ undo: { _tag: "Planned", plan } })
					: $.model,
			GroupFailed: ({ request, title }) =>
				request !== active
					? $.model
					: $.evolve({ undo: CLOSED }).send(
							ToastProvider,
							showToast({ id: `bots:${title}`, title, variant: "danger" }),
						),
			RanGroup: ({ run, key, request }) =>
				$.evolve({
					undo:
						request === active ? { _tag: "Ran", run, undone: run.undone > 0 ? key : null } : undo,
				}).send(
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
							UndoGroupRun.make({ action: { undo: undo.undone } }).pipe(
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
			CanceledUndoAll: () =>
				previewing ? $.evolve({ request: active + 1, undo: CLOSED }) : $.model,
			ConfirmedUndoAll: () => {
				// only a preview with its plan can be confirmed: its button is off until then
				if (undo._tag !== "Planned") {
					return $.model
				}
				return $.evolve({ undo: { _tag: "Running" } }).run(
					UndoGroupRun.make({ action: { reviewed: undo.plan.reviewed } }).pipe(
						Command.match({
							onSuccess: ({ run, key }) => ChangesMessage.RanGroup({ request: active, run, key }),
							onFailure: (failure) =>
								ChangesMessage.GroupFailed({
									request: active,
									title:
										failure._tag === "Refused" && failure.tag === "Changed"
											? "The preview is out of date. Review the changes again before undoing."
											: failureText(failure),
								}),
						}),
					),
				)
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
		if (shows._tag === "Run" && refusedAs(h.queries.automation, "NotFound")) {
			return NoSuchPage(h, { key: "missing-automation", props: { what: "automation" } })
		}
		if (shows._tag !== "Changes" && refusedAs(h.queries.group, "NotFound")) {
			return NoSuchPage(h, {
				key: "missing-group",
				props: { what: shows._tag === "Import" ? "import" : "run" },
			})
		}
		const now = nowOf(h)
		const people = peopleOf(h.queries.people)
		const actors = actorsOf(h.queries.people, h.queries.bots)
		const who = shows._tag === "Changes" ? nameOf(actors, shows.by) : ""
		const automation = Option.getOrUndefined(stillOpen(h.queries.automation))?.automation
		const title =
			shows._tag === "Changes"
				? `${who} since ${sinceText(shows.from)}`
				: shows._tag === "Import"
					? "What an import brought in"
					: "What it changed"
		const preview = previewOf(model.undo)
		const running = model.undo._tag === "Running"
		const lines = Option.getOrUndefined(stillOpen(h.queries.group))
		const prefix = prefixShown(h.queries.me)
		const issueRecord: Described = {
			what: "issue",
			fields: listFields(people, projectsOf(h.queries.projects), botsOf(h.queries.bots)),
		}
		const projectRecord: Described = { what: "project", fields: projectFields(people) }
		const lineView = (line: SessionLine) => {
			const said = changeSaid(line, issueRecord, projectRecord, actors)
			// put back since, by anyone: it stays in the session, struck through
			const undone = line.undoes === null && !line.standing && !line.fixed
			const ending = endingOf(model.undo, line.seq)
			const row =
				line.type === "row" && line.home !== null ? placeHref(prefix, line.home) : undefined
			const words = line.undoes === null ? said : `${said}, undoing an earlier change`
			return h.li
				.key(String(line.seq))
				.attrs(sx(part.line))
				.children(
					h.span.attrs(sx(part.lineText, undone && part.undone)).children(
						// a row has no heading of its own: its line leads to it
						row === undefined
							? words
							: h.a.attrs({ href: row, ...sx(part.lineLink) }).children(words),
						` · ${ago(line.at, now)}`,
					),
					ending !== undefined && endingMark(h, ending, model.undo._tag === "Planned"),
					line.standing &&
						line.undo &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ "aria-label": `Undo: ${said}`, title: "Undo this change" })
							.on("click", ChangesMessage.ClickedUndo({ seq: line.seq }))
							.children("Undo"),
				)
		}
		return Page(
			h,
			{
				trail: [...trailOf(shows, automation?.title), { label: title }],
			},
			PageColumn(
				h,
				{ style: part.body },
				h.div.attrs(sx(part.head)).children(
					// with none left, or for one who may not ask, the page says that once, below
					lines?.length !== 0 &&
						!lookingOf(h) &&
						h.p
							.attrs(sx(part.lede, part.lineText))
							.children(
								`${groupWords(shows, who).lists} that still stands${lines === undefined ? "" : `: ${changes(lines.length)}`}. Undo all puts back each, newest first; a change someone has made since is left as it is.`,
							),
					// the spans count back from the shared time: offered once it has been read
					...(shows._tag !== "Changes" || now === null || lookingOf(h)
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
							.disabled(running)
							.on("click", ChangesMessage.ClickedUndoAll())
							.children(
								ButtonLabel(
									h,
									running,
									lines.length === 1 ? "Undo it" : `Undo all ${lines.length}`,
									"Putting back…",
								),
							),
				),
				lines === undefined
					? lookingOf(h)
						? h.p
								.attrs(sx(part.empty))
								.children("Only members can look through changes and undo them.")
						: loading(h, h.queries.group)
					: lines.length === 0
						? h.p.attrs(sx(part.empty)).children(groupWords(shows, who).none)
						: groupsOf(lines).map((group) => {
								const shown = shownOf(model, group)
								return h.section
									.key(group.key)
									.attrs(sx(part.group))
									.children(
										homeHeading(h, group, prefix),
										h.ul.attrs(sx(part.list)).children(shown.map(lineView)),
										shown.length < group.lines.length &&
											Button(h, { size: "sm", emphasis: "ghost" })
												.on("click", ChangesMessage.ShowedAll({ group: group.key }))
												.children(`Show ${group.lines.length - shown.length} more`),
									)
							}),
			),
			ConfirmDialog(h, {
				key: "undo-group",
				open: preview.open,
				title:
					shows._tag === "Import"
						? "Undo this import?"
						: `Undo all from ${shows._tag === "Run" ? `run ${shows.number}` : title}?`,
				description: preview.says,
				confirmLabel: preview.confirm,
				confirmDisabled: !preview.can,
				onCancel: ChangesMessage.CanceledUndoAll(),
				onConfirm: ChangesMessage.ConfirmedUndoAll(),
			}),
		)
	},
})
