import { Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import { InboxOf, MarkNotice } from "./Kira.ts"

// A session's page in front of its person reads what the session tells them. A session tells
// its person each time it waits on them (the one thing the inbox holds of a session besides its
// limits); someone watching it has seen that already, and an unread row in their inbox at every
// wait would be worse than no notice. So while the page
// is showing, a notice of this session that is unread is read: when it comes, not on a timer.
// With the tab behind another the notice stays unread, which is when it is wanted.

export const CodeSessionSeenMessage = UiSchema.TaggedEnum({
	Shown: { visible: Schema.Boolean },
	/** this session's notice is unread, with the page showing */
	Told: { notice: Schema.Int },
})

/** The reader's unread notice of this session, if they have one: only its own person has any. */
export const unreadOf = (
	inbox:
		| {
				readonly entries: ReadonlyArray<{
					readonly id: number
					readonly subjectType: string
					readonly subject: string
					readonly state: string
					readonly at: number
				}>
		  }
		| undefined,
	session: string,
) =>
	inbox?.entries.find(
		(entry) =>
			entry.subjectType === "code_session" && entry.subject === session && entry.state === "unread",
	)

/** Draws nothing: it reads this session's notice while the page it is on is showing. */
export const CodeSessionSeen = Html.component({
	name: "CodeSessionSeen",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({ visible: Schema.Boolean }),
	message: CodeSessionSeenMessage,
	queries: { inbox: { query: InboxOf, args: () => ({}) } },
}).make({
	init: () => ({ visible: true }),
	update: ($, message) =>
		CodeSessionSeenMessage.match(message, {
			Shown: ({ visible }) => $.evolve({ visible }),
			Told: ({ notice }) =>
				$.set($.model).run(
					MarkNotice.make({ id: notice, state: "read" }).pipe(
						Command.match({
							// one that could not be read stays unread: the inbox still says it
							onSuccess: () => Component.noop,
							onFailure: () => Component.noop,
						}),
					),
				),
		}),
	subscriptions: ($) => {
		const unread = $.model.visible
			? unreadOf(Option.getOrUndefined(AsyncResult.value($.queries.inbox)), $.props.id)
			: undefined
		return [
			HtmlSubscription.onVisibility((visible: boolean) =>
				CodeSessionSeenMessage.Shown({ visible }),
			),
			// each time it tells them anew: its notice and when, so a second rest is read as the first was
			unread !== undefined &&
				Subscription.make(
					"session-notice",
					[unread.id, unread.at],
					(deps: ReadonlyArray<unknown>) =>
						Stream.make(CodeSessionSeenMessage.Told({ notice: Number(deps[0]) })),
				),
		]
	},
	view: (h) => h.span.attrs({ hidden: "" }),
})
