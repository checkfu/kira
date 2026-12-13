import { Command, Router, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import type { Found } from "@kira/board/Api"
import { AsyncResult } from "effect/reactivity"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Dialog } from "./ui/uicontext/components/Dialog.ts"
import { GlyphView } from "./ui/uicontext/components/Glyph.ts"
import type { Glyph } from "./ui/uicontext/components/Glyph.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { issueFields } from "./fields.ts"
import type { Issue, Person } from "./Issue.ts"
import { issueKey } from "./Issue.ts"
import { Channels, Everything, GetMe, People, peopleOf, prefixShown, readFailed } from "./Kira.ts"
import { channelTitle } from "./Chat.ts"
import type { ChannelListed } from "@kira/board/Channels"
import { typedMentions } from "./Mentions.ts"
import { projectRing } from "./Project.ts"
import { AppRoute, issueRoute } from "./routes.ts"
import { text } from "./text.stylex.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { NotLoaded } from "./NotLoaded.ts"

export const SearchMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	Typed: { query: Schema.String },
	Submitted: {},
	Navigated: {},
})

/** How many of each kind the palette shows. */
const EACH = 6

/** One line of the palette: where it opens, and what it shows. */
interface Hit {
	readonly id: string
	readonly route:
		| ReturnType<typeof issueRoute>
		| ReturnType<typeof AppRoute.Project>
		| ReturnType<typeof AppRoute.Doc>
		| ReturnType<typeof AppRoute.Design>
		| ReturnType<typeof AppRoute.Whiteboard>
		| ReturnType<typeof AppRoute.Channel>
		| ReturnType<typeof AppRoute.Row>
	/** An issue's key; empty for the rest. */
	readonly key: string
	readonly glyph: Glyph | undefined
	readonly title: string
	/** Where a message was said, and its words around the first one asked for. */
	readonly context: string | undefined
}

/**
 * A message's words around the first word asked for, so the result shows why
 * it was found: "…on Safari only, not…". A member it mentions reads by name, as
 * the thread shows them, not by the address the message stores.
 */
export const excerpt = (
	stored: string,
	query: string,
	people: ReadonlyArray<Person> = [],
	around = 40,
): string => {
	const body = typedMentions(stored, people)
	const words = query
		.trim()
		.toLowerCase()
		.split(/\s+/u)
		.filter((word) => word !== "")
	const lower = body.toLowerCase()
	const at = Math.max(
		0,
		Math.min(...words.map((word) => lower.indexOf(word)).filter((i) => i >= 0)),
	)
	const from = Math.max(0, at - around)
	const to = Math.min(body.length, at + around * 2)
	const flat = body.slice(from, to).replaceAll(/\s+/gu, " ").trim()
	return `${from > 0 ? "…" : ""}${flat}${to < body.length ? "…" : ""}`
}

const groupsOf = (
	found: Found | undefined,
	prefix: string,
	query: string,
	people: ReadonlyArray<Person>,
	/** a channel's name as screens say it: a direct conversation's others, by name */
	named: (home: { readonly id: string; readonly title: string }) => string,
): ReadonlyArray<{ readonly name: string; readonly hits: ReadonlyArray<Hit> }> =>
	found === undefined
		? []
		: [
				{
					name: "Issues",
					hits: found.issues.map((issue) => ({
						id: issue.id,
						route: issueRoute(prefix, issue),
						key: issueKey(prefix, issue),
						glyph: statusGlyph(issue),
						title: issue.title,
						context: issue.projectTitle ?? undefined,
					})),
				},
				{
					name: "Projects",
					hits: found.projects.map((project) => ({
						id: project.id,
						route: AppRoute.Project({ params: { id: project.id } }),
						key: "",
						glyph: projectRing(project.status),
						title: project.title,
						context: undefined,
					})),
				},
				{
					name: "Docs",
					hits: found.docs.map((doc) => ({
						id: doc.id,
						route:
							doc.kind === "design"
								? AppRoute.Design({ params: { id: doc.id } })
								: doc.kind === "whiteboard"
									? AppRoute.Whiteboard({ params: { id: doc.id } })
									: AppRoute.Doc({ params: { id: doc.id } }),
						key: "",
						glyph: undefined,
						title: doc.title,
						// a design file and a doc may share a title: the kind tells them apart
						context:
							doc.kind === "design"
								? "Design"
								: doc.kind === "whiteboard"
									? "Whiteboard"
									: undefined,
					})),
				},
				{
					name: "Messages",
					hits: found.messages.map((message) => ({
						id: message.id,
						// where it was said: on an issue, a project, a doc, or in a channel
						route:
							message.homeNumber !== null
								? issueRoute(prefix, { number: message.homeNumber, title: message.homeTitle })
								: message.homeType === "doc"
									? AppRoute.Doc({ params: { id: message.home } })
									: message.homeType === "channel"
										? // with the message's thread beside the channel
											AppRoute.Channel({
												params: { id: message.home },
												search: { thread: message.id },
											})
										: message.homeType === "row"
											? AppRoute.Row({ params: { id: message.home } })
											: AppRoute.Project({ params: { id: message.home } }),
						key: message.homeNumber === null ? "" : `${prefix}-${message.homeNumber}`,
						glyph: undefined,
						title: excerpt(message.body, query, people),
						context:
							message.homeType === "channel"
								? named({ id: message.home, title: message.homeTitle })
								: message.homeTitle,
					})),
				},
			].filter((group) => group.hits.length > 0)

