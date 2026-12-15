import type { Cost } from "@kira/board/Costs"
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
