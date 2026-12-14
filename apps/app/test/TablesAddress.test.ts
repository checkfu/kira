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
})
