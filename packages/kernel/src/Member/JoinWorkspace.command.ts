import { Stamp } from "@kira/kit/Stamp"
import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Email } from "../Email.ts"
import { Session } from "../Session.middleware.ts"

export class NotYou extends Domain.Rejection("NotYou", {}, { httpApiStatus: 403 }) {}

export class MemberJoined extends Domain.Event("MemberJoined", {
	name: Schema.String,
	stamp: Stamp,
}) {}

export class JoinWorkspace extends Domain.Command("JoinWorkspace", {
	middleware: [Session],
	input: { email: Email, name: Schema.String.check(Schema.isTrimmed(), Schema.isMinLength(1)) },
	events: [MemberJoined],
	rejects: [NotYou],
}) {}
