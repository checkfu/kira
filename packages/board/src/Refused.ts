import { Predicate, Schema } from "effect"

/**
 * Why a command did nothing. The door and the screens show the tag's
 * sentence; nothing was written when one is thrown.
 */
export const RefusalTag = Schema.Literals([
	"NotFound",
	"Archived",
	"Changed",
	"BadInput",
	"IdTaken",
	"PeopleOnly",
	"NotYours",
	"NotArchived",
	"HasChildren",
	"CannotUndo",
	"NameTaken",
	"Ambiguous",
	"SignedOut",
	"NotAMember",
	"IsDuplicate",
	"IsOriginal",
	"NotAllowedHere",
	"BlockingBothWays",
	"Unavailable",
	"NeedsApproval",
	"Paused",
	"NotInvited",
	"LastPerson",
	"ReadOnlyAgent",
])
export type RefusalTag = typeof RefusalTag.Type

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
	NameTaken: "Something here already has that name. Use it, or pick another name.",
	Ambiguous: "More than one thing here has that name.",
	SignedOut: "Sign in first.",
	NotAMember: "You aren't a member of this workspace yet.",
	IsDuplicate: "This is a duplicate. Unmark it to change its status.",
	IsOriginal: "Other tasks are duplicates of this one, so it can't be a duplicate itself.",
	NotAllowedHere: "That can't be changed here.",
	BlockingBothWays: "The other task already blocks this one: two tasks can't block each other.",
	Unavailable: "This couldn't be read just now. Try again in a moment.",
	NeedsApproval: "This waits for a person's yes.",
	NotInvited: "You haven't been invited to this workspace. Ask a member to invite this address.",
	LastPerson: "This is the workspace's last member, so they can't be removed.",
	Paused: "This agent is paused. Its person can resume it in Kira; signing in again won't.",
	ReadOnlyAgent:
		"This agent may read and post messages, not change things. Its person can allow it in Kira.",
} satisfies { readonly [Tag in RefusalTag]: string }

export class Refused extends Schema.TaggedError<Refused, { readonly brand: unique symbol }>()(
	"Refused",
	{ tag: RefusalTag, message: Schema.String },
) {}

/** A refusal to throw: the tag's sentence, or one that says more. */
export const refusal = (tag: RefusalTag, detail?: string) =>
	new Refused({ tag, message: detail ?? REFUSALS[tag] })

export const isRefused = (thrown: unknown): thrown is Refused =>
	Predicate.isTagged(thrown, "Refused")
