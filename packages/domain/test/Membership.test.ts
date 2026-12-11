import * as Domain from "@alchemy.run/domain"
import { assert, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { CurrentStamp, externalAtDoor, personOnScreen } from "@kira/kit/Stamp"
import { AgentClient, AgentConnect, AgentDisconnect } from "@kira/core/Agent/AgentConnect.command"
import { Agent } from "@kira/core/Agent/Agent.aggregate"
import { AgentId } from "@kira/core/Agent/Agent.id"
import { Email } from "@kira/core/Email"
import { Kira, KiraInMemory } from "../src/Kira.model.ts"
import { JoinWorkspace, PersonName } from "@kira/core/Person/JoinWorkspace.command"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { requireActive } from "@kira/core/Person/Membership.live"
import { OpenTexts } from "@kira/core/OpenTexts.query"
import { Person } from "@kira/core/Person/Person.aggregate"

const ada = Email.make("ada@example.com")

const asAda = Effect.provideService(CurrentStamp, personOnScreen(ada))
const agent = AgentId.make("agent-1")
const asAdasAgent = Effect.provideService(CurrentStamp, externalAtDoor(agent, ada, "2026-12-10"))
const asSomeonesAgent = Effect.provideService(
	CurrentStamp,
	externalAtDoor(agent, "grace@example.com", "2026-12-10"),
)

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
			Kira.layer(KiraInMemory).pipe(
				Layer.provide(Domain.VaultTest),
				Layer.provide(Domain.InMemory),
			),
		),
	),
)

const guarded = (middleware: ReadonlyArray<unknown>) => middleware.includes(Membership)

it.effect("an agent gets past the gate only while it is connected, for its own person", () =>
	Effect.gen(function* () {
		yield* (yield* Person)
			.send(new JoinWorkspace({ email: ada, name: PersonName.plain(ada, "Ada") }))
			.pipe(asAda)
		assert.strictEqual((yield* requireActive.pipe(asAdasAgent, Effect.flip))._tag, "Unauthorized")
		const agents = yield* Agent
		const refused = yield* agents
			.send(
				new AgentConnect({
					agentId: agent,
					owner: ada,
					client: AgentClient.plain(agent, "Claude"),
				}),
			)
			.pipe(asAdasAgent, Effect.flip)
		assert.strictEqual(refused._tag, "OnlyTheOwner")
		yield* agents
			.send(
				new AgentConnect({
					agentId: agent,
					owner: ada,
					client: AgentClient.plain(agent, "Claude"),
				}),
			)
			.pipe(asAda)
		yield* requireActive.pipe(asAdasAgent)
		assert.strictEqual(
			(yield* requireActive.pipe(asSomeonesAgent, Effect.flip))._tag,
			"Unauthorized",
		)
		yield* agents.send(new AgentDisconnect({ agentId: agent })).pipe(asAda)
		assert.strictEqual((yield* requireActive.pipe(asAdasAgent, Effect.flip))._tag, "Unauthorized")
	}).pipe(
		Effect.provide(
			Kira.layer(KiraInMemory).pipe(
				Layer.provide(Domain.VaultTest),
				Layer.provide(Domain.InMemory),
			),
		),
	),
)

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
