import { lineNumberOf, PULL_COMMENT_MOST, PullComment } from "@kira/board/PullComments"
import { Record, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import { nowOf, nowSource } from "./Now.ts"
import { OfPull, ReplyOnPull } from "./PullAtHost.ts"
import { PullCommentBody, PullCommentHead } from "./PullComments.ts"
import { quietList } from "./QuietRow.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Textarea } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"

// What was written on a pull request, on its own page: all of it, or what is on one line of a file it
// changes. A comment on a line takes a reply, which goes to the code host as the reader's own.

const styles = stylex.create({
	item: { display: "flex", flexDirection: "column", gap: space.xs, paddingBlock: space.sm },
	reply: { display: "flex", flexDirection: "column", gap: space.sm, maxInlineSize: 720 },
	actions: { display: "flex", flexWrap: "wrap", gap: space.sm },
})

const Box = Html.ref("PullTalk.box", "textarea")

const actions = {
	ClickedReply: { id: Schema.String, inline: Schema.Boolean },
	Typed: { id: Schema.String, text: Schema.String },
	ClickedCancel: { id: Schema.String },
	ClickedSend: { id: Schema.String },
}
const Message = UiSchema.TaggedEnum(actions)
const Reply = UiSchema.TaggedEnum({
	...actions,
	Settled: { id: Schema.String, reason: Schema.NullOr(Schema.String) },
})
const Replies = Schema.Struct({
	open: Schema.NullOr(Schema.Struct(actions.ClickedReply)),
	drafts: Schema.Record(Schema.String, Schema.Struct({ text: Schema.String, asked: Asked })),
})
const EMPTY = { text: "", asked: IDLE }

// A line and the conversation show the same comment. Folding a file unmounts its line.
export const PullReplies = Html.component({
	name: "PullReplies",
	props: OfPull,
	model: Replies,
	message: Reply,
	shares: {
		value: ({ model }) => model,
		schema: Replies,
		receives: ["ClickedReply", "Typed", "ClickedSend", "ClickedCancel"],
	},
	restore: ({ open, drafts }) => ({
		open,
		drafts: Record.map(drafts, ({ text, asked }) => ({ text, asked: askedAtRest(asked) })),
	}),
}).make({
	init: () => ({ open: null, drafts: {} }),
	update: ($, message) => {
		const { open, drafts } = $.model
		const { id } = message
		const draft = drafts[id] ?? EMPTY
		const keep = (asked: Asked, text = draft.text) =>
			$.evolve({ drafts: { ...drafts, [id]: { text, asked } } })
		const forget = () =>
			$.evolve({
				open: open?.id === id ? null : open,
				drafts: Record.remove(drafts, id),
			})
		return Reply.match(message, {
			ClickedReply: ({ inline }) => $.evolve({ open: { id, inline } }),
			Typed: ({ text }) => keep(IDLE, text),
			ClickedCancel: forget,
			ClickedSend: () => {
				const body = draft.text.trim()
				if (isBusy(draft.asked) || body === "") {
					return $.model
				}
				return keep(BUSY).run(
					ReplyOnPull.make({ of: $.props, reply: { to: id, body } }).pipe(
						Command.match({
							onSuccess: () => Reply.Settled({ id, reason: null }),
							onFailure: (reason: string) => Reply.Settled({ id, reason }),
						}),
					),
				)
			},
			Settled: ({ reason }) => (reason === null ? forget() : keep(ended(reason))),
		})
	},
})

export const PullTalk = Html.component({
	name: "PullTalk",
	reads: { locale: localeSource, now: nowSource, replies: PullReplies },
	props: Schema.Struct({
		comments: Schema.Array(PullComment),
		/** only those on this line of the changed file */
		on: Schema.NullOr(Schema.Struct({ path: Schema.String, line: Schema.Int })),
		/** the reader is signed in there as themselves, and may write */
		replies: Schema.Boolean,
	}),
	model: Schema.Null,
	message: Message,
}).make({
	init: () => null,
	update: ($, message) => {
		const next = $.send(PullReplies, message)
		return message._tag === "ClickedReply"
			? next.run(HtmlCommand.focus(Box, () => Component.noop))
			: next
	},
	view: (h) => {
		const { open, drafts } = h.reads.replies
		const { on, replies } = h.props
		const comments = h.props.comments.filter(
			(comment) => on === null || (comment.path === on.path && comment.line === on.line),
		)
		if (comments.length === 0) {
			return h.span.attrs({ hidden: "" })
		}
		const now = nowOf(h)
		const heading = on === null ? "Conversation" : "On this line"
		const reply = ({ id, author }: PullComment) => {
			const { text, asked } = drafts[id] ?? EMPTY
			const busy = isBusy(asked)
			const failure = failureOf(asked)
			if (open?.id !== id || open.inline !== (on !== null)) {
				return h.div.children(
					Button(h, { size: "sm", emphasis: "ghost" })
						.attr("aria-label", `Reply to ${author}`)
						.on("click", Message.ClickedReply({ id, inline: on !== null }))
						.children("Reply"),
					on === null && failure !== null && InlineNotice(h, { tone: "danger", text: failure }),
				)
			}
			return h.div.attrs(sx(styles.reply)).children(
				Textarea(h)
					.ref(Box)
					.disabled(busy)
					.attrs({
						"aria-label": `Reply to ${author}`,
						placeholder: "Your reply, posted on GitHub as you",
						rows: "3",
						maxlength: String(PULL_COMMENT_MOST),
					})
					.value(text)
					.on("input", ({ value }) => Message.Typed({ id, text: value }))
					.on("keydown", ({ key, meta, ctrl, composing }) =>
						!composing && key === "Enter" && (meta || ctrl)
							? Message.ClickedSend({ id })
							: undefined,
					),
				failure !== null && InlineNotice(h, { tone: "danger", text: failure }),
				h.div.attrs(sx(styles.actions)).children(
					Button(h, { size: "sm", tone: "accent" })
						.disabled(busy || text.trim() === "")
						.on("click", Message.ClickedSend({ id }))
						.children("Reply"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.disabled(busy)
						.on("click", Message.ClickedCancel({ id }))
						.children("Cancel"),
				),
			)
		}
		return h.section.attrs({ "aria-label": heading, ...sx(quietList.root) }).children(
			h[on === null ? "h2" : "h3"].attrs(sx(quietList.heading)).children(heading),
			h.ul.attrs(sx(quietList.list)).children(
				comments.map((comment) =>
					h.li
						.key(comment.id)
						.attrs({ "data-outside": "", ...sx(styles.item) })
						.children(
							PullCommentHead(h, comment, { placed: on === null, now }),
							PullCommentBody(h, comment),
							replies && lineNumberOf(comment) !== null && reply(comment),
						),
				),
			),
		)
	},
})
