import { repoName } from "@kira/board/Projects"
import { lookingOf, lookingSource } from "./Looking.ts"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { keptDrawn } from "./Drawn.ts"
import { codeSessionsOf } from "./Code.ts"
import { askedAgain, carryOnOf } from "./CodeCarryOn.ts"
import { DISPLAY, pullsBySession, rowOf, standingOf, waitsOnReader } from "./CodeRows.ts"
import { CodeFirstRun } from "./CodeFirstRun.ts"
import { CodeModels } from "./CodeRun.ts"
import { hasAgentService, ModelKeysOf } from "./ModelKeys.ts"
import { StartAfter, startDrawn, StartFrom, StartIssue, StartSession } from "./CodeStart.ts"
import {
	askAnAdmin,
	BotNames,
	CodeGet,
	CodeProjects,
	SessionPulls,
	CodeSessions,
	GetMe,
	GetMessage,
	IssueGet,
	liveProjectsOf,
	Machines,
	People,
	prefixShown,
	Projects,
	projectsOf,
} from "./Kira.ts"
import { nowOf, nowSource } from "./Now.ts"
import { issueKey } from "./Issue.ts"
import { AppRoute, codeNewHref, codeSessionHref, issueHref, numberOfKey } from "./routes.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Select } from "./ui/uicontext/components/FormControls.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { WorkspaceList } from "./ui/uicontext/components/WorkspaceList.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"
import { shownMentions } from "./Mentions.ts"
import { namedIn } from "./thread/MessageView.ts"

// Code home: asks what to build, in a project or on its own, and starts it (see CodeStart.ts);
// under it, your latest sessions.

/** The shell is narrow, below AppShell's NARROW (640px), as on a phone. */
const NARROW_SHELL = "@container shell (max-width: 639px)"

