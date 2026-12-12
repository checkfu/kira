import type { DocListed } from "@kira/board/Docs"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { CreateDoc, Docs, failureText, liveProjectsOf, Projects } from "./Kira.ts"
import { AppRoute, docHref } from "./routes.ts"
import { text } from "./text.stylex.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sidebar, sidebarHeading } from "./Sidebar.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// Docs' sidebar: every doc at the top, with the docs inside each under it, and a way to
// start one. Docs on a task are listed on their task.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2, minHeight: 0, overflow: "auto" },
	title: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	error: { margin: 0, paddingInline: 8, fontSize: text.base, color: color.danger },
	empty: { margin: 0, padding: 8, fontSize: text.base, color: color.muted, lineHeight: 1.5 },
})

/** A doc sits further in for each doc it is inside: five levels at most. */
const indent = stylex.create({
	l0: { paddingInlineStart: 8 },
	l1: { paddingInlineStart: 22 },
	l2: { paddingInlineStart: 36 },
	l3: { paddingInlineStart: 50 },
	l4: { paddingInlineStart: 64 },
})
const INDENT = [indent.l0, indent.l1, indent.l2, indent.l3, indent.l4]

const DocsSidebarMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	Created: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	Navigated: {},
})

const newDocId = () => `doc_${crypto.randomUUID().replaceAll("-", "")}`

/** The docs under each place, oldest first: the order the board lists them in. */
export const docsUnder = (docs: ReadonlyArray<DocListed>) => {
	const under = new Map<string | null, Array<DocListed>>()
	for (const doc of docs) {
		const inside = under.get(doc.home) ?? []
		inside.push(doc)
		under.set(doc.home, inside)
	}
	return under
}

export const DocsSidebar = Html.component({
	name: "DocsSidebar",
	reads: { locale: localeSource },
	props: Schema.Struct({ current: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: DocsSidebarMessage,
	queries: {
		docs: { query: Docs, args: () => ({ filter: {} }) },
		projects: { query: Projects, args: () => ({}) },
	},
}).make({
	init: () => ({ error: null }),
	update: ($, message) =>
		DocsSidebarMessage.match(message, {
			ClickedNew: () =>
				$.evolve({ error: null }).run(
					CreateDoc.make({ doc: { id: newDocId(), title: "Untitled" } }).pipe(
						Command.match({
							onSuccess: (doc) => DocsSidebarMessage.Created({ id: doc.id, reason: null }),
							onFailure: (failure) =>
								DocsSidebarMessage.Created({ id: null, reason: failureText(failure) }),
						}),
					),
				),
			Created: ({ id, reason }) =>
				id === null
					? $.evolve({ error: reason })
					: $.run(
							Router.push(AppRoute, AppRoute.Doc({ params: { id } })).pipe(
								Command.as(DocsSidebarMessage.Navigated()),
							),
						),
			Navigated: () => $.model,
		}),
	view: (h, model) => {
		const props = h.props
		const docs = Option.getOrElse(AsyncResult.value(h.queries.docs), () => [])
		const under = docsUnder(docs)
		const rows = (home: string | null, level: number): ReadonlyArray<ReturnType<typeof row>> =>
			(under.get(home) ?? []).flatMap((doc) => [
				row(doc, level),
				...rows(`doc:${doc.id}`, level + 1),
			])
		const row = (doc: DocListed, level: number) =>
			h.a
				.key(doc.id)
				.attrs({
					href: docHref(doc.id),
					"aria-current": props.current === doc.id ? "page" : undefined,
					...sx(
						sidebar.link,
						INDENT[level] ?? indent.l4,
						props.current === doc.id && sidebar.current,
					),
				})
				.children(FrameIcon(h, "doc"), h.span.attrs(sx(styles.title)).children(doc.title))
		// docs with no project first, then each project's; a doc on a task shows on its task
		const tops = under.get(null) ?? []
		const tree = (doc: DocListed) => [row(doc, 0), ...rows(`doc:${doc.id}`, 1)]
		const loose = tops.filter((doc) => doc.project === null).flatMap(tree)
		const sections = liveProjectsOf(h.queries.projects)
			.map((project) => ({
				project,
				docs: tops.filter((doc) => doc.project === project.id).flatMap(tree),
			}))
			.filter((section) => section.docs.length > 0)
		return h.nav.attrs({ "aria-label": "Docs", ...sx(styles.root) }).children(
			sidebarHeading(h, "Docs"),
			h.button
				.attrs({ type: "button", ...sx(sidebar.link, indent.l0) })
				.on("click", DocsSidebarMessage.ClickedNew())
				.children(FrameIcon(h, "plus"), "New doc"),
			model.error !== null &&
				h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
			tops.length === 0 && AsyncResult.isSuccess(h.queries.docs)
				? h.p.attrs(sx(styles.empty)).children("No docs yet.")
				: loose,
			sections.map(({ project, docs: inside }) =>
				h.section
					.key(project.id)
					.attrs({ "aria-label": project.title, ...sx(sidebar.group) })
					.children(h.h3.attrs(sx(sidebar.groupName)).children(project.title), inside),
			),
		)
	},
})
