import { Schema } from "effect"

/** What is done about a repeating issue's next one while the last is still open. */
export const WhileOpen = Schema.Literals(["file", "skip"])
export type WhileOpen = typeof WhileOpen.Type

/** A number of days between one filing and the next. */
export const DaysApart = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 366 }))
/** How many days after it is filed an issue is due: 0 for the same day. */
export const DueIn = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 366 }))

/** Asked of IssueFile by the step of an automation that repeats an issue; see Repeats.ts. */
export const FiledAgain = Schema.Struct({
	whileOpen: WhileOpen,
	apart: Schema.optional(DaysApart),
	/** where its days are counted, when no schedule says */
	timezone: Schema.optional(Schema.String.check(Schema.isMaxLength(64))),
})
export type FiledAgain = typeof FiledAgain.Type
