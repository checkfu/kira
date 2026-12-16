import { Option } from "effect"
import { assert, describe, it } from "vitest"
import { AppRoute } from "../src/routes.ts"

// Reviews (the pull requests waiting on a person) is no page of Code's: its old
// address opens Code.

const landsOn = (url: string) =>
	Option.match(AppRoute.resolve(url), {
		onNone: () => "nowhere",
		onSome: (found) => `${AppRoute.print(found.route)}${found.redirected ? " (redirected)" : ""}`,
	})

describe("the reviews page's old address", () => {
	it("opens Code", () => {
		assert.strictEqual(landsOn("/code/reviews"), "/code (redirected)")
		assert.strictEqual(landsOn("/code"), "/code")
	})
})
