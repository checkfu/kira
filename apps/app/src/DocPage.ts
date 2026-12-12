import type { Doc } from "@kira/board/Docs"
import { Command, Head, Router, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	CreateDoc,
	DocGet,
	Docs,
	EditDoc,
	failureText,
	People,
	peopleOf,
	Projects,
	projectsOf,
	readFailed,
	ReadDoc,
	ReadDocs,
	ReadDocVersion,
	refusedAs,
	SaveDoc,
	GetMe,
	loadedIssues,
	prefixShown,
	Issues,
	Thread,
	settledAs,
} from "./Kira.ts"
import { DOC_BLOCKS } from "./DocBlocks.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { saveFile } from "./Download.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { record, recordActions, recordButton, RecordLayout } from "./RecordPage.ts"
import { AppRoute, docHref, docsHref, issueHref, projectHref } from "./routes.ts"
import { text } from "./text.stylex.ts"
import { FrameIcon, Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { Block, fromMarkdown, Range, toMarkdown } from "./ui/uicontext/components/Blocks.ts"
import { Spot } from "@kira/board/Messages"
import { placeOf, spotOf } from "./DocComments.ts"
import { bundled, insideOf } from "./DocDownload.ts"
import { projectField } from "./fields.ts"
import { NONE, PropertyPickers } from "./PropertyPickers.ts"
import { cardNumbers, withCards, withoutCards } from "./DocCards.ts"
import { statusLabel, issueKey } from "./Issue.ts"
import { ThreadPanel } from "./ThreadPanel.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Editor } from "./ui/uicontext/components/Editor.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// A doc's page: its title, then its text in the block editor. The text is saved whole, a
// moment after the writer stops typing and when they leave the editor, against the digest
// of the text this page last had from the board: if someone else saved in between, nothing
// is overwritten, and the page offers their text.

/** How long after the last keystroke the text is saved. */
const SAVE_AFTER = "1500 millis"

const styles = stylex.create({
	// one line of the side: what it is, then what it holds
	detail: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		minHeight: 32,
		margin: 0,
		paddingInline: 8,
		fontSize: text.base,
	},
	detailLabel: { flexShrink: 0, width: 64, color: color.muted },
	detailValue: {
		minWidth: 0,
		margin: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	details: { margin: 0 },
	link: { color: color.fg, textDecoration: { default: "none", ":hover": "underline" } },
	none: { color: color.muted },
	versions: { display: "flex", flexDirection: "column", marginBlockStart: 16 },
	version: { display: "flex", alignItems: "center", gap: 8, minHeight: 32, paddingInline: 8 },
	versionWho: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: text.base,
		color: color.muted,
	},
	meta: { margin: 0, marginBlockStart: -8, fontSize: text.base, color: color.muted },
	saved: { margin: 0, fontSize: text.base, color: color.muted, minHeight: "1.4em" },
})

/** A time in the narrow side: the day and the hour, the year left to the full words on hover. */
const shortWhenOf = (at: number) =>
	new Date(at).toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	})

const whenOf = (at: number) =>
	new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })

const DocBodyMessage = UiSchema.TaggedEnum({
	ChangedBlocks: { blocks: Schema.Array(Block) },
	SaveDue: {},
	LeftEditor: {},
	Leaving: { attempt: Router.Attempt },
	ClickedDownload: {},
	Saved: {
		body: Schema.NullOr(Schema.String),
		reason: Schema.NullOr(Schema.String),
		changed: Schema.Boolean,
	},
	ClickedTakeTheirs: {},
	TookTheirs: { text: Schema.NullOr(Schema.String), body: Schema.NullOr(Schema.String) },
	TypedTitle: { title: Schema.String },
	ChangedTitle: { title: Schema.String },
	OpenedPicker: {},
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	PickedProject: { value: Schema.String },
	ClickedVersion: { digest: Schema.String },
	ReadVersion: { text: Schema.NullOr(Schema.String) },
	ClickedArchive: {},
	ClickedRestore: {},
	ClickedNewInside: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
	/** the docs inside were read: the one file to save */
	ReadInside: { name: Schema.String, text: Schema.String },
	Went: {},
	/** "Comment" on the words selected: the next new comment is about them */
	ChoseWords: { range: Range },
	ClearedWords: {},
	/** a comment's words in the text, or its quote in the list, was pressed */
	OpenedComment: { id: Schema.String },
	CreatedInside: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
})

