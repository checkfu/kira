import { Command, Router, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ageOf, CODE_WATCH, codeSessionsOf, RefreshCode, runnerLabel, runStateOf } from "./Code.ts"
import {
	EditCode,
	failureText,
	GetMe,
	liveProjectsOf,
	People,
	Projects,
	TeamCodeSessions,
} from "./Kira.ts"
import { AppRoute, codeHref, codeMachinesHref, codeSessionHref } from "./routes.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { sidebarHeading, sidebarLink } from "./Sidebar.ts"
import { text } from "./text.stylex.ts"
import { nowOf, nowSource } from "./Now.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { defaultWorkspaceDisplay, WorkspaceList } from "./ui/uicontext/components/WorkspaceList.ts"
import type { WorkspaceGroup, WorkspaceRow } from "./ui/uicontext/components/WorkspaceList.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"

// Code's sidebar: a New session link, then your sessions: the ones in no project first, then by project.
// Each row says where its run stands: starting, didn't start, or ready for you.

const OTHERS = ":others"
/** The group of everyone else's sessions. */
const TEAM = ":team"

/** The rows show what the run is doing, its model and when it last changed. */
export const DISPLAY = { ...defaultWorkspaceDisplay, facts: ["activity", "branch", "age"] as const }

export const statusOf = (
	card: Parameters<typeof runStateOf>[0] & { readonly state?: string | null },
	/** Whose session it is, when it is not the reader's own: its agent then waits on them, not on the reader. */
	theirs?: string,
): Pick<WorkspaceRow, "status" | "activity"> => {
	// on a machine, the machine says how its coding agent stands
	switch (card.state) {
		case "working": {
			return { status: "running" }
		}
		case "waiting": {
			return theirs === undefined
				? { status: "waiting" }
				: { status: "idle", activity: `Waiting on ${theirs}` }
		}
		case "ended": {
			return { status: "stopped", activity: "Ended" }
		}
		default: {
			break
		}
	}
	switch (runStateOf(card)) {
		case "starting": {
			return { status: "setup", activity: "Starting the agent" }
		}
		case "failed": {
			return { status: "failed", activity: "Didn't start" }
		}
		case "running": {
			return { status: "idle" }
		}
	}
}

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: space.sm, minHeight: 0, overflow: "auto" },
	error: { margin: 0, paddingInline: space.sm, fontSize: font.meta, color: color.danger },
	// the same quiet line every sidebar says when it has nothing to list
	empty: { margin: 0, padding: 8, fontSize: text.base, color: color.muted, lineHeight: 1.5 },
})

const CodeSidebarMessage = UiSchema.TaggedEnum({
	ToggledGroup: { group: Schema.String, collapsed: Schema.Boolean },
	RequestedOpen: { href: Schema.String },
	RequestedNew: { group: Schema.String },
	RequestedArchive: { id: Schema.String },
	Archived: { reason: Schema.NullOr(Schema.String) },
	Navigated: {},
	Watched: {},
})

