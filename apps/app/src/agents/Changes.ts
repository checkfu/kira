import { AgentId } from "@kira/board/Agents"
import { UndoRun } from "@kira/board/Sessions"
import type { SessionLine, UndoGroup } from "@kira/board/Sessions"
import { Option, Schema } from "effect"
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { saidOf } from "../ActivityFeed.ts"
import type { Described } from "../ActivityFeed.ts"
import { ago, DAY, HOUR } from "../Dates.ts"
import { listFields } from "../fields.ts"
import {
	actorsOf,
	Agents,
	agentsOf,
	failureText,
	GetMe,
	GroupChangesOf,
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
import { AppRoute, changesSinceHref, issueHref, projectHref } from "../routes.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { Badge } from "../ui/uicontext/components/Badge.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { changes, countsOf, loading, part, sessionName, sinceText } from "./parts.ts"

// A list of changes that can be put back: one agent's session on a day, everything one person
// or agent changed since a moment, or everything an import brought in. Every change is under
// the issue or project it is on, with Undo for one and Undo all for what still stands.

export const SessionShown = Schema.TaggedStruct("Session", {
	agent: Schema.String,
	day: Schema.String,
})
/** everything one person or agent changed since a moment that still stands */
export const ChangesShown = Schema.TaggedStruct("Changes", {
	by: Schema.String,
	from: Schema.Finite,
})
/** everything an import brought in that still stands */
export const ImportShown = Schema.TaggedStruct("Import", { id: Schema.String })
const ChangesShows = Schema.Union([SessionShown, ChangesShown, ImportShown])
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
 * The group a page undoes: an import, or who and since when, until never, so
 * the page's question stays the same as it reads again.
 */
const groupOf = (shows: GroupShown): UndoGroup =>
	shows._tag === "Import"
		? { import: shows.id }
		: { by: shows.by, from: shows.from, until: Number.MAX_SAFE_INTEGER }

/** The pages that show a group's changes. */
type GroupShown = Extract<ChangesShows, { readonly _tag: "Changes" | "Import" }>

const isGroup = (shows: ChangesShows): shows is GroupShown =>
	shows._tag === "Changes" || shows._tag === "Import"

/** A line on something other than an issue or project itself, in words. */
const otherSaid = (line: SessionLine): string => {
	const what =
		{ message: "a message", update: "an update", link: "a link" }[line.type] ?? `a ${line.type}`
	switch (line.field) {
		case "created":
			return line.type === "link" ? "added a link" : `posted ${what}`
		case "archived":
			return line.now === true ? `took back ${what}` : `put back ${what}`
		default:
			return `edited ${what}`
	}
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
 * The Agents app: what connected agents did, a day at a time, and what was
 * refused. A session opens to every change it made, under the issue or project
 * each is on, with Undo for one and Undo all for what still stands.
 */
type Ending = UndoRun["lines"][number]

/** How a line will end in the open preview, or how it ended once Undo all ran. */
const endingOf = (
	model: { readonly plan: UndoRun | null; readonly ran: UndoRun | null },
	seq: number,
): Ending | undefined => (model.plan ?? model.ran)?.lines.find((line) => line.seq === seq)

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
	name: "AgentChanges",
	// the shell's clock: this screen says how long ago things were
	reads: { now: nowSource },
	props: Schema.Struct({ shows: ChangesShows }),
	model: Schema.Struct({
		confirming: Schema.Boolean,
		/** the preview's plan, once read; dropped when the preview closes */
		plan: Schema.NullOr(UndoRun),
		/** how each line ended, after Undo all ran */
		ran: Schema.NullOr(UndoRun),
		/** the key of the group undo just run, while it can still be undone from here */
		undid: Schema.NullOr(Schema.String),
	}),
	message: ChangesMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		agents: { query: Agents, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		sessions: { query: SessionsOf, args: () => ({ take: 100 }) },
		changes: {
			query: SessionChangesOf,
			args: ({ props }) =>
				props.shows._tag === "Session"
					? { agent: props.shows.agent, day: props.shows.day }
					: undefined,
		},
		group: {
			query: GroupChangesOf,
			args: ({ props }) => (isGroup(props.shows) ? { group: groupOf(props.shows) } : undefined),
		},
	},
}).make({
	init: () => ({ confirming: false, plan: null, ran: null, undid: null }),
	head: ({ props, queries }) => {
		const shows = props.shows
		if (shows._tag === "Changes") {
			return [Head.title(`Changes since ${sinceText(shows.from)}`)]
		}
		if (shows._tag === "Import") {
			return [Head.title("What an import brought in")]
		}
		const session = Option.getOrUndefined(AsyncResult.value(queries.sessions))?.find(
			(each) => each.agent === shows.agent && each.day === shows.day,
		)
		return [Head.title(`${session?.client ?? "Session"} · ${shows.day}`)]
	},
	update: ($, message) => {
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
				const opening = $.evolve({ confirming: true, plan: null, ran: null, undid: null })
				return shows._tag === "Session"
					? opening.run(PlanSessionUndo.make({ agent: shows.agent, day: shows.day }).pipe(planned))
					: isGroup(shows)
						? opening.run(PlanGroupUndo.make({ group: groupOf(shows) }).pipe(planned))
						: $.model
			},
			// a plan that comes back after the preview closed is dropped with it
			Planned: ({ plan }) => ($.model.confirming ? $.evolve({ plan }) : $.model),
			Ran: ({ run }) =>
				$.evolve({ ran: run }).send(
					ToastProvider,
					showToast({
						id: `agents:ran:${run.undone}:${run.left}`,
						title:
							run.left === 0
								? `Put back ${run.undone} ${run.undone === 1 ? "change" : "changes"}.`
								: `Put back ${run.undone}; ${run.left} left as ${run.left === 1 ? "it is" : "they are"}.`,
						variant: "success",
					}),
				),
			RanGroup: ({ run, key }) =>
				$.evolve({ ran: run, undid: run.undone > 0 ? key : null }).send(
					ToastProvider,
					showToast({
						id: `agents:group:${key}`,
						title:
							run.left === 0
								? `Put back ${changes(run.undone)}.`
								: `Put back ${run.undone}; ${run.left} left as ${run.left === 1 ? "it is" : "they are"}.`,
						variant: "success",
					}),
				),
			ClickedUndoThatUndo: () =>
				$.model.undid === null
					? $.model
					: $.evolve({ undid: null, ran: null }).run(
							UndoGroupRun.make({ group: { undo: $.model.undid } }).pipe(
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
							ReviewSession.make({ agent: AgentId.make(shows.agent), day: shows.day, on }).pipe(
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
			CanceledUndoAll: () => $.evolve({ confirming: false, plan: null }),
			ConfirmedUndoAll: () => {
				const shows = $.props.shows
				const closing = $.evolve({ confirming: false, plan: null })
				return shows._tag === "Session"
					? closing.run(UndoSession.make({ agent: shows.agent, day: shows.day }).pipe(settled))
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
					showToast({ id: `agents:${title}`, title, variant: failed ? "danger" : "success" }),
				),
		})
	},
	view: (h, model) => {
		const shows = h.props.shows
		const now = nowOf(h)
		const people = peopleOf(h.queries.people)
		const actors = actorsOf(h.queries.people, h.queries.agents)
		const sessions = Option.getOrUndefined(AsyncResult.value(h.queries.sessions))
		const sessionsHref = AppRoute.print(AppRoute.Agents())
		const session =
			shows._tag === "Session"
				? sessions?.find((each) => each.agent === shows.agent && each.day === shows.day)
				: undefined
		const who = shows._tag === "Changes" ? nameOf(actors, shows.by) : ""
		const title =
			shows._tag === "Changes"
				? `${who} since ${sinceText(shows.from)}`
				: shows._tag === "Import"
					? "What an import brought in"
					: session === undefined
						? shows.day
						: `${sessionName(session, actors)} · ${shows.day}`
		const read = isGroup(shows) ? h.queries.group : h.queries.changes
		const lines = Option.getOrUndefined(AsyncResult.value(read))
		const prefix = prefixShown(h.queries.me)
		const issueRecord: Described = {
			what: "issue",
			fields: listFields(people, projectsOf(h.queries.projects), agentsOf(h.queries.agents)),
		}
		const projectRecord: Described = { what: "project", fields: projectFields(people) }
		const lineView = (line: SessionLine) => {
			const said =
				line.type === "issue"
					? saidOf(line, issueRecord, actors)
					: line.type === "project"
						? saidOf(line, projectRecord, actors)
						: otherSaid(line)
			// put back since, by anyone: it stays in the session, struck through
			const undone = line.undoes === null && !line.standing
			const ending = endingOf(model, line.seq)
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
					ending !== undefined && endingMark(h, ending, model.plan !== null),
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
								`${shows._tag === "Import" ? "What the import brought in" : `What ${who} changed since then`} that still stands${lines === undefined ? "" : `: ${changes(lines.length)}`}. Undo all puts back each, newest first; a change someone has made since is left as it is.`,
							),
						// the spans count back from the shared time: offered once it has been read
						...(shows._tag === "Import" || now === null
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
						model.undid !== null &&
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
					h.div.attrs(sx(part.head)).children(
						h.p
							.attrs(sx(part.lede, part.lineText))
							.children(
								session === undefined
									? "Everything this agent changed that day."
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
					: lines.length === 0
						? h.p
								.attrs(sx(part.empty))
								.children(
									shows._tag === "Changes"
										? "Nothing changed since then still stands."
										: shows._tag === "Import"
											? "Nothing the import brought in still stands."
											: "This session changed nothing.",
								)
						: groupsOf(lines).map((group, index) =>
								h.section
									.key(String(index))
									.attrs(sx(part.group))
									.children(
										group.home === null
											? h.span.attrs(sx(part.home)).children("Erased since")
											: h.a
													.attrs({
														href:
															group.home.type === "issue" && group.home.number !== null
																? issueHref(prefix, {
																		number: group.home.number,
																		title: group.home.title,
																	})
																: projectHref(group.home.id),
														...sx(part.home),
													})
													.children(
														group.home.type === "issue" && group.home.number !== null
															? `${prefix}-${group.home.number} ${group.home.title}`
															: group.home.title,
													),
										h.ul.attrs(sx(part.list)).children(group.lines.map(lineView)),
									),
							),
			),
			ConfirmDialog(h, {
				key: "undo-session",
				open: model.confirming,
				title: `Undo all from ${title}?`,
				description:
					model.plan === null ? "Working out what can be put back…" : planSentence(model.plan),
				confirmLabel: model.plan === null ? "Undo all" : `Put back ${model.plan.undone}`,
				confirmDisabled: model.plan === null || model.plan.undone === 0,
				onCancel: ChangesMessage.CanceledUndoAll(),
				onConfirm: ChangesMessage.ConfirmedUndoAll(),
			}),
		)
	},
})
