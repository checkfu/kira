import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { SubjectType } from "@kira/board/Notices"
import { recordToggle } from "./RecordPage.ts"
import { FollowingOf, SetFollow, settledAs } from "./Kira.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

const FollowButtonMessage = UiSchema.TaggedEnum({
	Clicked: { on: Schema.Boolean },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/**
 * Follow on an issue's or project's page: on, the person hears of its thread in
 * their inbox. Filing, being assigned, leading or posting there follows it.
 */
export const FollowButton = Html.component({
	name: "FollowButton",
	props: Schema.Struct({ type: SubjectType, id: Schema.String }),
	model: Schema.Struct({}),
	message: FollowButtonMessage,
	queries: {
		following: { query: FollowingOf, args: ({ props }) => ({ type: props.type, id: props.id }) },
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		FollowButtonMessage.match(message, {
			Clicked: ({ on }) =>
				$.run(
					SetFollow.make({ type: $.props.type, id: $.props.id, on }).pipe(
						settledAs((reason) => FollowButtonMessage.Settled({ reason })),
					),
				),
			Settled: ({ reason }) =>
				reason === null
					? $.model
					: $.send(
							ToastProvider,
							showToast({ id: `follow:${$.props.id}`, title: reason, variant: "danger" }),
						),
		}),
	view: (h) => {
		const on = Option.getOrElse(AsyncResult.value(h.queries.following), () => false)
		return recordToggle(
			h,
			{
				icon: "bell",
				on,
				// the bell says what it is, on or off, as well as what a press does
				label: on ? "Following: you hear about changes" : "Not following",
				title: on
					? "Following: you hear about changes in your inbox. Press to stop."
					: "Not following. Press to hear about changes in your inbox.",
				tone: "accent",
			},
			FollowButtonMessage.Clicked({ on: !on }),
		)
	},
})
