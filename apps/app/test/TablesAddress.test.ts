import { Option } from "effect"
import { assert, describe, it } from "vitest"
import { AppRoute } from "../src/routes.ts"

// Tables live with the docs, in the Docs sidebar. A person who types /tables lands there, not on
// "Page not found".

describe("the address a person would guess for tables", () => {
	it("goes to the docs, where the tables are listed", () => {
		const found = Option.getOrUndefined(AppRoute.resolve("/tables"))
		assert.strictEqual(found === undefined ? "nowhere" : AppRoute.print(found.route), "/docs")
		assert.isTrue(found?.redirected)
	})

	it("goes to the list of issues for /issues", () => {
		const found = Option.getOrUndefined(AppRoute.resolve("/issues"))
		assert.strictEqual(found === undefined ? "nowhere" : AppRoute.print(found.route), "/")
		assert.isTrue(found?.redirected)
	})

	it.each([
		"view=board&cycle=spring&status=todo&title=fix%20it",
		"status=done&view=bad&other=unused",
		"status=done&cycle=spring&cycle=fall",
	])("keeps the same valid filters as the list for /issues?%s", (query) => {
		const alias = Option.getOrThrow(AppRoute.resolve(`/issues?${query}`))
		const direct = Option.getOrThrow(AppRoute.resolve(`/?${query}`))
		assert.isTrue(alias.redirected)
		assert.strictEqual(AppRoute.print(alias.route), AppRoute.print(direct.route))
		if (alias.route._tag !== "Issues" || direct.route._tag !== "Issues") {
			assert.fail("Expected the issue list")
		}
		assert.deepStrictEqual(alias.route.search, direct.route.search)
	})

	it.each([
		["/code/reviews?show=review", "/code/pulls?show=review"],
		["/views?show=dashboards", "/dashboards?show=dashboards"],
		["/code/reviews?show=unknown", "/code/pulls"],
		["/views?show=unknown", "/dashboards"],
	])("keeps the selected tab at %s", (alias, expected) => {
		const found = Option.getOrThrow(AppRoute.resolve(alias))
		assert.isTrue(found.redirected)
		assert.strictEqual(AppRoute.print(found.route), expected)
	})

	// SEEN in a walk (KIR-1254): /views went to /dashboards and drew nothing. Its redirect gave the
	// Dashboards route no search once the route had one (KIR-1152), so it was a value no page reads.
	// Each old address lands on a route that is the same as opening the address it prints.
	it("lands every old address on the route its printed address opens", () => {
		const old = [
			"/tables",
			"/code/reviews",
			"/errors",
			"/deploys",
			"/error/e1",
			"/views",
			"/issues",
			"/agents",
			"/bots/session/b1/2026-12-01",
			"/agents/session/b1/2026-12-01",
			"/bots/refused",
			"/agents/refused",
			"/agents/skills",
			"/bots/groups",
			"/agents/groups",
			"/bots/connected",
			"/agents/connected",
			"/bots/connectors",
			"/code/w/p1",
			"/agents/connections",
			"/agents/changes/ada%40example.com/1",
			"/agents/import/i1",
			"/inbox/all",
			"/inbox/all/n1",
			"/inbox/all/approval/a1",
		]
		// what a route declares of its address: a redirect to it gives each part it declares
		const declared = new Map<string, { readonly params: object; readonly search: object }>(
			Object.entries(AppRoute.routes),
		)
		for (const address of old) {
			const found = Option.getOrUndefined(AppRoute.resolve(address))
			assert.isTrue(found?.redirected, address)
			const route = found?.route
			const printed = route === undefined ? "" : AppRoute.print(route)
			const opened = Option.getOrUndefined(AppRoute.resolve(printed))?.route
			const of = declared.get(route?._tag ?? "")
			const given = new Map(Object.entries(route ?? {}))
			const asked = new Map(Object.entries(opened ?? {}))
			const parts = (["params", "search"] as const).filter(
				(part) => Object.keys(of?.[part] ?? {}).length > 0,
			)
			for (const part of parts) {
				assert.deepStrictEqual(given.get(part), asked.get(part), `${address} → ${printed}: ${part}`)
			}
		}
	})
})
