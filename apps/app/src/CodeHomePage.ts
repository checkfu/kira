import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { branchOf } from "@kira/board/CodeSessions"
import { keptDrawn } from "./Drawn.ts"
import { codeSessionsOf } from "./Code.ts"
import { askedFirst, carryOnOf, carryOnPreface } from "./CodeCarryOn.ts"
import { DISPLAY, pullsBySession, rowOf, standingOf, waitsOnReader } from "./CodeRows.ts"
import { CodeFirstRun } from "./CodeFirstRun.ts"
import { CodeModels } from "./CodeRun.ts"
import { StartAfter, startDrawn, StartFrom, StartIssue, StartSession } from "./CodeStart.ts"
import {
	CodeGet,
	CodeReviews,
	CodeSessions,
	GetMe,
	GetMessage,
	liveProjectsOf,
	Machines,
	Projects,
} from "./Kira.ts"
import { issueKey, numberOfKey } from "./Issue.ts"
import { IssueGet } from "./kira/Issues.ts"
import { prefixShown } from "./kira/Selectors.ts"
import { nowOf, nowSource } from "./Now.ts"
import { AppRoute, codeSessionHref, issueHref } from "./routes.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { WorkspaceList } from "./ui/uicontext/components/WorkspaceList.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// Code home: asks what to build, in a project or on its own, and starts it (see CodeStart.ts);
// under it, your latest sessions.

/** The shell is narrow, below AppShell's NARROW (640px), as on a phone. */
const NARROW_SHELL = "@container shell (max-width: 639px)"

const styles = stylex.create({
	gone: { margin: 0, marginBlockEnd: space.sm, fontSize: font.sm, color: color.muted },
	home: {
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		// centered while it fits; taller than the screen, as on a phone with the first-run steps, it
		// starts at the top and the page scrolls, never spilling above where it can't be reached
		justifyContent: "safe center",
		gap: space.xl,
		// the pane under the page's bar: it has the height that is left, and scrolls itself
		flexGrow: 1,
		minHeight: 0,
		overflowY: "auto",
		paddingInline: space.xl,
		// room over the headline when the page starts at the top
		paddingBlockStart: space.xl,
		paddingBlockEnd: "12vh",
	},
	headline: {
		margin: 0,
		fontSize: font.xl,
		fontWeight: 600,
		color: color.fg,
		letterSpacing: "-0.01em",
	},
	// the page scrolls: nothing in it gives up its height. SEEN at 390: the lists were squeezed into
	// boxes that cut their rows
	column: { width: "100%", maxInlineSize: 720, flexShrink: 0 },
	listed: {
		maxBlockSize: { default: "40vh", [NARROW_SHELL]: "none" },
		overflow: { default: "auto", [NARROW_SHELL]: "visible" },
	},
	// the sidebar lists every session beside this page: twice is once too many. Only where the
	// shell is narrow and the sidebar is put away, as on a phone, are the latest listed here
	recent: { display: { default: "none", [NARROW_SHELL]: "block" } },
})

const CodeHomeMessage = UiSchema.TaggedEnum({
	PickedProject: { project: Schema.NullOr(Schema.String) },
	/** A session to go to: one just started, or one of the recent ones. */
	RequestedOpen: { id: Schema.String },
})

/** A row was opened: the session its address names. */
const opened = (href: string) => {
	const id = /^\/code\/([^/]+)$/u.exec(href)?.[1]
	return id === undefined ? undefined : CodeHomeMessage.RequestedOpen({ id })
}

/** How many of your latest sessions home lists under the composer. */
const RECENT = 6

