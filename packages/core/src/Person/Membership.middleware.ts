import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as RpcMiddleware from "effect/rpc/RpcMiddleware"
import { CurrentStamp } from "@kira/kit/Stamp"
import { Email } from "../Email.ts"
import { Unauthorized } from "../Session.middleware.ts"
import { Person } from "./Person.aggregate.ts"

export class Membership extends RpcMiddleware.Service<Membership, { requires: CurrentStamp }>()(
	"Kira/Membership",
	{ error: Unauthorized },
) {}

export const requireActive = Effect.gen(function* () {
	const { by } = yield* CurrentStamp
	const person = yield* (yield* Person).get(Email.make(by))
	if (person._tag !== "Active") {
		return yield* new Unauthorized()
	}
})

export const MembershipLive = Layer.effect(
	Membership,
	Effect.gen(function* () {
		const people = yield* Person
		return (effect) =>
			requireActive.pipe(Effect.provideService(Person, people), Effect.andThen(effect))
	}),
)
