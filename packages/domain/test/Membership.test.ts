import * as Domain from "@alchemy.run/domain"
import { assert, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import { Email } from "@kira/core/Email"
import { Kira, KiraHandlers } from "../src/Kira.model.ts"
import { JoinWorkspace, PersonName } from "@kira/core/Person/JoinWorkspace.command"
import { Membership, requireActive } from "@kira/core/Person/Membership.middleware"
import { OpenTexts } from "@kira/core/OpenTexts.query"
import { Person } from "@kira/core/Person/Person.aggregate"

const ada = Email.make("ada@example.com")

const asAda = Effect.provideService(CurrentStamp, personOnScreen(ada))

it.effect("only an active person gets past the gate", () =>
	Effect.gen(function* () {
		const before = yield* requireActive.pipe(asAda, Effect.flip)
		assert.strictEqual(before._tag, "Unauthorized")
		yield* (yield* Person)
			.send(new JoinWorkspace({ email: ada, name: PersonName.plain(ada, "Ada") }))
			.pipe(asAda)
		yield* requireActive.pipe(asAda)
	}).pipe(
		Effect.provide(
			Kira.layer(KiraHandlers).pipe(
				Layer.provide(Domain.VaultTest),
				Layer.provide(Domain.InMemory),
			),
		),
	),
)

const guarded = (middleware: ReadonlyArray<unknown>) => middleware.includes(Membership)

it("every command but joining, and opening text, needs an active person", () => {
	const commands = Kira.definitions.aggregates
		.flatMap((aggregate) => aggregate.definition.commands)
		.concat((Kira.definitions.decisions ?? []).map((decision) => decision.command))
	assert.deepStrictEqual(
		commands.filter((command) => !guarded(command.middleware)).map((command) => command.tag),
		["JoinWorkspace"],
	)
	assert.isTrue(guarded(OpenTexts.middleware))
})
