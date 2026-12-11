import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { DateTime, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { CodeSessionId } from "@kira/code/CodeSession.id"
import { WORKSPACE } from "@kira/core/Workspace"
import { ageOf, codeSessionsOf, modelLabel } from "./Code.ts"
import { failureText, GetMe, Kira, liveProjectsOf, textOf, textsOf, textsToOpen } from "./Kira.ts"
import { AppRoute, codeHref, codeSessionHref } from "./routes.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { WorkspaceList } from "./ui/uicontext/components/WorkspaceList.ts"
import type { WorkspaceGroup } from "./ui/uicontext/components/WorkspaceList.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// Code's sidebar: a New session link, then your sessions by project, the ones in no project last.

const OTHERS = ":others"

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: space.md, minHeight: 0, overflow: "auto" },
	heading: {
		margin: 0,
		height: 44,
		paddingInline: 8,
		display: "flex",
		alignItems: "center",
		fontSize: font.sm,
		fontWeight: 500,
		color: color.fg,
	},
	new: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		height: 28,
		paddingInline: 8,
		borderRadius: 6,
		color: color.muted,
		fontSize: font.sm,
		fontWeight: 500,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	current: { backgroundColor: color.hover, color: color.fg },
	error: { margin: 0, paddingInline: 8, fontSize: font.meta, color: color.danger },
})

const CodeSidebarMessage = UiSchema.TaggedEnum({
	ToggledGroup: { group: Schema.String, collapsed: Schema.Boolean },
	RequestedOpen: { href: Schema.String },
	RequestedNew: { group: Schema.String },
	RequestedArchive: { id: Schema.String },
	Archived: { reason: Schema.NullOr(Schema.String) },
	Navigated: {},
})

export const CodeSidebar = Html.component({
	name: "CodeSidebar",
	props: Schema.Struct({ current: Schema.NullOr(Schema.String), home: Schema.Boolean }),
	model: Schema.Struct({
		collapsed: Schema.Array(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: CodeSidebarMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		sessions: { query: Kira.CodeSessions, args: () => ({ key: WORKSPACE }) },
		projects: { query: Kira.IssueProjects, args: () => ({ key: WORKSPACE }) },
		texts: {
			query: Kira.OpenTexts,
			args: ({ queries }) =>
				textsToOpen([
					...codeSessionsOf(queries.sessions, null, true).map((s) => s.title),
					...Option.match(AsyncResult.value(queries.projects), {
						onNone: () => [],
						onSome: ({ state }) =>
							Option.match(state, {
								onNone: () => [],
								onSome: ({ projects }) => Object.values(projects).map((p) => p.title),
							}),
					}),
				]),
		},
	},
}).make({
	init: () => ({ collapsed: [], error: null }),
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
					Kira.CodeSessionArchive.make({ input: { sessionId: CodeSessionId.make(id) } }).pipe(
						Command.match({
							onSuccess: () => CodeSidebarMessage.Archived({ reason: null }),
							onFailure: (failure: Parameters<typeof failureText>[0]) =>
								CodeSidebarMessage.Archived({ reason: failureText(failure) }),
						}),
					),
				),
			Archived: ({ reason }) => $.evolve({ error: reason }),
			Navigated: () => $.model,
		})
	},
	view: (h, model) => {
		const texts = textsOf(h.queries.texts)
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const sessions = codeSessionsOf(h.queries.sessions, me?.email ?? null).filter(
			(s) => !s.archived,
		)
		const projects = liveProjectsOf(h.queries.projects, texts)
		const now = Date.now()
		const rowOf = (s: (typeof sessions)[number]) => ({
			id: s.id,
			title: textOf(texts, s.title) || "Session",
			branch: modelLabel(s.model),
			href: codeSessionHref(s.id),
			status: "idle" as const,
			age: ageOf(DateTime.toEpochMillis(s.updatedAt), now),
		})
		const groups: Array<WorkspaceGroup> = projects
			.map((project) => ({
				id: project.id,
				name: project.title,
				workspaces: sessions.filter((s) => s.project === project.id).map(rowOf),
				collapsed: model.collapsed.includes(project.id),
			}))
			.filter((group) => group.workspaces.length > 0)
		groups.push({
			id: OTHERS,
			name: "Others",
			workspaces: sessions
				.filter((s) => s.project === null || !projects.some((p) => p.id === s.project))
				.map(rowOf),
			collapsed: model.collapsed.includes(OTHERS),
		})
		return h.div.attrs(sx(styles.root)).children(
			h.h2.attrs(sx(styles.heading)).children("Code"),
			h.a
				.attrs({
					href: codeHref(),
					"aria-current": h.props.home ? "page" : undefined,
					...sx(styles.new, h.props.home && styles.current),
				})
				.children(FrameIcon(h, "pencil"), "New session"),
			model.error !== null && h.p.attrs(sx(styles.error)).children(model.error),
			WorkspaceList(h, {
				key: "sessions",
				props: {
					label: "Sessions",
					groups,
					noun: "session",
					archivable: true,
					agentId: "code-sessions",
					...(h.props.current === null ? {} : { current: h.props.current }),
				},
				onEmit: {
					RequestedOpen: ({ href }) => CodeSidebarMessage.RequestedOpen({ href }),
					RequestedNew: ({ group }) => CodeSidebarMessage.RequestedNew({ group }),
					RequestedArchive: ({ workspace }) =>
						CodeSidebarMessage.RequestedArchive({ id: workspace }),
					RequestedToggleGroup: ({ group, collapsed }) =>
						CodeSidebarMessage.ToggledGroup({ group, collapsed }),
				},
			}),
		)
	},
})
