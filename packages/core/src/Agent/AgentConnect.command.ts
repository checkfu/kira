import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Stamp } from "@kira/kit/Stamp"
import { Email } from "../Email.ts"
import { Membership } from "../Person/Membership.middleware.ts"
import { Session } from "../Session.middleware.ts"
import { AgentId } from "./Agent.id.ts"

/** What the connecting app calls itself. Chosen by the app, so stored as text, by reference. */
export const AgentClient = Domain.Sealed(Schema.String)
export type AgentClient = typeof AgentClient.Type

/** Only a person, for themselves, connects or disconnects an agent: never an agent. */
export class OnlyTheOwner extends Domain.Rejection(
	"OnlyTheOwner",
	{},
	{
		httpApiStatus: 403,
		description: "Only the person an agent works for can connect or disconnect it.",
	},
) {}

export class AgentConnected extends Domain.Event("AgentConnected", {
	owner: Email,
	client: AgentClient,
	stamp: Stamp,
}) {}

export class AgentDisconnected extends Domain.Event("AgentDisconnected", { stamp: Stamp }) {}

/** A person lets an app act for them, on the consent page. Each sign-in is its own agent. */
export class AgentConnect extends Domain.Command("AgentConnect", {
	middleware: [Session, Membership],
	input: { agentId: AgentId, owner: Email, client: AgentClient },
	events: [AgentConnected],
	rejects: [OnlyTheOwner],
}) {}

/** The person takes the app's access away. Its next call is refused. */
export class AgentDisconnect extends Domain.Command("AgentDisconnect", {
	middleware: [Session, Membership],
	input: { agentId: AgentId },
	events: [AgentDisconnected],
	rejects: [OnlyTheOwner],
}) {}