const styles = stylex.create({
	railButton: {
		display: "grid",
		placeItems: "center",
		width: 32,
		height: 32,
		padding: 0,
		borderRadius: 8,
		borderWidth: 0,
		color: { default: color.muted, ":hover": color.fg },
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		cursor: "pointer",
	},
	dialog: { alignSelf: "start", marginBlockStart: "14vh" },
	input: {
		width: "100%",
		boxSizing: "border-box",
		height: 48,
		paddingInline: 16,
		borderWidth: 0,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
		outline: "none",
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		fontSize: text.body,
	},
	results: { listStyle: "none", margin: 0, padding: 6, display: "flex", flexDirection: "column" },
	result: {
		display: "flex",
		alignItems: "center",
		gap: 10,
		height: 36,
		paddingInline: 10,
		borderRadius: 6,
		color: color.fg,
		textDecoration: "none",
		fontSize: text.base,
		fontWeight: 500,
		backgroundColor: {
			default: "transparent",
			":hover": color.hover,
			":focus-visible": color.hover,
		},
		outline: "none",
	},
	first: { backgroundColor: color.hover },
	key: { color: color.muted, minWidth: 48, fontVariantNumeric: "tabular-nums" },
	title: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	context: {
		marginInlineStart: "auto",
		flexShrink: 0,
		maxWidth: "40%",
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		color: color.muted,
		fontWeight: 400,
	},
	groups: { display: "flex", flexDirection: "column", maxHeight: "60vh", overflowY: "auto" },
	group: {
		margin: 0,
		paddingBlockStart: 10,
		paddingInline: 16,
		color: color.muted,
		fontSize: text.base,
		fontWeight: 500,
	},
	note: { margin: 0, paddingBlock: 14, paddingInline: 16, color: color.muted, fontSize: text.base },
})

const statusGlyph = (issue: Issue) =>
	issueFields.find((f) => f.key === "status")?.options?.find((o) => o.value === issue.status)?.glyph

/** How a message's channel is named from what the search has read: its channels, the reader, the people. */
const namedBy =
	(queries: {
		readonly channels: AsyncResult.AsyncResult<ReadonlyArray<ChannelListed>, unknown>
		readonly me: AsyncResult.AsyncResult<{ readonly email: string }, unknown>
		readonly people: Parameters<typeof peopleOf>[0]
	}) =>
	(home: { readonly id: string; readonly title: string }) =>
		channelTitle(
			home,
			Option.getOrElse(AsyncResult.value(queries.channels), () => []),
			Option.getOrUndefined(AsyncResult.value(queries.me))?.email ?? null,
			peopleOf(queries.people),
		)

