import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Email } from "../Email.ts"
import { Session } from "../Session.middleware.ts"
import { Workspace, WORKSPACE } from "../Workspace.ts"
import { Member } from "./Member.aggregate.ts"

export const Person = Schema.Struct({ email: Email, name: Schema.String })
export type Person = typeof Person.Type

export class Directory extends Domain.View("Directory", {
	from: [Member],
	key: Workspace,
	middleware: [Session],
	keyOf: { Member: () => WORKSPACE },
	state: Schema.Struct({ people: Schema.Record(Email, Person) }),
	initial: { people: {} },
	evolve: {
		MemberJoined: (directory, event, { source }) => ({
			people: { ...directory.people, [source.id]: { email: source.id, name: event.name } },
		}),
	},
}) {}

export const DirectoryLive = Directory.toLayer(Effect.succeed(Effect.fn(function* () {})))
