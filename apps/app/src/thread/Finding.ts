import { searchFold } from "@kira/board/SearchTerms"
import { Schema } from "effect"

// Which of a record's threads are shown: those still open, those settled, or all of them, and of
// those the ones that say what is looked for.

export const Showing = Schema.Literals(["open", "resolved", "all"])
export type Showing = typeof Showing.Type

export const SHOWINGS: ReadonlyArray<{ readonly value: Showing; readonly label: string }> = [
	{ value: "open", label: "Open" },
	{ value: "resolved", label: "Resolved" },
	{ value: "all", label: "All" },
]

interface Said {
	readonly id: string
	readonly parent: string | null
	/** a reply in a channel that was sent to the channel too: among its messages */
	readonly alsoInChannel?: boolean | undefined
	readonly body: string
	readonly archived: boolean
	readonly resolved: boolean
	readonly spot: { readonly quote: string } | null
	/** in a channel, the live replies its thread holds, read apart */
	readonly replies?: { readonly count: number } | null | undefined
}

/**
 * The first message of each thread to show. A thread is found by any message in it, or its quote.
 * A deleted one is shown only where replies hang off it, so they keep their place; with none it is gone.
 */
export const threadsShown = <M extends Said>(
	messages: ReadonlyArray<M>,
	showing: Showing,
	words: string,
	linkedRoot?: string,
): ReadonlyArray<M> => {
	const sought = searchFold(words.trim())
	const says = (message: M) =>
		(!message.archived && searchFold(message.body).includes(sought)) ||
		(message.spot !== null && searchFold(message.spot.quote).includes(sought))
	const holdsReplies = (first: M) =>
		first.parent === null &&
		((first.replies?.count ?? 0) > 0 ||
			messages.some((reply) => reply.parent === first.id && !reply.archived))
	return messages.filter(
		(first) =>
			(first.parent === null || first.alsoInChannel === true) &&
			(!first.archived || holdsReplies(first)) &&
			(first.id === linkedRoot ||
				showing === "all" ||
				first.resolved === (showing === "resolved")) &&
			(sought === "" ||
				says(first) ||
				messages.some((reply) => reply.parent === first.id && says(reply))),
	)
}
