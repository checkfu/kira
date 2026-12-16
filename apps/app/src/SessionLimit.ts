import * as stylex from "@stylexjs/stylex"
import { letsGoOn, LimitStop, SPEND_LIMIT_MOST } from "@kira/board/SpendLimits"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { SendCode } from "./CodeRun.ts"
import { EditCode, settledAs } from "./Kira.ts"
import { cleared, failed, IDLE, isSaving, restored, SAVING, SaveField, whyOf } from "./Save.ts"
import { LIMIT_LABEL, LIMIT_NOTE, limitFrom, limitText, limitWords } from "./SpendWords.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { CodeWaitingList } from "./WaitingMessages.ts"

// A session's spending limit on its page, above its composer: the field its person opens to set one,
// and, when the agent service stopped the session for it, what happened and the way on. Setting it
// is an edit of the session, so it is in its history and is undone there. Carrying on is one more
// message, unless one already waits: the service has the new limit before anything is sent to it.

/** What is sent to start it again, when its person wrote nothing that waits. */
export const CARRY_ON = "Carry on."

/** The limit offered to one that reached its own: twice it. */
const raised = (limit: number | null): number | null =>
	limit === null ? null : Math.min(limit * 2, SPEND_LIMIT_MOST)

const SessionLimitMessage = UiSchema.TaggedEnum({
	Typed: { text: Schema.String },
	/** set what the field says; `on` carries the session on after */
	Submitted: { on: Schema.Boolean },
	ClickedRemove: { on: Schema.Boolean },
	ClickedCancel: {},
	Saved: { reason: Schema.NullOr(Schema.String), on: Schema.Boolean },
	WentOn: { error: Schema.NullOr(Schema.String) },
})

/** What the page hears: the field is done with; something was sent, so what waits is read again. */
export const SessionLimitEvents = UiSchema.TaggedEnum({ Closed: {}, Sent: {} })

const styles = stylex.create({
	box: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		padding: space.md,
		borderRadius: corner.control,
		backgroundColor: color.panel,
	},
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	label: { display: "flex", flexDirection: "column", gap: space.xs, fontSize: font.sm },
	amount: { inlineSize: "9rem" },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
})

