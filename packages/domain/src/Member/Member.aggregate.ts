import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { CurrentStamp } from "@kira/kit/Stamp"
import { Email } from "../Email.ts"
import { JoinWorkspace, MemberJoined, NotYou } from "./JoinWorkspace.command.ts"

const MemberState = Schema.Union([
	Schema.TaggedStruct("Absent", {}),
	Schema.TaggedStruct("Joined", { name: Schema.String }),
])

export class Member extends Domain.Aggregate("Member", {
	id: Email,
	state: MemberState,
	initial: { _tag: "Absent" },
	transitions: {
		AMemberStaysJoined: ({ before, after }) => before._tag === "Absent" || after._tag === "Joined",
	},
	commands: [JoinWorkspace],
	keyOf: (command) => command.email,
	decide: {
		JoinWorkspace: Effect.fn(function* (member, command) {
			const stamp = yield* CurrentStamp
			if (stamp.by !== command.email) {
				return yield* new NotYou()
			}
			return member._tag === "Joined" ? [] : [new MemberJoined({ name: command.name, stamp })]
		}),
	},
	evolve: {
		MemberJoined: (_, event) => ({ _tag: "Joined" as const, name: event.name }),
	},
}) {}
