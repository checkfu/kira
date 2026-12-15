import * as stylex from "@stylexjs/stylex"
import { WAITED_MOST, WAITED_USUAL } from "@kira/board/ApprovalsWaiting"
import { Schema } from "effect"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { waitParts, waitSeconds, WaitUnit } from "./AutomationWait.ts"
import { Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// How long a bot's ask for approval goes unanswered before it starts an automation, picked beside
// the event as a number and a unit. A definition keeps it in minutes.

/** The event that waits: every other starts its run at once. */
export const WAITING_EVENT = "approval_waiting"

/** As typed, kept in seconds as a wait step's is, with the unit its person chose. */
export const FormWaited = Schema.Struct({
	seconds: Schema.String,
	unit: Schema.optional(WaitUnit),
})
export type FormWaited = typeof FormWaited.Type

export const formWaited = (minutes: number = WAITED_USUAL): FormWaited => ({
	seconds: String(minutes * 60),
})

const UNITS = [
	["minutes", "minutes"],
	["hours", "hours"],
] as const

/** The minutes it says; undefined while that is no whole number of them, or longer than an ask lasts. */
export const waitedMinutes = ({ seconds }: FormWaited): number | undefined => {
	const minutes = seconds.trim() === "" ? Number.NaN : Number(seconds) / 60
	return Number.isInteger(minutes) && minutes >= 1 && minutes <= WAITED_MOST ? minutes : undefined
}

/** Why it can't be written, for a start that waits. */
export const WAITED_WRONG =
	"Say how long the ask goes unanswered: a whole number of minutes or hours, under a day. An ask expires after a day."

/** "an hour", "2 hours", "45 minutes" */
export const waitedWords = (minutes: number = WAITED_USUAL): string => {
	const { amount, unit } = waitParts(String(minutes * 60), undefined)
	const one = unit.slice(0, -1)
	return amount === "1" ? `${one === "hour" ? "an" : "a"} ${one}` : `${amount} ${unit}`
}

const styles = stylex.create({
	row: { display: "inline-flex", alignItems: "center", gap: space.sm },
	note: { fontSize: font.sm, color: color.muted },
	amount: { inlineSize: "5rem" },
	fit: { inlineSize: "auto", maxInlineSize: "100%" },
})

export const WaitedPart = <M>(
	h: Html.H<M>,
	waited: FormWaited,
	set: (waited: FormWaited) => M,
): View.Content<M> => {
	const { amount, unit } = waitParts(waited.seconds, waited.unit)
	const given = (typed: string, picked: WaitUnit) =>
		set({ seconds: waitSeconds(typed, picked), unit: picked })
	return h.span.attrs(sx(styles.row)).children(
		h.span.attrs(sx(styles.note)).children("for"),
		Input(h, { style: styles.amount })
			.attrs({ type: "number", min: "1", step: "1", "aria-label": "Unanswered for how long" })
			.value(amount)
			.on("input", ({ value }) => given(value, unit)),
		Select(h, { style: styles.fit })
			.attrs({ "aria-label": "Unanswered for, counted in" })
			.on("change", ({ value }) => given(amount, value === "hours" ? "hours" : "minutes"))
			.children(
				UNITS.map(([value, words]) =>
					h.option
						.key(value)
						.attrs({ value, selected: value === unit ? "" : undefined })
						.children(words),
				),
			),
	)
}
