import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { EditCycle, EditMilestone, settledAs } from "./Kira.ts"
import { failedToast } from "./Toasts.ts"
import { onToastAction, showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

const Kind = Schema.Literals(["cycle", "milestone"])
const UNDO = "schedule:undo-delete"

export const deletedScheduleToast = (kind: typeof Kind.Type, id: string, name: string) =>
	showToast({
		id: `${kind}-deleted:${id}`,
		title: `Deleted the ${kind} ${name}`,
		variant: "success",
		action: { label: "Undo", event: UNDO, detail: [kind, id] },
	})

const Message = UiSchema.TaggedEnum({
	Pressed: { kind: Kind, id: Schema.String },
	Settled: { kind: Kind, id: Schema.String, reason: Schema.NullOr(Schema.String) },
})

export const UndoSchedule = Html.component({
	name: "UndoSchedule",
	model: Schema.Struct({}),
	message: Message,
}).make({
	init: () => ({}),
	subscriptions: () => [
		onToastAction(UNDO, ([kind, id]) =>
			Schema.is(Kind)(kind) && id !== undefined && id !== ""
				? Message.Pressed({ kind, id })
				: undefined,
		),
	],
	update: ($, message) =>
		Message.match(message, {
			Pressed: ({ kind, id }) => {
				const change = { id, field: "archived", was: true, to: false } as const
				const saved = settledAs((reason) => Message.Settled({ kind, id, reason }))
				return $.run(
					kind === "cycle"
						? EditCycle.make(change).pipe(saved)
						: EditMilestone.make(change).pipe(saved),
				)
			},
			Settled: ({ kind, id, reason }) =>
				reason === null
					? $.model
					: $.send(
							ToastProvider,
							failedToast(`${kind}-restore:${id}`, `Couldn't restore the ${kind}`, reason),
						),
		}),
	view: (h) => h.span.attrs({ hidden: true }),
})
