import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as RpcMiddleware from "effect/rpc/RpcMiddleware"
import { CurrentStamp } from "@kira/kit/Stamp"
import { Email } from "../Email.ts"
import { Unauthorized } from "../Session.middleware.ts"
import { Member } from "./Member.aggregate.ts"

export class Membership extends RpcMiddleware.Service<Membership, { requires: CurrentStamp }>()(
	"Kira/Membership",
	{ error: Unauthorized },
) {}

export const requireJoined = Effect.gen(function* () {
	const { by } = yield* CurrentStamp
	const member = yield* (yield* Member).get(Email.make(by))
	if (member._tag !== "Joined") {
		return yield* new Unauthorized()
	}
})

export const MembershipLive = Layer.effect(
	Membership,
	Effect.gen(function* () {
		const members = yield* Member
		return (effect) =>
			requireJoined.pipe(Effect.provideService(Member, members), Effect.andThen(effect))
	}),
)