/** The reader looked away from the page or is closing it: the last moment to save. */
const pageHidden = Stream.merge(
	Stream.fromEventListener(document, "visibilitychange").pipe(
		Stream.filter(() => document.visibilityState === "hidden"),
	),
	Stream.fromEventListener(globalThis, "pagehide"),
)

const Download = Command.make(
	"DocDownload",
	{ args: { name: Schema.String, text: Schema.String } },
	({ name, text: contents }) =>
		saveFile(name, "text/markdown", contents).pipe(
			Effect.as(DocBodyMessage.Settled({ reason: null })),
		),
)

const DocBody = Html.component({
	name: "DocBody",
	reads: { locale: localeSource },
	props: Schema.Struct({
		id: Schema.String,
		title: Schema.String,
		text: Schema.String,
		/** the digest of `text`, as the board has it */
		body: Schema.String,
		archived: Schema.Boolean,
		/** archived itself, not put away with a doc above it: it can be restored here */
		restorable: Schema.Boolean,
		/** the kept versions of its text, newest first */
		versions: Schema.Array(
			Schema.Struct({ digest: Schema.String, by: Schema.String, at: Schema.Int }),
		),
		/** who started it, by name */
		by: Schema.String,
		/** its project's name: its own at the top, its top's under a doc */
		project: Schema.NullOr(Schema.String),
		/** where that project opens */
		projectHref: Schema.NullOr(Schema.String),
		/** the project it names itself; a doc under something names none of its own */
		projectId: Schema.NullOr(Schema.String),
		/** at the top: under no issue and no doc, so its project can be changed here */
		top: Schema.Boolean,
		/** what it sits under, by name, and where that opens */
		under: Schema.NullOr(Schema.Struct({ label: Schema.String, href: Schema.String })),
	}),
	model: Schema.Struct({
		blocks: Schema.Array(Block),
		/** the digest of the text this page last had from the board: what a save names */
		was: Schema.String,
		/** every digest this page has had: the board showing another means someone else saved */
		known: Schema.Array(Schema.String),
		/** typed since the last save was sent */
		dirty: Schema.Boolean,
		saving: Schema.Boolean,
		/** counts changes to the text: the wait before a save starts over at each */
		tick: Schema.Int,
		/** a move to another page that waits for the text to be saved */
		leaving: Schema.NullOr(Router.Attempt),
		/** someone else saved first: this page's text was not written */
		theirs: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
		title: Schema.NullOr(Schema.String),
		/** the words chosen for a new comment */
		spot: Schema.NullOr(Spot),
		/** the comment whose words are marked strongest */
		comment: Schema.NullOr(Schema.String),
		/** the project picker in Details, while it is open: what was typed into it */
		picker: Schema.NullOr(Schema.Struct({ key: Schema.Literal("project"), query: Schema.String })),
	}),
	message: DocBodyMessage,
	queries: {
		// the doc's comments (the panel under the text reads the same)
		thread: { query: Thread, args: ({ props }) => ({ homeType: "doc" as const, home: props.id }) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		docs: { query: Docs, args: () => ({ filter: {} }) },
		projects: { query: Projects, args: () => ({}) },
		// the issues the text names as cards, all in one read; none named, nothing read
		cards: {
			query: Issues,
			args: ({ model }) => {
				const numbers = cardNumbers(model.blocks, location.origin).toSorted((a, b) => a - b)
				return numbers.length === 0
					? undefined
					: { filter: { numbers: numbers.slice(0, 100), archived: true } }
			},
		},
	},
}).make({
	init: ($) => ({
		blocks: fromMarkdown($.props.text),
		was: $.props.body,
		known: [$.props.body],
		dirty: false,
		saving: false,
		tick: 0,
		leaving: null,
		theirs: false,
		error: null,
		title: null,
		spot: null,
		comment: null,
		picker: null,
	}),
	subscriptions: ($) => {
		const unsent = $.model.dirty && !$.model.theirs
		return [
			// one wait, started over at each change to the text: the save goes when typing stops
			unsent &&
				Subscription.make("doc-save", $.model.tick, () =>
					Stream.fromEffect(Effect.sleep(SAVE_AFTER)).pipe(
						Stream.map(() => DocBodyMessage.SaveDue()),
					),
				),
			// and at once when the reader looks away or closes the page
			unsent &&
				Subscription.make("doc-hidden", "page", () =>
					pageHidden.pipe(Stream.map(() => DocBodyMessage.LeftEditor())),
				),
			// a move to another page waits until the text is kept
			(unsent || $.model.saving) &&
				Router.blocked(`doc:${$.props.id}`, (attempt) => DocBodyMessage.Leaving({ attempt })),
		]
	},
	update: ($, message) => {
		const settled = settledAs((reason) => DocBodyMessage.Settled({ reason }))
		/** Sends the text if there is any unsent; `leaving` is a move to another page that waits on it. */
		const save = (leaving: typeof $.model.leaving = $.model.leaving) =>
			!$.model.dirty || $.model.saving || $.model.theirs
				? $.evolve({ leaving: $.model.saving ? leaving : null })
				: $.evolve({ dirty: false, saving: true, error: null, leaving }).run(
						SaveDoc.make({
							id: $.props.id,
							was: $.model.was,
							text: toMarkdown($.model.blocks),
						}).pipe(
							Command.match({
								onSuccess: (doc) =>
									DocBodyMessage.Saved({ body: doc.body, reason: null, changed: false }),
								onFailure: (failure) =>
									DocBodyMessage.Saved({
										body: null,
										reason: failureText(failure),
										changed: failure._tag === "Refused" && failure.tag === "Changed",
									}),
							}),
						),
					)
		return DocBodyMessage.match(message, {
			// a card is drawn, never kept: the model holds the line it was drawn from
			ChangedBlocks: ({ blocks }) =>
				$.evolve({ blocks: withoutCards(blocks), dirty: true, tick: (tick) => tick + 1 }),
			SaveDue: () => save(),
			LeftEditor: () => save(),
			ChoseWords: ({ range }) => $.evolve({ spot: spotOf($.model.blocks, range) ?? null }),
			ClearedWords: () => $.evolve({ spot: null }),
			OpenedComment: ({ id }) => $.evolve({ comment: (open) => (open === id ? null : id) }),
			// moving to another page waits for the save: the move is run again once the text is kept
			Leaving: ({ attempt }) => save(attempt),
			ClickedDownload: () => {
				const name = `${$.props.title}.md`
				const own = toMarkdown($.model.blocks)
				const inside = insideOf(
					Option.getOrElse(AsyncResult.value($.queries.docs), () => []),
					$.props.id,
				)
				// with docs inside it, they are read first and go in the same file, each under its title
				return inside.length === 0
					? $.run(Download.make({ name, text: own }))
					: $.run(
							ReadDocs.make({ ids: inside.map((doc) => doc.id) }).pipe(
								Command.match({
									onSuccess: (docs) =>
										DocBodyMessage.ReadInside({
											name,
											text: bundled(
												own,
												inside.flatMap((doc) => {
													const read = docs.find((each) => each.id === doc.id)
													return read === undefined
														? []
														: [{ title: read.title, depth: doc.depth, text: read.text }]
												}),
											),
										}),
									onFailure: (failure) => DocBodyMessage.Settled({ reason: failureText(failure) }),
								}),
							),
						)
			},
			ReadInside: ({ name, text: contents }) => $.run(Download.make({ name, text: contents })),
			Saved: ({ body, reason, changed }) => {
				if (body !== null) {
					const next = $.evolve({
						saving: false,
						was: body,
						known: (known) => [...known, body],
					})
					// typed while the save was on its way: the wait for that text is already running
					if ($.model.dirty || $.model.leaving === null) {
						return next
					}
					// all kept: the block lifts in this update, and the move the save held goes on
					return next
						.evolve({ leaving: null })
						.run(Router.Retry.make({ attempt: $.model.leaving }).pipe(Command.asNoop))
				}
				// not written: the text stays here, to be sent again or given up for theirs
				return $.evolve({
					saving: false,
					leaving: null,
					dirty: true,
					theirs: changed,
					error: changed ? null : reason,
				})
			},
			ClickedTakeTheirs: () =>
				$.run(
					ReadDoc.make({ id: $.props.id }).pipe(
						Command.match({
							onSuccess: (doc) => DocBodyMessage.TookTheirs({ text: doc.text, body: doc.body }),
							onFailure: () => DocBodyMessage.TookTheirs({ text: null, body: null }),
						}),
					),
				),
			TookTheirs: ({ text: theirs, body }) =>
				theirs === null || body === null
					? $.evolve({ error: "Their text couldn't be read. Try again in a moment." })
					: $.evolve({
							blocks: fromMarkdown(theirs),
							was: body,
							known: (known) => [...known, body],
							dirty: false,
							theirs: false,
							error: null,
						}),
			// an earlier version comes back as a save of its text: one line of history, undone like any
			ClickedVersion: ({ digest }) =>
				$.model.saving || $.model.theirs
					? $.model
					: $.evolve({ error: null }).run(
							ReadDocVersion.make({ id: $.props.id, digest }).pipe(
								Command.match({
									onSuccess: (found) => DocBodyMessage.ReadVersion({ text: found }),
									onFailure: () => DocBodyMessage.ReadVersion({ text: null }),
								}),
							),
						),
			ReadVersion: ({ text: found }) => {
				if (found === null) {
					return $.evolve({ error: "That version couldn't be read. Try again in a moment." })
				}
				return $.evolve({ blocks: fromMarkdown(found), dirty: true, tick: (tick) => tick + 1 })
			},
			TypedTitle: ({ title }) => $.evolve({ title }),
			OpenedPicker: () => $.evolve({ picker: { key: "project" as const, query: "" } }),
			ClosedPicker: () => $.evolve({ picker: null }),
			TypedQuery: ({ query }) =>
				$.model.picker === null ? $.model : $.evolve({ picker: { ...$.model.picker, query } }),
			PickedProject: ({ value }) => {
				const to = value === NONE ? null : value
				return to === $.props.projectId
					? $.evolve({ picker: null })
					: $.evolve({ picker: null, error: null }).run(
							EditDoc.make({
								id: $.props.id,
								field: "project",
								was: $.props.projectId,
								to,
							}).pipe(settled),
						)
			},
			ChangedTitle: ({ title }) => {
				const to = title.trim()
				return to === "" || to === $.props.title
					? $.evolve({ title: null })
					: $.evolve({ title: null, error: null }).run(
							EditDoc.make({ id: $.props.id, field: "title", was: $.props.title, to }).pipe(
								settled,
							),
						)
			},
			ClickedArchive: () =>
				$.evolve({ error: null }).run(
					EditDoc.make({ id: $.props.id, field: "archived", was: false, to: true }).pipe(
						Command.match({
							onSuccess: () => DocBodyMessage.Went(),
							onFailure: (failure) => DocBodyMessage.Settled({ reason: failureText(failure) }),
						}),
					),
				),
			ClickedNewInside: () =>
				$.evolve({ error: null }).run(
					CreateDoc.make({
						doc: {
							title: "Untitled",
							home: `doc:${$.props.id}`,
						},
					}).pipe(
						Command.match({
							onSuccess: (doc) => DocBodyMessage.CreatedInside({ id: doc.id, reason: null }),
							onFailure: (failure) =>
								DocBodyMessage.CreatedInside({ id: null, reason: failureText(failure) }),
						}),
					),
				),
			CreatedInside: ({ id, reason }) =>
				id === null
					? $.evolve({ error: reason })
					: $.run(
							Router.push(AppRoute, AppRoute.Doc({ params: { id } })).pipe(
								Command.as(DocBodyMessage.Settled({ reason: null })),
							),
						),
			ClickedRestore: () =>
				$.evolve({ error: null }).run(
					EditDoc.make({ id: $.props.id, field: "archived", was: true, to: false }).pipe(settled),
				),
			Went: () =>
				$.run(
					Router.push(AppRoute, AppRoute.Docs()).pipe(
						Command.as(DocBodyMessage.Settled({ reason: null })),
					),
				),
			Settled: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	view: (h, model) => {
		const props = h.props
		// the board has a text this page never had: someone else saved, and nothing here is unsent
		const elsewhere = !model.known.includes(props.body) && !model.dirty && !model.saving
		// every kept version but the text the doc has now
		const earlier = props.versions.filter((version) => version.digest !== props.body)
		const takeTheirs = Button(h, { size: "sm", emphasis: "ghost" })
			.on("click", DocBodyMessage.ClickedTakeTheirs())
			.children("Show their text")
		// its actions sit at the end of the page's bar, as an issue's and a project's do
		const actions = recordActions(h, "Doc", [
			!props.archived &&
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", DocBodyMessage.ClickedNewInside())
					.children(FrameIcon(h, "plus"), "New doc inside"),
			recordButton(h, "download", "Download as markdown", DocBodyMessage.ClickedDownload()),
			!props.archived && recordButton(h, "archive", "Archive doc", DocBodyMessage.ClickedArchive()),
		])
		const prefix = prefixShown(h.queries.me)
		const people = peopleOf(h.queries.people)
		// the named issues as they are now; undefined until the read answers, and with no card to draw
		const cards =
			h.queries.cards._tag === "Success"
				? new Map(
						loadedIssues(h.queries.cards).map((issue) => [
							issue.number,
							{
								number: issue.number,
								key: issueKey(prefix, issue),
								title: issue.title,
								detail: [
									issue.archived ? "Archived" : statusLabel[issue.status],
									people.find((person) => person.email === issue.assignee)?.name,
								]
									.filter((part) => part !== undefined)
									.join(" · "),
							},
						]),
					)
				: undefined
		// the other docs a line may name, from the list the sidebar already holds
		const projects = projectsOf(h.queries.projects)
		const docCards =
			h.queries.docs._tag === "Success"
				? new Map(
						h.queries.docs.value.map((doc) => {
							const project = projects.find((each) => each.id === doc.project)?.title
							return [
								doc.id,
								{ title: doc.title, ...(project === undefined ? {} : { detail: project }) },
							]
						}),
					)
				: undefined
		// each open comment that names words, with where those words are in the text now
		const thread = Option.getOrElse(AsyncResult.value(h.queries.thread), () => [])
		const places = thread.flatMap((message) =>
			message.parent !== null || message.spot === null || message.archived || message.resolved
				? []
				: [
						{
							id: message.id,
							range: placeOf(model.blocks, message.spot),
							count:
								1 + thread.filter((reply) => reply.parent === message.id && !reply.archived).length,
						},
					],
		)
		const body = [
			h.textarea
				.attrs({ "aria-label": "Title", rows: "1", ...sx(record.field, record.title) })
				.value(model.title ?? props.title)
				.on("input", ({ value }) => DocBodyMessage.TypedTitle({ title: value }))
				.on("change", ({ value }) => DocBodyMessage.ChangedTitle({ title: value })),
			h.p
				.attrs(sx(styles.meta))
				.children(props.project === null ? `By ${props.by}` : `By ${props.by} · ${props.project}`),
			props.archived &&
				h.p
					.attrs({ role: "status", ...sx(record.archived) })
					.children(
						props.restorable
							? "This doc is archived. "
							: "This doc is put away with an archived doc above it. Restore that one to bring it back.",
						props.restorable &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", DocBodyMessage.ClickedRestore())
								.children("Restore"),
					),
			model.theirs &&
				InlineNotice(h, {
					tone: "warning",
					text: "Someone else saved this doc first, so your text was not saved. It stays here until you take theirs.",
					action: takeTheirs,
				}),
			elsewhere &&
				!model.theirs &&
				InlineNotice(h, { tone: "info", text: "This doc changed elsewhere.", action: takeTheirs }),
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
			Editor(h, {
				key: `editor:${props.id}`,
				props: {
					id: `doc-${props.id}`,
					label: "Doc text",
					blocks: withCards(
						model.blocks,
						location.origin,
						{ issues: cards, docs: docCards },
						(number) => `${prefix}-${number}`,
					),
					readOnly: props.archived,
					emptyPlaceholder: "Write something, or press / for blocks",
					// only what markdown reads back as the same block: see DocBlocks
					blockTypes: DOC_BLOCKS,
					actions: props.archived ? [] : [{ id: "comment", label: "Comment", icon: "chat" }],
					comments: places.flatMap(({ id, range, count }) =>
						range === undefined ? [] : [{ id, range, count }],
					),
					activeComment: model.comment,
				},
				onEmit: only({
					RequestedChange: ({ blocks }) => DocBodyMessage.ChangedBlocks({ blocks }),
					Blurred: () => DocBodyMessage.LeftEditor(),
					RequestedAction: ({ action, range }) =>
						action === "comment" ? DocBodyMessage.ChoseWords({ range }) : undefined,
					RequestedOpenComment: ({ comment }) => DocBodyMessage.OpenedComment({ id: comment }),
				}),
			}),
			ThreadPanel(h, {
				key: `comments:${props.id}`,
				props: {
					homeType: "doc",
					home: props.id,
					archived: props.archived,
					spot: model.spot,
					gone: places.flatMap(({ id, range }) => (range === undefined ? [id] : [])),
					open: model.comment,
				},
				onEmit: (event) =>
					event._tag === "OpenedSpot"
						? DocBodyMessage.OpenedComment({ id: event.id })
						: DocBodyMessage.ClearedWords(),
			}),
			h.p
				.attrs({ role: "status", ...sx(styles.saved) })
				.children(model.saving ? "Saving…" : model.dirty && !model.theirs ? "Not saved yet" : ""),
		]
		/** One line of the side: a link to what it names, or the words for none. */
		const detail = (
			label: string,
			to: { readonly label: string; readonly href: string } | null,
			none: string,
		) =>
			h.div
				.attrs(sx(styles.detail))
				.children(
					h.dt.attrs(sx(styles.detailLabel)).children(label),
					to === null
						? h.dd.attrs(sx(styles.detailValue, styles.none)).children(none)
						: h.dd
								.attrs(sx(styles.detailValue))
								.children(
									h.a
										.attrs({ href: to.href, title: to.label, ...sx(styles.link) })
										.children(to.label),
								),
				)
		const side = [
			// at the top a doc names its own project, changed here as an issue's is; under an issue or
			// a doc it shows the project of what it sits under, and that
			props.top
				? PropertyPickers(h, {
						rows: [
							{
								key: "project" as const,
								field: projectField(
									projects.filter((project) => !project.archived || project.id === props.projectId),
								),
								value: props.projectId ?? "",
								empty: "No project",
								unset: { _tag: "Icon" as const, name: "target" as const },
							},
						],
						state: props.archived ? null : model.picker,
						messages: {
							opened: () =>
								props.archived ? DocBodyMessage.ClosedPicker() : DocBodyMessage.OpenedPicker(),
							closed: DocBodyMessage.ClosedPicker(),
							typed: (query) => DocBodyMessage.TypedQuery({ query }),
							picked: (value) => DocBodyMessage.PickedProject({ value }),
						},
						look: "rows",
					})
				: h.dl
						.attrs(sx(styles.details))
						.children(
							detail(
								"Project",
								props.project === null || props.projectHref === null
									? null
									: { label: props.project, href: props.projectHref },
								"No project",
							),
							detail("Parent", props.under, "None"),
						),
			earlier.length > 0 &&
				h.section.attrs({ "aria-label": "Versions", ...sx(styles.versions) }).children(
					h.h2.attrs(sx(record.sideLabel)).children("Earlier versions"),
					earlier.map((version) =>
						h.div
							.key(version.digest)
							.attrs(sx(styles.version))
							.children(
								h.span
									.attrs({
										title: `${version.by} · ${whenOf(version.at)}`,
										...sx(styles.versionWho),
									})
									.children(`${shortWhenOf(version.at)} · ${version.by}`),
								!props.archived &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.on("click", DocBodyMessage.ClickedVersion({ digest: version.digest }))
										.children("Bring back"),
							),
					),
				),
		]
		return Page(
			h,
			{
				trail: [
					{ label: "Docs", href: docsHref() },
					{ label: model.title ?? props.title, href: docHref(props.id) },
				],
				actions,
				// the side goes under the text when the page is too narrow for both
				contained: true,
			},
			RecordLayout(h, { id: props.id, kind: "doc", main: body, side }),
		)
	},
})

const versionsOf = (
	detail: AsyncResult.AsyncResult<
		{
			readonly versions: ReadonlyArray<{
				readonly digest: string
				readonly by: string
				readonly at: number
			}>
		},
		unknown
	>,
) =>
	Option.getOrElse(
		Option.map(AsyncResult.value(detail), (got) => got.versions),
		() => [],
	)

const docOf = (detail: AsyncResult.AsyncResult<{ readonly doc: Doc }, unknown>): Doc | undefined =>
	Option.getOrUndefined(Option.map(AsyncResult.value(detail), (got) => got.doc))

/** A doc: its title and its text, to read and to write. */
export const DocPage = Html.component({
	name: "DocPage",
	reads: { locale: localeSource },
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ Noop: {} }),
	queries: {
		detail: { query: DocGet, args: ({ props }) => ({ id: props.id }) },
		people: { query: People, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	head: ({ queries }) => [Head.title(docOf(queries.detail)?.title ?? "Doc")],
	view: (h) => {
		const props = h.props
		const doc = docOf(h.queries.detail)
		// a doc that is here draws its own page: its bar carries the doc's actions
		if (doc !== undefined) {
			const project = projectsOf(h.queries.projects).find((p) => p.id === doc.project)
			const under = Option.getOrUndefined(AsyncResult.value(h.queries.detail))?.under
			const prefix = prefixShown(h.queries.me)
			return DocBody(h, {
				key: `body:${doc.id}`,
				props: {
					id: doc.id,
					title: doc.title,
					text: doc.text,
					body: doc.body,
					archived: doc.archived || doc.hidden,
					restorable: doc.archived,
					versions: versionsOf(h.queries.detail).map((version) => ({
						...version,
						by: peopleOf(h.queries.people).find((p) => p.email === version.by)?.name ?? version.by,
					})),
					by:
						peopleOf(h.queries.people).find((p) => p.email === doc.createdBy)?.name ??
						doc.createdBy,
					project: project?.title ?? null,
					projectHref: project === undefined ? null : projectHref(project.id),
					projectId: doc.home === null ? doc.project : null,
					top: doc.home === null,
					under:
						under === undefined || under === null
							? null
							: under.type === "doc"
								? { label: under.title, href: docHref(under.id) }
								: {
										label: `${issueKey(prefix, under)} ${under.title}`,
										href: issueHref(prefix, under),
									},
				},
			})
		}
		return Page(
			h,
			{
				trail: [
					{ label: "Docs", href: docsHref() },
					{ label: "Doc", href: docHref(props.id) },
				],
			},
			PageColumn(
				h,
				{ width: "reading" },
				readFailed(h.queries.detail) && !refusedAs(h.queries.detail, "NotFound")
					? NotLoaded(h, { key: "not-loaded", props: { what: "this doc", page: true } })
					: h.p
							.attrs(sx(record.muted))
							.children(
								refusedAs(h.queries.detail, "NotFound") ? "There's no such doc." : "Loading…",
							),
			),
		)
	},
})

const DocsPageMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	Created: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	Went: {},
})

/** Docs with none open: where to start. With no docs yet it says so, and starts the first. */
export const DocsPage = Html.component({
	name: "DocsPage",
	reads: { locale: localeSource },
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: DocsPageMessage,
	queries: { docs: { query: Docs, args: () => ({ filter: {} }) } },
}).make({
	init: () => ({ error: null }),
	update: ($, message) =>
		DocsPageMessage.match(message, {
			ClickedNew: () =>
				$.evolve({ error: null }).run(
					CreateDoc.make({ doc: { title: "Untitled" } }).pipe(
						Command.match({
							onSuccess: (doc) => DocsPageMessage.Created({ id: doc.id, reason: null }),
							onFailure: (failure) =>
								DocsPageMessage.Created({ id: null, reason: failureText(failure) }),
						}),
					),
				),
			Created: ({ id, reason }) =>
				id === null
					? $.evolve({ error: reason })
					: $.run(
							Router.push(AppRoute, AppRoute.Doc({ params: { id } })).pipe(
								Command.as(DocsPageMessage.Went()),
							),
						),
			Went: () => $.model,
		}),
	head: () => [Head.title("Docs")],
	view: (h, model) => {
		const docs = Option.getOrUndefined(AsyncResult.value(h.queries.docs))
		// archived docs are not in the sidebar: with only those, there is still none to pick
		const none = docs !== undefined && !docs.some((doc) => !doc.archived)
		return Page(
			h,
			{ trail: [{ label: "Docs" }] },
			PageColumn(
				h,
				{ width: "reading" },
				model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
				docs !== undefined &&
					EmptyState(h, {
						title: none ? "No docs yet" : "Pick a doc",
						hint: none
							? "Write a spec, a plan or notes. A doc can sit on its own, in a project or on an issue."
							: "Docs are in the sidebar. Start one there with New doc.",
						art: "docs",
						density: "comfortable",
						placement: "page",
						...(none
							? {
									actions: Button(h, { size: "sm" })
										.on("click", DocsPageMessage.ClickedNew())
										.children("New doc"),
								}
							: {}),
					}),
			),
		)
	},
})
