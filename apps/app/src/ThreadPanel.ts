import type { BotName } from "@kira/board/Bots"
import { nowOf, nowSource } from "./Now.ts"
import { ago } from "./Dates.ts"
import { OutsideMark } from "./Outside.ts"
import type { File as StoredFile } from "@kira/board/Files"
import type { Message as Stored } from "@kira/board/Messages"

/** A message as the Thread read gives it: whether its words are from outside, and its files, come with it. */
type Message = Stored & {
	readonly outside?: boolean
	readonly files?: ReadonlyArray<StoredFile>
	/** The Code sessions asked for in it. */
	readonly sessions?: ReadonlyArray<string>
	readonly emoji?: ReadonlyArray<{
		readonly emoji: string
		readonly members: ReadonlyArray<string>
	}>
}
import { HomeType, Spot } from "@kira/board/Messages"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { CodeChip, withCodeChips } from "./CodeChips.ts"
import { withKeyLinks } from "./KeyLinks.ts"
import {
	mentionablesOf,
	mentionedBotsOf,
	mentionRuns,
	storedMentions,
	typedMentions,
} from "./Mentions.ts"
import {
	actorsOf,
	Bots,
	BotNames,
	EditMessage,
	SetEmoji,
	GetMe,
	People,
	peopleOf,
	PostMessage,
	prefixShown,
	Thread,
	nameOf,
	settledAs,
} from "./Kira.ts"
import type { Actor } from "./Issue.ts"
import { text } from "./text.stylex.ts"
import { codeFromMessageHref } from "./routes.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { Reactions } from "./ui/uicontext/components/Reactions.ts"
import { Composer } from "./ui/uicontext/components/Composer.ts"
import { FileList } from "./ui/uicontext/components/FileList.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { Avatar } from "./ui/uicontext/components/Glyph.ts"
import { StreamLine, streamLine } from "./StreamLines.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// An issue's or project's thread: what people and bots said about it. Replies go one level deep.
// Who wrote a message can edit its words or retract it; a retracted message keeps its place, and
// its writer can bring it back.

const ThreadMessage = UiSchema.TaggedEnum({
	Sent: { text: Schema.String, request: Schema.String, files: Schema.Array(Schema.String) },
	/** the composer's files now, and the browser's `File`s for any just added */
	Attached: {
		ids: Schema.Array(Schema.String),
		added: Schema.Array(
			Schema.Struct({ id: Schema.String, file: Schema.instanceOf(globalThis.File) }),
		),
	},
	Posted: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	ClickedReply: { id: Schema.String },
	CanceledReply: {},
	ClickedEdit: { id: Schema.String, body: Schema.String },
	TypedEdit: { body: Schema.String },
	CanceledEdit: {},
	SavedEdit: { id: Schema.String, was: Schema.String },
	ClickedRetract: { id: Schema.String, archived: Schema.Boolean },
	Edited: { reason: Schema.NullOr(Schema.String) },
	/** the emoji picker under one message opened or closed */
	ToggledPicker: { id: Schema.String, open: Schema.Boolean },
	PickedEmoji: { id: Schema.String, emoji: Schema.String, on: Schema.Boolean },
	/** a doc's comment thread settled, or opened again */
	ClickedResolve: { id: Schema.String, resolved: Schema.Boolean },
	ToggledResolved: {},
	CanceledSpot: {},
	ClickedQuote: { id: Schema.String },
	PressedLine: { line: Schema.String, action: Schema.String },
})
type ThreadMessage = typeof ThreadMessage.Type

