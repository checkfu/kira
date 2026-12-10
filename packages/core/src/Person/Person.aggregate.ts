import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { CurrentStamp } from "@kira/kit/Stamp"
import { Email } from "../Email.ts"
import { JoinWorkspace, NotYou, PersonJoined } from "./JoinWorkspace.command.ts"

const PersonState = Schema.Union([
	Schema.TaggedStruct("Absent", {}),
	Schema.TaggedStruct("Active", {}),
])

export class Person extends Domain.Aggregate("Person", {
	id: Email,
	state: PersonState,
	initial: { _tag: "Absent" },
	transitions: {
		APersonStaysActive: ({ before, after }) => before._tag === "Absent" || after._tag === "Active",
	},
	commands: [JoinWorkspace],
	keyOf: (command) => command.email,
	decide: {
		JoinWorkspace: Effect.fn(function* (person, command) {
			const stamp = yield* CurrentStamp
			if (stamp.by !== command.email) {
				return yield* new NotYou()
			}
			return person._tag === "Active" ? [] : [new PersonJoined({ name: command.name, stamp })]
		}),
	},
	evolve: {
		PersonJoined: () => ({ _tag: "Active" as const }),
	},
}) {}
