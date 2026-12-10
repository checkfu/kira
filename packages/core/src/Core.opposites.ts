import { cannotBeUndone, undoneBy } from "@kira/kit/Opposite"
import type { Opposites } from "@kira/kit/Opposite"
import { AgentDisconnect } from "./Agent/AgentConnect.command.ts"
import type { AgentConnected, AgentDisconnected } from "./Agent/AgentConnect.command.ts"
import { AgentId } from "./Agent/Agent.id.ts"
import type { NumberTaken } from "./Counter/Counter.aggregate.ts"
import type { PersonJoined } from "./Person/JoinWorkspace.command.ts"

export const CoreOpposites = {
	NumberTaken: cannotBeUndone("A number taken stays taken: it is never reused, even after archive"),
	PersonJoined: cannotBeUndone("Remove the person instead, once RemovePerson is built"),
	AgentConnected: undoneBy(
		(_: AgentConnected, agent) => new AgentDisconnect({ agentId: AgentId.make(agent) }),
	),
	AgentDisconnected: cannotBeUndone("Its sign-in is gone: the person signs the app in again"),
} satisfies Opposites<NumberTaken | PersonJoined | AgentConnected | AgentDisconnected>
