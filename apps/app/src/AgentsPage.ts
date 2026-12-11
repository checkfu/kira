import type { RefusalNoted } from "@kira/board/Refusals"
import { AgentId } from "@kira/board/Agents"
import { REFUSALS } from "@kira/board/Refused"
import { UndoRun } from "@kira/board/Sessions"
import type { Session, SessionLine } from "@kira/board/Sessions"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { ago, nameOf, saidOf } from "./ActivityFeed.ts"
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
} from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { projectFields } from "./ProjectPage.ts"
import { agentSessionHref, AppRoute, projectHref, taskHref } from "./routes.ts"
import type { Actor } from "./Task.ts"
import { text } from "./text.stylex.ts"
import { PageBar } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Badge } from "./ui/uicontext/components/Badge.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { Avatar } from "./ui/uicontext/components/Glyph.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

const styles = stylex.create({
	page: { display: "flex", flexDirection: "column", minHeight: 0, height: "100%" },
	body: {
		width: "100%",
		maxWidth: 820,
		marginInline: "auto",
		boxSizing: "border-box",
		paddingBlock: 16,
		paddingInline: 16,
		overflow: "auto",
	},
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
])
export type AgentsShows = typeof AgentsShows.Type

const AgentsMessage = UiSchema.TaggedEnum({
	ClickedUndo: { seq: Schema.Int },
	ClickedUndoAll: {},
	/** what Undo all would do, line by line: shown until it runs or the preview closes */
	Planned: { plan: UndoRun },
	Ran: { run: UndoRun },
	ClickedReviewed: { on: Schema.Boolean },
	CanceledUndoAll: {},
	ConfirmedUndoAll: {},
	Settled: { title: Schema.String, failed: Schema.Boolean },
})

/** "Claude for Ada": the agent's app, and the person it acted for. */
const sessionName = (session: Pick<Session, "client" | "for">, actors: ReadonlyArray<Actor>) =>
	`${session.client ?? "An agent"} for ${nameOf(actors, session.for)}`

/** How many changes, said: "12 changes, 10 still standing". */
const countsOf = (session: Session) =>
	`${session.changes} ${session.changes === 1 ? "change" : "changes"}, ${session.standing} still standing`

/** A line on something other than a task or project itself, in words. */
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

/** Lines in groups, one per task or project, in the order each was first touched. */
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
 * refused. A session opens to every change it made, under the task or project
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
	props: Schema.Struct({ shows: AgentsShows }),
	model: Schema.Struct({
		confirming: Schema.Boolean,
		/** the preview's plan, once read; dropped when the preview closes */
		plan: Schema.NullOr(UndoRun),
		/** how each line ended, after Undo all ran */
		ran: Schema.NullOr(UndoRun),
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
		refusals: {
			query: RefusalsOf,
			args: ({ props }) => (props.shows._tag === "Refused" ? { take: 100 } : undefined),
		},
	},
}).make({
	init: () => ({ confirming: false, plan: null, ran: null }),
	head: ({ props, queries }) => {
		const shows = props.shows
		if (shows._tag !== "Session") {
			return [Head.title(shows._tag === "Refused" ? "Refused" : "Sessions")]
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
				return shows._tag !== "Session"
					? $.model
					: $.evolve({ confirming: true, plan: null, ran: null }).run(
							PlanSessionUndo.make({ agent: shows.agent, day: shows.day }).pipe(
								Command.match({
									onSuccess: (plan) => AgentsMessage.Planned({ plan }),
									onFailure: (failure) =>
										AgentsMessage.Settled({ title: failureText(failure), failed: true }),
								}),
							),
						)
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
				return shows._tag !== "Session"
					? $.evolve({ confirming: false, plan: null })
					: $.evolve({ confirming: false, plan: null }).run(
							UndoSession.make({ agent: shows.agent, day: shows.day }).pipe(settled),
						)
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
		const people = peopleOf(h.queries.people)
		const actors = actorsOf(h.queries.people, h.queries.agents)
		const sessions = Option.getOrUndefined(AsyncResult.value(h.queries.sessions))
		const sessionsHref = AppRoute.print(AppRoute.Agents())
		const loading = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
			AsyncResult.isFailure(result)
				? NotLoaded(h, { key: "agents-failed", props: { what: "this", page: true } })
				: h.p.attrs(sx(styles.empty)).children("Loading…")

		if (shows._tag === "Refused") {
			const lines = Option.getOrUndefined(AsyncResult.value(h.queries.refusals))
			// "Ada", or "Ada via Claude" when an agent sent it for her
			const whoOf = (line: RefusalNoted) => {
				const person = nameOf(actors, line.for ?? line.by ?? null)
				const agent =
					line.kind === "agent" ? actors.find((actor) => actor.email === line.by) : undefined
				return agent?.via === undefined ? person : `${person} via ${agent.via}`
			}
			return h.div.attrs(sx(styles.page)).children(
				PageBar(h, { trail: [{ label: "Refused" }] }),
				h.div.attrs(sx(styles.body)).children(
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
															.children(`${whoOf(line)} · ${line.command} · ${ago(line.at)}`),
													),
											),
									),
								),
				),
			)
		}

		if (shows._tag === "Session") {
			const session = sessions?.find((each) => each.agent === shows.agent && each.day === shows.day)
			const title =
				session === undefined ? shows.day : `${sessionName(session, actors)} · ${shows.day}`
			const lines = Option.getOrUndefined(AsyncResult.value(h.queries.changes))
			const prefix = prefixShown(h.queries.me)
			const taskRecord: Described = {
				what: "task",
				fields: listFields(people, projectsOf(h.queries.projects), agentsOf(h.queries.agents)),
			}
			const projectRecord: Described = { what: "project", fields: projectFields(people) }
			const lineView = (line: SessionLine) => {
				const said =
					line.type === "task"
						? saidOf(line, taskRecord, actors)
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
								` · ${ago(line.at)}`,
							),
						ending !== undefined && endingMark(h, ending, model.plan !== null),
						line.standing &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ "aria-label": `Undo: ${said}`, title: "Undo this change" })
								.on("click", AgentsMessage.ClickedUndo({ seq: line.seq }))
								.children("Undo"),
					)
			}
			return h.div.attrs(sx(styles.page)).children(
				PageBar(h, { trail: [{ label: "Sessions", href: sessionsHref }, { label: title }] }),
				h.div.attrs(sx(styles.body)).children(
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
						? loading(h.queries.changes)
						: lines.length === 0
							? h.p.attrs(sx(styles.empty)).children("This session changed nothing.")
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
																group.home.type === "task" && group.home.number !== null
																	? taskHref(prefix, {
																			number: group.home.number,
																			title: group.home.title,
																		})
																	: projectHref(group.home.id),
															...sx(styles.home),
														})
														.children(
															group.home.type === "task" && group.home.number !== null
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

		return h.div.attrs(sx(styles.page)).children(
			PageBar(h, { trail: [{ label: "Sessions" }] }),
			h.div.attrs(sx(styles.body)).children(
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
												h.div
													.attrs(sx(styles.rowText))
													.children(
														h.span
															.attrs(sx(styles.label))
															.children(`${sessionName(session, actors)} · ${session.day}`),
														h.span
															.attrs(sx(styles.hint))
															.children(
																session.reviewed
																	? `${countsOf(session)} · reviewed`
																	: countsOf(session),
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
