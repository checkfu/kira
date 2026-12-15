import { addCosts } from "@kira/board/Costs"
import type { Cost, TurnSpent } from "@kira/board/Costs"
import { formatCost } from "./ui/uicontext/components/TurnFooter.ts"

// A cost in words, everywhere one is shown: a session's, a turn's, a bot's. One the agent service
// had no price for is said to be not known, or at least so much: never $0.

/** "$0.42", "at least $0.42", "not known". */
export const costWords = (cost: Cost): string => {
	switch (cost._tag) {
		case "Known": {
			return formatCost(cost.micros / 1_000_000)
		}
		case "AtLeast": {
			return `at least ${formatCost(cost.micros / 1_000_000)}`
		}
		case "NotKnown": {
			return "not known"
		}
	}
}

/**
 * What a turn of a conversation cost: the service's turns whose last request settled from when it was
 * asked until the next was. Null where none was read: it runs still, or is from before costs were kept.
 */
export const costOfTurn = (
	costs: ReadonlyArray<TurnSpent>,
	turn: { readonly startedAt: string },
	next: { readonly startedAt: string } | undefined,
): Cost | null => {
	const from = Date.parse(turn.startedAt)
	const to = next === undefined ? Number.POSITIVE_INFINITY : Date.parse(next.startedAt)
	const its = costs.filter(({ at }) => at >= from && at < to)
	return its.length === 0 ? null : addCosts(its.map(({ cost }) => cost))
}

/** Why a cost is not a plain sum, for who looks closer; null when it is one. */
export const costWhy = (cost: Cost): string | null => {
	switch (cost._tag) {
		case "Known": {
			return null
		}
		case "AtLeast": {
			return "The agent service had no price for some of its model requests, so it cost more than this."
		}
		case "NotKnown": {
			return "The agent service has given no price for its model requests."
		}
	}
}
