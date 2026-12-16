import * as stylex from "@stylexjs/stylex"
import { CodeComment, CommentSide, COMMENT_MOST, QUOTE_MOST } from "@kira/board/CodeComments"
import type { ViewedFile } from "@kira/board/CodeComments"
import { UNSEEN_WORDS } from "@kira/board/CodeReviews"
import type { CodeReviewed } from "@kira/board/CodeReviews"
import type { SessionWork } from "@kira/board/MachineWords"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Component, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import {
	Asked,
	askedAtRest,
	BUSY,
	ended,
	failureOf,
	IDLE,
	isBusy,
	withoutFailure,
} from "./Asked.ts"
import { ago } from "./Dates.ts"
import { AddCodeComment, EditCodeComment, nameOf, People } from "./Kira.ts"
import { settledAs } from "./kira/Edits.ts"
import { nowOf, nowSource } from "./Now.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import type { DiffComment } from "./ui/uicontext/components/Diff.ts"
import { Textarea } from "./ui/uicontext/components/FormControls.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { plural } from "./Plural.ts"

// What people say of the lines a session changed, as its changes page shows it: the comments on
// some lines with a box to write another (`CodeThread`), and which files are still to be looked at.

type File = SessionWork["files"][number]

/** The reader looked at this version of the file. One the host gives no mark for never was. */
export const isViewed = (file: File, viewed: ReadonlyArray<ViewedFile>): boolean =>
	file.mark !== undefined &&
	viewed.some((each) => each.path === file.path && each.mark === file.mark)

/** The files still to be looked at, then the ones that were, each in the order they came. */
export const byViewed = (files: ReadonlyArray<File>, viewed: ReadonlyArray<ViewedFile>) => ({
	toReview: files.filter((file) => !isViewed(file, viewed)),
	viewed: files.filter((file) => isViewed(file, viewed)),
})

/** Where a comment is: some lines of one side of a file. */
export const Place = Schema.Struct({
	path: Schema.String,
	side: CommentSide,
	from: Schema.Int,
	to: Schema.Int,
})
export type Place = typeof Place.Type

/** A file's text as its diff shows it. */
interface Texts {
	readonly before: string
	readonly after: string
}

const linesAt = (texts: Texts, { side, from, to }: Omit<Place, "path">): string =>
	texts[side]
		.split("\n")
		.slice(from - 1, to)
		.join("\n")

/** The code a new comment goes with: no more than says it was cut, when it is too long to keep. */
export const quotedAt = (texts: Texts, place: Omit<Place, "path">): string =>
	linesAt(texts, place).slice(0, QUOTE_MOST + 1)

/** The lines a comment is on still read as they did when it was written; never so of one on a file. */
export const stillThere = (comment: CodeComment, texts: Texts): boolean => {
	if (comment.on === "file") {
		return false
	}
	const now = linesAt(texts, comment)
	return comment.cut ? now.startsWith(comment.quoted) : now === comment.quoted
}

/** The comments not sent, or not known to have arrived: what pressing Send sends. */
export const unsent = (comments: ReadonlyArray<CodeComment>): ReadonlyArray<CodeComment> =>
	comments.filter((comment) => comment.state._tag !== "Sent")

/** A diff's markers: one for each last line with comments, quiet once the agent has them all. */
export const markersOf = (comments: ReadonlyArray<CodeComment>): ReadonlyArray<DiffComment> =>
	comments.flatMap(({ side, to }, at) => {
		const here = comments.filter((each) => each.side === side && each.to === to)
		// the first of each line stands for all of them there
		return here[0] === comments[at]
			? [
					{
						id: `${side}:${to}`,
						side,
						line: to,
						count: here.length,
						resolved: unsent(here).length === 0,
					},
				]
			: []
	})

/** What a comment is on: "line 3", "lines 3 to 5, old version", or "the whole file". */
export const onWords = (comment: CodeComment): string =>
	comment.on === "file" ? "the whole file" : linesWords(comment)

/** "line 3", "lines 3 to 5, old version". */
export const linesWords = ({ side, from, to }: Omit<Place, "path">): string =>
	`${from === to ? `line ${from}` : `lines ${from} to ${to}`}${side === "before" ? ", old version" : ""}`

/** Who said it: a review's finding is the reviewer's, whoever asked for the review. */
export const saidBy = (people: Parameters<typeof nameOf>[0], comment: CodeComment): string =>
	comment.review === null ? nameOf(people, comment.by) : "Reviewer"

/** What taking a comment off is called: a person's is deleted, a finding is dismissed. */
export const removeWord = (comment: CodeComment): "Delete" | "Dismiss" =>
	comment.review === null ? "Delete" : "Dismiss"

/**
 * How the newest review stands, as the page of the changes says it: null while there is none. Only
 * one that is going keeps another from being asked for.
 */
