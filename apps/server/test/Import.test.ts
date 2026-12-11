import * as Domain from "@alchemy.run/domain"
import { assert, it } from "@effect/vitest"
import { Email } from "@kira/core/Email"
import { JoinWorkspace, PersonName } from "@kira/core/Person/JoinWorkspace.command"
import { MembershipLive } from "@kira/core/Person/Membership.live"
import { Person } from "@kira/core/Person/Person.aggregate"
import { ACTOR_HEADER, AGENT_HEADER } from "@kira/core/Session.middleware"
import { Unauthorized } from "@kira/kit/Refusal"
import { Kira, KiraInMemory } from "@kira/domain/Kira.model"
import { CurrentStamp, importedBy, personOnScreen } from "@kira/kit/Stamp"
import { TextStoreInMemory, TextVault } from "@kira/kit/Text"
import { Task } from "@kira/tasks/Task.aggregate"
import { TaskId } from "@kira/tasks/Task.id"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import { importStampOf, makeImport } from "../src/Import.ts"
import { SessionLive } from "../src/Session.ts"

const ada = Email.make("ada@example.com")

const KiraTest = Layer.mergeAll(SessionLive, MembershipLive).pipe(
	Layer.provideMerge(Kira.layer(KiraInMemory)),
	Layer.provideMerge(TextVault),
	Layer.provide(TextStoreInMemory),
	Layer.provide(Domain.VaultTest),
	Layer.provide(Domain.InMemory),
)

it.effect("an import is stamped with the person who sends it and the import door", () =>
	Effect.gen(function* () {
		const stamp = yield* importStampOf(Headers.fromInput({ [ACTOR_HEADER]: ada }))
		assert.deepStrictEqual(stamp, importedBy(ada))
		const byAgent = yield* Effect.flip(
			importStampOf(Headers.fromInput({ [ACTOR_HEADER]: ada, [AGENT_HEADER]: "agent_1" })),
		)
		assert.instanceOf(byAgent, Unauthorized)
		assert.instanceOf(yield* Effect.flip(importStampOf(Headers.empty)), Unauthorized)
	}),
)

it.effect("an imported task comes in through the import door", () =>
	Effect.gen(function* () {
		const kira = yield* Layer.build(KiraTest)
		yield* Effect.gen(function* () {
			yield* (yield* Person)
				.send(new JoinWorkspace({ email: ada, name: PersonName.plain(ada, "Ada") }))
				.pipe(Effect.provideService(CurrentStamp, personOnScreen(ada)))
			const route = (yield* makeImport)("/api/import/kira", "POST")
			assert.isTrue(Option.isSome(route))
			const body = {
				projects: [],
				tasks: [
					{
						number: 1,
						title: "Add search",
						description: "",
						status: "backlog",
						priority: "none",
						assignee: null,
						project: null,
						archived: false,
						author: ada,
						filedAt: "2026-01-02T03:04:05Z",
					},
				],
			}
			const request = new Request("http://kira.test/api/import/kira", {
				method: "POST",
				headers: { [ACTOR_HEADER]: ada, "content-type": "application/json" },
				body: JSON.stringify(body),
			})
			const response = yield* Option.getOrThrow(route).pipe(
				Effect.provideService(
					HttpServerRequest.HttpServerRequest,
					HttpServerRequest.fromWeb(request),
				),
			)
			const answer = yield* Effect.promise(() => HttpServerResponse.toWeb(response).json())
			assert.deepStrictEqual(answer, { added: 1, skipped: 0, failed: [] })
			const task = yield* (yield* Task).get(TaskId.make("task_kira_1"))
			assert.strictEqual(task._tag, "Live")
		}).pipe(Effect.provide(kira))
	}),
)
