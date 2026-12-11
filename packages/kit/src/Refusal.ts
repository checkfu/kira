import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Identifier } from "./Identifier.ts"

/**
 * The refusals that mean the same in every app, the gate and the door. Each
 * one's description is the sentence a person or an agent is shown for it,
 * on the screens and at the door alike. An app defines a refusal of its own
 * only when none of these says what it means.
 */

/** The field does not hold what the command expected. Carries what is there. */
export class Changed extends Domain.Rejection(
	"Changed",
	{ found: Schema.NullOr(Schema.String) },
	{
		httpApiStatus: 409,
		description: "Someone changed this since you last read it, so nothing was saved.",
	},
) {}

/** The record, or something above it, is archived or purged (ArchivedIsFrozen). */
export class Archived extends Domain.Rejection(
	"Archived",
	{},
	{ httpApiStatus: 409, description: "This is archived. Restore it before changing it." },
) {}

/** The id is already used. It says nothing else about the record that has it. */
export class IdTaken extends Domain.Rejection(
	"IdTaken",
	{},
	{ httpApiStatus: 409, description: "That id is already taken." },
) {}

/** Another write held a record this command needs for too long. Try again, same id. */
export class Busy extends Domain.Rejection(
	"Busy",
	{},
	{ httpApiStatus: 503, description: "Kira was busy with this, so try again with the same id." },
) {}

/** Only a person on Kira's own screens, outside any session, can do this. */
export class PeopleOnly extends Domain.Rejection(
	"PeopleOnly",
	{},
	{ httpApiStatus: 403, description: "Only a person on Kira's own screens can do this." },
) {}

/** This agent may only post and suggest. */
export class ReadOnlyAgent extends Domain.Rejection(
	"ReadOnlyAgent",
	{},
	{ httpApiStatus: 403, description: "This agent may only post and suggest." },
) {}

/** Held for a person's yes. Carries the approval and a link to it. */
export class NeedsApproval extends Domain.Rejection(
	"NeedsApproval",
	{ approval: Identifier, link: Schema.String },
	{ httpApiStatus: 403, description: "This waits for a person to approve it." },
) {}

/** The policy of this outward action is off. */
export class Off extends Domain.Rejection(
	"Off",
	{},
	{ httpApiStatus: 403, description: "This action is turned off." },
) {}

/** The connection is a person's own account, and this session, run or person is not theirs. */
export class NotYourAccount extends Domain.Rejection(
	"NotYourAccount",
	{},
	{ httpApiStatus: 403, description: "That account belongs to someone else." },
) {}

/** This session belongs to a dry run, so nothing leaves Kira. */
export class DryRun extends Domain.Rejection(
	"DryRun",
	{},
	{ httpApiStatus: 403, description: "This is a dry run, so nothing leaves Kira." },
) {}

/** The home, the link or the command is not one this type allows. */
export class NotAllowedHere extends Domain.Rejection(
	"NotAllowedHere",
	{},
	{ httpApiStatus: 422, description: "That isn't allowed here." },
) {}

/** The record still holds other records, so it cannot be purged. */
export class HasChildren extends Domain.Rejection(
	"HasChildren",
	{},
	{ httpApiStatus: 409, description: "This still holds other records, so it can't be purged." },
) {}

/** The gate does not know who is calling. */
export class Unauthorized extends Domain.Rejection(
	"Unauthorized",
	{},
	{
		httpApiStatus: 401,
		description:
			"Kira doesn't know who you are: you're signed out, disconnected or not in this workspace.",
	},
) {}

/** The input tried to set a stamp field. */
export class StampNotYours extends Domain.Rejection(
	"StampNotYours",
	{},
	{ httpApiStatus: 400, description: "Kira records who made a change, so the input can't." },
) {}

/** The calling session has ended. */
export class SessionOver extends Domain.Rejection(
	"SessionOver",
	{},
	{ httpApiStatus: 403, description: "This session has ended." },
) {}

/** No such record. */
export class NotFound extends Domain.Rejection(
	"NotFound",
	{},
	{ httpApiStatus: 404, description: "That doesn't exist." },
) {}

/** Every refusal the kit has, in the order the spec lists them. */
export const refusals = [
	Changed,
	Archived,
	IdTaken,
	Busy,
	PeopleOnly,
	ReadOnlyAgent,
	NeedsApproval,
	Off,
	NotYourAccount,
	DryRun,
	NotAllowedHere,
	HasChildren,
	Unauthorized,
	StampNotYours,
	SessionOver,
	NotFound,
] as const

/** The sentence a refusal class is shown with: its description, if it has a tag and one. */
const wordsOf = (refusal: unknown): readonly [string, string] | undefined => {
	if (typeof refusal !== "function" || !("tag" in refusal) || !("annotations" in refusal)) {
		return undefined
	}
	const { tag, annotations } = refusal
	const words =
		typeof annotations === "object" && annotations !== null && "description" in annotations
			? annotations.description
			: undefined
	return typeof tag === "string" && typeof words === "string" ? [tag, words] : undefined
}

/** Each refusal's sentence, by its tag, for the refusal classes given. */
export const wordsOver = (all: ReadonlyArray<unknown>) =>
	new Map(
		all.flatMap((refusal) => {
			const entry = wordsOf(refusal)
			return entry === undefined ? [] : [entry]
		}),
	)
