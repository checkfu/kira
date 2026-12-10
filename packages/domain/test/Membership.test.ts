import * as Domain from "@alchemy.run/domain"
import { assert, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import { Email } from "@kira/kernel/Email"
import { Kira, KiraHandlers } from "../src/Kira.model.ts"
import { JoinWorkspace } from "@kira/kernel/Member/JoinWorkspace.command"
import { Member } from "@kira/kernel/Member/Member.aggregate"
import { requireJoined } from "@kira/kernel/Member/Membership.middleware"

const ada = Email.make("ada@example.com")

const asAda = Effect.provideService(CurrentStamp, personOnScreen(ada))

it.effect("only someone who has joined gets past the gate", () =>
	Effect.gen(function* () {
		const before = yield* requireJoined.pipe(asAda, Effect.flip)
		assert.strictEqual(before._tag, "Unauthorized")
		yield* (yield* Member).send(new JoinWorkspace({ email: ada, name: "Ada" })).pipe(asAda)
		yield* requireJoined.pipe(asAda)
	}).pipe(
		Effect.provide(
			Kira.layer(KiraHandlers).pipe(
				Layer.provide(Domain.VaultTest),
				Layer.provide(Domain.InMemory),
			),
		),
	),
)
