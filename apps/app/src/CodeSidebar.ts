import { lookingOf, lookingSource } from "./Looking.ts"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { CodeSessionListed } from "@kira/board/CodeSessions"
import { codeSessionsOf } from "./Code.ts"
import { pullsBySession, standingOf, sidebarRowOf } from "./CodeRows.ts"
import {
	SessionPulls,
	CodeProjects,
	EditCode,
	failureText,
	GetMe,
	liveProjectsOf,
	People,
	Machines,
	TeamCodeSessions,
} from "./Kira.ts"
import {
	AppRoute,
	codeMachinesHref,
	codeNewHref,
	codePullsHref,
	codeWorkspaceHref,
} from "./routes.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { sidebarHeading, sidebarLink } from "./Sidebar.ts"
import { ArchiveConfirm, closesWhenArchived } from "./ArchiveConfirm.ts"
import { nowOf, nowSource } from "./Now.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { WorkspaceList } from "./ui/uicontext/components/WorkspaceList.ts"
import type { WorkspaceGroup, WorkspaceRow } from "./ui/uicontext/components/WorkspaceList.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"

// Code's sidebar: a New session link, then your sessions: the ones in no project first, then by project.
// Each row says how its session stands, by its own mark and words (CodeRows.ts).

const OTHERS = ":others"
/** The group of your sessions that are over. */
const ENDED = ":ended"

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: space.sm, minHeight: 0, overflow: "auto" },
	error: { margin: 0, paddingInline: space.sm, fontSize: font.meta, color: color.danger },
	// the same quiet line every sidebar says when it has nothing to list
})

const CodeSidebarMessage = UiSchema.TaggedEnum({
	ToggledGroup: { group: Schema.String, collapsed: Schema.Boolean },
	RequestedOpen: { href: Schema.String },
	RequestedNew: { group: Schema.String },
	RequestedArchive: { id: Schema.String },
	ConfirmedArchive: {},
	CanceledArchive: {},
	Archived: { reason: Schema.NullOr(Schema.String) },
})

const go = (route: typeof AppRoute.Type) => Router.push(AppRoute, route).pipe(Command.asNoop)

