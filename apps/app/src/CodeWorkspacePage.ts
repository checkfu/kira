import * as stylex from "@stylexjs/stylex"
import type { CodeSessionListed } from "@kira/board/CodeSessions"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { AppRoute, codeHref, projectHref } from "./routes.ts"
import { Html } from "effect/ui/html"
import { CodeGet, CodeListed } from "./Kira.ts"
import { StartSession } from "./CodeStart.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"

// The workspace page: one Code workspace, its sessions. Active sessions first
// (the reader's own first of those), then a folded list of the archived ones.
// An empty workspace says so, and points at starting one.

const Message = UiSchema.TaggedEnum({
	ToggledArchived: { open: Schema.Boolean },
	Opened: { id: Schema.String },
	AskedNew: {},
	CanceledNew: {},
})

const styles = stylex.create({
	head: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		paddingBlockEnd: space.md,
	},
	title: {
		fontSize: font.xl,
		fontWeight: 600,
		flex: 1,
	},
	repo: {
		color: color.muted,
		fontSize: font.sm,
		textDecorationLine: "underline",
		textUnderlineOffset: 2,
	},
	sessions: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		paddingBlockStart: space.md,
	},
	row: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		paddingBlock: space.xs,
	},
	age: {
		color: color.muted,
		fontSize: font.sm,
		marginInlineStart: "auto",
	},
	archived: {
		paddingBlockStart: space.md,
	},
	note: {
		color: color.muted,
		paddingBlock: space.lg,
	},
})

const recency = (one: CodeSessionListed, other: CodeSessionListed): number =>
	other.updatedAt - one.updatedAt

export const CodeWorkspacePage = Html.component({
	name: "CodeWorkspacePage",
	reads: { locale: localeSource },
	props: Schema.Struct({ project: Schema.String }),
	model: Schema.Struct({
		archivedOpen: Schema.Boolean,
		starting: Schema.Boolean,
	}),
	message: Message,
	queries: {
		project: { query: CodeGet, args: ({ props }) => ({ id: props.project }) },
		sessions: {
			query: CodeListed,
			args: ({ props }) => ({ filter: { project: props.project, everyone: true }, take: 200 }),
		},
	},
	head: () => [Head.title("Workspace")],
}).make({
	init: () => ({ archivedOpen: false, starting: false }),
	update: ($, message) =>
		Message.match(message, {
			AskedNew: () => $.evolve({ starting: true }),
			CanceledNew: () => $.evolve({ starting: false }),
			ToggledArchived: ({ open }) => $.evolve({ archivedOpen: open }),
			Opened: ({ id }) =>
				$.run(Router.push(AppRoute, AppRoute.CodeSession({ params: { id } })).pipe(Command.asNoop)),
		}),
	view: (h, model) => {
		const project = Option.getOrUndefined(AsyncResult.value(h.queries.project))
		const sessions =
			Option.getOrElse(AsyncResult.value(h.queries.sessions), () => ({
				entries: [] as CodeSessionListed[],
			})).entries ?? []
		const active = sessions.filter((each) => !each.archived).sort(recency)
		const mine = active.filter((each) => each.owner === project?.lead)
		const others = active.filter((each) => each.owner !== project?.lead)
		const archived = sessions.filter((each) => each.archived).sort(recency)
		const row = (session: CodeSessionListed) =>
			h.button
				.key(session.id)
				.attrs({ "aria-label": session.title || session.id })
				.on("click", Message.Opened({ id: session.id }))
				.children(h.span.children(session.title || session.id))
		return Page(
			h,
			{
				trail: [{ label: "Code", href: codeHref() }, { label: project?.title ?? "Workspace" }],
				actions: Button(h, { size: "sm", tone: "accent" })
					.on("click", model.starting ? Message.CanceledNew() : Message.AskedNew())
					.children(model.starting ? "Close" : "New session"),
			},
			h.div.children(
				model.starting &&
					StartSession(h, { key: "start", props: { project: h.props.project, from: null } }),
				h.div
					.attrs(sx(styles.head))
					.children(
						h.h1.attrs(sx(styles.title)).children(project?.title ?? "Workspace"),
						project?.repo !== null &&
							project?.repo !== undefined &&
							h.a.attrs({ href: project.repo, ...sx(styles.repo) }).children(project.repo),
					),
				active.length === 0
					? h.div.attrs(sx(styles.note)).children("No sessions yet")
					: h.div.attrs(sx(styles.sessions)).children([...mine, ...others].map(row)),
				archived.length > 0 &&
					h.div.attrs(sx(styles.archived)).children(
						h.button
							.attrs({ "aria-expanded": model.archivedOpen })
							.on("click", Message.ToggledArchived({ open: !model.archivedOpen }))
							.children(`Archived (${archived.length})`),
						model.archivedOpen && h.div.attrs(sx(styles.sessions)).children(archived.map(row)),
					),
				project !== undefined &&
					h.div
						.attrs(sx(styles.note))
						.children(h.a.attrs({ href: projectHref(project.id) }).children("Settings")),
			),
		)
	},
})
