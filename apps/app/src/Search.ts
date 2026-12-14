import { Command, Component, Router, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import type { Found } from "@kira/board/Api"
import { namesAnIssueHere, numberIn } from "@kira/board/Issues"
import { AsyncResult } from "effect/reactivity"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Dialog } from "./ui/uicontext/components/Dialog.ts"
import { GlyphView, NoOne } from "./ui/uicontext/components/Glyph.ts"
import type { Glyph } from "./ui/uicontext/components/Glyph.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { issueFields } from "./fields.ts"
import type { DetailedIssue, Issue, Person } from "./Issue.ts"
import { issueKey } from "./Issue.ts"
import {
	Channels,
	Everything,
	GetMe,
	IssueGet,
	liveProjectsOf,
	People,
	peopleOf,
	prefixShown,
	Projects,
	readFailed,
	ALL_LABELS,
	LabelsOf,
} from "./Kira.ts"
import type { Label } from "./Kira.ts"
import type { PaletteEntry } from "./ActionsPalette.ts"
import {
	labelsOf,
	paletteEntries,
	paletteHint,
	paletteRuns,
	PaletteStep,
	shownEntries,
} from "./ActionsPalette.ts"
import { CopyText } from "./Clipboard.ts"
import { Kbd } from "./ui/uicontext/components/Kbd.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { channelTitle } from "./Chat.ts"
import type { ChannelListed } from "@kira/board/Channels"
import { saidIn } from "./Mentions.ts"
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
	/** one of the open issue's commands: a step to pick in, or a change to make */
	Chose: { id: Schema.String },
	SteppedBack: {},
	EditSettled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
})

/** what a command changed is named by, for its outcome */
const ON_THE_MENU = "search:command"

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
	const body = saidIn(stored, people)
	const words = query
		.trim()
		.toLowerCase()
		.split(/\s+/u)
		.filter((word) => word !== "")
	const lower = body.toLowerCase()
	const places = words.map((word) => lower.indexOf(word)).filter((place) => place >= 0)
	// found by what the words don't show (a mention's address): the message from its start
	const at = places.length === 0 ? 0 : Math.min(...places)
	// cut at the edges of words: a cut inside one moves out to the space beside it
	const start = Math.max(0, at - around)
	const from = start === 0 ? 0 : body.indexOf(" ", start) + 1 || start
	const end = Math.min(body.length, at + around * 2)
	const space = end === body.length ? -1 : body.lastIndexOf(" ", end)
	const to = end === body.length || space <= at ? end : space
	const shown = body.slice(Math.min(from, at), to).trim()
	return `${from > 0 ? "…" : ""}${shown}${to < body.length ? "…" : ""}`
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
	// holds the dialog's keys without a box of its own
	keys: { display: "contents" },
	command: {
		width: "100%",
		borderWidth: 0,
		fontFamily: "inherit",
		textAlign: "start",
		cursor: "pointer",
	},
	mark: { display: "grid", placeItems: "center", width: 16, flexShrink: 0, color: color.muted },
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

type Read<A> = AsyncResult.AsyncResult<A, unknown>

/** The issue whose page is open, once read. */
const openIssue = <I>(issue: Read<{ readonly issue: I }>) =>
	Option.map(AsyncResult.value(issue), (detail) => detail.issue)

/**
 * The open issue's commands, the actions palette's own: assign, status, priority, project; in a
 * step, its choices. None where no issue is open.
 */
const commandsOf = (
	queries: {
		readonly issue: Parameters<typeof openIssue<DetailedIssue>>[0]
		readonly me: Read<{ readonly email: string }>
		readonly people: Parameters<typeof peopleOf>[0]
		readonly projects: Parameters<typeof liveProjectsOf>[0]
		readonly labels: Read<ReadonlyArray<Label>>
	},
	step: PaletteStep,
): ReadonlyArray<PaletteEntry> =>
	Option.match(openIssue(queries.issue), {
		onNone: () => [],
		onSome: (issue) => {
			const people = peopleOf(queries.people)
			const me = Option.getOrUndefined(AsyncResult.value(queries.me))?.email
			return paletteEntries(
				{ items: [issue.id], step, query: "", highlight: 0 },
				[issue],
				people,
				people.find((person) => person.email === me),
				liveProjectsOf(queries.projects),
				labelsOf(queries.labels),
			)
		},
	})

