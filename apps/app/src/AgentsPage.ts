import { nowOf, nowSource } from "./Now.ts"
import { ago, HOUR, DAY } from "./Dates.ts"
import type { RefusalNoted } from "@kira/board/Refusals"
import { AgentId } from "@kira/board/Agents"
import { REFUSALS } from "@kira/board/Refused"
import { UndoRun } from "@kira/board/Sessions"
import type { Session, SessionLine, UndoGroup } from "@kira/board/Sessions"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, Head, UiSchema } from "effect/ui"
import { ConnectedAgents } from "./ConnectedAgents.ts"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { saidOf } from "./ActivityFeed.ts"
import type { Described } from "./ActivityFeed.ts"
import { listFields } from "./fields.ts"
import {
	actorsOf,
	agentsOf,
	Agents,
	failureText,
	GetMe,
	People,
	peopleOf,
	prefixShown,
	Projects,
	projectsOf,
	RefusalsOf,
	ReviewSession,
	SessionChangesOf,
	SessionsOf,
	UndoChange,
	UndoSession,
	PlanSessionUndo,
	GroupChangesOf,
	PlanGroupUndo,
	UndoGroupRun,
	nameOf,
	actorName,
} from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { projectFields } from "./ProjectPage.ts"
import { agentSessionHref, AppRoute, changesSinceHref, projectHref, issueHref } from "./routes.ts"
import type { Actor } from "./Issue.ts"
import { text } from "./text.stylex.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { Badge } from "./ui/uicontext/components/Badge.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { Avatar } from "./ui/uicontext/components/Glyph.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

const styles = stylex.create({
	body: { paddingBlock: 16, paddingInline: 16 },
	lede: { margin: 0, marginBlockEnd: 16, fontSize: text.base, color: color.muted, lineHeight: 1.5 },
	list: { display: "flex", flexDirection: "column", margin: 0, padding: 0, listStyle: "none" },
	row: {
		display: "flex",
		alignItems: "center",
		gap: 12,
		paddingBlock: 10,
		paddingInline: 12,
		borderRadius: 8,
		color: color.fg,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	rowText: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flexGrow: 1 },
	label: { fontSize: text.base, fontWeight: 500, color: color.fg },
	hint: { fontSize: text.base, color: color.muted },
	empty: {
		margin: 0,
		paddingBlock: 24,
		textAlign: "center",
		fontSize: text.base,
		color: color.muted,
	},
	head: { display: "flex", alignItems: "center", gap: 12, marginBlockEnd: 16 },
	group: { marginBlockEnd: 20 },
	home: {
		display: "inline-block",
		marginBlockEnd: 6,
		fontSize: text.base,
		fontWeight: 500,
		color: color.fg,
		textDecoration: { default: "none", ":hover": "underline" },
	},
	line: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		minHeight: 32,
		paddingInlineStart: 12,
		borderInlineStartWidth: 1,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
		fontSize: text.base,
		color: color.muted,
	},
	lineText: { flexGrow: 1, minWidth: 0 },
	undone: { textDecoration: "line-through" },
	unreviewed: {
		width: 7,
		height: 7,
		borderRadius: 999,
		flexShrink: 0,
		backgroundColor: color.accent,
	},
})

/** What the Agents app shows: the sessions, one session, or what was refused. */
export const AgentsShows = Schema.Union([
	Schema.TaggedStruct("Sessions", {}),
	Schema.TaggedStruct("Session", { agent: Schema.String, day: Schema.String }),
	Schema.TaggedStruct("Refused", {}),
	/** the apps connected as agents, and their people's choices about each */
	Schema.TaggedStruct("Connected", {}),
	/** everything one person or agent changed since a moment that still stands */
	Schema.TaggedStruct("Changes", { by: Schema.String, from: Schema.Finite }),
	/** everything an import brought in that still stands */
	Schema.TaggedStruct("Import", { id: Schema.String }),
])
export type AgentsShows = typeof AgentsShows.Type

const AgentsMessage = UiSchema.TaggedEnum({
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
type GroupShown = Extract<AgentsShows, { readonly _tag: "Changes" | "Import" }>

const isGroup = (shows: AgentsShows): shows is GroupShown =>
	shows._tag === "Changes" || shows._tag === "Import"

/** A moment, as the page names it: "Dec 11, 9:00 AM". */
const sinceText = (at: number) =>
	new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })

/** "Claude for Ada": the agent's app, and the person it acted for. */
const sessionName = (session: Pick<Session, "client" | "for">, actors: ReadonlyArray<Actor>) =>
	`${session.client ?? "An agent"} for ${nameOf(actors, session.for)}`

/** How many changes, said: "12 changes, 10 still standing". */
const countsOf = (session: Session) =>
	`${session.changes} ${session.changes === 1 ? "change" : "changes"}, ${session.standing} still standing`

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

const changes = (n: number) => `${n} ${n === 1 ? "change" : "changes"}`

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

