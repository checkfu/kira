import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { HistoryReader } from "../History/HistoryReader.ts"
import { Membership } from "../Person/Membership.middleware.ts"
import { Session } from "../Session.middleware.ts"
import { RecordRow, RecordSources, rowOfHistory } from "./Record.ts"
import type { OwnRecord, TextName } from "./Record.ts"

/** How much of a body the card shows. */
export const HEAD_LENGTH = 280

/** The start of a body: its first paragraph, cut at HEAD_LENGTH. */
export const headOf = (body: string) => {
	const trimmed = body.trim()
	const paragraph = trimmed.split(/\n\s*\n/u)[0] ?? ""
	const head = paragraph.slice(0, HEAD_LENGTH)
	return { head, more: head.length < trimmed.length }
}

/**
 * One record, live: its common and own parts, its stage, its version (the
 * number of its last event), the head of its body, and its thread's count and
 * last time. Null for a record nobody knows.
 */
export const RecordCardRow = Schema.Struct({
	...RecordRow.fields,
	/** The number of its last event. */
	version: Schema.Int,
	/** Its last event's name, as History has it; null until History has it. */
	event: Schema.NullOr(Schema.String),
	body: Schema.NullOr(Schema.Struct({ head: Schema.String, more: Schema.Boolean })),
	/** Its thread: how many posts, and when the last was. Empty until threads land. */
	thread: Schema.Struct({ count: Schema.Int, last: Schema.NullOr(Schema.Finite) }),
})
export type RecordCardRow = typeof RecordCardRow.Type

const AnyText = Domain.Sealed(Schema.String)

/** The live view of one record, by its id. */
export class RecordCard extends Domain.Query("RecordCard", {
	input: { id: Schema.String },
	success: Schema.NullOr(RecordCardRow),
	middleware: [Session, Membership],
}) {}

export const RecordCardLive = RecordCard.toLayer(
	Effect.gen(function* () {
		const history = yield* HistoryReader
		const sources = yield* RecordSources
		const vault = yield* Domain.Vault
		const open = (text: TextName) =>
			vault.open(AnyText, text).pipe(
				Effect.map(Option.getOrUndefined),
				Effect.orElseSucceed(() => undefined),
			)
		/** The record as its app keeps it: its type's app, or any app while History has not caught up. */
		const own = (id: string, type: string | undefined) => {
			const source = type === undefined ? undefined : sources.get(type)
			const asked = source === undefined ? [...sources.values()] : [source]
			return Effect.forEach(asked, (one) => one.read(id)).pipe(
				Effect.map((found) => Option.firstSomeOf(found)),
			)
		}
		return Effect.fn(function* ({ id }) {
			const known = Option.getOrUndefined(yield* history.record(id))
			const kept: OwnRecord | undefined = Option.getOrUndefined(yield* own(id, known?.type))
			// Known to History but not to its app: purged, unless no app answers for its type.
			const row =
				kept?.row ??
				(known === undefined
					? undefined
					: rowOfHistory(known, sources.has(known.type) ? "purged" : "live"))
			if (row === undefined) {
				return null
			}
			const body = kept?.body ?? null
			const opened = body === null ? undefined : yield* open(body)
			return {
				...row,
				version: Math.max(kept?.version ?? 0, known?.seq ?? 0),
				event: known?.event ?? null,
				body: opened === undefined ? null : headOf(opened),
				thread: { count: 0, last: null },
			}
		})
	}),
)