export const CodeSidebar = Html.component({
	name: "CodeSidebar",
	// the pieces' words: kira's, from the shell
	reads: { looking: lookingSource, locale: localeSource, now: nowSource },
	props: Schema.Struct({
		current: Schema.NullOr(Schema.String),
		home: Schema.Boolean,
		machines: Schema.Boolean,
		pulls: Schema.Boolean,
	}),
	model: Schema.Struct({
		collapsed: Schema.Array(Schema.String),
		error: Schema.NullOr(Schema.String),
		/** the session whose archiving would close terminals, while its person is asked */
		archiving: Schema.NullOr(Schema.String).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
	}),
	message: CodeSidebarMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		sessions: { query: TeamCodeSessions, args: () => ({}) },
		projects: { query: CodeProjects, args: () => ({}) },
		// the names of the machines sessions run on, for their rows
		machines: { query: Machines, args: () => ({}) },
		// the open pull requests from sessions' branches, for their rows
		pulls: { query: SessionPulls, args: () => ({}) },
	},
}).make({
	init: () => ({
		collapsed: [],
		error: null,
		archiving: null,
	}),
	update: ($, message) => {
		const archive = (id: string) =>
			$.evolve({ error: null, archiving: null }).run(
				EditCode.make({ id, field: "archived", was: false, to: true }).pipe(
					Command.match({
						onSuccess: () => CodeSidebarMessage.Archived({ reason: null }),
						onFailure: (failure) => CodeSidebarMessage.Archived({ reason: failureText(failure) }),
					}),
				),
			)
		return CodeSidebarMessage.match(message, {
			ToggledGroup: ({ group, collapsed: asked }) => {
				// the Ended group is closed until opened: listed, it is open
				const collapsed = group === ENDED ? !asked : asked
				return $.evolve({
					collapsed: (all) =>
						collapsed ? [...all.filter((g) => g !== group), group] : all.filter((g) => g !== group),
				})
			},
			RequestedOpen: ({ href }) => {
				const id = /^\/code\/([^/]+)$/u.exec(href)?.[1]
				return id === undefined ? $.model : $.run(go(AppRoute.CodeSession({ params: { id } })))
			},
			RequestedNew: ({ group }) =>
				$.run(
					go(
						group === OTHERS
							? AppRoute.Code()
							: AppRoute.CodeInProject({ params: { project: group } }),
					),
				),
			RequestedArchive: ({ id }) => {
				const asked = codeSessionsOf($.queries.sessions).find((each) => each.id === id)
				return asked !== undefined && closesWhenArchived(asked)
					? $.evolve({ error: null, archiving: id })
					: archive(id)
			},
			ConfirmedArchive: () => ($.model.archiving === null ? $.model : archive($.model.archiving)),
			CanceledArchive: () => $.evolve({ archiving: null }),
			Archived: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	view: (h, model) => {
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const everyones = codeSessionsOf(h.queries.sessions).filter((s) => !s.archived)
		const machines = Option.getOrElse(AsyncResult.value(h.queries.machines), () => [])
		const mine = (s: CodeSessionListed) => s.owner === me?.email
		const projects = liveProjectsOf(h.queries.projects)
		const now = nowOf(h)
		const pulls = pullsBySession(
			Option.getOrElse(
				Option.map(AsyncResult.value(h.queries.pulls), (answer) => answer.pulls),
				() => [],
			),
		)
		/** A session as its row: a status dot and its title. */
		const row = (s: CodeSessionListed) =>
			sidebarRowOf(s, standingOf(s, !mine(s), pulls.get(s.id), now), mine(s))
		/** Sessions as rows, those a session started right under it. */
		const rowsOf = (sessions: ReadonlyArray<CodeSessionListed>): ReadonlyArray<WorkspaceRow> => {
			const here = new Set(sessions.map((s) => s.id))
			return sessions.flatMap((s) =>
				here.has(s.startedBy ?? "")
					? []
					: [
							row(s),
							...sessions.flatMap((each) =>
								each.startedBy === s.id ? [{ ...row(each), under: true }] : [],
							),
						],
			)
		}
		// one collapsible group per workspace, every one of them, a new one included; then Other
		// for the sessions of no workspace here, if there are any
		const groups: Array<WorkspaceGroup> = projects.map((project) => ({
			id: project.id,
			name: project.title,
			workspaces: rowsOf(everyones.filter((s) => s.project === project.id)),
			collapsed: model.collapsed.includes(project.id),
			// the group's name is the workspace's page; the row under it starts a session there
			href: codeWorkspaceHref(project.id),
		}))
		const other = rowsOf(
			everyones.filter((s) => s.project === null || !projects.some((p) => p.id === s.project)),
		)
		if (other.length > 0) {
			groups.push({
				id: OTHERS,
				name: "Other",
				workspaces: other,
				collapsed: model.collapsed.includes(OTHERS),
				readOnly: true,
			})
		}
		return h.div.attrs(sx(styles.root)).children(
			sidebarHeading(h, "Code"),
			!lookingOf(h) &&
				sidebarLink(h, {
					href: codeNewHref(),
					current: false,
					icon: "plus",
					label: "New workspace",
				}),
			sidebarLink(h, {
				href: codePullsHref(),
				current: h.props.pulls,
				icon: "branch",
				label: "Pull requests",
			}),
			model.error !== null && h.p.attrs(sx(styles.error)).children(model.error),
			WorkspaceList(h, {
				key: "sessions",
				props: {
					label: "Workspaces",
					groups: lookingOf(h) ? groups.map((group) => ({ ...group, readOnly: true })) : groups,
					...(lookingOf(h) ? { can: [] } : { can: ["archive"], newRowLabel: "New session" }),
					agentId: "code-sessions",
					...(h.props.current === null ? {} : { current: h.props.current }),
				},
				onEmit: only({
					RequestedOpen: ({ href }) => CodeSidebarMessage.RequestedOpen({ href }),
					RequestedNew: ({ group }) => CodeSidebarMessage.RequestedNew({ group }),
					RequestedArchive: ({ workspace }) =>
						CodeSidebarMessage.RequestedArchive({ id: workspace }),
					RequestedToggleGroup: ({ group, collapsed }) =>
						CodeSidebarMessage.ToggledGroup({ group, collapsed }),
				}),
			}),
			sidebarLink(h, {
				href: codeMachinesHref(),
				current: h.props.machines,
				icon: "terminal",
				label: "Machines",
			}),
			ArchiveConfirm(h, {
				session: everyones.find((each) => each.id === model.archiving),
				machines,
				onCancel: CodeSidebarMessage.CanceledArchive(),
				onConfirm: CodeSidebarMessage.ConfirmedArchive(),
			}),
		)
	},
})
