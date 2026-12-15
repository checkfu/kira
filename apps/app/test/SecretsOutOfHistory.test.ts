import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { Router } from "effect/ui"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { AppRoute } from "../src/routes.ts"
import { appLayer, opened, seeded, standInBrowser } from "./boardApp.ts"
import { BEA } from "./world.ts"

// Leaving a page writes what its parts held into the browser's history, where it outlives the tab's
// reload. A key or a secret typed and not yet sent must not be in it: Back opens its field empty.

beforeEach(standInBrowser)
afterEach(() => {
	vi.unstubAllGlobals()
})

const SECRET = "never-in-history-4d7a1c"

/** A browser's history, and every state written to it, as text. */
const watched = (url: string) => {
	const written: Array<string> = []
	const history = Router.memoryHistory(url)
	return {
		written,
		history: {
			...history,
			push: (to: string, state: unknown) => {
				written.push(JSON.stringify(state) ?? "")
				history.push(to, state)
			},
			replace: (to: string, state: unknown) => {
				written.push(JSON.stringify(state) ?? "")
				history.replace(to, state)
			},
		},
	}
}

describe("a key typed in Import and not yet sent", () => {
	it("is not in the browser's history: after Back and a reload its field is empty, and ready", async () => {
		const at = "/settings/import"
		const { history, written } = watched(at)
		const token = HtmlLocator.label("Token, for a private repository")
		await Effect.gen(function* () {
			const page = yield* opened
			const router = yield* Router.Router
			yield* page.click(HtmlLocator.role("radio", { name: "GitHub" }))
			yield* page.type(HtmlLocator.label("Repositories"), "acme/app")
			yield* page.type(token, SECRET)
			yield* router.push(AppRoute.Projects())
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(appLayer(at, { history })), Effect.runPromise)
		// Settings itself was written, so a key kept in it would be seen here
		assert.isTrue(written.some((state) => state.includes('"section":"import"')))
		assert.isFalse(written.some((state) => state.includes(SECRET)))
		// the tab again, on the entry that was left
		history.go(-1)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.expect(HtmlLocator.label("API key")).toHaveValue("")
			yield* page.click(HtmlLocator.role("radio", { name: "GitHub" }))
			yield* page.expect(token).toHaveValue("")
			yield* page.type(HtmlLocator.label("Repositories"), "acme/app")
			yield* page.click(HtmlLocator.role("button", { name: "Start" }))
			yield* TestHost.settle
			// it asks at once, and is answered: boardApp's server takes uploads alone, so it says no
			yield* page.expect(Locator.text("Couldn't reach the workspace")).toExist()
		}).pipe(Effect.scoped, Effect.provide(appLayer(at, { history })), Effect.runPromise)
	})
})

describe("a project's token and secret typed and not yet sent", () => {
	const typedAndLeft = async (opens: RegExp, field: string) => {
		const board = seeded()
		board.projects.edit(
			"p1",
			"repo",
			null,
			"https://github.com/acme/api",
			person(BEA, 30),
			"k-repo",
		)
		const at = "/project/p1"
		const { history, written } = watched(at)
		await Effect.gen(function* () {
			const page = yield* opened
			const router = yield* Router.Router
			yield* page.click(HtmlLocator.role("button", { name: opens }))
			yield* TestHost.settle
			yield* page.type(HtmlLocator.label(field), SECRET)
			yield* router.push(AppRoute.Projects())
			yield* TestHost.settle
			assert.isTrue(written.some((state) => state.includes("ProjectPage")))
			assert.isFalse(written.some((state) => state.includes(SECRET)))
		}).pipe(Effect.scoped, Effect.provide(appLayer(at, { board, history })), Effect.runPromise)
	}

	it("the repository's token is not in the browser's history", () =>
		typedAndLeft(/^Repository access/u, "Token"))

	it("a secret's value is not in the browser's history", () => typedAndLeft(/^Secrets/u, "Value"))
})