const styles = stylex.create({
	thread: { display: "flex", flexDirection: "column", gap: 12, fontSize: text.base },
	head: { margin: 0, fontSize: text.base, fontWeight: 500 },
	headRow: { display: "flex", alignItems: "baseline" },
	/** a record's whole stream, set apart from what is above it */
	stream: {
		marginBlockStart: 4,
		paddingBlockStart: 28,
		borderBlockStartWidth: 1,
		borderBlockStartStyle: "solid",
		borderBlockStartColor: color.line,
	},
	streamHead: { marginBlockEnd: 4, fontSize: text.body, fontWeight: 600 },
	count: { color: color.muted, fontWeight: 400, marginInlineStart: 8 },
	message: { display: "flex", gap: 8, alignItems: "flex-start" },
	reply: { marginInlineStart: 24 },
	content: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flexGrow: 1 },
	meta: { display: "flex", gap: 8, alignItems: "baseline" },
	author: { fontWeight: 500 },
	muted: { color: color.muted },
	body: { margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
	mention: {
		paddingInline: 3,
		borderRadius: 4,
		color: color.accent,
		backgroundColor: `color-mix(in srgb, ${color.accent} 12%, transparent)`,
		fontWeight: 500,
	},
	actions: { display: "flex", gap: 4 },
	edit: {
		font: "inherit",
		color: "inherit",
		backgroundColor: "transparent",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 6,
		padding: 6,
		resize: "vertical",
		minHeight: 60,
	},
	replying: { display: "flex", gap: 8, alignItems: "center", color: color.muted },
	files: { display: "flex", flexDirection: "column", gap: 6, marginBlockStart: 4 },
	sessions: { display: "flex", flexWrap: "wrap", gap: 6, marginBlockStart: 4 },
	pictures: { display: "flex", flexWrap: "wrap", gap: 6 },
	picture: {
		display: "block",
		maxWidth: 240,
		maxHeight: 160,
		borderRadius: 6,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		objectFit: "cover",
	},
	error: { margin: 0, color: color.danger },
	/** the words of the doc a comment is about, above it */
	quote: {
		display: "block",
		font: "inherit",
		textAlign: "start",
		color: color.muted,
		backgroundColor: "transparent",
		borderWidth: 0,
		borderInlineStartWidth: 2,
		borderStyle: "solid",
		borderColor: color.line,
		paddingBlock: 2,
		paddingInline: 8,
		cursor: "pointer",
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		maxWidth: "100%",
	},
	quoteOpen: { borderColor: color.accent, color: color.fg },
	quotePending: { cursor: "default", flexGrow: 1, minWidth: 0 },
	goneMark: { fontStyle: "italic" },
})

/** Dated things in time order, oldest first: messages and lines as one stream. */
interface Dated<A> {
	readonly at: number
	readonly view: () => ReadonlyArray<A>
}
const byTime = <A, B>(
	said: ReadonlyArray<Dated<A>>,
	lines: ReadonlyArray<Dated<B>>,
): ReadonlyArray<A | B> =>
	[...said, ...lines]
		.toSorted((a, b) => a.at - b.at)
		.flatMap((each): ReadonlyArray<A | B> => each.view())

/** What the page hears from a doc's comments. */
export const ThreadEvents = UiSchema.TaggedEnum({
	/** a message went: the words a new comment was about are used up */
	Posted: {},
	/** the person no longer wants to comment on the words they chose */
	CanceledSpot: {},
	/** a comment's quoted words were pressed: show them in the text */
	OpenedSpot: { id: Schema.String },
	/** one of the caller's lines had an action pressed */
	PressedLine: { line: Schema.String, action: Schema.String },
})

const settle = (request: string) => settledAs((reason) => ThreadMessage.Posted({ request, reason }))
const edited = settledAs((reason) => ThreadMessage.Edited({ reason }))

