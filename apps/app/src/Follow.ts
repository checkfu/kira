import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { SubjectType } from "@kira/board/Notices"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { failureText, FollowingOf, SetFollow } from "./Kira.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

const styles = stylex.create({
	button: {
		display: "grid",
		placeItems: "center",
		width: 28,
		height: 28,
		padding: 0,
		borderRadius: 999,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: { default: color.muted, ":hover": color.fg },
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	on: { color: color.accent },
})

const FollowButtonMessage = UiSchema.TaggedEnum({
	Clicked: { on: Schema.Boolean },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/**
 * Follow on a task's or project's page: on, the person hears of its thread in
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
						Command.match({
							onSuccess: () => FollowButtonMessage.Settled({ reason: null }),
							onFailure: (failure) => FollowButtonMessage.Settled({ reason: failureText(failure) }),
						}),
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
		return h.button
			.attrs({
				type: "button",
				"aria-label": on ? "Unfollow" : "Follow",
				"aria-pressed": on ? "true" : "false",
				title: on
					? "Following: its thread reaches your inbox"
					: "Follow: hear of its thread in your inbox",
				...sx(styles.button, on && styles.on),
			})
			.on("click", FollowButtonMessage.Clicked({ on: !on }))
			.children(FrameIcon(h, "bell", 15))
	},
})
