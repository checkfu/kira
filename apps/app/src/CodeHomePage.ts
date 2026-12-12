import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { codeSessionsOf } from "./Code.ts"
import { DISPLAY, rowOf } from "./CodeRows.ts"
import { StartSession } from "./CodeStart.ts"
import { CodeSessions, liveProjectsOf, Projects } from "./Kira.ts"
import { nowOf, nowSource } from "./Now.ts"
import { AppRoute } from "./routes.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { WorkspaceList } from "./ui/uicontext/components/WorkspaceList.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// Code home: asks what to build, in a project or on its own, and starts it (see CodeStart.ts);
// under it, your latest sessions.

const styles = stylex.create({
	home: {
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		justifyContent: "center",
		gap: space.xl,
		height: "100%",
		paddingInline: space.xl,
		paddingBlockEnd: "12vh",
	},
	headline: {
		margin: 0,
		fontSize: font.xl,
		fontWeight: 600,
		color: color.fg,
		letterSpacing: "-0.01em",
	},
	column: { width: "100%", maxInlineSize: 720 },
	recent: { maxBlockSize: "40vh", overflow: "auto" },
})

const CodeHomeMessage = UiSchema.TaggedEnum({
	PickedProject: { project: Schema.NullOr(Schema.String) },
	/** A session to go to: one just started, or one of the recent ones. */
	RequestedOpen: { id: Schema.String },
	Navigated: {},
})

/** How many of your latest sessions home lists under the composer. */
const RECENT = 6

/** Where a session starts: what to build, and your latest sessions under it. */
export const CodeHome = Html.component({
	name: "CodeHome",
	props: Schema.Struct({ project: Schema.NullOr(Schema.String) }),
	reads: { now: nowSource },
	model: Schema.Struct({ project: Schema.NullOr(Schema.String) }),
	message: CodeHomeMessage,
	queries: {
		projects: { query: Projects, args: () => ({}) },
		sessions: { query: CodeSessions, args: () => ({}) },
	},
}).make({
	init: ($) => ({ project: $.props.project }),
	update: ($, message) =>
		CodeHomeMessage.match(message, {
			PickedProject: ({ project }) => $.evolve({ project }),
			RequestedOpen: ({ id }) =>
				$.run(
					Router.push(AppRoute, AppRoute.CodeSession({ params: { id } })).pipe(
						Command.as(CodeHomeMessage.Navigated()),
					),
				),
			Navigated: () => $.model,
		}),
	head: () => [Head.title("Code")],
	view: (h, model) => {
		const project = liveProjectsOf(h.queries.projects).find((p) => p.id === model.project)
		const now = nowOf(h)
		// your latest sessions, in this project when one is picked
		const recent = codeSessionsOf(h.queries.sessions)
			.filter((s) => !s.archived && (model.project === null || s.project === model.project))
			.slice(0, RECENT)
			.map((s) => rowOf(s, now))
		return h.div.attrs(sx(styles.home)).children(
			h.h1
				.attrs(sx(styles.headline))
				.children(
					project === undefined
						? "What should we build?"
						: `What should we build in ${project.title}?`,
				),
			h.div.attrs(sx(styles.column)).children(
				StartSession(h, {
					key: "start",
					props: { project: model.project },
					onEmit: only({
						PickedProject: ({ project }) => CodeHomeMessage.PickedProject({ project }),
						// its answer takes the person to the session
						Started: ({ id }) => CodeHomeMessage.RequestedOpen({ id }),
					}),
				}),
			),
			recent.length > 0 &&
				h.div.attrs(sx(styles.column, styles.recent)).children(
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
						onEmit: only({
							RequestedOpen: ({ href }) => {
								const id = /^\/code\/([^/]+)$/u.exec(href)?.[1]
								return id === undefined ? undefined : CodeHomeMessage.RequestedOpen({ id })
							},
						}),
					}),
				),
		)
	},
})
