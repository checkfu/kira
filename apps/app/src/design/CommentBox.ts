import { Spot } from "@kira/board/Messages"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { keptAs } from "../Drafts.ts"
import { BotNames, GetMe, People, PostMessage, settledAs } from "../Kira.ts"
import { mentionablesOf, storedMentions } from "../Mentions.ts"
import { namedIn } from "../thread/MessageView.ts"
import { Composer } from "../ui/uicontext/components/Composer.ts"
import { accepted, pending, refused } from "../ui/uicontext/components/domain/Outcome.ts"
import { pageKeys } from "../ui/uicontext/components/PageKeys.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { text } from "../text.stylex.ts"
import { BOX_WIDTH } from "./CommentTool.ts"

// A new comment's box, open at the place on the canvas it is about. What was said already is read
// and answered beside the canvas, in the comments. Moved to another place, it keeps its words.

const styles = stylex.create({
	box: {
		boxSizing: "border-box",
		maxWidth: "calc(100vw - 16px)",
		padding: 8,
		display: "flex",
		flexDirection: "column",
		gap: 6,
		borderRadius: 10,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		boxShadow: "0 6px 24px rgb(0 0 0 / 0.18)",
	},
	about: {
		margin: 0,
		fontSize: text.base,
		color: color.muted,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
})

/** The comment on its way: none, sent, or refused with why. One posted closes the box. */
const Send = Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	// `at`: the place it is about, as the box may have been moved to another by the time it is in
	Schema.TaggedStruct("Pending", { request: Schema.String, at: Schema.String }),
	Schema.TaggedStruct("Refused", { request: Schema.String, reason: Schema.String }),
	Schema.TaggedStruct("Accepted", { request: Schema.String }),
])
type Send = typeof Send.Type

const outcomeOf = (send: Send) => {
	switch (send._tag) {
		case "Idle":
			return null
		case "Pending":
			return pending(send.request)
		case "Refused":
			return refused(send.request, send.reason)
		case "Accepted":
			return accepted(send.request)
	}
}

/** A place by name: one picked again is another place only when it has moved. */
const placeName = ({ place }: Spot) => `${place?.page}:${place?.x}:${place?.y}`

const CommentBoxMessage = UiSchema.TaggedEnum({
	Sent: { text: Schema.String, request: Schema.String },
	Posted: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	PressedEscape: {},
})

export const CommentBoxEvents = UiSchema.TaggedEnum({
	/** the comment is in the thread, or the person no longer wants to write it: the box is done */
	Closed: {},
})

export const CommentBox = Html.component({
	name: "CommentBox",
	props: Schema.Struct({ home: Schema.String, spot: Spot }),
	model: Schema.Struct({ send: Send }),
	message: CommentBoxMessage,
	events: CommentBoxEvents,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
	},
}).make({
	init: () => ({ send: { _tag: "Idle" as const } }),
	// from its field too; an Escape something took first (a list of names shut) never comes here
	subscriptions: () => [
		pageKeys([{ key: "Escape", message: CommentBoxMessage.PressedEscape(), whileTyping: true }]),
	],
	update: ($, message) =>
		CommentBoxMessage.match(message, {
			Sent: ({ text: words, request }) =>
				words.trim() === "" || $.model.send._tag === "Pending"
					? $.model
					: $.evolve({ send: { _tag: "Pending", request, at: placeName($.props.spot) } }).run(
							PostMessage.make({
								message: {
									homeType: "doc",
									home: $.props.home,
									body: words.trim(),
									parent: null,
									spot: $.props.spot,
								},
								uploads: [],
							}).pipe(settledAs((reason) => CommentBoxMessage.Posted({ request, reason }))),
						),
			Posted: ({ request, reason }) => {
				if (reason !== null) {
					return $.evolve({ send: { _tag: "Refused", request, reason } })
				}
				const was = $.model.send
				const posted = $.evolve({ send: { _tag: "Accepted", request } })
				// another place was picked meanwhile: the box stays open there
				return was._tag === "Pending" && was.at !== placeName($.props.spot)
					? posted
					: posted.emit(CommentBoxEvents.Closed())
			},
			PressedEscape: () => $.emit(CommentBoxEvents.Closed()),
		}),
	view: (h, model) => {
		const { home, spot } = h.props
		return h.div
			.attrs({ role: "group", "aria-label": "New comment", ...sx(styles.box) })
			.style({ width: `${BOX_WIDTH}px` })
			.children(
				h.p.attrs(sx(styles.about)).children(`On ${spot.quote}`),
				Composer(h, {
					key: `pin:${home}`,
					props: {
						label: "Write a comment",
						placeholder: "Comment…",
						autoFocus: true,
						// each place picked takes the caret again
						reveal: placeName(spot),
						agentId: `pin:${home}`,
						...keptAs(h.queries.me, `doc:${home}:pin`),
						outcome: outcomeOf(model.send),
						// one at a time: what is typed meanwhile is kept for the next
						...(model.send._tag === "Pending" ? { disabledReason: "Sending…" } : {}),
						hints: false,
						mentionables: mentionablesOf(namedIn(h.queries)),
					},
					onEmit: (event) =>
						event._tag === "Sent"
							? CommentBoxMessage.Sent({
									text: storedMentions(event.text, event.mentions ?? []),
									request: event.request ?? "",
								})
							: undefined,
				}),
			)
	},
})
