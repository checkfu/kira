import { Effect, Predicate, Schema } from "effect"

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
	"StampNotYours",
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
	"NotYourAccount",
	"BlockingBothWays",
	"Unavailable",
	"NeedsApproval",
	"Paused",
	"NotInvited",
	"LastPerson",
	"ReadOnlyAgent",
	"DefaultRetired",
	"TooMany",
])
export type RefusalTag = typeof RefusalTag.Type

export const REFUSALS = {
	NotFound: "That isn't here. It may have been removed.",
	Archived: "This is archived. Restore it to change it.",
	Changed: "Someone changed this since you last saw it. Look at it again, then try again.",
	BadInput: "That value can't be used here.",
	IdTaken: "Something else already has that id.",
	PeopleOnly: "Only a person can do this, not an agent.",
	StampNotYours: "Who did it and when is filled in by kira: leave by, for, door and at out.",
	NotYours: "This belongs to someone else.",
	NotArchived: "Archive this first.",
	HasChildren: "Other things still point at this. Move them first.",
	CannotUndo: "This can't be undone.",
	NameTaken: "Something here already has that name. Use it, or pick another name.",
	Ambiguous: "More than one thing here has that name.",
	SignedOut: "Sign in first.",
	NotAMember: "You aren't a member of this workspace yet.",
	IsDuplicate: "This is a duplicate. Unmark it to change its status.",
	IsOriginal: "Other issues are duplicates of this one, so it can't be a duplicate itself.",
	NotAllowedHere: "That can't be changed here.",
	NotYourAccount: "This is someone's own account: only they can do that.",
	BlockingBothWays: "The other issue already blocks this one: two issues can't block each other.",
	Unavailable: "This couldn't be read just now. Try again in a moment.",
	NeedsApproval: "This waits for a person's approval.",
	NotInvited: "You haven't been invited to this workspace. Ask a member to invite this address.",
	LastPerson: "This is the workspace's last member, so they can't be removed.",
	Paused: "This agent is paused. Its person can resume it in kira; signing in again won't.",
	ReadOnlyAgent:
		"This agent may read and post messages, not change things. Its person can allow it in kira.",
	DefaultRetired: "The bot kira made for you is retired. Bring it back, or make another.",
	TooMany: "There are already as many of these as can be kept. Remove one first.",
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

/**
 * The HTTP status each refusal is answered with, wherever the board is asked
 * over plain HTTP rather than the RPC contract. One table: 401 for no
 * sign-in, 403 for who may, 404 for what isn't there, 400 for what was sent,
 * and 409 for a request that was fine but the record's state says no.
 */
export const REFUSAL_STATUS = {
	NotFound: 404,
	Archived: 409,
	Changed: 409,
	BadInput: 400,
	IdTaken: 409,
	PeopleOnly: 403,
	StampNotYours: 400,
	NotYours: 403,
	NotArchived: 409,
	HasChildren: 409,
	CannotUndo: 409,
	NameTaken: 409,
	Ambiguous: 409,
	SignedOut: 401,
	NotAMember: 403,
	IsDuplicate: 409,
	IsOriginal: 409,
	NotAllowedHere: 403,
	NotYourAccount: 403,
	BlockingBothWays: 409,
	Unavailable: 409,
	NeedsApproval: 403,
	Paused: 403,
	NotInvited: 403,
	LastPerson: 409,
	ReadOnlyAgent: 403,
	DefaultRetired: 409,
	TooMany: 409,
} satisfies { readonly [Tag in RefusalTag]: number }

/**
 * Asks the board, which answers or throws a refusal, as an Effect that
 * fails with the refusal. Anything else thrown is a fault in kira, not an
 * answer, and stays a defect.
 */
export const asking = <A>(work: () => A): Effect.Effect<A, Refused> =>
	Effect.suspend(() => {
		try {
			return Effect.succeed(work())
		} catch (error) {
			return isRefused(error) ? Effect.fail(error) : Effect.die(error)
		}
	})
