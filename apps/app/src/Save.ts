import { Effect, Schema } from "effect"

// Where a change being sent to the server stands, as one state: not sent, on its way, or refused with
// a reason. A panel kept this as a `saving` flag and an `error` text that had to be set together,
// and nothing stopped one that was on its way from showing an error as well. Here a change is
// exactly one of the three.

/** Not on its way: nothing was sent, or what was sent was taken. */
const Idle = Schema.TaggedStruct("Idle", {})
/** Sent, and not answered yet: nothing more is sent until it is. */
const Saving = Schema.TaggedStruct("Saving", {})
/** Not sent, or sent and refused, with the reason to show beside it. */
const Failed = Schema.TaggedStruct("Failed", { why: Schema.String })

export const Save = Schema.Union([Idle, Saving, Failed])
export type Save = typeof Save.Type

export const IDLE: Save = { _tag: "Idle" }
export const SAVING: Save = { _tag: "Saving" }
export const failed = (why: string): Save => ({ _tag: "Failed", why })

/** A model's field for it: a model kept before there was one reads as not sent. */
export const SaveField = Save.pipe(Schema.withDecodingDefaultKey(Effect.succeed(IDLE)))

export const isSaving = (save: Save): boolean => save._tag === "Saving"

/** The reason to show, or null when there is none to show. */
export const whyOf = (save: Save): string | null => (save._tag === "Failed" ? save.why : null)

/** What the answer to a send left: taken when it has no error, else refused with it. */
export const settled = (error: string | null): Save => (error === null ? IDLE : failed(error))

/** What typing leaves: a refusal is let go of, and one on its way stays on its way. */
export const cleared = (save: Save): Save => (save._tag === "Failed" ? IDLE : save)

/** What a page found again after Back or a reload leaves: nothing is on its way then. */
export const restored = (save: Save): Save => (save._tag === "Saving" ? IDLE : save)
