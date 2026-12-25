import { PULL_COMMENT_MOST, PullVerdict } from "@kira/board/PullComments"
import { Commit } from "@kira/board/PullMerge"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { askedAtRest, AskedSaid, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import { OfPull, ReviewPull } from "./PullAtHost.ts"
import { quietList } from "./QuietRow.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Textarea } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// The reader's own review of a pull request: their words, and whether they approve it, ask for
// changes or only comment. It is posted at the code host under their name, on the commit they read.

const styles = stylex.create({
	form: { display: "flex", flexDirection: "column", gap: space.sm, maxInlineSize: 720 },
	actions: { display: "flex", flexWrap: "wrap", gap: space.sm },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
})

const SENT = {
	approved: "You approved it on GitHub.",
	changes_requested: "You asked for changes on GitHub.",
	commented: "Your comment is on GitHub.",
} as const satisfies Record<PullVerdict, string>

const Message = UiSchema.TaggedEnum({
	Typed: { text: Schema.String },
	ClickedSend: { verdict: PullVerdict },
	Sent: { verdict: PullVerdict },
	NotSent: { reason: Schema.String },
})

export const PullReview = Html.component({
	name: "PullReview",
	reads: { locale: localeSource },
	props: Schema.Struct({
		of: OfPull,
		/** the commit the page shows */
		head: Commit,
		/** the reader opened it: GitHub takes only a comment from them */
		own: Schema.Boolean,
	}),
	model: Schema.Struct({ text: Schema.String, asked: AskedSaid }),
	message: Message,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
}).make({
	init: () => ({ text: "", asked: IDLE }),
	update: ($, message) =>
		Message.match(message, {
			Typed: ({ text }) => $.evolve({ text, asked: isBusy($.model.asked) ? $.model.asked : IDLE }),
			ClickedSend: ({ verdict }) => {
				const body = $.model.text.trim()
				return isBusy($.model.asked) || (verdict !== "approved" && body === "")
					? $.model
					: $.evolve({ asked: BUSY }).run(
							ReviewPull.make({
								of: $.props.of,
								review: { verdict, body, head: $.props.head },
							}).pipe(
								Command.match({
									onSuccess: () => Message.Sent({ verdict }),
									onFailure: (reason: string) => Message.NotSent({ reason }),
								}),
							),
						)
			},
			Sent: ({ verdict }) => $.evolve({ text: "", asked: { _tag: "Said", text: SENT[verdict] } }),
			NotSent: ({ reason }) => $.evolve({ asked: ended(reason) }),
		}),
	view: (h, model) => {
		const { own } = h.props
		const busy = isBusy(model.asked)
		const failure = failureOf(model.asked)
		const wordless = model.text.trim() === ""
		return h.section.attrs({ "aria-label": "Your review", ...sx(quietList.root) }).children(
			h.h2.attrs(sx(quietList.heading)).children("Your review"),
			h.div.attrs(sx(styles.form)).children(
				Textarea(h)
					.disabled(busy)
					.attrs({
						"aria-label": "Your review",
						placeholder: "What you think of it, posted on GitHub as you",
						rows: "4",
						maxlength: String(PULL_COMMENT_MOST),
					})
					.value(model.text)
					.on("input", ({ value }) => Message.Typed({ text: value })),
				failure !== null && InlineNotice(h, { tone: "danger", text: failure }),
				model.asked._tag === "Said" &&
					h.p.attrs({ role: "status", ...sx(styles.note) }).children(model.asked.text),
				h.div.attrs(sx(styles.actions)).children(
					!own &&
						Button(h, { size: "sm", tone: "accent" })
							.disabled(busy)
							.on("click", Message.ClickedSend({ verdict: "approved" }))
							.children("Approve"),
					!own &&
						Button(h, { size: "sm" })
							.disabled(busy || wordless)
							.on("click", Message.ClickedSend({ verdict: "changes_requested" }))
							.children("Request changes"),
					Button(h, { size: "sm" })
						.disabled(busy || wordless)
						.on("click", Message.ClickedSend({ verdict: "commented" }))
						.children("Comment"),
				),
				own &&
					h.p
						.attrs(sx(styles.note))
						.children("You opened it, so GitHub takes your comments and no approval."),
			),
		)
	},
})