export const reviewWords = (review: CodeReviewed | undefined): string | null => {
	switch (review?.stands._tag) {
		case undefined: {
			return null
		}
		case "Working": {
			return "A review is going. What it finds shows here as comments."
		}
		case "Found": {
			const { count } = review.stands
			return count === 0
				? "The last review found nothing to change."
				: `The last review found ${plural(count, "thing")}.`
		}
		case "NotStarted": {
			return "The last review didn't start."
		}
		case "Silent": {
			return "The last review stopped without saying what it found."
		}
	}
}

/** The changed files a review did not look at, each with why; null when it was given them all. */
export const unseenWords = (review: CodeReviewed | undefined): string | null => {
	const { files, more } = review?.unseen ?? { files: [], more: 0 }
	const named = [
		...files.map(({ path, why }) => `${path} (${UNSEEN_WORDS[why]})`),
		...(more > 0 ? [`${more} more the code host does not name`] : []),
	]
	return named.length === 0 ? null : `The last review did not look at: ${named.join(", ")}.`
}

/** What became of a comment, in words; nothing for one that only waits to be sent. */
export const stateWords = (comment: CodeComment): string | null => {
	switch (comment.state._tag) {
		case "Draft": {
			return null
		}
		case "Sending": {
			return "On its way: send again if it stays so"
		}
		case "Sent": {
			return "Sent to the agent"
		}
	}
}

const styles = stylex.create({
	thread: { display: "flex", flexDirection: "column", gap: space.md, maxInlineSize: 720 },
	list: {
		listStyle: "none",
		margin: 0,
		padding: 0,
		display: "flex",
		flexDirection: "column",
		gap: space.md,
	},
	meta: {
		display: "flex",
		alignItems: "center",
		flexWrap: "wrap",
		gap: space.sm,
		minHeight: 24,
		fontSize: font.sm,
		color: color.muted,
	},
	who: { color: color.fg, fontWeight: 500 },
	words: { margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: color.fg },
	// an agent's words, so they are not read as a person's or Kira's
	quote: {
		paddingInlineStart: space.lg,
		borderInlineStartWidth: 2,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
	},
	actions: { display: "flex", flexWrap: "wrap", gap: space.sm },
})

/** A comment's words: a person's as they are, a review's finding in a quote. */
export const CommentWords = <M>(h: Html.H<M>, comment: CodeComment) =>
	comment.review === null
		? h.p.attrs(sx(styles.words)).children(comment.text)
		: h.blockquote.attrs(sx(styles.words, styles.quote)).children(comment.text)

const Box = Html.ref("CodeThread.box", "textarea")

/** What is being written: a new comment, or other words for one that is there. */
const Writing = Schema.Union([
	Schema.TaggedStruct("New", {}),
	Schema.TaggedStruct("Changing", { id: Schema.String, was: Schema.String }),
])

const ThreadMessage = UiSchema.TaggedEnum({
	Typed: { text: Schema.String },
	ClickedEdit: { comment: CodeComment },
	ClickedDelete: { id: Schema.String },
	ClickedSend: { id: Schema.String },
	ClickedSave: {},
	ClickedCancel: {},
	/** the comment is kept, or why it is not */
	Saved: { reason: Schema.NullOr(Schema.String) },
	Deleted: { reason: Schema.NullOr(Schema.String) },
})

export const CodeThreadEvents = UiSchema.TaggedEnum({
	/** the words of a new comment so far, kept by the page so that looking elsewhere loses none */
	Wrote: { text: Schema.String },
	Closed: {},
	/** one comment, to the agent by itself */
	AskedToSend: { id: Schema.String },
})

const saved = settledAs((reason) => ThreadMessage.Saved({ reason }))
const deleted = settledAs((reason) => ThreadMessage.Deleted({ reason }))

