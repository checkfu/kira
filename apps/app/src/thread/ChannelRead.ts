import type { PageFrom } from "@kira/board/Messages"
import { Option, Schema } from "effect"
import type { AsyncResult } from "effect/reactivity"
import type { Component } from "effect/ui"
import type { ChannelPages, Thread } from "../Kira.ts"
import type { Message } from "./Messages.ts"
import { stillOpen } from "../StillOpen.ts"

// What a channel's screen has read of it: the pages going out both ways from where the visit
// starts, as one list in time order.

/**
 * Where a visit starts reading: at the message its address names, else after what the reader had
 * seen while there is more than that, else at the newest.
 */
export const startOf = (at: {
	readonly thread: string | null | undefined
	readonly seenAt: number | null
	readonly unread: number
}): PageFrom => {
	if (typeof at.thread === "string") {
		return { _tag: "At", message: at.thread }
	}
	return at.seenAt !== null && at.unread > 0 ? { _tag: "Seen", at: at.seenAt } : { _tag: "Newest" }
}

/** What is left to read one way: nothing, a page not asked for yet, one on its way, or one that failed. */
export const Left = Schema.Literals(["End", "Available", "Loading", "Failed"])
export type Left = typeof Left.Type

type Pages = AsyncResult.AsyncResult<Component.InfiniteData<typeof ChannelPages>, unknown>

export interface ChannelRead {
	/** both ways have an answer: until then there is nothing to show, not an empty channel */
	readonly settled: boolean
	/** the messages held, oldest first; no replies */
	readonly messages: ReadonlyArray<Message>
	readonly older: Left
	readonly newer: Left
	/** how many pages of older messages are held */
	readonly pages: number
}

/** The pages of both ways as one list. From the newest there is no newer way, and it is not asked. */
export const channelRead = (from: PageFrom, older: Pages, newer: Pages): ChannelRead => {
	const before = Option.getOrUndefined(stillOpen(older))
	const after = Option.getOrUndefined(stillOpen(newer))
	const settled = before !== undefined && (after !== undefined || from._tag === "Newest")
	return {
		settled,
		messages: settled ? [...before.items.toReversed(), ...(after?.items ?? [])] : [],
		// nothing more is asked for either way until what there is can be shown
		older: settled ? before.more._tag : "Loading",
		newer: from._tag === "Newest" ? "End" : settled ? (after?.more._tag ?? "End") : "Loading",
		pages: before?.pages.length ?? 0,
	}
}

/** A record's thread as far back as it is read, oldest first; empty until there is an answer. */
export const threadOf = (
	thread: AsyncResult.AsyncResult<Component.InfiniteData<typeof Thread>, unknown>,
): ReadonlyArray<Message> =>
	Option.match(stillOpen(thread), {
		onNone: () => [],
		onSome: ({ items }) =>
			items.toSorted((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)),
	})

/** How many comments are open in a record's thread: a reply is part of its comment. */
export const openIn = (
	thread: ReadonlyArray<Pick<Message, "parent" | "archived" | "resolved">>,
): number =>
	thread.filter(({ parent, archived, resolved }) => parent === null && !archived && !resolved)
		.length

/** The button that opens the comments, with how many are open. */
export const commentsWord = (open: number): string =>
	open > 0 ? `Comments ${open.toLocaleString("en-US")}` : "Comments"

/** What is left of something read a page at a time; nothing, until its first page is here. */
export const leftOf = (
	read: AsyncResult.AsyncResult<{ readonly more: { readonly _tag: Left } }, unknown>,
): Left => Option.match(stillOpen(read), { onNone: () => "End", onSome: (r) => r.more._tag })

/** A page is asked for when there is one and it is not on its way; one that failed is asked again. */
export const asksFor = (left: Left): boolean => left === "Available" || left === "Failed"
