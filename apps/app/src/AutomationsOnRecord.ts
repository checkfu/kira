import { EVENT_RECORDS } from "@kira/board/AutomationEvents"
import { Admitted, an } from "@kira/board/Automations"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import { onAutomationsAsked, OnRecord } from "./AutomationsOnAsked.ts"
import { AutomationsHereOf, failureText, RunAutomationNow } from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { automationHref } from "./routes.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { stillOpen } from "./StillOpen.ts"

// The automations for one record, in a dialog the shell holds: those it can be given to, each with
// Run, and those that watch it, each a way to its page.

const styles = stylex.create({
	body: { display: "flex", flexDirection: "column", gap: space.lg },
	part: { display: "flex", flexDirection: "column", gap: space.xs },
	heading: { margin: 0, fontSize: font.sm, fontWeight: 500, color: color.muted },
	list: { margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column" },
	row: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: space.sm },
	name: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.base,
	},
	note: { margin: 0, fontSize: font.sm, color: color.muted },
})

const Message = UiSchema.TaggedEnum({
	Opened: { of: OnRecord },
	Closed: {},
	ClickedRun: { id: Schema.String, title: Schema.String },
	Ran: { title: Schema.String, came: Admitted },
	Refused: { reason: Schema.String },
})

/** How a run that was asked for is told: in words, and whether it runs. */
interface CameTo {
	readonly title: string
	readonly ran: boolean
}

/** What a run asked for came to, as it is said once it is. */
const cameTo = (title: string, came: Admitted): CameTo => {
	switch (came.outcome) {
		case "admitted":
			return { title: `${title} is running`, ran: true }
		case "dropped":
			return { title: `${title} didn't run: ${came.why}`, ran: false }
		case "off":
			return { title: `${title} didn't run: it is off`, ran: false }
		case "skipped":
		case "repeat":
			return { title: `${title} didn't run`, ran: false }
	}
}

export const AutomationsOnRecord = Html.component({
	name: "AutomationsOnRecord",
	model: Schema.Struct({
		/** the record whose automations are shown; null while the dialog is closed */
		of: Schema.NullOr(OnRecord),
		asked: Asked,
	}),
	message: Message,
	queries: {
		here: {
			query: AutomationsHereOf,
			args: ({ model }) => (model.of === null ? undefined : model.of),
		},
	},
	restore: false,
	reads: { locale: localeSource },
}).make({
	init: () => ({ of: null, asked: IDLE }),
	subscriptions: () => [onAutomationsAsked((of) => Message.Opened({ of }))],
	update: ($, message) =>
		Message.match(message, {
			Opened: ({ of }) => $.evolve({ of, asked: IDLE }),
			Closed: () => $.evolve({ of: null, asked: IDLE }),
			ClickedRun: ({ id, title }) =>
				$.model.of === null || isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							RunAutomationNow.make({ id, record: $.model.of.record }).pipe(
								Command.match({
									onSuccess: (came) => Message.Ran({ title, came }),
									onFailure: (failure) => Message.Refused({ reason: failureText(failure) }),
								}),
							),
						),
			Ran: ({ title, came }) => {
				const said = cameTo(title, came)
				return $.evolve({ of: null, asked: IDLE }).send(
					ToastProvider,
					showToast({
						id: "automation-run",
						title: said.title,
						variant: said.ran ? "success" : "danger",
					}),
				)
			},
			Refused: ({ reason }) => $.evolve({ asked: ended(reason) }),
		}),
	view: (h, model) => {
		if (model.of === null) {
			return h.span.attrs({ hidden: "" })
		}
		const { noun } = EVENT_RECORDS[model.of.on]
		const here = Option.getOrUndefined(stillOpen(h.queries.here))
		const failed = failureOf(model.asked)
		return Dialog(h, {
			key: "automations-on-record",
			open: true,
			onOpenChange: (open) => (open ? undefined : Message.Closed()),
			title: `Automations for this ${noun}`,
			size: "sm",
			children: DialogBody(
				h,
				h.div.attrs(sx(styles.body)).children(
					AsyncResult.isFailure(h.queries.here) && here === undefined
						? NotLoaded(h, { key: "not-loaded", props: { what: "the automations" } })
						: here === undefined
							? h.p.attrs(sx(styles.note)).children("Loading…")
							: [
									h.section.attrs({ "aria-labelledby": "here-runs", ...sx(styles.part) }).children(
										h.h3.attrs({ id: "here-runs", ...sx(styles.heading) }).children("Run on it"),
										here.runs.length === 0
											? h.p
													.attrs(sx(styles.note))
													.children(
														`None is on that runs by hand on ${an(noun)}. In an automation, pick By hand, then on ${an(noun)}.`,
													)
											: h.ul.attrs(sx(styles.list)).children(
													here.runs.map(({ id, title }) =>
														h.li
															.key(id)
															.attrs(sx(styles.row))
															.children(
																h.span.attrs(sx(styles.name)).children(title),
																Button(h, { size: "sm" })
																	.attr("aria-label", `Run ${title}`)
																	.disabled(isBusy(model.asked))
																	.on("click", Message.ClickedRun({ id, title }))
																	.children("Run"),
															),
													),
												),
									),
									h.section
										.attrs({ "aria-labelledby": "here-watches", ...sx(styles.part) })
										.children(
											h.h3
												.attrs({ id: "here-watches", ...sx(styles.heading) })
												.children("Watching it"),
											here.watches.length === 0
												? h.p.attrs(sx(styles.note)).children("None that is on.")
												: h.ul.attrs(sx(styles.list)).children(
														here.watches.map(({ id, title }) =>
															h.li.key(id).children(
																ButtonLink(h, automationHref(id), {
																	size: "sm",
																	emphasis: "ghost",
																})
																	.on("click", Message.Closed())
																	.children(title),
															),
														),
													),
										),
								],
					failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
				),
			),
		})
	},
})
