import { Reviewed } from "@kira/board/GoBack"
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
import { failedToast } from "./Toasts.ts"
import { plural } from "./Plural.ts"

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
	["start", "Start"],
	["target", "Target"],
	["due", "Due date"],
	["archived", "Archived"],
])
const fieldName = (field: string) => FIELD_NAMES.get(field) ?? field

const GoBackMessage = UiSchema.TaggedEnum({
	Canceled: {},
	Confirmed: { reviewed: Reviewed },
	Stale: { revision: Schema.String },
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

const fields = (n: number) => plural(n, "field goes", "fields go")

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
	model: Schema.Struct({ running: Schema.Boolean, stale: Schema.NullOr(Schema.String) }),
	message: GoBackMessage,
	events: GoBackEvents,
	queries: {
		plan: {
			query: GoBackPlanOf,
			args: ({ props }) => ({ type: props.type, id: props.id, seq: props.seq }),
		},
	},
}).make({
	init: () => ({ running: false, stale: null }),
	update: ($, message) =>
		GoBackMessage.match(message, {
			Canceled: () => $.emit(GoBackEvents.Closed()),
			Stale: ({ revision }) => $.evolve({ running: false, stale: revision }),
			Confirmed: ({ reviewed }) =>
				$.evolve({ running: true }).run(
					GoBackTo.make({ type: $.props.type, id: $.props.id, reviewed }).pipe(
						Command.match({
							onSuccess: (lines) => GoBackMessage.Went({ lines }),
							onFailure: (failure) =>
								failure._tag === "Refused" && failure.tag === "Changed"
									? GoBackMessage.Stale({ revision: reviewed.revision })
									: GoBackMessage.Failed({ reason: failureText(failure) }),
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
							title: `Went back: ${plural(back, "field")} set as ${back === 1 ? "it was" : "they were"}.`,
							variant: "success",
						}),
					)
					.emit(GoBackEvents.Closed())
			},
			Failed: ({ reason }) =>
				$.evolve({ running: false })
					.send(ToastProvider, failedToast(`goback:failed:${$.props.seq}`, reason))
					.emit(GoBackEvents.Closed()),
		}),
	view: (h, model) => {
		const failed = AsyncResult.isFailure(h.queries.plan)
		const preview = failed ? undefined : Option.getOrUndefined(AsyncResult.value(h.queries.plan))
		const plan = preview?.reviewed.revision === model.stale ? undefined : preview?.lines
		const back = plan?.filter((line) => line.outcome === "reverted").length ?? 0
		return ConfirmDialog(h, {
			key: "go-back",
			open: true,
			title: "Go back to this version?",
			description: failed
				? "The preview couldn’t load. Refresh the page and try again."
				: plan === undefined
					? "Working out what would change…"
					: model.stale === null
						? sentenceOf(plan)
						: "This record changed. Review the updated preview. " + sentenceOf(plan),
			confirmLabel: back === 0 ? "Go back" : `Set ${back} back`,
			confirmDisabled: plan === undefined || back === 0 || model.running,
			onCancel: GoBackMessage.Canceled(),
			onConfirm:
				preview === undefined
					? GoBackMessage.Canceled()
					: GoBackMessage.Confirmed({ reviewed: preview.reviewed }),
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
