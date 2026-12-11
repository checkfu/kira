import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { CurrentStamp } from "@kira/kit/Stamp"
import { Email } from "../Email.ts"
import { AgentId } from "./Agent.id.ts"
import {
	AgentConnect,
	AgentConnected,
	AgentDisconnect,
	AgentDisconnected,
	OnlyTheOwner,
} from "./AgentConnect.command.ts"

export const AgentState = Schema.Union([
	Schema.TaggedStruct("Absent", {}),
	Schema.TaggedStruct("Connected", { owner: Email }),
	Schema.TaggedStruct("Disconnected", { owner: Email }),
])
export type AgentState = typeof AgentState.Type

/** An external agent: an app a person connected over MCP. Kira does not run it. */
export class Agent extends Domain.Aggregate("Agent", {
	id: AgentId,
	state: AgentState,
	initial: { _tag: "Absent" },
	transitions: {
		TheOwnerNeverChanges: ({ before, after }) =>
			before._tag === "Absent" || (after._tag !== "Absent" && after.owner === before.owner),
		ADisconnectedAgentStaysDisconnected: ({ before, after }) =>
			before._tag !== "Disconnected" || after._tag === "Disconnected",
	},
	commands: [AgentConnect, AgentDisconnect],
	keyOf: (command) => command.agentId,
	decide: {
		AgentConnect: Effect.fn(function* (agent, command) {
			const stamp = yield* CurrentStamp
			if (stamp.kind !== "person" || stamp.by !== command.owner) {
				return yield* new OnlyTheOwner()
			}
			return agent._tag === "Absent"
				? [new AgentConnected({ owner: command.owner, client: command.client, stamp })]
				: []
		}),
		AgentDisconnect: Effect.fn(function* (agent) {
			const stamp = yield* CurrentStamp
			if (agent._tag === "Absent" || stamp.kind !== "person" || stamp.by !== agent.owner) {
				return yield* new OnlyTheOwner()
			}
			return agent._tag === "Connected" ? [new AgentDisconnected({ stamp })] : []
		}),
	},
	evolve: {
		AgentConnected: (_, event) => ({ _tag: "Connected" as const, owner: event.owner }),
		AgentDisconnected: (agent) =>
			agent._tag === "Connected" ? { _tag: "Disconnected" as const, owner: agent.owner } : agent,
	},
}) {}
