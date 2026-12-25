import { Command, Router } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { describe, it } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { CodeHome } from "../src/CodeHomePage.ts"
import { StartSession, StartSessionEvents } from "../src/CodeStart.ts"
import { AppRoute } from "../src/routes.ts"

// Code's home around its start: where a started session takes the person, and
// what the page says of the project picked.

const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))
const start = () =>
	Effect.map(HtmlScene.make(CodeHome, { project: null, from: null }), (s) => s.loaded("people", []))

/** A project as the board lists it. */
const launch = () => {
	const board = makeBoard(memory())
	board.projects.create({ id: "p1", title: "Launch" }, person("bea@example.com", 1), "k1")
	return board.projects.list({}, { take: 1 }).entries
}

describe("Code's home", () => {
	it("takes the person to the session its start made", () => {
		scene((s) => {
			s.loaded("projects", [])
				.loaded("sessions", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: true, canKeepKeys: true }, providers: [] })
				.loaded("machines", [])
				.loaded("me", { email: "bea@example.com", name: "Bea", prefix: "KIR" })
				.loaded("pulls", { pulls: [], seen: 0 })
				.childEmit(StartSession, "start", StartSessionEvents.Started({ id: "code_1" }))
				.expectExact(
					Router.push(AppRoute, AppRoute.CodeSession({ params: { id: "code_1" } })).pipe(
						Command.as("there"),
					),
				)
				.resolve(Router.Push, "navigated")
		})
	})

	it("has the page bar every Code page has, naming it; the question is the start field's own", () => {
		scene((s) => {
			s.loaded("projects", [])
				.loaded("sessions", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: true, canKeepKeys: true }, providers: [] })
				.loaded("machines", [])
				.loaded("me", { email: "bea@example.com", name: "Bea", prefix: "KIR" })
				.loaded("pulls", { pulls: [], seen: 0 })
				.expect(HtmlLocator.role("heading", { name: "New session", level: 1 }))
				.toExist()
				.expect(HtmlLocator.role("heading", { name: "What should we build?", level: 2 }))
				.toExist()
		})
	})

	it("asks what to build in the project picked", () => {
		scene((s) => {
			s.loaded("projects", launch())
				.loaded("sessions", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: true, canKeepKeys: true }, providers: [] })
				.loaded("machines", [])
				.loaded("me", { email: "bea@example.com", name: "Bea", prefix: "KIR" })
				.loaded("pulls", { pulls: [], seen: 0 })
				.expect(Locator.text("What should we build?"))
				.toExist()
				.childEmit(StartSession, "start", StartSessionEvents.PickedProject({ project: "p1" }))
				.expect(Locator.text("What should we build in Launch?"))
				.toExist()
		})
	})
})