export const AgentsPage = Html.component({
	name: "AgentsPage",
	// the shell's clock: this screen says how long ago things were
	reads: { now: nowSource },
	props: Schema.Struct({ shows: AgentsShows }),
	model: Schema.Struct({
		confirming: Schema.Boolean,
		/** the preview's plan, once read; dropped when the preview closes */
		plan: Schema.NullOr(UndoRun),
		/** how each line ended, after Undo all ran */
		ran: Schema.NullOr(UndoRun),
		/** the key of the group undo just run, while it can still be undone from here */
		undid: Schema.NullOr(Schema.String),
	}),
	message: AgentsMessage,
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
		refusals: {
			query: RefusalsOf,
			args: ({ props }) => (props.shows._tag === "Refused" ? { take: 100 } : undefined),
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
		if (shows._tag !== "Session") {
			return [
				Head.title(
					shows._tag === "Refused"
						? "Refused"
						: shows._tag === "Connected"
							? "Connected agents"
							: "Sessions",
				),
			]
		}
		const session = Option.getOrUndefined(AsyncResult.value(queries.sessions))?.find(
			(each) => each.agent === shows.agent && each.day === shows.day,
		)
		return [Head.title(`${session?.client ?? "Session"} · ${shows.day}`)]
	},
	update: ($, message) => {
		const settled = Command.match({
			onSuccess: (run: UndoRun) => AgentsMessage.Ran({ run }),
			onFailure: (failure: Parameters<typeof failureText>[0]) =>
				AgentsMessage.Settled({ title: failureText(failure), failed: true }),
		})
		return AgentsMessage.match(message, {
			ClickedUndo: ({ seq }) =>
				$.run(
					UndoChange.make({ seq }).pipe(
						Command.match({
							onSuccess: () => AgentsMessage.Settled({ title: "Put back.", failed: false }),
							onFailure: (failure) =>
								AgentsMessage.Settled({ title: failureText(failure), failed: true }),
						}),
					),
				),
			ClickedUndoAll: () => {
				const shows = $.props.shows
				const planned = Command.match({
					onSuccess: (plan: UndoRun) => AgentsMessage.Planned({ plan }),
					onFailure: (failure: Parameters<typeof failureText>[0]) =>
						AgentsMessage.Settled({ title: failureText(failure), failed: true }),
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
										AgentsMessage.Settled({
											title: `Undid that undo: ${changes(run.undone)} as ${run.undone === 1 ? "it was" : "they were"} again.`,
											failed: false,
										}),
									onFailure: (failure) =>
										AgentsMessage.Settled({ title: failureText(failure), failed: true }),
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
										AgentsMessage.Settled({
											title: on ? "Marked reviewed." : "Marked not reviewed.",
											failed: false,
										}),
									onFailure: (failure) =>
										AgentsMessage.Settled({ title: failureText(failure), failed: true }),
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
										onSuccess: ({ run, key }) => AgentsMessage.RanGroup({ run, key }),
										onFailure: (failure) =>
											AgentsMessage.Settled({ title: failureText(failure), failed: true }),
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
		const loading = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
			AsyncResult.isFailure(result)
				? NotLoaded(h, { key: "agents-failed", props: { what: "this", page: true } })
				: h.p.attrs(sx(styles.empty)).children("Loading…")

		if (shows._tag === "Connected") {
			return Page(
				h,
				{ trail: [{ label: "Connected" }] },
				PageColumn(
					h,
					{ style: styles.body },
					h.p
						.attrs(sx(styles.lede))
						.children(
							"The apps you've connected as agents. Pause one and its calls are refused while it stays signed in; disconnect ends its access. What an agent you don't trust writes is marked as from outside.",
						),
					ConnectedAgents(h, { key: "connected" }),
				),
			)
		}
		if (shows._tag === "Refused") {
			const lines = Option.getOrUndefined(AsyncResult.value(h.queries.refusals))
			// "Ada", or "Ada via Claude" when an agent sent it for her
			const whoOf = (line: RefusalNoted) => actorName(actors, line)
			return Page(
				h,
				{ trail: [{ label: "Refused" }] },
				PageColumn(
					h,
					{ style: styles.body },
					h.p
						.attrs(sx(styles.lede))
						.children(
							"Commands that did nothing, newest first: who sent each one and why it was refused. What a command was sent with is never kept.",
						),
					lines === undefined
						? loading(h.queries.refusals)
						: lines.length === 0
							? h.p.attrs(sx(styles.empty)).children("Nothing has been refused.")
							: h.ul.attrs(sx(styles.list)).children(
									lines.map((line) =>
										h.li
											.key(String(line.seq))
											.attrs(sx(styles.row))
											.children(
												h.div
													.attrs(sx(styles.rowText))
													.children(
														h.span.attrs(sx(styles.label)).children(REFUSALS[line.refused]),
														h.span
															.attrs(sx(styles.hint))
															.children(`${whoOf(line)} · ${line.command} · ${ago(line.at, now)}`),
													),
											),
									),
								),
				),
			)
		}

		if (shows._tag === "Session" || isGroup(shows)) {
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
					.attrs(sx(styles.line))
					.children(
						h.span
							.attrs(sx(styles.lineText, undone && styles.undone))
							.children(
								line.undoes === null ? said : `${said}, undoing an earlier change`,
								` · ${ago(line.at, now)}`,
							),
						ending !== undefined && endingMark(h, ending, model.plan !== null),
						line.standing &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ "aria-label": `Undo: ${said}`, title: "Undo this change" })
								.on("click", AgentsMessage.ClickedUndo({ seq: line.seq }))
								.children("Undo"),
					)
			}
			return Page(
				h,
				{ trail: [{ label: "Sessions", href: sessionsHref }, { label: title }] },
				PageColumn(
					h,
					{ style: styles.body },
					isGroup(shows) &&
						h.div.attrs(sx(styles.head)).children(
							h.p
								.attrs(sx(styles.lede, styles.lineText))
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
									.on("click", AgentsMessage.ClickedUndoThatUndo())
									.children("Undo that undo"),
							lines !== undefined &&
								lines.length > 0 &&
								Button(h, { size: "sm", emphasis: "outline" })
									.on("click", AgentsMessage.ClickedUndoAll())
									.children(`Undo all ${lines.length}`),
						),
					shows._tag === "Session" &&
						h.div.attrs(sx(styles.head)).children(
							h.p
								.attrs(sx(styles.lede, styles.lineText))
								.children(
									session === undefined
										? "Everything this agent changed that day."
										: `${countsOf(session)}. Undo all puts back what still stands; a change someone has made since is left as it is.`,
								),
							session !== undefined &&
								Button(h, { size: "sm", emphasis: session.reviewed ? "ghost" : "outline" })
									.attrs({ "aria-pressed": session.reviewed ? "true" : "false" })
									.on("click", AgentsMessage.ClickedReviewed({ on: !session.reviewed }))
									.children(session.reviewed ? "Reviewed" : "Mark reviewed"),
							session !== undefined &&
								session.standing > 0 &&
								Button(h, { size: "sm", emphasis: "outline" })
									.on("click", AgentsMessage.ClickedUndoAll())
									.children(`Undo all ${session.standing}`),
						),
					lines === undefined
						? loading(read)
						: lines.length === 0
							? h.p
									.attrs(sx(styles.empty))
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
										.attrs(sx(styles.group))
										.children(
											group.home === null
												? h.span.attrs(sx(styles.home)).children("Erased since")
												: h.a
														.attrs({
															href:
																group.home.type === "issue" && group.home.number !== null
																	? issueHref(prefix, {
																			number: group.home.number,
																			title: group.home.title,
																		})
																	: projectHref(group.home.id),
															...sx(styles.home),
														})
														.children(
															group.home.type === "issue" && group.home.number !== null
																? `${prefix}-${group.home.number} ${group.home.title}`
																: group.home.title,
														),
											h.ul.attrs(sx(styles.list)).children(group.lines.map(lineView)),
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
					onCancel: AgentsMessage.CanceledUndoAll(),
					onConfirm: AgentsMessage.ConfirmedUndoAll(),
				}),
			)
		}

		return Page(
			h,
			{ trail: [{ label: "Sessions" }] },
			PageColumn(
				h,
				{ style: styles.body },
				h.p
					.attrs(sx(styles.lede))
					.children(
						"What each connected agent changed, a day at a time. Open one to see every change and put back any of them.",
					),
				sessions === undefined
					? loading(h.queries.sessions)
					: sessions.length === 0
						? h.p.attrs(sx(styles.empty)).children("No agent has changed anything yet.")
						: h.ul.attrs(sx(styles.list)).children(
								sessions.map((session) =>
									h.li.key(`${session.agent}:${session.day}`).children(
										h.a
											.attrs({
												href: agentSessionHref(session.agent, session.day),
												...sx(styles.row),
											})
											.children(
												Avatar(
													h,
													{
														id: session.agent,
														name: session.client ?? "Agent",
														agent: true,
													},
													24,
												),
												// not yet looked at since its last change: a dot, as the inbox marks what's new
												!session.reviewed &&
													h.span.attrs({
														"aria-label": "Not reviewed",
														title: "Not reviewed",
														...sx(styles.unreviewed),
													}),
												h.div.attrs(sx(styles.rowText)).children(
													h.span
														.attrs(sx(styles.label))
														.children(`${sessionName(session, actors)} · ${session.day}`),
													h.span.attrs(sx(styles.hint)).children(
														[
															countsOf(session),
															session.reviewed ? "reviewed" : null,
															// after this, what it wrote is marked as from outside
															session.readOutside === null
																? null
																: `read outside text (${session.readOutside})`,
														]
															.filter((part) => part !== null)
															.join(" · "),
													),
												),
											),
									),
								),
							),
			),
		)
	},
})
