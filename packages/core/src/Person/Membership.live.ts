import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { CurrentStamp } from "@kira/kit/Stamp"
import { Agent } from "../Agent/Agent.aggregate.ts"
import { AgentId } from "../Agent/Agent.id.ts"
import { Email } from "../Email.ts"
import { Unauthorized } from "../Session.middleware.ts"
import { Membership } from "./Membership.middleware.ts"
import { Person } from "./Person.aggregate.ts"

/**
 * The gate's check on every call: a person must be active; an agent must
 * still be connected, and the person it acts for still active.
 */
export const requireActive = Effect.gen(function* () {
	const stamp = yield* CurrentStamp
	if (stamp.kind === "agent") {
		const agent = yield* (yield* Agent).get(AgentId.make(stamp.by))
		if (agent._tag !== "Connected" || agent.owner !== stamp.for) {
			return yield* new Unauthorized()
		}
	}
	const person = yield* (yield* Person).get(Email.make(stamp.for ?? stamp.by))
	if (person._tag !== "Active") {
		return yield* new Unauthorized()
	}
})

export const MembershipLive = Layer.effect(
	Membership,
	Effect.gen(function* () {
		const people = yield* Person
		const agents = yield* Agent
		return (effect) =>
			requireActive.pipe(
				Effect.provideService(Person, people),
				Effect.provideService(Agent, agents),
				Effect.andThen(effect),
			)
	}),
)