/** The comments on some lines, and a box to write another. */
export const CodeThread = Html.component({
	name: "CodeThread",
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({
		session: Schema.String,
		place: Place,
		/** the code there now */
		quoted: Schema.String,
		/** the comments whose last line is this one's */
		comments: Schema.Array(CodeComment),
		/** what was written here before and not kept */
		draft: Schema.String,
		me: Schema.NullOr(Schema.String),
		/** the reader may send these to the agent, and it can take them now */
		sends: Schema.Boolean,
	}),
	model: Schema.Struct({ writing: Writing, text: Schema.String, asked: Asked }),
	message: ThreadMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	events: CodeThreadEvents,
	queries: { people: { query: People, args: () => ({}) } },
}).make({
	init: ($) => ({ writing: { _tag: "New" }, text: $.props.draft, asked: IDLE }),
	update: ($, message) =>
		ThreadMessage.match(message, {
			Typed: ({ text }) => {
				const typed = $.evolve({ text, asked: withoutFailure($.model.asked) })
				return $.model.writing._tag === "New" ? typed.emit(CodeThreadEvents.Wrote({ text })) : typed
			},
			ClickedEdit: ({ comment }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({
							writing: { _tag: "Changing", id: comment.id, was: comment.text },
							text: comment.text,
							asked: IDLE,
						}).run(HtmlCommand.focus(Box, () => Component.noop)),
			ClickedDelete: ({ id }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							EditCodeComment.make({ id, field: "archived", was: false, to: true }).pipe(deleted),
						),
			ClickedSend: ({ id }) => $.evolve({}).emit(CodeThreadEvents.AskedToSend({ id })),
			ClickedSave: () => {
				const { writing, asked } = $.model
				const text = $.model.text.trim()
				if (isBusy(asked) || text === "") {
					return $.model
				}
				return $.evolve({ asked: BUSY }).run(
					writing._tag === "New"
						? AddCodeComment.make({
								comment: {
									session: $.props.session,
									...$.props.place,
									quoted: $.props.quoted,
									text,
								},
							}).pipe(saved)
						: EditCodeComment.make({
								id: writing.id,
								field: "text",
								was: writing.was,
								to: text,
							}).pipe(saved),
				)
			},
			// back from changing one to the new one begun before it; from that, out
			ClickedCancel: () =>
				$.model.writing._tag === "Changing"
					? $.evolve({ writing: { _tag: "New" }, text: $.props.draft, asked: IDLE })
					: $.evolve({ text: "" })
							.emit(CodeThreadEvents.Wrote({ text: "" }))
							.emit(CodeThreadEvents.Closed()),
			Saved: ({ reason }) => {
				if (reason !== null) {
					return $.evolve({ asked: ended(reason) })
				}
				return $.model.writing._tag === "Changing"
					? $.evolve({ writing: { _tag: "New" }, text: $.props.draft, asked: IDLE })
					: $.evolve({ text: "", asked: IDLE })
							.emit(CodeThreadEvents.Wrote({ text: "" }))
							.emit(CodeThreadEvents.Closed())
			},
			Deleted: ({ reason }) => $.evolve({ asked: ended(reason) }),
		}),
	view: (h, model) => {
		const people = Option.getOrElse(AsyncResult.value(h.queries.people), () => [])
		const { comments, me, place } = h.props
		const now = nowOf(h)
		const busy = isBusy(model.asked)
		const failure = failureOf(model.asked)
		const changing = model.writing._tag === "Changing" ? model.writing.id : null
		const named = changing === null ? `Comment on ${linesWords(place)}` : "Change your comment"
		return h.div.attrs(sx(styles.thread)).children(
			comments.length > 0 &&
				h.ul
					.attrs({ "aria-label": `Comments on ${linesWords(place)}`, ...sx(styles.list) })
					.children(
						comments
							.filter((comment) => comment.id !== changing)
							.map((comment) => {
								const became = stateWords(comment)
								const who = saidBy(people, comment)
								return h.li.key(comment.id).children(
									h.div.attrs(sx(styles.meta)).children(
										h.span.attrs(sx(styles.who)).children(who),
										h.span.children(ago(comment.at, now)),
										comment.from !== comment.to && h.span.children(linesWords(comment)),
										became !== null && h.span.children(became),
										comment.state._tag === "Draft" &&
											comment.by === me &&
											Button(h, { size: "sm", emphasis: "ghost" })
												.on("click", ThreadMessage.ClickedEdit({ comment }))
												.children("Edit"),
										comment.review !== null &&
											comment.state._tag === "Draft" &&
											h.props.sends &&
											Button(h, { size: "sm", emphasis: "ghost" })
												.on("click", ThreadMessage.ClickedSend({ id: comment.id }))
												.children("Send to the agent"),
										comment.state._tag !== "Sending" &&
											Button(h, { size: "sm", emphasis: "ghost" })
												.attr("aria-label", `${removeWord(comment)} the comment by ${who}`)
												.on("click", ThreadMessage.ClickedDelete({ id: comment.id }))
												.children(removeWord(comment)),
									),
									CommentWords(h, comment),
								)
							}),
					),
			Textarea(h)
				.ref(Box)
				.attrs({
					"aria-label": named,
					placeholder: named,
					rows: "3",
					maxlength: String(COMMENT_MOST),
				})
				.value(model.text)
				.on("input", ({ value }) => ThreadMessage.Typed({ text: value }))
				.on("keydown", ({ key, meta, ctrl, composing }) => {
					if (composing) {
						return undefined
					}
					if (key === "Enter" && (meta || ctrl)) {
						return ThreadMessage.ClickedSave()
					}
					// Escape closes a box with nothing in it, and takes nobody's words
					return key === "Escape" && model.text.trim() === ""
						? ThreadMessage.ClickedCancel()
						: undefined
				}),
			failure !== null && InlineNotice(h, { tone: "danger", text: failure }),
			h.div.attrs(sx(styles.actions)).children(
				Button(h, { size: "sm", tone: "accent" })
					.disabled(busy || model.text.trim() === "")
					.on("click", ThreadMessage.ClickedSave())
					.children(changing === null ? "Comment" : "Save"),
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", ThreadMessage.ClickedCancel())
					.children("Cancel"),
			),
		)
	},
})