const SearchShown = Html.component({
	name: "Search",
	// the pieces' words: Kira's, from the shell
	reads: { locale: localeSource },
	model: Schema.Struct({ open: Schema.Boolean, query: Schema.String, step: PaletteStep }),
	// the issue whose page is open, by its number: its commands come first
	props: Schema.Struct({ issue: Schema.optionalKey(Schema.NullOr(Schema.Int)) }),
	message: SearchMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		// who a message found mentions, by name
		people: { query: People, args: ({ model }) => (model.open ? {} : undefined) },
		// a message's channel by name; a direct conversation's, by who else is in it
		channels: { query: Channels, args: ({ model }) => (model.open ? {} : undefined) },
		// the open issue, for its commands; and where it can be moved
		issue: {
			query: IssueGet,
			args: ({ model, props }) =>
				model.open && typeof props.issue === "number" ? { number: props.issue } : undefined,
		},
		projects: {
			query: Projects,
			args: ({ model, props }) => (model.open && typeof props.issue === "number" ? {} : undefined),
		},
		// every label, so one archived since it was put on still shows, to take off
		labels: {
			query: LabelsOf,
			args: ({ model, props }) =>
				model.open && typeof props.issue === "number" ? ALL_LABELS : undefined,
		},
		// Asked of the server as the person types, and only while the dialog is open.
		found: {
			query: Everything,
			args: ({ model }) => (model.open ? { text: model.query.trim(), take: EACH } : undefined),
			// One read when the typing pauses, not one a letter.
			debounce: "150 millis",
		},
	},
}).make({
	init: () => ({ open: false, query: "", step: "commands" as const }),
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
	update: ($, message) => {
		const commands = () => commandsOf($.queries, $.model.step)
		const choose = (entry: PaletteEntry) => {
			if ("step" in entry.does) {
				return $.evolve({ step: entry.does.step, query: "" })
			}
			const shown = Option.getOrUndefined(openIssue($.queries.issue))
			if (shown === undefined) {
				return $.model
			}
			const runs = paletteRuns(
				entry.does,
				[{ request: ON_THE_MENU, shown }],
				prefixShown($.queries.me),
			)
			// labels stay open for the next, as a picker of several does; the rest are done
			return (
				"label" in entry.does
					? $.evolve({ query: "" })
					: $.evolve({ open: false, query: "", step: "commands" })
			).run(...runs.map(({ run }) => run))
		}
		return SearchMessage.match(message, {
			ChangedOpen: ({ open }) => $.evolve({ open, query: "", step: "commands" }),
			Typed: ({ query }) => $.evolve({ query }),
			SteppedBack: () => $.evolve({ step: "commands", query: "" }),
			Chose: ({ id }) => {
				const entry = commands().find((e) => e.id === id)
				return entry === undefined ? $.model : choose(entry)
			},
			EditSettled: ({ reason }) =>
				reason === null
					? $.model
					: $.evolve({}).send(
							ToastProvider,
							showToast({ id: "search:command", title: reason, variant: "danger" }),
						),
			CopySettled: ({ title, copied }) =>
				$.send(
					ToastProvider,
					showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
				),
			Submitted: () => {
				// a command the words name comes first; in a step, only its choices
				const [command] = shownEntries(commands(), $.model.query)
				if (command !== undefined) {
					return choose(command)
				}
				if ($.model.step !== "commands") {
					return $.model
				}
				const prefix = prefixShown($.queries.me)
				const hits = groupsOf(
					Option.getOrUndefined(AsyncResult.value($.queries.found)),
					prefix,
					$.model.query,
					peopleOf($.queries.people),
					namedBy($.queries),
				).flatMap((group) => group.hits)
				// a key names one issue, read by its number: never another whose words hold the number,
				// nor a hit left from what was typed before the search caught up
				const number = numberIn($.model.query)
				const key =
					number === undefined || !namesAnIssueHere($.model.query, prefix)
						? undefined
						: issueKey(prefix, { number })
				const [first] = hits
				const route =
					key === undefined
						? first?.route
						: (hits.find((hit) => hit.key === key)?.route ??
							AppRoute.IssueByKey({ params: { key } }))
				if (route === undefined) {
					return $.model
				}
				return $.evolve({ open: false, query: "" }).run(
					Router.push(AppRoute, route).pipe(Command.as(SearchMessage.Navigated())),
				)
			},
			Navigated: () => $.model,
		})
	},
	view: (h, model) => {
		const shown = Option.getOrUndefined(openIssue(h.queries.issue))
		const commands = shownEntries(commandsOf(h.queries, model.step), model.query)
		const stepping = model.step !== "commands"
		const commandView = (entry: PaletteEntry) =>
			h.li.key(entry.id).children(
				h.button
					.attrs({
						type: "button",
						// a label the issue has: pressed, and picking it takes it off
						"aria-pressed":
							entry.checked === undefined ? undefined : entry.checked ? "true" : "false",
						...sx(styles.result, styles.command),
					})
					.on("click", SearchMessage.Chose({ id: entry.id }))
					.children(
						// the words name it; the mark only shows it
						h.span
							.attrs({ "aria-hidden": "true", ...sx(styles.mark) })
							.children(
								entry.glyph === "none"
									? NoOne(h, entry.label, 14)
									: entry.glyph !== undefined
										? GlyphView(h, entry.glyph, 14)
										: entry.icon !== undefined
											? FrameIcon(h, entry.icon, 14)
											: "–",
							),
						h.span.attrs(sx(styles.title)).children(entry.label),
						// the key that does it on the issue's page; a step's choices are picked here
						!stepping && entry.key !== undefined
							? h.span.attrs(sx(styles.context)).children(Kbd(h, entry.key.toUpperCase()))
							: null,
						entry.checked === true
							? h.span.attrs(sx(styles.context)).children(FrameIcon(h, "check", 14))
							: null,
					),
			)
		const commandsPart =
			shown === undefined || commands.length === 0
				? null
				: h.section
						.key("commands")
						.attrs({ "aria-label": `Commands for ${issueKey(prefixShown(h.queries.me), shown)}` })
						.children(
							h.h3.attrs(sx(styles.group)).children(issueKey(prefixShown(h.queries.me), shown)),
							h.ul.attrs(sx(styles.results)).children(commands.map(commandView)),
						)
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
			children: h.div
				.attrs(sx(styles.keys))
				// Backspace with nothing typed goes back from a step to the commands, from the field or
				// from a choice just picked. A key goes to the nearest handler, so this one also answers
				// the dialog's own Cmd/Ctrl+Enter, which would otherwise not be heard from in here.
				.on("keydown", ({ key, meta, ctrl }) =>
					key === "Enter" && (meta || ctrl)
						? SearchMessage.Submitted()
						: key === "Backspace" && stepping && model.query === ""
							? SearchMessage.SteppedBack()
							: undefined,
				)
				.children(
					h.input
						.attrs({
							type: "search",
							name: "query",
							placeholder: stepping
								? paletteHint[model.step]
								: shown === undefined
									? "Search issues, projects, docs and messages…"
									: "Type a command or search…",
							"aria-label": stepping ? paletteHint[model.step] : "Search",
							autocomplete: "off",
							autofocus: "",
							...sx(styles.input),
						})
						.value(model.query)
						.on("input", ({ value }) => SearchMessage.Typed({ query: value })),
					stepping
						? commands.length === 0
							? h.p.attrs(sx(styles.note)).children("Nothing matches.")
							: h.div.attrs(sx(styles.groups)).children(commandsPart)
						: groups.length === 0 && commandsPart === null
							? // nothing typed yet: what the board's search reads, so the field is never bare
								model.query.trim() === ""
								? h.p
										.attrs(sx(styles.note))
										.children(
											`Type words from a title, a doc or a message, or an issue's key like ${issueKey(prefixShown(h.queries.me), { number: 12 })}.`,
										)
								: h.p
										.attrs(sx(styles.note))
										.children(
											readFailed(h.queries.found)
												? NotLoaded(h, { key: "not-loaded", props: { what: "the results" } })
												: AsyncResult.isInitial(h.queries.found)
													? "Searching…"
													: "Nothing matches.",
										)
							: h.div.attrs(sx(styles.groups)).children(
									commandsPart,
									...groups.map((group) =>
										h.section
											.key(group.name)
											.attrs({ "aria-label": group.name })
											.children(
												h.h3.attrs(sx(styles.group)).children(group.name),
												h.ul.attrs(sx(styles.results)).children(group.hits.map(hitView)),
											),
									),
								),
				),
		})
	},
})

/** The palette, with the clipboard its copy commands use. */
export const Search = SearchShown.pipe(Component.provide(CopyText.layer))
