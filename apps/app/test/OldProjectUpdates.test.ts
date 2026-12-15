import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { eventChoices } from "../src/AutomationEventPick.ts"
import { formOf } from "../src/AutomationForm.ts"
import { commandSaid } from "../src/bots/CallWords.ts"
import { projectViewOf } from "../src/ProjectDisplay.ts"
import { appLayer, opened, seeded, standInBrowser } from "./boardApp.ts"
import { BEA } from "./world.ts"

// Projects had updates once. What a browser, a chat or an automation kept from then still works:
// an address opens the project, a favorite goes to its Overview, and old words are still said.

describe("what is kept from when a project had updates", () => {
	const kept = new Map<string, string>()
	beforeEach(() => {
		standInBrowser()
		kept.clear()
		vi.stubGlobal("localStorage", {
			getItem: (key: string) => kept.get(key) ?? null,
			setItem: (key: string, value: string) => {
				kept.set(key, value)
			},
			removeItem: (key: string) => {
				kept.delete(key)
			},
		})
	})
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it("opens the project's Overview at an updates address, with no Updates tab", async () => {
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.expect(HtmlLocator.label("Project name")).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Overview" }))
				.toHaveAttribute("aria-current", "page")
			yield* page.expect(HtmlLocator.role("link", { name: "Updates" })).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer("/project/p1/updates?write=on", { board: seeded() })),
			Effect.runPromise,
		)
	})

	it("sends a favorite last open on Updates to the Overview, and keeps the other projects' tabs", async () => {
		kept.set("project-tabs", JSON.stringify({ p1: "updates", p2: "docs" }))
		const board = seeded()
		board.projects.create({ id: "p2", title: "Later" }, person(BEA, 29), "later")
		board.stars.star("project", "p1", person(BEA, 30))
		board.stars.star("project", "p2", person(BEA, 31))
		const starred = (name: RegExp) =>
			Locator.inside(
				HtmlLocator.role("region", { name: "Favorites", hidden: true }),
				HtmlLocator.role("link", { name, hidden: true }),
			)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.expect(starred(/Launch/u)).toHaveAttribute("href", "/project/p1")
			yield* page.expect(starred(/Later/u)).toHaveAttribute("href", "/project/p2/docs")
		}).pipe(Effect.scoped, Effect.provide(appLayer("/projects", { board })), Effect.runPromise)
	})

	it("groups a list kept grouped by Health by status again", () => {
		const view = projectViewOf({
			grouping: "health",
			subGrouping: "health",
			ordering: null,
			emptyGroups: false,
		})
		assert.strictEqual(view.groupBy, "status")
		assert.notProperty(view, "subGroupBy")
	})

	it("says what a bot's old call did", () => {
		assert.strictEqual(commandSaid("ProjectPostUpdate"), "Posting a project update")
	})

	it("shows the event an automation was saved with, and offers it to no other", () => {
		const choicesOn = (on: "update" | "project") => {
			const read = formOf({
				trigger: { kind: "event", on, when: { kind: "created" } },
				start: "look",
				steps: { look: { kind: "agent", prompt: "Look at it.", next: null } },
				bot: `agent_${"c".repeat(32)}`,
				budget: 25,
			})
			return "form" in read
				? eventChoices(read.form.trigger).map(([, words]) => words)
				: assert.fail(read.why)
		}
		const gone = "A project update is posted (no longer happens)"
		assert.strictEqual(choicesOn("update")[0], gone)
		assert.isFalse(choicesOn("project").some((words) => words.includes("update")))
	})
})
