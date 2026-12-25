import { Stream, Schema } from "effect"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { OpenConversation } from "../Kira.ts"
import { lookingOf, lookingSource } from "../Looking.ts"

// A conversation's page says it is open, once as it opens and again for each other conversation it
// comes to show: that is where the person last was, and where Bots opens next time (Landing.ts).
// Reading a conversation marks nothing; this is the one thing that does.

const ConversationOpenedMessage = UiSchema.TaggedEnum({
	/** the page came to show this conversation */
	Entered: {},
})

export const ConversationOpened = Html.component({
	name: "ConversationOpened",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({}),
	message: ConversationOpenedMessage,
	reads: { looking: lookingSource },
}).make({
	init: () => ({}),
	update: ($, message) =>
		ConversationOpenedMessage.match(message, {
			Entered: () =>
				// where one who may only look last was is not kept
				lookingOf($)
					? $.model
					: $.run(
							OpenConversation.make({ id: $.props.id }).pipe(
								// one that could not be marked loses nothing but where Bots opens next
								Command.match({ onSuccess: () => Component.noop, onFailure: () => Component.noop }),
							),
						),
		}),
	subscriptions: ($) => [
		Subscription.make("conversation-open", [$.props.id], () =>
			Stream.make(ConversationOpenedMessage.Entered()),
		),
	],
	view: (h) => h.span.attrs({ hidden: "" }),
})