export const Search = Html.component({
	name: "Search",
	// the pieces' words: Kira's, from the shell
	reads: { locale: localeSource },
	model: Schema.Struct({ open: Schema.Boolean, query: Schema.String }),
	message: SearchMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		// who a message found mentions, by name
		people: { query: People, args: ({ model }) => (model.open ? {} : undefined) },
		// a message's channel by name; a direct conversation's, by who else is in it
		channels: { query: Channels, args: ({ model }) => (model.open ? {} : undefined) },
		// Asked of the server as the person types, and only while the dialog is open.
		found: {
			query: Everything,
			args: ({ model }) => (model.open ? { text: model.query.trim(), take: EACH } : undefined),
			// One read when the typing pauses, not one a letter.
			debounce: "150 millis",
		},
	},
}).make({
	init: () => ({ open: false, query: "" }),
	// Ctrl K (⌘K on a Mac) opens it from anywhere, a text field too.
	subscriptions: () => [
		HtmlSubscription.shortcuts([
			{
				key: "k",
				mod: true,
				whileTyping: true,
				message: SearchMessage.ChangedOpen({ open: true }),
			},
		]),
	],
	update: ($, message) =>
		SearchMessage.match(message, {
			ChangedOpen: ({ open }) => $.evolve({ open, query: "" }),
			Typed: ({ query }) => $.evolve({ query }),
			Submitted: () => {
				const [first] = groupsOf(
					Option.getOrUndefined(AsyncResult.value($.queries.found)),
					prefixShown($.queries.me),
					$.model.query,
					peopleOf($.queries.people),
					namedBy($.queries),
				).flatMap((group) => group.hits)
				if (first === undefined) {
					return $.model
				}
				return $.evolve({ open: false, query: "" }).run(
					Router.push(AppRoute, first.route).pipe(Command.as(SearchMessage.Navigated())),
				)
			},
			Navigated: () => $.model,
		}),
	view: (h, model) => {
		const groups = groupsOf(
			Option.getOrUndefined(AsyncResult.value(h.queries.found)),
			prefixShown(h.queries.me),
			model.query,
			peopleOf(h.queries.people),
			namedBy(h.queries),
		)
		const firstId = groups[0]?.hits[0]?.id
		const hitView = (hit: Hit) =>
			h.li.key(hit.id).children(
				h.a
					.attrs({
						href: AppRoute.print(hit.route),
						...sx(styles.result, hit.id === firstId && styles.first),
					})
					.on("click", SearchMessage.ChangedOpen({ open: false }))
					.children(
						h.span.attrs(sx(styles.key)).children(hit.key),
						hit.glyph === undefined ? null : GlyphView(h, hit.glyph, 14),
						h.span.attrs(sx(styles.title)).children(hit.title),
						hit.context === undefined
							? null
							: h.span.attrs(sx(styles.context)).children(hit.context),
					),
			)
		return Dialog(h, {
			key: "search",
			open: model.open,
			onOpenChange: (open) => SearchMessage.ChangedOpen({ open }),
			title: "Search",
			hideTitle: true,
			size: "md",
			style: styles.dialog,
			trigger: (dialog) =>
				dialog
					.trigger(
						h.button.attrs({
							type: "button",
							"aria-label": "Search",
							title: "Search",
							...sx(styles.railButton),
						}),
					)
					.children(FrameIcon(h, "search", 16)),
			onSubmit: SearchMessage.Submitted(),
			children: [
				h.input
					.attrs({
						type: "search",
						name: "query",
						placeholder: "Search issues, projects, docs and messages…",
						"aria-label": "Search",
						autocomplete: "off",
						autofocus: "",
						...sx(styles.input),
					})
					.value(model.query)
					.on("input", ({ value }) => SearchMessage.Typed({ query: value })),
				groups.length === 0
					? h.p
							.attrs(sx(styles.note))
							.children(
								readFailed(h.queries.found)
									? NotLoaded(h, { key: "not-loaded", props: { what: "the results" } })
									: AsyncResult.isInitial(h.queries.found)
										? "Searching…"
										: model.query.trim() === ""
											? "No issues yet."
											: "Nothing matches.",
							)
					: h.div.attrs(sx(styles.groups)).children(
							groups.map((group) =>
								h.section
									.key(group.name)
									.attrs({ "aria-label": group.name })
									.children(
										h.h3.attrs(sx(styles.group)).children(group.name),
										h.ul.attrs(sx(styles.results)).children(group.hits.map(hitView)),
									),
							),
						),
			],
		})
	},
})