export const CodeSidebar = Html.component({
	name: "CodeSidebar",
	// the pieces' words: Kira's, from the shell
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({
		current: Schema.NullOr(Schema.String),
		home: Schema.Boolean,
		machines: Schema.Boolean,
	}),
	model: Schema.Struct({
		collapsed: Schema.Array(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: CodeSidebarMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		sessions: { query: TeamCodeSessions, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
	},
}).make({
	init: () => ({ collapsed: [], error: null }),
	subscriptions: () => [
		Subscription.make("watch", "code", () =>
			Stream.tick(CODE_WATCH).pipe(Stream.map(() => CodeSidebarMessage.Watched())),
		),
	],
	update: ($, message) => {
		const go = (route: typeof AppRoute.Type) =>
			Router.push(AppRoute, route).pipe(Command.as(CodeSidebarMessage.Navigated()))
		return CodeSidebarMessage.match(message, {
			ToggledGroup: ({ group, collapsed }) =>
				$.evolve({
					collapsed: (all) =>
						collapsed ? [...all.filter((g) => g !== group), group] : all.filter((g) => g !== group),
				}),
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
			RequestedArchive: ({ id }) =>
				$.evolve({ error: null }).run(
					EditCode.make({ id, field: "archived", was: false, to: true }).pipe(
						Command.match({
							onSuccess: () => CodeSidebarMessage.Archived({ reason: null }),
							onFailure: (failure) => CodeSidebarMessage.Archived({ reason: failureText(failure) }),
						}),
					),
				),
			Archived: ({ reason }) => $.evolve({ error: reason }),
			Navigated: () => $.model,
			// only while a session on a machine may still move
			Watched: () =>
				codeSessionsOf($.queries.sessions).some(
					(s) => s.machine !== null && !s.archived && s.state !== "ended",
				)
					? $.set($.model).run(
							RefreshCode.make({}).pipe(Command.as(CodeSidebarMessage.Navigated())),
						)
					: $.model,
		})
	},
	view: (h, model) => {
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const people = Option.getOrElse(AsyncResult.value(h.queries.people), () => [])
		const everyones = codeSessionsOf(h.queries.sessions).filter((s) => !s.archived)
		// yours, by project; then everyone else's, to watch
		const sessions = everyones.filter((s) => s.owner === me?.email)
		const others = everyones.filter((s) => me !== undefined && s.owner !== me.email)
		const projects = liveProjectsOf(h.queries.projects)
		const now = nowOf(h)
		const rowOf = (s: (typeof sessions)[number]) => ({
			id: s.id,
			title: s.title || "Session",
			branch: runnerLabel(s),
			href: codeSessionHref(s.id),
			...statusOf(s),
			age: ageOf(s.updatedAt, now),
		})
		const groups: Array<WorkspaceGroup> = projects
			.map((project) => ({
				id: project.id,
				name: project.title,
				workspaces: sessions.filter((s) => s.project === project.id).map(rowOf),
				collapsed: model.collapsed.includes(project.id),
			}))
			.filter((group) => group.workspaces.length > 0)
		const loose = sessions
			.filter((s) => s.project === null || !projects.some((p) => p.id === s.project))
			.map(rowOf)
		if (loose.length > 0) {
			groups.unshift({
				id: OTHERS,
				name: "No project",
				workspaces: loose,
				collapsed: model.collapsed.includes(OTHERS),
				// the link above starts one in no project: a second row here would say it twice
				readOnly: true,
			})
		}
		if (others.length > 0) {
			groups.push({
				id: TEAM,
				name: "Team",
				// whose it is, where a row of your own says what runs it
				workspaces: others.map((s) => {
					const whose = people.find((each) => each.email === s.owner)?.name ?? s.owner
					// someone else's agent waits on them: nothing here needs the reader
					return { ...rowOf(s), ...statusOf(s, whose), branch: whose }
				}),
				collapsed: model.collapsed.includes(TEAM),
				readOnly: true,
			})
		}
		return h.div.attrs(sx(styles.root)).children(
			sidebarHeading(h, "Code"),
			sidebarLink(h, {
				href: codeHref(),
				current: h.props.home,
				icon: "pencil",
				label: "New session",
			}),
			sidebarLink(h, {
				href: codeMachinesHref(),
				current: h.props.machines,
				icon: "terminal",
				label: "Machines",
			}),
			model.error !== null && h.p.attrs(sx(styles.error)).children(model.error),
			groups.length === 0 &&
				AsyncResult.isSuccess(h.queries.sessions) &&
				h.p.attrs(sx(styles.empty)).children("No sessions yet."),
			WorkspaceList(h, {
				key: "sessions",
				props: {
					label: "Sessions",
					groups,
					can: ["archive"],
					display: DISPLAY,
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
		)
	},
})
