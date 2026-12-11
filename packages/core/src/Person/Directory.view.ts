import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Email } from "../Email.ts"
import { Session } from "../Session.middleware.ts"
import { Workspace, WORKSPACE } from "../Workspace.ts"
import { PersonName } from "./JoinWorkspace.command.ts"
import { Person } from "./Person.aggregate.ts"

export const DirectoryEntry = Schema.Struct({ email: Email, name: PersonName })
export type DirectoryEntry = typeof DirectoryEntry.Type

export class Directory extends Domain.View("Directory", {
	from: [Person],
	// 1: reads Person, which was Member.
	version: 1,
	key: Workspace,
	middleware: [Session],
	keyOf: { Person: () => WORKSPACE },
	state: Schema.Struct({ people: Schema.Record(Email, DirectoryEntry) }),
	initial: { people: {} },
	evolve: {
		PersonJoined: (directory, event, { source }) => ({
			people: { ...directory.people, [source.id]: { email: source.id, name: event.name } },
		}),
	},
}) {}

export const DirectoryLive = Directory.toLayer(Effect.succeed(Effect.fn(function* () {})))
