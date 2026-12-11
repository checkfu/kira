import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Stamp } from "@kira/kit/Stamp"
import { Email } from "../Email.ts"
import { Session } from "../Session.middleware.ts"

/** A person's name, in their own words: stored in the text database, by reference. */
export const PersonName = Domain.Sealed(
	Schema.String.check(Schema.isTrimmed(), Schema.isMinLength(1)),
)
export type PersonName = typeof PersonName.Type

/** A person joins only as themselves. */
export class NotYou extends Domain.Rejection(
	"NotYou",
	{},
	{ httpApiStatus: 403, description: "You can only join the workspace as yourself." },
) {}

export class PersonJoined extends Domain.Event("PersonJoined", {
	name: PersonName,
	stamp: Stamp,
}) {}

/** Join the workspace as yourself, at your first sign-in. Until invites are built, anyone signed in may. */
export class JoinWorkspace extends Domain.Command("JoinWorkspace", {
	middleware: [Session],
	input: { email: Email, name: PersonName },
	events: [PersonJoined],
	rejects: [NotYou],
}) {}