/** Where a session starts: what to build, and your latest sessions under it. */
export const CodeHome = Html.component({
	name: "CodeHome",
	props: Schema.Struct({
		project: Schema.NullOr(Schema.String),
		/** A message to start from: its words begin the session, and it shows the session after. */
		from: Schema.NullOr(StartFrom),
		/** The message it was to start from is gone: said above the field, which starts empty. */
		gone: Schema.optional(Schema.Boolean),
		/** What is gone, when it is not a message. */
		goneWhat: Schema.optional(Schema.Literals(["issue", "session"])),
		/** The issue it works on, when it is started from one. */
		issue: Schema.optional(Schema.NullOr(StartIssue)),
		/** The session it carries on, when it does. */
		after: Schema.optional(Schema.NullOr(StartAfter)),
	}),
	reads: { now: nowSource },
	model: Schema.Struct({ project: Schema.NullOr(Schema.String) }),
	message: CodeHomeMessage,
	queries: {
		projects: { query: Projects, args: () => ({}) },
		sessions: { query: CodeSessions, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		models: { query: CodeModels, args: () => ({}) },
		reviews: { query: CodeReviews, args: () => ({}) },
		// a machine of the person's own is somewhere to run a session, host or no host
		machines: { query: Machines, args: () => ({}) },
	},
}).make({
	init: ($) => ({ project: $.props.project }),
	update: ($, message) =>
		CodeHomeMessage.match(message, {
			PickedProject: ({ project }) => $.evolve({ project }),
			RequestedOpen: ({ id }) =>
				$.run(Router.push(AppRoute, AppRoute.CodeSession({ params: { id } })).pipe(Command.asNoop)),
		}),
	head: () => [Head.title("Code")],
	view: keptDrawn((h, model) => {
		const project = liveProjectsOf(h.queries.projects).find((p) => p.id === model.project)
		const now = nowOf(h)
		// your latest sessions, in this project when one is picked
		const mine = codeSessionsOf(h.queries.sessions)
		// before any session was started: what it takes, ticking itself
		const firstRun =
			AsyncResult.isSuccess(h.queries.sessions) &&
			mine.length === 0 &&
			!AsyncResult.isInitial(h.queries.models)
		const repoProject = liveProjectsOf(h.queries.projects).find(
			(each) => each.repo !== null && (model.project === null || each.id === model.project),
		)
		const pulls = pullsBySession(
			Option.getOrElse(
				Option.map(AsyncResult.value(h.queries.reviews), (answer) => answer.open),
				() => [],
			),
		)
		const machines = Option.getOrElse(AsyncResult.value(h.queries.machines), () => [])
		const listed = mine.filter(
			(s) => !s.archived && (model.project === null || s.project === model.project),
		)
		const row = (s: (typeof listed)[number]) => rowOf(s, now, undefined, machines, pulls.get(s.id))
		const waits = (s: (typeof listed)[number]) =>
			waitsOnReader(standingOf(s, false, pulls.get(s.id)))
		// The lists sit under the start field, which draws once it has read what it offers. They
		// wait for it: a row a person is about to press never moves down as the field comes in.
		const settled = startDrawn(h.queries)
		// what waits on the person comes first, all of it: it is why they would open one now
		const waiting = settled ? listed.filter(waits).map(row) : []
		// the rest is the sidebar's to list; here only where the sidebar is put away, on a phone
		const recent = settled
			? listed
					.filter((s) => !waits(s))
					.slice(0, RECENT)
					.map(row)
			: []
		// the page's bar names it, as every Code page's does; the question is the start field's own
		return Page(
			h,
			{ trail: [{ label: "New session" }] },
			h.div.attrs(sx(styles.home)).children(
				h.h2
					.attrs(sx(styles.headline))
					.children(
						project === undefined
							? "What should we build?"
							: `What should we build in ${project.title}?`,
					),
				firstRun &&
					h.div
						.key("first-run")
						.attrs(sx(styles.column))
						.children(
							CodeFirstRun(h, {
								host: Option.getOrElse(AsyncResult.value(h.queries.models), () => []).length > 0,
								machine: Option.getOrElse(AsyncResult.value(h.queries.machines), () => []).some(
									(each) =>
										each.owner === Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email,
								),
								repoProject,
								prefix: prefixShown(h.queries.me),
								github: Option.exists(
									AsyncResult.value(h.queries.reviews),
									(answer) => answer.seen > 0,
								),
								picked: model.project,
							}),
						),
				// keyed, so the field keeps what is in it as the checklist above it comes and goes
				h.div
					.key("start")
					.attrs(sx(styles.column))
					.children(
						h.props.gone === true &&
							h.p
								.attrs({ role: "status", ...sx(styles.gone) })
								.children(
									h.props.goneWhat === "issue"
										? "That issue isn't there to work on: it may be archived or gone."
										: h.props.goneWhat === "session"
											? "That session isn't yours to carry on: only a session of your own on the agent service, once it is over, can be."
											: "That message is gone, so there is nothing to start from.",
								),
						StartSession(h, {
							key: "start",
							props: {
								project: model.project,
								from: h.props.from,
								issue: h.props.issue ?? null,
								after: h.props.after ?? null,
							},
							onEmit: only({
								PickedProject: ({ project }) => CodeHomeMessage.PickedProject({ project }),
								// its answer takes the person to the session
								Started: ({ id }) => CodeHomeMessage.RequestedOpen({ id }),
							}),
						}),
					),
				waiting.length > 0 &&
					h.div
						.key("waiting")
						.attrs(sx(styles.column, styles.listed))
						.children(
							WorkspaceList(h, {
								key: "waiting",
								props: {
									label: "Sessions waiting on you",
									groups: [
										{
											id: "waiting",
											name: "Waiting on you",
											workspaces: waiting,
											collapsed: false,
											readOnly: true,
										},
									],
									display: DISPLAY,
									agentId: "code-waiting",
								},
								onEmit: only({ RequestedOpen: ({ href }) => opened(href) }),
							}),
						),
				recent.length > 0 &&
					h.div
						.key("recent")
						.attrs(sx(styles.column, styles.listed, styles.recent))
						.children(
							WorkspaceList(h, {
								key: "recent",
								props: {
									label: "Recent sessions",
									groups: [
										{
											id: "recent",
											name: "Recent",
											workspaces: recent,
											collapsed: false,
											readOnly: true,
										},
									],
									display: DISPLAY,
									agentId: "code-recent",
								},
								onEmit: only({ RequestedOpen: ({ href }) => opened(href) }),
							}),
						),
			),
		)
	}),
})

/**
 * Code's start, from a message: the message is read first, so its words are
 * in the field when it appears. A message that is gone starts from nothing,
 * and says so.
 */
export const CodeFromMessage = Html.component({
	name: "CodeFromMessage",
	props: Schema.Struct({ message: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		from: { query: GetMessage, args: ({ props }) => ({ id: props.message }) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: keptDrawn((h) => {
		const read = h.queries.from
		if (AsyncResult.isFailure(read)) {
			return CodeHome(h, { key: "home", props: { project: null, from: null, gone: true } })
		}
		const found = Option.getOrUndefined(AsyncResult.value(read))
		// nothing until the message is read: the field takes its first words once, as it appears
		return found === undefined
			? h.div
			: CodeHome(h, {
					key: "home",
					props: {
						project: found.message.homeType === "project" ? found.message.home : null,
						from: {
							id: found.message.id,
							body: found.message.body,
							words: found.asked?.words ?? "a message",
							path: found.asked?.path ?? null,
						},
					},
				})
	}),
})

/**
 * Code's start, for an issue: the issue is read first, so the field and the
 * project are its own when it appears. An issue that is not there, or is
 * archived, starts from nothing, and says so.
 */
export const CodeFromIssue = Html.component({
	name: "CodeFromIssue",
	props: Schema.Struct({ key: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		detail: {
			query: IssueGet,
			args: ({ props }) => {
				const number = numberOfKey(props.key)
				return number === undefined ? undefined : { number }
			},
		},
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: keptDrawn((h) => {
		const read = h.queries.detail
		const found = Option.getOrUndefined(AsyncResult.value(read))?.issue
		if (
			AsyncResult.isFailure(read) ||
			numberOfKey(h.props.key) === undefined ||
			found?.archived === true
		) {
			return CodeHome(h, {
				key: "home",
				props: { project: null, from: null, gone: true, goneWhat: "issue" },
			})
		}
		const prefix = prefixShown(h.queries.me)
		// nothing until the issue is read: the field takes its first words once, as it appears
		return found === undefined
			? h.div
			: CodeHome(h, {
					key: "home",
					props: {
						project: found.project,
						from: null,
						issue: {
							id: found.id,
							key: issueKey(prefix, found),
							title: found.title,
							path: issueHref(prefix, found),
						},
					},
				})
	}),
})

/**
 * Code's start, carrying on a session that is over: the session is read first, so the field
 * holds what it was asked, on its project and its model, when it appears. One that cannot be
 * carried on (not the caller's, on a machine, still going, or not there) starts from nothing,
 * and says so.
 */
export const CodeAfter = Html.component({
	name: "CodeAfter",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		detail: { query: CodeGet, args: ({ props }) => ({ id: props.id }) },
		projects: { query: Projects, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: keptDrawn((h) => {
		const gone = CodeHome(h, {
			key: "home",
			props: { project: null, from: null, gone: true, goneWhat: "session" },
		})
		if (AsyncResult.isFailure(h.queries.detail)) {
			return gone
		}
		const found = Option.getOrUndefined(AsyncResult.value(h.queries.detail))
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		// nothing until the session, its reader and the projects are read: the field takes its
		// first words once, as it appears
		if (found === undefined || me === undefined || !AsyncResult.isSuccess(h.queries.projects)) {
			return h.div
		}
		const session = found.session
		if (carryOnOf({ session, me: me.email })._tag === "None" || session.prompt === null) {
			return gone
		}
		const prefix = prefixShown(h.queries.me)
		const project = liveProjectsOf(h.queries.projects).find((each) => each.id === session.project)
		const pull = found.pullRequests[0]
		return CodeHome(h, {
			key: "home",
			props: {
				// a project that is gone since is not one to start in
				project: project?.id ?? null,
				from: null,
				// it goes on working on the issue the earlier one worked on
				issue:
					found.issue === null
						? null
						: {
								id: found.issue.id,
								key: issueKey(prefix, found.issue),
								title: found.issue.title,
								path: issueHref(prefix, found.issue),
							},
				after: {
					id: session.id,
					title: session.title,
					path: codeSessionHref(session.id),
					// one that finished, or that its person ended, is carried on with what comes next,
					// which only its person knows; any other end (it failed, ran out of time or budget,
					// was refused, stopped waiting for a yes, never started) left the work undone, so
					// it is asked again
					asked:
						session.endedWhy === "finished" || session.endedWhy === "stopped"
							? ""
							: askedFirst(session.prompt),
					model: session.model,
					preface: carryOnPreface({
						id: session.id,
						title: session.title,
						endedWhy: session.endedWhy,
						branch: project === undefined || project.repo === null ? null : branchOf(session.id),
						pull: pull === undefined ? null : { number: pull.number, url: pull.url },
					}),
				},
			},
		})
	}),
})
