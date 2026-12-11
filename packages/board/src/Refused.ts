import { Data, Predicate } from "effect"

/**
 * Why a command did nothing. The door and the screens show the tag's
 * sentence; nothing was written when one is thrown.
 */
export const REFUSALS = {
	NotFound: "That isn't here. It may have been removed.",
	Archived: "This is archived. Restore it to change it.",
	Changed: "Someone changed this since you last saw it. Look at it again, then try again.",
	BadInput: "That value can't be used here.",
	IdTaken: "Something else already has that id.",
	PeopleOnly: "Only a person can do this, not an agent.",
	NotYours: "This belongs to someone else.",
	NotArchived: "Archive this first.",
	HasChildren: "Other things still point at this. Move them first.",
	CannotUndo: "This can't be undone.",
} as const
export type RefusalTag = keyof typeof REFUSALS

export class Refused extends Data.TaggedError("Refused")<{
	readonly tag: RefusalTag
	readonly message: string
}> {}

/** A refusal to throw: the tag's sentence, or one that says more. */
export const refusal = (tag: RefusalTag, detail?: string) =>
	new Refused({ tag, message: detail ?? REFUSALS[tag] })

export const isRefused = (thrown: unknown): thrown is Refused =>
	Predicate.isTagged(thrown, "Refused")
