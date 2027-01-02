import { doubtOf, MergeMethod, PullNow } from "@kira/board/PullMerge"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import { mergeDialog } from "./MergeDialog.ts"
import { lookedToMerge, MergeStep } from "./MergeStep.ts"
import { KeepPull, LookAtPullNow, MergeAsMe, OfPull } from "./PullAtHost.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"

const styles = stylex.create({
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
})

// Merging a pull request from its own page, as the reader: it is read again as they press, asked
// about as it stands then, and merged at that commit and no other.

const Message = UiSchema.TaggedEnum({
	ClickedMerge: {},
	Looked: { now: Schema.NullOr(PullNow), reason: Schema.String },
	Canceled: {},
	Confirmed: { method: MergeMethod },
	/** to merge once its checks pass */
	PickedLater: { method: MergeMethod },
	ClickedOff: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
})

const SETTLED = {
	onSuccess: () => Message.Settled({ reason: null }),
	onFailure: (reason: string) => Message.Settled({ reason }),
}

export const PullMergeButton = Html.component({
	name: "PullMergeButton",
	reads: { locale: localeSource },
	/** `set`: GitHub merges it by itself once its checks pass */
	props: Schema.Struct({
		of: OfPull,
		url: Schema.String,
		method: MergeMethod,
		set: Schema.Boolean,
	}),
	model: Schema.Struct({ step: Schema.NullOr(MergeStep), asked: Asked }),
	message: Message,
	// the question goes too: what it was asked of may have moved
	restore: (model) => ({ step: null, asked: askedAtRest(model.asked) }),
}).make({
	init: () => ({ step: null, asked: IDLE }),
	update: ($, message) =>
		Message.match(message, {
			ClickedMerge: () =>
				isBusy($.model.asked) || $.model.step !== null
					? $.model
					: $.evolve({ step: { _tag: "LookingToMerge" }, asked: IDLE }).run(
							LookAtPullNow.make({ of: $.props.of }).pipe(
								Command.match({
									onSuccess: (now) => Message.Looked({ now, reason: "" }),
									onFailure: (reason: string) => Message.Looked({ now: null, reason }),
								}),
							),
						),
			// closed before it was read: nothing is asked
			Looked: ({ now, reason }) =>
				$.model.step?._tag === "LookingToMerge"
					? $.evolve({ step: lookedToMerge(now, reason) })
					: $.model,
			Canceled: () => $.evolve({ step: null }),
			Confirmed: ({ method }) => {
				const { step } = $.model
				if (step?._tag !== "ConfirmingMerge") {
					return $.model
				}
				const doubt = doubtOf(step.now)
				return doubt !== null && !step.again
					? $.evolve({ step: { ...step, again: true } })
					: $.evolve({ step: null, asked: BUSY }).run(
							MergeAsMe.make({
								of: $.props.of,
								merge: { head: step.now.head, into: step.now.into, method, anyway: doubt },
							}).pipe(Command.match(SETTLED)),
						)
			},
			PickedLater: ({ method }) => {
				const { step } = $.model
				return step?._tag === "ConfirmingMerge"
					? $.evolve({ step: null, asked: BUSY }).run(
							MergeAsMe.make({
								of: $.props.of,
								merge: {
									head: step.now.head,
									into: step.now.into,
									method,
									anyway: null,
									later: true,
								},
							}).pipe(Command.match(SETTLED)),
						)
					: $.model
			},
			ClickedOff: () =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							KeepPull.make({ of: $.props.of }).pipe(Command.match(SETTLED)),
						),
			Settled: ({ reason }) => $.evolve({ asked: ended(reason) }),
		}),
	view: (h, model) => {
		const busy = isBusy(model.asked)
		const failure = failureOf(model.asked)
		const { of, url, method, set } = h.props
		return h.div.attrs(sx(styles.row)).children(
			Button(h, { size: "sm" })
				.disabled(busy)
				.on("click", Message.ClickedMerge())
				.children(busy ? "Asking GitHub…" : "Merge"),
			set &&
				Button(h, { size: "sm" })
					.disabled(busy)
					.on("click", Message.ClickedOff())
					.children("Turn off auto-merge"),
			failure !== null && InlineNotice(h, { tone: "danger", text: failure }),
			model.step !== null &&
				mergeDialog(h, model.step, { number: of.number, url }, method, "you", {
					canceled: Message.Canceled(),
					confirmed: Message.Confirmed({ method }),
					later: Message.PickedLater({ method }),
				}),
		)
	},
})