export const ThreadPanel = Html.component({
	name: "ThreadPanel",
	// the shell's clock: this screen says how long ago things were
	reads: { now: nowSource },
	props: Schema.Struct({
		homeType: HomeType,
		home: Schema.String,
		archived: Schema.Boolean,
		/** in a doc: the words chosen in the text, which the next new comment will be about */
		spot: Schema.optional(Schema.NullOr(Spot)),
		/** in a doc: the comments whose quoted words are no longer in the text */
		gone: Schema.optional(Schema.Array(Schema.String)),
		/** in a doc: the comments whose block is still there and no longer says their words */
		changed: Schema.optional(Schema.Array(Schema.String)),
		/** in a doc: the open comments in the order their places come in the text */
		order: Schema.optional(Schema.Array(Schema.String)),
		/** in a doc: the comment whose words are shown in the text now */
		open: Schema.optional(Schema.NullOr(Schema.String)),
		/** other dated lines of the record, drawn among the messages by their time */
		lines: Schema.optional(Schema.Array(StreamLine)),
		/** what the stream is called, in place of "Thread" */
		heading: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({
		replyTo: Schema.NullOr(Schema.String),
		editing: Schema.NullOr(Schema.Struct({ id: Schema.String, body: Schema.String })),
		outcome: Schema.NullOr(Outcome),
		error: Schema.NullOr(Schema.String),
		/** the files picked in the composer, by its ids for them, until the message goes */
		held: Schema.Array(
			Schema.Struct({ id: Schema.String, file: Schema.instanceOf(globalThis.File) }),
		),
		/** the message whose emoji picker is open */
		picking: Schema.NullOr(Schema.String),
		/** in a doc: settled threads are shown too */
		resolvedShown: Schema.Boolean,
	}),
	message: ThreadMessage,
	events: ThreadEvents,
	queries: {
		thread: {
			query: Thread,
			args: ({ props }) => ({ homeType: props.homeType, home: props.home }),
		},
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		// everyone's bots, by name: a message can name someone else's
		named: { query: BotNames, args: () => ({}) },
	},
}).make({
	init: () => ({
		replyTo: null,
		editing: null,
		outcome: null,
		error: null,
		held: [],
		picking: null,
		resolvedShown: false,
	}),
	update: ($, message) => {
		const messages = Option.getOrElse(AsyncResult.value($.queries.thread), () => [])
		const shown = (id: string) => messages.find((m) => m.id === id)
		return ThreadMessage.match(message, {
			Sent: ({ text: words, request, files }) => {
				const uploads = files.flatMap(
					(id) => $.model.held.find((held) => held.id === id)?.file ?? [],
				)
				return words.trim() === "" && uploads.length === 0
					? $.model
					: $.evolve({ outcome: pending(request), error: null }).run(
							PostMessage.make({
								message: {
									homeType: $.props.homeType,
									home: $.props.home,
									body: words.trim(),
									parent: $.model.replyTo,
									// a new comment is about the words chosen; a reply is about its thread
									...($.model.replyTo === null &&
									$.props.spot !== undefined &&
									$.props.spot !== null
										? { spot: $.props.spot }
										: {}),
								},
								uploads,
							}).pipe(settle(request)),
						)
			},
			Attached: ({ ids, added }) =>
				$.evolve({ held: (held) => [...held, ...added].filter((one) => ids.includes(one.id)) }),
			Posted: ({ request, reason }) =>
				reason === null
					? $.evolve({ outcome: accepted(request), replyTo: null, held: [] }).emit(
							ThreadEvents.Posted(),
						)
					: $.evolve({ outcome: refused(request, reason) }),
			ClickedResolve: ({ id, resolved }) =>
				$.evolve({ error: null }).run(
					EditMessage.make({
						id,
						homeType: $.props.homeType,
						home: $.props.home,
						field: "resolved",
						was: !resolved,
						to: resolved,
					}).pipe(edited),
				),
			ToggledResolved: () => $.evolve({ resolvedShown: (shown) => !shown }),
			CanceledSpot: () => $.evolve({}).emit(ThreadEvents.CanceledSpot()),
			ClickedQuote: ({ id }) => $.evolve({}).emit(ThreadEvents.OpenedSpot({ id })),
			PressedLine: ({ line, action }) => $.emit(ThreadEvents.PressedLine({ line, action })),
			ClickedReply: ({ id }) => $.evolve({ replyTo: id }),
			CanceledReply: () => $.evolve({ replyTo: null }),
			ClickedEdit: ({ id, body }) => $.evolve({ editing: { id, body }, error: null }),
			TypedEdit: ({ body }) =>
				$.evolve({ editing: (editing) => (editing === null ? null : { ...editing, body }) }),
			CanceledEdit: () => $.evolve({ editing: null }),
			SavedEdit: ({ id, was }) => {
				// names typed back as the emails they mention, as the composer sends them
				const to = storedMentions(
					$.model.editing?.body.trim() ?? "",
					mentionablesOf(namedIn($.queries)),
				)
				return to === "" || to === was
					? $.evolve({ editing: null })
					: $.evolve({ editing: null, error: null }).run(
							EditMessage.make({
								id,
								homeType: $.props.homeType,
								home: $.props.home,
								field: "body",
								was,
								to,
							}).pipe(edited),
						)
			},
			ClickedRetract: ({ id, archived }) =>
				shown(id) === undefined
					? $.model
					: $.evolve({ error: null }).run(
							EditMessage.make({
								id,
								homeType: $.props.homeType,
								home: $.props.home,
								field: "archived",
								was: archived,
								to: !archived,
							}).pipe(edited),
						),
			Edited: ({ reason }) => $.evolve({ error: reason }),
			ToggledPicker: ({ id, open }) =>
				$.evolve({ picking: open ? id : $.model.picking === id ? null : $.model.picking }),
			PickedEmoji: ({ id, emoji, on }) =>
				$.evolve({ picking: null, error: null }).run(
					SetEmoji.make({
						message: id,
						homeType: $.props.homeType,
						home: $.props.home,
						emoji,
						on,
					}).pipe(edited),
				),
		})
	},
	view: (h, model) => {
		const messages = Option.getOrElse(AsyncResult.value(h.queries.thread), () => [])
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
		const inDoc = h.props.homeType === "doc"
		const firsts = messages.filter((m) => m.parent === null)
		const settled = firsts.filter((m) => m.resolved && !m.archived).length
		// a settled thread is out of the way until asked for
		const order = h.props.order ?? []
		// in a doc the threads read down the page as the text does; the rest keep their time
		const placed = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length)
		const top = firsts
			.filter((m) => !m.resolved || model.resolvedShown)
			.map((m, at) => ({ m, at }))
			.toSorted((a, b) => placed(a.m.id) - placed(b.m.id) || a.at - b.at)
			.map(({ m }) => m)
		const gone = new Set(h.props.gone ?? [])
		const changed = new Set(h.props.changed ?? [])
		const spot = h.props.spot ?? null
		const shown: Shown = {
			now: nowOf(h),
			actors,
			people: namedIn(h.queries),
			me: me?.email,
			editing: model.editing,
			prefix: prefixShown(h.queries.me),
			picking: model.picking,
		}
		const replyingTo =
			model.replyTo === null ? undefined : messages.find((m) => m.id === model.replyTo)
		const live = messages.filter((m) => !m.archived).length
		const lines = h.props.lines ?? []
		return h.section
			.attrs({
				id: "thread",
				"aria-label": h.props.heading ?? (inDoc ? "Comments" : "Thread"),
				...sx(styles.thread, h.props.lines !== undefined && styles.stream),
			})
			.children(
				// a channel's page names it already: the heading is for a thread under a record
				h.props.homeType !== "channel" &&
					// the heading names the part alone: the count sits beside it
					h.div
						.attrs(sx(styles.headRow))
						.children(
							h.h2
								.attrs(sx(styles.head, h.props.lines !== undefined && styles.streamHead))
								.children(h.props.heading ?? (inDoc ? "Comments" : "Thread")),
							live > 0 &&
								h.span
									.attrs(sx(styles.count))
									.children(`${live} ${live === 1 ? "message" : "messages"}`),
						),
				...byTime(
					top.map((first) => ({
						at: first.createdAt,
						view: () => [
							inDoc &&
								first.spot !== null &&
								!first.archived &&
								h.button
									.key(`quote:${first.id}`)
									.attrs({
										type: "button",
										title: gone.has(first.id)
											? "These words are no longer in the text"
											: changed.has(first.id)
												? "Its block no longer says these words"
												: "Show in the text",
										"aria-pressed": h.props.open === first.id ? "true" : "false",
										...sx(styles.quote, h.props.open === first.id && styles.quoteOpen),
									})
									.on("click", ThreadMessage.ClickedQuote({ id: first.id }))
									.children(
										gone.has(first.id) &&
											h.span.attrs(sx(styles.goneMark)).children("Moved or gone · "),
										changed.has(first.id) &&
											h.span.attrs(sx(styles.goneMark)).children("The words changed · "),
										first.spot.quote,
									),
							messageView(
								h,
								first,
								shown,
								false,
								!h.props.archived,
								inDoc && !h.props.archived && !first.archived ? first.resolved : undefined,
							),
							...messages
								.filter((m) => m.parent === first.id)
								.map((reply) => messageView(h, reply, shown, true, false)),
						],
					})),
					lines.map((line, index) => ({
						at: line.at,
						view: () => [
							streamLine(h, {
								line,
								actors,
								now: shown.now,
								// joined to the line after it when nothing was said between them
								joined:
									index < lines.length - 1 &&
									!top.some(
										(m) => m.createdAt > line.at && m.createdAt <= (lines[index + 1]?.at ?? 0),
									),
								element: "div",
								press: (action) => ThreadMessage.PressedLine({ line: line.id, action }),
							}),
						],
					})),
				),
				settled > 0 &&
					h.div.children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", ThreadMessage.ToggledResolved())
							.children(model.resolvedShown ? "Hide resolved" : `Show resolved (${settled})`),
					),
				model.error !== null &&
					h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
				!h.props.archived &&
					replyingTo === undefined &&
					spot !== null &&
					h.div
						.attrs(sx(styles.replying))
						.children(
							h.span.attrs(sx(styles.quote, styles.quotePending)).children(spot.quote),
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", ThreadMessage.CanceledSpot())
								.children("Cancel"),
						),
				!h.props.archived &&
					replyingTo !== undefined &&
					h.div
						.attrs(sx(styles.replying))
						.children(
							`Replying to ${nameOf(actors, replyingTo.author)}`,
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", ThreadMessage.CanceledReply())
								.children("Cancel"),
						),
				!h.props.archived &&
					Composer(h, {
						key: `thread:${h.props.home}`,
						props: {
							label: replyingTo === undefined ? "Write in the thread" : "Write a reply",
							agentId: `thread:${h.props.homeType}:${h.props.home}`,
							placeholder:
								replyingTo !== undefined
									? "Reply…"
									: h.props.homeType === "channel"
										? "Message the channel…"
										: "Leave a comment…",
							outcome: model.outcome,
							hints: false,
							mentionables: mentionablesOf(namedIn(h.queries)),
							attachments: true,
						},
						onEmit: (event) =>
							event._tag === "Sent"
								? ThreadMessage.Sent({
										text: storedMentions(event.text, event.mentions ?? []),
										// the composer names every send
										request: event.request ?? "",
										files: (event.files ?? []).map((file) => file.id),
									})
								: event._tag === "Attached"
									? ThreadMessage.Attached({
											ids: (event.files ?? []).map((file) => file.id),
											added: event.added ?? [],
										})
									: undefined,
					}),
			)
	},
})

