import { Option } from "effect"
import { assert, describe, it } from "vitest"
import { AppRoute } from "../src/routes.ts"

// Pages of Code's that are gone, and the addresses a person may still have
// saved of them: each opens Code, or the page that took its place.

const landsOn = (url: string) =>
	Option.match(AppRoute.resolve(url), {
		onNone: () => "nowhere",
		onSome: (found) => `${AppRoute.print(found.route)}${found.redirected ? " (redirected)" : ""}`,
	})

describe("the old addresses of pages Code no longer has", () => {
	it("the reviews page's address opens the open pull requests", () => {
		assert.strictEqual(landsOn("/code/reviews"), "/code/pulls (redirected)")
		assert.strictEqual(landsOn("/code"), "/code")
	})

	it("a project's address from when Code called it a workspace opens the project", () => {
		assert.strictEqual(landsOn("/code/w/p1"), "/code/p/p1 (redirected)")
		assert.strictEqual(landsOn("/code/p/p1"), "/code/p/p1")
	})

	it("the errors' and the deploys' addresses open Code", () => {
		assert.strictEqual(landsOn("/errors"), "/code (redirected)")
		assert.strictEqual(landsOn("/deploys"), "/code (redirected)")
		assert.strictEqual(landsOn("/error/err_1"), "/code (redirected)")
	})
})
