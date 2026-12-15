import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { Given, WaitingEvents, waitingLook, waitingName } from "../WaitingMessages.ts"
import { GroupOf, TakeBackFromGroup } from "./GroupCalls.ts"

// What a person wrote to a group while one of its bots answered: listed above the box in the order
// it goes, each with the bot it is for and a way to take it back.

const WaitingMessage = UiSchema.TaggedEnum({
	ClickedTakeBack: { seq: Schema.Int, given: Given },
	TookBack: { given: Given },
	Failed: { error: Schema.String },
})

export const GroupWaiting = Html.component({
	name: "GroupWaiting",
	props: Schema.Struct({ group: Schema.String }),
	model: Schema.Struct({
		/** why the last one asked for could not be taken back, until the next */
		error: Schema.NullOr(Schema.String),
	}),
	message: WaitingMessage,
	events: WaitingEvents,
	queries: { group: { query: GroupOf, args: ({ props }) => ({ id: props.group }) } },
}).make({
	init: () => ({ error: null }),
	update: ($, message) =>
		WaitingMessage.match(message, {
			ClickedTakeBack: ({ seq, given }) =>
				$.evolve({ error: null }).run(
					TakeBackFromGroup.make({ id: $.props.group, seq }).pipe(
						Command.match({
							onSuccess: () => WaitingMessage.TookBack({ given }),
							onFailure: (error: string) => WaitingMessage.Failed({ error }),
						}),
					),
				),
			TookBack: ({ given }) => $.emit(WaitingEvents.TookBack({ given })),
			Failed: ({ error }) => $.evolve({ error }),
		}),
	view: (h, model) => {
		const group = Option.getOrUndefined(AsyncResult.value(h.queries.group))
		const waiting = group?.waiting ?? []
		if (waiting.length === 0 && model.error === null) {
			return h.div.attrs({ hidden: "" })
		}
		return h.section
			.attrs({ "aria-label": "Waiting for the group", ...sx(waitingLook.list) })
			.children(
				waiting.length > 0 &&
					h.p.key("head").attrs(sx(waitingLook.head)).children("Waiting for the bots to finish:"),
				...waiting.map(({ seq, bot, text, at, _tag }) =>
					h.div
						.key(`waiting:${seq}`)
						.attrs(sx(waitingLook.one))
						.children(
							h.div
								.attrs(sx(waitingLook.body))
								.children(
									h.p.attrs(sx(waitingLook.words)).children(text),
									h.p
										.attrs(sx(waitingLook.said))
										.children(
											`To ${group?.members.find((member) => member.bot === bot)?.name ?? "a bot"}${_tag === "Sending" ? ". Sending…" : ""}`,
										),
								),
							_tag === "Waiting" &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.attr("aria-label", `Take back: ${waitingName(text)}`)
									.on(
										"click",
										WaitingMessage.ClickedTakeBack({ seq, given: { id: `${seq}:${at}`, text } }),
									)
									.children("Take back"),
						),
				),
				model.error !== null &&
					h.p
						.key("error")
						.attrs({ role: "status", ...sx(waitingLook.said) })
						.children(model.error),
			)
	},
})