/** Who a message here can name: the members, then every member's connected bots. */
const namedIn = (queries: {
	readonly people: Parameters<typeof peopleOf>[0]
	readonly named: AsyncResult.AsyncResult<ReadonlyArray<BotName>, unknown>
}) => {
	const people = peopleOf(queries.people)
	return [
		...people,
		...mentionedBotsOf(
			people,
			Option.getOrElse(AsyncResult.value(queries.named), () => []),
		),
	]
}

/** What every message in a thread is shown with. */
interface Shown {
	readonly actors: ReadonlyArray<Actor>
	/** the members and connected bots, for showing a mention by name */
	readonly people: ReturnType<typeof namedIn>
	readonly me: string | undefined
	readonly editing: { readonly id: string; readonly body: string } | null
	/** the workspace's key prefix, for links to issues named in a message */
	readonly prefix: string
	/** the message whose emoji picker is open */
	readonly picking: string | null
	/** the shell's shared time, for "5m ago" */
	readonly now: number | null
}

const PICTURES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"])

/** A message's files: pictures as thumbnails that open them, anything else as a row that does. */
const filesView = (h: Html.H<ThreadMessage>, files: ReadonlyArray<StoredFile>) => {
	const shown = files.filter((file) => !file.archived)
	const pictures = shown.filter((file) => PICTURES.has(file.kind))
	const others = shown.filter((file) => !PICTURES.has(file.kind))
	return (
		shown.length > 0 &&
		h.div.attrs(sx(styles.files)).children(
			pictures.length > 0 &&
				h.div.attrs(sx(styles.pictures)).children(
					pictures.map((file) =>
						h.a
							.key(file.id)
							.attrs({
								href: `/api/files/${file.id}`,
								target: "_blank",
								rel: "noopener",
								title: file.name,
							})
							.children(
								h.img.attrs({
									src: `/api/files/${file.id}`,
									alt: file.name,
									loading: "lazy",
									...sx(styles.picture),
								}),
							),
					),
				),
			others.length > 0 &&
				FileList(h, {
					label: "Files",
					files: others.map((file) => ({
						id: file.id,
						name: file.name,
						size: file.size,
						href: `/api/files/${file.id}`,
					})),
				}),
		)
	)
}

