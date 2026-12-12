import { Command, Router, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	CreateDoc,
	Docs,
	EditDoc,
	failureText,
	People,
	peopleOf,
	Projects,
	projectsOf,
	ReadDoc,
	DownloadDoc,
	SaveDoc,
	GetMe,
	loadedIssues,
	prefixShown,
	Issues,
	Thread,
	settledAs,
} from "../Kira.ts"
import { DOC_BLOCKS } from "../DocBlocks.ts"
import { record, recordActions, recordButton, RecordLayout } from "../RecordPage.ts"
import { AppRoute, docHref, docsHref } from "../routes.ts"
import { text } from "../text.stylex.ts"
import { FrameIcon, Page } from "../ui/uicontext/components/AppFrame.ts"
import { Block, fromMarkdown, Range, toMarkdown } from "../ui/uicontext/components/Blocks.ts"
import { Spot } from "@kira/board/Messages"
import { placeOf, spotOf } from "../DocComments.ts"
import { cardNumbers, withCards, withoutCards } from "../DocCards.ts"
import { statusLabel, issueKey } from "../Issue.ts"
import { ThreadPanel } from "../ThreadPanel.ts"
import { Details } from "./Details.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Editor } from "../ui/uicontext/components/Editor.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"

// A doc's page: its title, then its text in the block editor. The text is saved whole, a
// moment after the writer stops typing and when they leave the editor, against the digest
// of the text this page last had from the board: if someone else saved in between, nothing
// is overwritten, and the page offers their text.

/** How long after the last keystroke the text is saved. */
const SAVE_AFTER = "1500 millis"

const styles = stylex.create({
	// the comments, set apart from the text above them
	comments: {
		marginBlockStart: 4,
		paddingBlockStart: 28,
		borderBlockStartWidth: 1,
		borderBlockStartStyle: "solid",
		borderBlockStartColor: color.line,
	},
	meta: { margin: 0, marginBlockStart: -8, fontSize: text.base, color: color.muted },
	saved: { margin: 0, fontSize: text.base, color: color.muted, minHeight: "1.4em" },
})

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
	/** an earlier version's text, read by the side: it goes into the editor to be saved */
	PickedVersion: { text: Schema.String },
	/** the header's comment button: the comments part opens for a first comment, or closes */
	ClickedComment: {},
	ClickedArchive: {},
	ClickedRestore: {},
	ClickedNewInside: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
	Went: {},
	/** "Comment" on the words selected: the next new comment is about them */
	ChoseWords: { range: Range },
	ClearedWords: {},
	/** a comment's words in the text, or its quote in the list, was pressed */
	OpenedComment: { id: Schema.String },
	CreatedInside: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
})

/** The reader looked away from the page or is closing it: the last moment to save. */
// made when subscribed to, so this file loads where there is no page
const pageHidden = () =>
	Stream.merge(
		Stream.fromEventListener(document, "visibilitychange").pipe(
			Stream.filter(() => document.visibilityState === "hidden"),
		),
		Stream.fromEventListener(globalThis, "pagehide"),
	)

export const DocBody = Html.component({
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
		/** this site's address: a line that is a link to one of its issues or docs draws as a card */
		site: Schema.String,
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
		/** the comments part is open though the doc has no comment yet */
		commenting: Schema.Boolean,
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
			args: ({ props, model }) => {
				const numbers = cardNumbers(model.blocks, props.site).toSorted((a, b) => a - b)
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
		commenting: false,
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
					pageHidden().pipe(Stream.map(() => DocBodyMessage.LeftEditor())),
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
			// the text as it is here now, with the docs inside it read and added by the command
			ClickedDownload: () =>
				$.run(
					DownloadDoc.make({
						id: $.props.id,
						name: `${$.props.title}.md`,
						text: toMarkdown($.model.blocks),
					}).pipe(settled),
				),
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
			PickedVersion: ({ text: found }) =>
				$.model.saving || $.model.theirs
					? $.model
					: $.evolve({ blocks: fromMarkdown(found), dirty: true, tick: (tick) => tick + 1 }),
			ClickedComment: () => $.evolve({ commenting: (open) => !open }),
			TypedTitle: ({ title }) => $.evolve({ title }),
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
		const takeTheirs = Button(h, { size: "sm", emphasis: "ghost" })
			.on("click", DocBodyMessage.ClickedTakeTheirs())
			.children("Show their text")
		// its actions sit at the end of the page's bar, as an issue's and a project's do
		const actions = recordActions(h, "Doc", [
			!props.archived &&
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", DocBodyMessage.ClickedNewInside())
					.children(FrameIcon(h, "plus"), "New doc inside"),
			!props.archived && recordButton(h, "chat", "Comment", DocBodyMessage.ClickedComment()),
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
						props.site,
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
			// a doc is a page: its comments are there once it has some, or when asked for
			(model.commenting || model.spot !== null || thread.some((message) => !message.archived)) &&
				h.div.attrs(sx(styles.comments)).children(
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
				),
			h.p
				.attrs({ role: "status", ...sx(styles.saved) })
				.children(model.saving ? "Saving…" : model.dirty && !model.theirs ? "Not saved yet" : ""),
		]
		const side = [
			Details(h, {
				key: `details:${props.id}`,
				props: {
					id: props.id,
					body: props.body,
					archived: props.archived,
					versions: props.versions,
					project: props.project,
					projectHref: props.projectHref,
					projectId: props.projectId,
					top: props.top,
					under: props.under,
					held: model.saving || model.theirs,
				},
				onEmit: (event) => DocBodyMessage.PickedVersion({ text: event.text }),
			}),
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
