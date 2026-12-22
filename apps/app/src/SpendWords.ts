import { SPEND_LIMIT_LEAST, SPEND_LIMIT_MOST } from "@kira/board/SpendLimits"
import { formatCost } from "./ui/uicontext/components/TurnFooter.ts"

// A spending limit as a person types it and reads it, everywhere one is set: where a session starts,
// on its page and on its project's. It is kept in millionths of a dollar; nobody sees those.

/** "$5.00" */
export const limitWords = (micros: number): string => formatCost(micros / 1_000_000)

/** The text a field holds for a limit: "5", "2.50"; nothing for none. */
export const limitText = (micros: number | null): string => {
	if (micros === null) {
		return ""
	}
	const dollars = micros / 1_000_000
	return Number.isInteger(dollars) ? String(dollars) : dollars.toFixed(2)
}

/** What was typed as a limit: none, one, or words for why it is neither. */
type LimitRead =
	| { readonly _tag: "None" }
	| { readonly _tag: "Limit"; readonly micros: number }
	| { readonly _tag: "Refused"; readonly why: string }

/** Reads a limit as typed: "5", "$2.50"; nothing is no limit. A part of a cent is dropped. */
export const limitFrom = (typed: string): LimitRead => {
	const input = typed.trim()
	if (input === "") {
		return { _tag: "None" }
	}
	const amount = input.replace(/^\$/u, "").trim()
	const micros = /^(?:(?:\d{1,9}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d*)?|\.\d+)$/u.test(amount)
		? Math.floor(Number(amount.replaceAll(",", "")) * 100 + 1e-6) * 10_000
		: Number.NaN
	return micros >= SPEND_LIMIT_LEAST && micros <= SPEND_LIMIT_MOST
		? { _tag: "Limit", micros }
		: {
				_tag: "Refused",
				why: `A spending limit is an amount in dollars, from ${limitWords(SPEND_LIMIT_LEAST)} to ${limitWords(SPEND_LIMIT_MOST)}. Use a period for cents, as in 1.50 or 1,234.56.`,
			}
}

/** What the field is called, wherever it is. */
export const LIMIT_LABEL = "Spend at most, in dollars"

/** Said wherever a limit is set, once one is. */
export const LIMIT_NOTE =
	"It stops when it gets there, and can carry on once you raise the limit. With a model from a custom provider, a limit stops the session after its first request."

/** Said where an effort is picked, once one is. */
export const EFFORT_NOTE =
	"The effort can't be changed once a session has started. A model without that level uses its nearest."