const messageView = (
	h: Html.H<ThreadMessage>,
	message: Message,
	{ actors, people, me, editing, prefix, picking, now }: Shown,
	isReply: boolean,
	canReply: boolean,
	/** on a doc's comment thread: whether it is settled; undefined where a thread is never settled */
	resolved?: boolean,
) => {
	const mine = me !== undefined && message.by === me
	const author = nameOf(actors, message.author)
	// a bot is named by its app ("Ada via Claude"); one that isn't yours, as "a bot"
	const via =
		message.by === message.author
			? null
			: (actors.find((actor) => actor.email === message.by)?.via ?? "a bot")
	const ghost = { size: "sm", emphasis: "ghost" } as const
	return h.article
		.attrs({ "aria-label": `${author}'s message`, ...sx(styles.message, isReply && styles.reply) })
		.children(
			Avatar(h, { id: message.author, name: author }, 20),
			h.div.attrs(sx(styles.content)).children(
				h.div
					.attrs(sx(styles.meta))
					.children(
						h.span
							.attrs(sx(styles.author))
							.children(via === null ? author : `${author} via ${via}`),
						h.span
							.attrs(sx(styles.muted))
							.children(
								`${ago(message.createdAt, now)}${message.editedAt !== null && !message.archived ? " · edited" : ""}`,
							),
						message.outside === true && OutsideMark(h),
					),
				message.archived
					? h.p.attrs(sx(styles.body, styles.muted)).children("This message was retracted.")
					: editing?.id === message.id
						? h.form
								.attrs(sx(styles.content))
								.on(
									"submit",
									() => ThreadMessage.SavedEdit({ id: message.id, was: message.body }),
									{
										preventDefault: true,
									},
								)
								.children(
									h.textarea
										.attrs({ "aria-label": "Message", ...sx(styles.edit) })
										.value(editing.body)
										.on("input", ({ value }) => ThreadMessage.TypedEdit({ body: value })),
									h.div
										.attrs(sx(styles.actions))
										.children(
											Button(h, { size: "sm", tone: "accent", type: "submit" }).children("Save"),
											Button(h, ghost).on("click", ThreadMessage.CanceledEdit()).children("Cancel"),
										),
								)
						: h.p.attrs(sx(styles.body)).children(
								...mentionRuns(message.body, people).map((run, at) =>
									run._tag === "Mention"
										? h.span
												.attrs({ title: run.email, ...sx(styles.mention) })
												.children(`@${run.name}`)
										: h.span.children(
												// a Code session's or machine's address draws as a chip with its state
												...withCodeChips(h, run.text, `${message.id}:${at}`, (words) =>
													withKeyLinks(h, words, prefix),
												),
											),
								),
							),
				!message.archived && filesView(h, message.files ?? []),
				// what came of asking here: the Code sessions started from this message, as they stand now
				!message.archived &&
					(message.sessions ?? []).length > 0 &&
					h.div
						.attrs({ role: "group", "aria-label": "Sessions started here", ...sx(styles.sessions) })
						.children(
							...(message.sessions ?? []).map((id) =>
								CodeChip(h, { key: `asked:${message.id}:${id}`, props: { kind: "Session", id } }),
							),
						),
				!message.archived &&
					Reactions(h, {
						reactions: (message.emoji ?? []).map(({ emoji, members }) => ({
							emoji,
							count: members.length,
							mine: me !== undefined && members.includes(me),
							names: members.map((member) => nameOf(actors, member)),
						})),
						onToggle: (emoji, on) => ThreadMessage.PickedEmoji({ id: message.id, emoji, on }),
						picker: {
							id: `emoji-${message.id}`,
							open: picking === message.id,
							onToggle: (open) => ThreadMessage.ToggledPicker({ id: message.id, open }),
						},
					}),
				editing?.id !== message.id &&
					h.div.attrs(sx(styles.actions)).children(
						canReply &&
							!message.archived &&
							Button(h, ghost)
								.on("click", ThreadMessage.ClickedReply({ id: message.id }))
								.children("Reply"),
						resolved !== undefined &&
							Button(h, ghost)
								.on("click", ThreadMessage.ClickedResolve({ id: message.id, resolved: !resolved }))
								.children(resolved ? "Reopen" : "Resolve"),
						// a message's words as a Code session's first: it starts on the reader's own machine
						!message.archived &&
							message.body.trim() !== "" &&
							ButtonLink(h, codeFromMessageHref(message.id), ghost).children("Start a session"),
						mine &&
							!message.archived &&
							Button(h, ghost)
								.on(
									"click",
									ThreadMessage.ClickedEdit({
										id: message.id,
										body: typedMentions(message.body, people),
									}),
								)
								.children("Edit"),
						mine &&
							Button(h, ghost)
								.on(
									"click",
									ThreadMessage.ClickedRetract({ id: message.id, archived: message.archived }),
								)
								.children(message.archived ? "Restore" : "Retract"),
					),
			),
		)
}
