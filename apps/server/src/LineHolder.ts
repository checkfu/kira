import * as Headers from "effect/http/Headers"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Grant } from "./PreviewKeys.ts"

/**
 * Who a line to a machine was opened for, and what let them. The machine's object keeps it with the
 * line and reads nothing in it: the board can then be asked the same of them again, for as long as
 * the line is open (MachineTending.ts).
 */
export const Holder = Schema.Union([
	/** a session's terminal, or the browser its agent drives: its owner's alone */
	Schema.TaggedStruct("Owner", { session: Schema.String, person: Schema.String }),
	/** a running app, shown on another device */
	Schema.TaggedStruct("Looker", { grant: Grant }),
])
export type Holder = typeof Holder.Type

/** A line open on a machine: what its object knows it by, and who holds it; null where that was not said. */
export interface HeldLine {
	readonly of: "page" | "channel"
	readonly id: number
	readonly holder: Holder | null
}

/** Set by the server once its gate has let the line through, in place of anything the caller sent. */
const HOLDER_HEADER = "x-kira-holder"
const HolderText = Schema.fromJsonString(Holder)
const write = Schema.encodeSync(HolderText)
const read = Schema.decodeUnknownOption(HolderText)
const unescaped = Option.liftThrowable(decodeURIComponent)

export const holderHeaders = (holder: Holder) => ({
	// a header takes no other letters
	[HOLDER_HEADER]: encodeURIComponent(write(holder)),
})

export const holderIn = (headers: Headers.Headers): Holder | null =>
	Headers.get(headers, HOLDER_HEADER).pipe(
		Option.flatMap(unescaped),
		Option.flatMap(read),
		Option.getOrNull,
	)