const styles = stylex.create({
	gone: { margin: 0, marginBlockEnd: space.sm, fontSize: font.sm, color: color.muted },
	link: { color: color.fg, textUnderlineOffset: "2px" },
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
	ToggledArchived: { open: Schema.Boolean },
	/** An archived project to go to: its page is where it is restored. */
	RequestedProject: { id: Schema.String },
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
		/** Where its session starts from, as a person would type it: "#12". */
		startFrom: Schema.optional(Schema.String),
	}),
	reads: { looking: lookingSource, now: nowSource },
	model: Schema.Struct({
		project: Schema.NullOr(Schema.String),
		/** the person picked one (or none): until they do, the project last used is the one */
		chosen: Schema.Boolean,
		archivedOpen: Schema.Boolean,
	}),
	message: CodeHomeMessage,
	queries: {
		projects: { query: CodeProjects, args: () => ({}) },
		sessions: { query: CodeSessions, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		models: { query: CodeModels, args: () => ({}) },
		// whether the service is there and takes keys from kira: no model is then a key to add
		keys: { query: ModelKeysOf, args: () => ({}) },
		pulls: { query: SessionPulls, args: () => ({}) },
		// a machine of the person's own is somewhere to run a session, host or no host
		machines: { query: Machines, args: () => ({}) },
		// who can add a model key, for a person who can't
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: ($) => ({ project: $.props.project, chosen: false, archivedOpen: false }),
	update: ($, message) =>
		CodeHomeMessage.match(message, {
			PickedProject: ({ project }) => $.evolve({ project, chosen: true }),
			ToggledArchived: ({ open }) => $.evolve({ archivedOpen: open }),
			RequestedProject: ({ id }) =>
				$.run(
					Router.push(AppRoute, AppRoute.CodeProject({ params: { project: id } })).pipe(
						Command.asNoop,
					),
				),
			RequestedOpen: ({ id }) =>
				$.run(Router.push(AppRoute, AppRoute.CodeSession({ params: { id } })).pipe(Command.asNoop)),
		}),
	head: () => [Head.title("Code")],
	view: keptDrawn((h, rendered) => {
		const live = liveProjectsOf(h.queries.projects)
		const issue = h.props.issue ?? null
		// where the page itself says the project, there is nothing to pick; one an issue led to is a guess
		const picks = h.props.project === null || issue !== null
		const archivedProjects = projectsOf(h.queries.projects).filter((p) => p.archived)
		const now = nowOf(h)
		// your latest sessions, in this project when one is picked
		const mine = codeSessionsOf(h.queries.sessions)
		// the project a session starts in: the one picked here or by the page; until one is, the
		// one their latest session was in, if it is still there; else none
		const lastUsed =
			mine
				.filter((s) => s.project !== null && live.some((each) => each.id === s.project))
				.toSorted((one, other) => other.updatedAt - one.updatedAt)[0]?.project ?? null
		const model = {
			...rendered,
			project: rendered.chosen || h.props.project !== null ? rendered.project : lastUsed,
		}
		const project = live.find((p) => p.id === model.project)
		// before any session was started: what it takes, ticking itself
		const firstRun =
			!lookingOf(h) &&
			AsyncResult.isSuccess(h.queries.sessions) &&
			mine.length === 0 &&
			!AsyncResult.isInitial(h.queries.models)
		const repoProject = liveProjectsOf(h.queries.projects).find(
			(each) => each.repo !== null && (model.project === null || each.id === model.project),
		)
		const pulls = pullsBySession(
			Option.getOrElse(
				Option.map(stillOpen(h.queries.pulls), (answer) => answer.pulls),
				() => [],
			),
		)
		const machines = Option.getOrElse(stillOpen(h.queries.machines), () => [])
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
								host: Option.getOrElse(stillOpen(h.queries.models), () => []).length > 0,
								needsKey:
									hasAgentService(h.queries.keys) === true &&
									AsyncResult.isSuccess(h.queries.models) &&
									h.queries.models.value.length === 0,
								askForKey: askAnAdmin(h.queries.me, h.queries.people),
								machine: Option.getOrElse(stillOpen(h.queries.machines), () => []).some(
									(each) => each.owner === Option.getOrUndefined(stillOpen(h.queries.me))?.email,
								),
								machineOnline: Option.getOrElse(stillOpen(h.queries.machines), () => []).some(
									(each) =>
										each.online &&
										each.owner === Option.getOrUndefined(stillOpen(h.queries.me))?.email,
								),
								repoProject,
								github: Option.exists(stillOpen(h.queries.pulls), (answer) => answer.seen > 0),
								picked: model.project,
							}),
						),
				// with no project to start in, said once: a session would have no repository and no branch
				!lookingOf(h) &&
					picks &&
					live.length === 0 &&
					!firstRun &&
					AsyncResult.isSuccess(h.queries.projects) &&
					h.p
						.key("no-project")
						.attrs({ role: "status", ...sx(styles.gone) })
						.children(
							"No project is active, so a session starts with no repository. ",
							h.a.attrs({ href: codeNewHref(), ...sx(styles.link) }).children("New project"),
							".",
						),
				// Code's own page names no project: a session started here with none has no repository
				// and no branch, so the person says which one it is for
				picks &&
					live.length > 0 &&
					h.div
						.key("project")
						.attrs(sx(styles.column))
						.children(
							Select(h, { size: "sm" })
								.attrs({ "aria-label": "Project" })
								.value(model.project ?? "")
								.on("change", ({ value }) =>
									CodeHomeMessage.PickedProject({ project: value === "" ? null : value }),
								)
								.children(
									h.option
										.key("none")
										.attrs({ value: "", selected: model.project === null ? "" : undefined })
										.children("No project"),
									liveProjectsOf(h.queries.projects).map((each) =>
										h.option
											.key(each.id)
											.attrs({
												value: each.id,
												selected: model.project === each.id ? "" : undefined,
											})
											.children(each.title),
									),
								),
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
											? "That session can't be gone on from: only one of your own can be, while its agent rests or once it is over."
											: "That message is gone, so there is nothing to start from.",
								),
						StartSession(h, {
							key: "start",
							props: {
								project: model.project,
								from: h.props.from,
								after: h.props.after ?? null,
								startFrom: h.props.startFrom ?? "",
								...(issue === null ? {} : { issue, draft: `Work on ${issue.key}.` }),
								toldWhere: firstRun || lookingOf(h),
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
				// the archived projects, folded and last: where one is found to be restored, never between the
				// question and the field it is asked in
				h.props.project === null &&
					archivedProjects.length > 0 &&
					h.div
						.key("archived-projects")
						.attrs(sx(styles.column))
						.children(
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ "aria-expanded": model.archivedOpen ? "true" : "false" })
								.on("click", CodeHomeMessage.ToggledArchived({ open: !model.archivedOpen }))
								.children(`Archived projects (${archivedProjects.length})`),
							model.archivedOpen &&
								archivedProjects.map((each) =>
									Button(h, { size: "sm", emphasis: "ghost" })
										.key(each.id)
										.on("click", CodeHomeMessage.RequestedProject({ id: each.id }))
										.children(each.title),
								),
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
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: keptDrawn((h) => {
		const read = h.queries.from
		if (AsyncResult.isFailure(read)) {
			return CodeHome(h, { key: "home", props: { project: null, from: null, gone: true } })
		}
		const found = Option.getOrUndefined(stillOpen(read))
		const { me, people, named } = h.queries
		// nothing until the message is read, and whom it names: the field takes its first words once, as it appears
		return found === undefined ||
			AsyncResult.isInitial(me) ||
			AsyncResult.isInitial(people) ||
			AsyncResult.isInitial(named)
			? h.div
			: CodeHome(h, {
					key: "home",
					props: {
						project: found.message.homeType === "project" ? found.message.home : null,
						from: {
							id: found.message.id,
							body: shownMentions(
								found.message.body,
								namedIn({ me, people, named }),
								found.message.homeType === "channel",
							),
							words: found.asked?.words ?? "a message",
							path: found.asked?.path ?? null,
						},
					},
				})
	}),
})

/**
 * The project of Code an issue is worked on in: its own project, where that is one; else the one of
 * its project's repository. Null for neither, and the person picks.
 */
const codeProjectFor = (
	project: string | null,
	codeProjects: ReadonlyArray<{ readonly id: string; readonly repo: string | null }>,
	projects: ReadonlyArray<{ readonly id: string; readonly repo: string | null }>,
): string | null => {
	const repo = projects.find((each) => each.id === project)?.repo ?? null
	return (
		codeProjects.find((each) => each.id === project || (repo !== null && each.repo === repo))?.id ??
		null
	)
}

/**
 * Code's start, for an issue: the issue is read first, so the field and the project are its own
 * when it appears. The words name the issue, and what a message names of kira goes with it, so the
 * session reads the issue. One that is archived or gone starts from nothing, and says so.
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
		codeProjects: { query: CodeProjects, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: keptDrawn((h) => {
		const read = h.queries.detail
		const found = Option.getOrUndefined(stillOpen(read))?.issue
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
		// nothing until the issue and the projects are read: the field takes its first words once
		if (
			found === undefined ||
			AsyncResult.isInitial(h.queries.me) ||
			AsyncResult.isInitial(h.queries.codeProjects) ||
			AsyncResult.isInitial(h.queries.projects)
		) {
			return h.div
		}
		const prefix = prefixShown(h.queries.me)
		return CodeHome(h, {
			key: "home",
			props: {
				project: codeProjectFor(
					found.project,
					liveProjectsOf(h.queries.codeProjects),
					projectsOf(h.queries.projects),
				),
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
 * Code's start, going on from a session: it is read first, so the form stands where that one ran, on
 * its project and its model, as it appears. One that can't be gone on from (not the caller's, at work,
 * or not there) starts from nothing, and says so.
 */
export const CodeAfter = Html.component({
	name: "CodeAfter",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		detail: { query: CodeGet, args: ({ props }) => ({ id: props.id }) },
		projects: { query: CodeProjects, args: () => ({}) },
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
		const found = Option.getOrUndefined(stillOpen(h.queries.detail))
		const me = Option.getOrUndefined(stillOpen(h.queries.me))
		// nothing until the session, its reader and the projects are read: the field takes its
		// first words once, as it appears
		if (found === undefined || me === undefined || !AsyncResult.isSuccess(h.queries.projects)) {
			return h.div
		}
		const { session, wentOnIn } = found
		if (carryOnOf({ session, me: me.email, wentOnIn })._tag === "None") {
			return gone
		}
		// The start form resolves a pull number in the project's primary repository.
		const primary = liveProjectsOf(h.queries.projects).find(
			(each) => each.id === session.project,
		)?.repo
		const pull =
			primary === null || primary === undefined
				? undefined
				: found.pullRequests.find(
						({ state, repo }) => state === "open" && repo === repoName(primary).toLowerCase(),
					)
		return CodeHome(h, {
			key: "home",
			props: {
				project: session.project,
				from: null,
				// what it pushed is there to begin from, wherever the new one runs
				startFrom: pull === undefined ? "" : `#${pull.number}`,
				after: {
					id: session.id,
					title: session.title,
					path: codeSessionHref(session.id),
					asked: askedAgain(session),
					model: session.model,
					machine: session.machine,
					pull: pull?.number ?? null,
				},
			},
		})
	}),
})