export const SessionLimit = Html.component({
	name: "SessionLimit",
	props: Schema.Struct({
		id: Schema.String,
		/** its limit, and the one the agent service was last told */
		limit: Schema.NullOr(Schema.Int),
		sent: Schema.NullOr(Schema.Int),
		stop: Schema.NullOr(LimitStop),
		/** whether the viewer is its person, who alone sets it; and whose it is, for everyone else */
		mine: Schema.Boolean,
		person: Schema.String,
		/** its person opened the field */
		open: Schema.Boolean,
		/** changes with each message sent */
		tick: Schema.String,
	}),
	model: Schema.Struct({
		/** what is in the field; null before anything is typed */
		typed: Schema.NullOr(Schema.String),
		save: SaveField,
	}),
	message: SessionLimitMessage,
	events: SessionLimitEvents,
	queries: {
		waiting: {
			query: CodeWaitingList,
			// its person's to read, and asked only while it is stopped
			args: ({ props }) =>
				props.mine && props.stop !== null ? { id: props.id, tick: props.tick } : undefined,
		},
	},
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({ ...model, save: restored(model.save) }),
}).make({
	init: () => ({ typed: null, save: IDLE }),
	update: ($, message) => {
		const { limit, id, stop } = $.props
		const set = (to: number | null, on: boolean) =>
			$.evolve({ save: SAVING }).run(
				EditCode.make({ id, field: "spend_limit", was: limit, to }).pipe(
					settledAs((reason) => SessionLimitMessage.Saved({ reason, on })),
				),
			)
		return SessionLimitMessage.match(message, {
			Typed: ({ text }) => $.evolve({ typed: text, save: cleared }),
			Submitted: ({ on }) => {
				if (isSaving($.model.save)) {
					return $.model
				}
				const read = limitFrom($.model.typed ?? limitText(on ? raised(limit) : limit))
				switch (read._tag) {
					case "Refused": {
						return $.evolve({ save: failed(read.why) })
					}
					case "None": {
						return set(null, on)
					}
					case "Limit": {
						// raised to no more than it was, it would stop again before doing anything
						return on && stop !== null && !letsGoOn(stop, $.props.sent, read.micros)
							? $.evolve({
									save: failed(
										`To carry on, the limit has to be more than ${limitWords($.props.sent ?? 0)}.`,
									),
								})
							: set(read.micros, on)
					}
				}
			},
			ClickedRemove: ({ on }) => (isSaving($.model.save) ? $.model : set(null, on)),
			ClickedCancel: () => $.evolve({ typed: null, save: IDLE }).emit(SessionLimitEvents.Closed()),
			Saved: ({ reason, on }) => {
				if (reason !== null) {
					return $.evolve({ save: failed(reason) })
				}
				const waits = AsyncResult.isSuccess($.queries.waiting) && $.queries.waiting.value.length > 0
				const done = $.evolve({ save: IDLE, typed: null })
				return on && !waits
					? done.run(
							SendCode.make({ id, text: CARRY_ON }).pipe(
								Command.match({
									onSuccess: () => SessionLimitMessage.WentOn({ error: null }),
									onFailure: (error: string) => SessionLimitMessage.WentOn({ error }),
								}),
							),
						)
					: done.emit(SessionLimitEvents.Closed())
			},
			WentOn: ({ error }) =>
				error === null
					? $.set($.model).emit(SessionLimitEvents.Sent())
					: $.evolve({
							save: failed(`The limit is set, but it was not told to carry on: ${error}`),
						}),
		})
	},
	view: (h, model) => {
		const { limit, sent, stop, mine, person, open } = h.props
		const why = whyOf(model.save)
		const wrong = why === null ? null : InlineNotice(h, { tone: "danger", text: why })
		const field = (value: string) =>
			h.label.attrs(sx(styles.label)).children(
				LIMIT_LABEL,
				Input(h, { size: "sm", style: styles.amount })
					.attrs({ inputmode: "decimal", autocomplete: "off", placeholder: "No limit" })
					.value(model.typed ?? value)
					.on("input", ({ value: text }) => SessionLimitMessage.Typed({ text })),
			)
		const note = h.p.attrs(sx(styles.note)).children(LIMIT_NOTE)
		if (stop === null) {
			return !open || !mine
				? h.div.attrs({ hidden: "" })
				: h.form
						.attrs({ "aria-label": "Spending limit", ...sx(styles.box) })
						.on("submit", SessionLimitMessage.Submitted({ on: false }), { preventDefault: true })
						.children(
							field(limitText(limit)),
							note,
							h.div.attrs(sx(styles.row)).children(
								Button(h, { size: "sm", tone: "accent", type: "submit" })
									.disabled(isSaving(model.save))
									.children("Save"),
								limit !== null &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.disabled(isSaving(model.save))
										.on("click", SessionLimitMessage.ClickedRemove({ on: false }))
										.children("Remove the limit"),
								Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", SessionLimitMessage.ClickedCancel())
									.children("Cancel"),
							),
							wrong,
						)
		}
		// put right here, and not yet told to the service: nothing more is asked of anyone
		if (letsGoOn(stop, sent, limit)) {
			return h.section
				.attrs({ "aria-label": "Spending limit", ...sx(styles.box) })
				.children(
					h.p
						.attrs({ role: "status", ...sx(styles.note) })
						.children(
							limit === null
								? "The limit is removed. It carries on once the agent service has that."
								: `The limit is now ${limitWords(limit)}. It carries on once the agent service has that.`,
						),
					wrong,
				)
		}
		const said =
			stop === "reached"
				? `It stopped at its spending limit${sent === null ? "" : ` of ${limitWords(sent)}`}.`
				: "A request had no price, so the limit can't be checked."
		return h.form
			.attrs({ "aria-label": "Spending limit", ...sx(styles.box) })
			.on("submit", SessionLimitMessage.Submitted({ on: true }), { preventDefault: true })
			.children(
				InlineNotice(h, {
					tone: "warning",
					text: `${said} Nothing it did is lost, and messages wait until it can go on.${
						mine ? "" : ` Only ${person} can ${stop === "reached" ? "raise" : "remove"} the limit.`
					}`,
				}),
				mine && stop === "reached" && [field(limitText(raised(limit))), note],
				mine &&
					h.div.attrs(sx(styles.row)).children(
						stop === "reached" &&
							Button(h, { size: "sm", tone: "accent", type: "submit" })
								.disabled(isSaving(model.save))
								.children("Raise the limit and carry on"),
						Button(h, {
							size: "sm",
							...(stop === "reached"
								? { emphasis: "ghost" as const }
								: { tone: "accent" as const }),
						})
							.disabled(isSaving(model.save))
							.on("click", SessionLimitMessage.ClickedRemove({ on: true }))
							.children("Remove the limit and carry on"),
					),
				wrong,
			)
	},
})
