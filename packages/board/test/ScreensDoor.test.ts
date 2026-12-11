import { assert, describe, it } from "vitest"
import { FRAME_HEADERS, fromAnotherSite } from "../src/ScreensDoor.ts"

const URL_ = "https://kira.example/api/rpc"
const ask = (given: Partial<Parameters<typeof fromAnotherSite>[0]>) =>
	fromAnotherSite({ method: "POST", url: URL_, origin: null, site: null, upgrade: false, ...given })

describe("the screens door", () => {
	it("no page loads inside another site's frame", () => {
		assert.match(FRAME_HEADERS["Content-Security-Policy"], /frame-ancestors 'none'/u)
		assert.strictEqual(FRAME_HEADERS["X-Frame-Options"], "DENY")
	})

	it("a command is taken only from Kira's own page", () => {
		assert.isFalse(ask({ origin: "https://kira.example", site: "same-origin" }))
		assert.isFalse(ask({ origin: "https://kira.example" }))
		assert.isTrue(ask({ origin: "https://evil.example", site: "cross-site" }))
		assert.isTrue(ask({ origin: "https://evil.example" }))
		// another site on the same registrable domain is still another site
		assert.isTrue(ask({ origin: "https://kira.example", site: "same-site" }))
		assert.isTrue(ask({ origin: "http://kira.example" }))
		// a command that doesn't say where it came from is not taken
		assert.isTrue(ask({}))
		assert.isTrue(ask({ method: "PUT" }))
	})

	it("a read passes unless another site's page sent it; a socket must say it is ours", () => {
		assert.isFalse(ask({ method: "GET" }))
		assert.isFalse(ask({ method: "GET", site: "none" }))
		assert.isFalse(ask({ method: "GET", site: "same-origin" }))
		assert.isTrue(ask({ method: "GET", site: "cross-site" }))
		assert.isTrue(ask({ method: "GET", upgrade: true }))
		assert.isFalse(ask({ method: "GET", upgrade: true, origin: "https://kira.example" }))
		assert.isTrue(ask({ method: "GET", upgrade: true, origin: "https://evil.example" }))
	})
})
