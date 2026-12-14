import type { GoBackLine } from "@kira/board/GoBack"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { failureText, GoBackPlanOf, GoBackTo } from "./Kira.ts"
import { Badge } from "./ui/uicontext/components/Badge.ts"
import { ConfirmDialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

/** A field as a sentence names it. */
const FIELD_NAMES: ReadonlyMap<string, string> = new Map([
	["title", "Title"],
	["description", "Description"],
	["status", "Status"],
	["priority", "Priority"],
	["assignee", "Assignee"],
	["delegate", "Delegate"],
	["project", "Project"],
	["parent", "Parent"],
	["original", "Duplicate of"],
	["lead", "Lead"],
	["health", "Health"],
	["start", "Start"],
	["target", "Target"],
	["due", "Due date"],
	["archived", "Archived"],
])
const fieldName = (field: string) => FIELD_NAMES.get(field) ?? field

const GoBackMessage = UiSchema.TaggedEnum({
	Canceled: {},
	Confirmed: {},
	Went: { lines: Schema.Array(Schema.Struct({ outcome: Schema.String })) },
	Failed: { reason: Schema.String },
})

const GoBackEvents = UiSchema.TaggedEnum({ Closed: {} })

const styles = stylex.create({
	list: {
		display: "flex",
		flexDirection: "column",
		gap: 6,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	line: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 },
})

const fields = (n: number) => `${n} ${n === 1 ? "field goes" : "fields go"}`

/** The plan in a sentence: how many fields go back, and how many can't. */
const sentenceOf = (plan: ReadonlyArray<GoBackLine>) => {
	const back = plan.filter((line) => line.outcome === "reverted").length
	const cannot = plan.length - back
	if (plan.length === 0) {
		return "It is already as it was then: nothing would change."
	}
	return [
		back > 0 &&
			`${fields(back)} back to how ${back === 1 ? "it" : "they"} stood just after this change.`,
		cannot > 0 && `${cannot} can't be set back, as marked.`,
		"Each is recorded as its own change, so it can be undone.",
	]
		.filter((part): part is string => typeof part === "string")
		.join(" ")
}

/**
 * Going back to one version of an issue or a project: open, it reads what
 * would change, field by field, and runs it on confirm. Closing drops it.
 */
export const GoBackDialog = Html.component({
	name: "GoBackDialog",
	props: Schema.Struct({
		type: Schema.Literals(["issue", "project"]),
		id: Schema.String,
		seq: Schema.Int,
	}),
	model: Schema.Struct({ running: Schema.Boolean }),
	message: GoBackMessage,
	events: GoBackEvents,
	queries: {
		plan: {
			query: GoBackPlanOf,
			args: ({ props }) => ({ type: props.type, id: props.id, seq: props.seq }),
		},
	},
}).make({
	init: () => ({ running: false }),
	update: ($, message) =>
		GoBackMessage.match(message, {
			Canceled: () => $.emit(GoBackEvents.Closed()),
			Confirmed: () =>
				$.evolve({ running: true }).run(
					GoBackTo.make({ type: $.props.type, id: $.props.id, seq: $.props.seq }).pipe(
						Command.match({
							onSuccess: (lines) => GoBackMessage.Went({ lines }),
							onFailure: (failure) => GoBackMessage.Failed({ reason: failureText(failure) }),
						}),
					),
				),
			Went: ({ lines }) => {
				const back = lines.filter((line) => line.outcome === "reverted").length
				return $.evolve({ running: false })
					.send(
						ToastProvider,
						showToast({
							id: `goback:${$.props.id}:${$.props.seq}`,
							title: `Went back: ${back} ${back === 1 ? "field" : "fields"} set as ${back === 1 ? "it was" : "they were"}.`,
							variant: "success",
						}),
					)
					.emit(GoBackEvents.Closed())
			},
			Failed: ({ reason }) =>
				$.evolve({ running: false })
					.send(
						ToastProvider,
						showToast({ id: `goback:failed:${$.props.seq}`, title: reason, variant: "danger" }),
					)
					.emit(GoBackEvents.Closed()),
		}),
	view: (h, model) => {
		const plan = Option.getOrUndefined(AsyncResult.value(h.queries.plan))
		const back = plan?.filter((line) => line.outcome === "reverted").length ?? 0
		return ConfirmDialog(h, {
			key: "go-back",
			open: true,
			title: "Go back to this version?",
			description: plan === undefined ? "Working out what would change…" : sentenceOf(plan),
			confirmLabel: back === 0 ? "Go back" : `Set ${back} back`,
			confirmDisabled: plan === undefined || back === 0 || model.running,
			onCancel: GoBackMessage.Canceled(),
			onConfirm: GoBackMessage.Confirmed(),
			body:
				plan === undefined || plan.length === 0
					? []
					: [
							DialogBody(
								h,
								h.ul.attrs({ "aria-label": "What would change", ...sx(styles.list) }).children(
									plan.map((line) =>
										h.li
											.key(line.field)
											.attrs(sx(styles.line))
											.children(
												fieldName(line.field),
												line.outcome === "reverted"
													? Badge(h, { size: "sm", tone: "success", emphasis: "soft" }).children(
															"Goes back",
														)
													: Badge(h, { size: "sm", tone: "neutral", emphasis: "outline" })
															.attrs({ title: line.why ?? undefined })
															.children(line.why ?? "Can't be set back"),
											),
									),
								),
							),
						],
		})
	},
})
