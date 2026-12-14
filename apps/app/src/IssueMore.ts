import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { FollowingOf, SetFollow, settledAs } from "./Kira.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

// An issue's header on a narrow frame: its star, then this one button for the rest of what the
// wide header shows as round buttons: follow, copy its link, key or branch, archive. Follow is
// kept here, as the bell keeps it; the copies and the archive are the page's, so they go up.

/** What a pick asks of the page: each is one of the wide header's buttons. */
export const IssueMoreEvents = UiSchema.TaggedEnum({
	Picked: { action: Schema.Literals(["link", "key", "branch", "archive"]) },
})

const IssueMoreMessage = UiSchema.TaggedEnum({
	PickedItem: { value: Schema.String },
	ToggledFollow: { on: Schema.Boolean },
	FollowSettled: { reason: Schema.NullOr(Schema.String) },
})

const PICKS = ["link", "key", "branch", "archive"] as const

export const IssueMore = Html.component({
	name: "IssueMore",
	props: Schema.Struct({ id: Schema.String, archived: Schema.Boolean }),
	model: Schema.Struct({}),
	message: IssueMoreMessage,
	events: IssueMoreEvents,
	queries: {
		following: {
			query: FollowingOf,
			args: ({ props }) => ({ type: "issue" as const, id: props.id }),
		},
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		IssueMoreMessage.match(message, {
			PickedItem: ({ value }) => {
				const action = PICKS.find((each) => each === value)
				return action === undefined ? $.model : $.emit(IssueMoreEvents.Picked({ action }))
			},
			ToggledFollow: ({ on }) =>
				$.run(
					SetFollow.make({ type: "issue", id: $.props.id, on }).pipe(
						settledAs((reason) => IssueMoreMessage.FollowSettled({ reason })),
					),
				),
			FollowSettled: ({ reason }) =>
				reason === null
					? $.model
					: $.send(
							ToastProvider,
							showToast({ id: `follow:${$.props.id}`, title: reason, variant: "danger" }),
						),
		}),
	view: (h) => {
		const on = Option.getOrElse(AsyncResult.value(h.queries.following), () => false)
		return Menu(h, {
			key: "more",
			props: {
				label: "More",
				iconOnly: true,
				emphasis: "ghost",
				size: "sm",
				align: "end",
				entries: [
					{ _tag: "Checkbox", value: "follow", label: "Follow", checked: on },
					{ _tag: "Separator" },
					{ _tag: "Item", value: "link", label: "Copy issue link" },
					{ _tag: "Item", value: "key", label: "Copy issue ID" },
					{ _tag: "Item", value: "branch", label: "Copy git branch name" },
					{ _tag: "Separator" },
					{
						_tag: "Item",
						value: "archive",
						label: h.props.archived ? "Restore issue" : "Archive issue",
					},
				],
			},
			onEmit: only({
				RequestedPick: ({ value }) => IssueMoreMessage.PickedItem({ value }),
				RequestedToggle: ({ checked }) => IssueMoreMessage.ToggledFollow({ on: checked }),
			}),
		})
	},
})
