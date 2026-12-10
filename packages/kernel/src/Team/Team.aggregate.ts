import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Stamp } from "@kira/kit/Stamp"
import { TeamKey } from "./Team.id.ts"

export class IssueNumbered extends Domain.Event("IssueNumbered", {
	number: Schema.Int,
	stamp: Stamp,
}) {}

export class Team extends Domain.Aggregate("Team", {
	id: TeamKey,
	state: Schema.Struct({ lastNumber: Schema.Int }),
	initial: { lastNumber: 0 },
	invariants: {
		NumbersAreNeverNegative: (team) => team.lastNumber >= 0,
	},
	transitions: {
		NumbersOnlyGoUp: ({ before, after }) => after.lastNumber >= before.lastNumber,
	},
	events: [IssueNumbered],
	evolve: {
		IssueNumbered: (team, event) => ({ lastNumber: event.number }),
	},
}) {}
