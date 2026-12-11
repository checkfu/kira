import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Email } from "../Email.ts"
import { Session } from "../Session.middleware.ts"
import { Workspace, WORKSPACE } from "../Workspace.ts"
import { Agent } from "./Agent.aggregate.ts"
import { AgentId } from "./Agent.id.ts"
import { AgentClient } from "./AgentConnect.command.ts"

/** An external agent someone connected: what the app calls itself, and whom it acts for. */
export const AgentEntry = Schema.Struct({
	client: AgentClient,
	owner: Email,
	connected: Schema.Boolean,
})
export type AgentEntry = typeof AgentEntry.Type

/** Every agent connected to the workspace, so the screens can name what they did. */
export class Agents extends Domain.View("Agents", {
	from: [Agent],
	key: Workspace,
	middleware: [Session],
	keyOf: { Agent: () => WORKSPACE },
	state: Schema.Struct({ agents: Schema.Record(AgentId, AgentEntry) }),
	initial: { agents: {} },
	evolve: {
		AgentConnected: ({ agents }, event, { source }) => ({
			agents: {
				...agents,
				[source.id]: { client: event.client, owner: event.owner, connected: true },
			},
		}),
		AgentDisconnected: ({ agents }, _, { source }) => {
			const agent = agents[source.id]
			return {
				agents:
					agent === undefined ? agents : { ...agents, [source.id]: { ...agent, connected: false } },
			}
		},
	},
}) {}

export const AgentsLive = Agents.toLayer(Effect.succeed(Effect.fn(function* () {})))
