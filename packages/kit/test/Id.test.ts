import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Id from "../src/Id.ts"

const twice = <A>(make: () => Effect.Effect<A>) => Effect.all([make(), make()])

describe("ids", () => {
	it("a picked id is new each time and reads back its type", () => {
		const [a, b] = [Id.picked("task"), Id.picked("task")]
		expect(a).not.toEqual(b)
		expect(Id.typeOf(a)).toBe("task")
		expect(a).toMatch(/^task_[0-9a-f]{32}$/u)
	})

	const rows: ReadonlyArray<
		readonly [string, () => Effect.Effect<string>, () => Effect.Effect<string>]
	> = [
		["person", () => Id.person("Ann@Example.com "), () => Id.person("bo@example.com")],
		["contact", () => Id.contact("ann@example.com"), () => Id.contact("bo@example.com")],
		["session", () => Id.session("event_1", "agent_1"), () => Id.session("event_1", "agent_2")],
		[
			"session",
			() => Id.externalSession("agent_1", "2026-12-11"),
			() => Id.externalSession("agent_1", "2026-12-12"),
		],
		["approval", () => Id.approval("command_1"), () => Id.approval("command_2")],
		[
			"link",
			() => Id.link("task_1", "blocks", "task_2"),
			() => Id.link("task_2", "blocks", "task_1"),
		],
		["notice", () => Id.notice("event_1", "person_1"), () => Id.notice("event_1", "person_2")],
		["undo", () => Id.undoLine("event_1"), () => Id.undoLine("event_2")],
		[
			"text",
			() => Id.textReference("task_1", "description"),
			() => Id.textReference("task_1", "title"),
		],
		[
			"task",
			() => Id.fromAgentKey("task", "agent_1", "k"),
			() => Id.fromAgentKey("task", "agent_2", "k"),
		],
	]

	for (const [type, make, other] of rows) {
		it.effect(
			`a ${type} id: same inputs, same id; other inputs, another; the type reads back`,
			() =>
				Effect.gen(function* () {
					const [a, b] = yield* twice(make)
					expect(a).toBe(b)
					expect(Id.typeOf(a)).toBe(type)
					expect(yield* other()).not.toBe(a)
				}),
		)
	}

	it("a person is the same however their address is written", () =>
		Effect.runPromise(
			Effect.map(
				Effect.all([Id.person("Ann@Example.com"), Id.person(" ann@example.com")]),
				([a, b]) => expect(a).toBe(b),
			),
		))

	it.effect("parts never run into each other", () =>
		Effect.gen(function* () {
			expect(yield* Id.workedOut("x", "a|b", "c")).not.toBe(yield* Id.workedOut("x", "a", "b|c"))
		}),
	)

	it("an imported id names its source and its id there", () => {
		expect(Id.imported("task", "kira", "12")).toBe("task_kira_12")
		expect(Id.typeOf(Id.imported("project", "other kira", "a/b"))).toBe("project")
	})
})
