import { lineNumberOf, PULL_COMMENT_MOST, PullComment } from "@kira/board/PullComments"
import { Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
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

const Message = UiSchema.TaggedEnum({
	ClickedReply: { id: Schema.String },
	Typed: { text: Schema.String },
	ClickedCancel: {},
	ClickedSend: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
})

export const PullTalk = Html.component({
	name: "PullTalk",
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({
		of: OfPull,
		comments: Schema.Array(PullComment),
		/** only those on this line of the changed file */
		on: Schema.NullOr(Schema.Struct({ path: Schema.String, line: Schema.Int })),
		/** the reader is signed in there as themselves, and may write */
		replies: Schema.Boolean,
	}),
	model: Schema.Struct({
		/** the comment being answered */
		to: Schema.NullOr(Schema.String),
		text: Schema.String,
		asked: Asked,
	}),
	message: Message,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
}).make({
	init: () => ({ to: null, text: "", asked: IDLE }),
	update: ($, message) =>
		Message.match(message, {
			ClickedReply: ({ id }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ to: id, asked: IDLE }).run(HtmlCommand.focus(Box, () => Component.noop)),
			Typed: ({ text }) => $.evolve({ text, asked: withoutFailure($.model.asked) }),
			ClickedCancel: () => $.evolve({ to: null, text: "", asked: IDLE }),
			ClickedSend: () => {
				const { to, text, asked } = $.model
				return isBusy(asked) || to === null || text.trim() === ""
					? $.model
					: $.evolve({ asked: BUSY }).run(
							ReplyOnPull.make({ of: $.props.of, reply: { to, body: text.trim() } }).pipe(
								Command.match({
									onSuccess: () => Message.Settled({ reason: null }),
									onFailure: (reason: string) => Message.Settled({ reason }),
								}),
							),
						)
			},
			Settled: ({ reason }) =>
				$.evolve({ asked: ended(reason), ...(reason === null ? { to: null, text: "" } : {}) }),
		}),
	view: (h, model) => {
		const { on, replies } = h.props
		const comments = h.props.comments.filter(
			(comment) => on === null || (comment.path === on.path && comment.line === on.line),
		)
		if (comments.length === 0) {
			return h.span.attrs({ hidden: "" })
		}
		const now = nowOf(h)
		const busy = isBusy(model.asked)
		const failure = failureOf(model.asked)
		const heading = on === null ? "Conversation" : "On this line"
		const box = (author: string) =>
			h.div.attrs(sx(styles.reply)).children(
				Textarea(h)
					.ref(Box)
					.disabled(busy)
					.attrs({
						"aria-label": `Reply to ${author}`,
						placeholder: "Your reply, posted on GitHub as you",
						rows: "3",
						maxlength: String(PULL_COMMENT_MOST),
					})
					.value(model.text)
					.on("input", ({ value }) => Message.Typed({ text: value }))
					.on("keydown", ({ key, meta, ctrl, composing }) =>
						!composing && key === "Enter" && (meta || ctrl) ? Message.ClickedSend() : undefined,
					),
				failure !== null && InlineNotice(h, { tone: "danger", text: failure }),
				h.div.attrs(sx(styles.actions)).children(
					Button(h, { size: "sm", tone: "accent" })
						.disabled(busy || model.text.trim() === "")
						.on("click", Message.ClickedSend())
						.children("Reply"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.disabled(busy)
						.on("click", Message.ClickedCancel())
						.children("Cancel"),
				),
			)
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
							replies &&
								lineNumberOf(comment) !== null &&
								(model.to === comment.id
									? box(comment.author)
									: h.div.children(
											Button(h, { size: "sm", emphasis: "ghost" })
												.attr("aria-label", `Reply to ${comment.author}`)
												.disabled(busy)
												.on("click", Message.ClickedReply({ id: comment.id }))
												.children("Reply"),
										)),
						),
				),
			),
		)
	},
})
