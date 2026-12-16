import { assert, describe, it } from "vitest"
import { LEAVING_BODY_MOST, leavingFetch } from "../src/LeavingFetch.ts"

// A page that is hidden is the last moment a request can count on: a closed tab ends the page, and
// a request still on its way is dropped with it unless it was sent to outlive the page (keepalive).

const sentBy = (hidden: boolean) => {
	const seen: Array<RequestInit | undefined> = []
	const fetched = leavingFetch(
		(_input, init) => {
			seen.push(init)
			return Promise.resolve(new Response("{}"))
		},
		() => hidden,
	)
	return { seen, fetched }
}

describe("a request sent as the page is hidden", () => {
	it("outlives the page", async () => {
		const { seen, fetched } = sentBy(true)
		await fetched("/api/rpc", { method: "POST", body: '{"words":"typed"}' })
		assert.isTrue(seen[0]?.keepalive)
		assert.strictEqual(seen[0]?.method, "POST")
		assert.strictEqual(seen[0]?.body, '{"words":"typed"}')
	})

	it("is sent as it was while the page is shown", async () => {
		const { seen, fetched } = sentBy(false)
		await fetched("/api/rpc", { method: "POST", body: "{}" })
		assert.isUndefined(seen[0]?.keepalive)
	})

	it("is sent as it was when its body is too large for a request that outlives the page", async () => {
		const { seen, fetched } = sentBy(true)
		await fetched("/api/rpc", { method: "POST", body: "x".repeat(LEAVING_BODY_MOST + 1) })
		assert.isUndefined(seen[0]?.keepalive)
		// and one whose body is not text is not measured: it is sent as it was
		await fetched("/api/rpc", { method: "POST", body: new Blob(["x"]) })
		assert.isUndefined(seen[1]?.keepalive)
	})
})
