import { assert, describe, it } from "vitest"
import { AppRoute } from "../src/routes.ts"

// The inbox's addresses: what is open beside the list has its own, and the addresses the
// filtered lists had go to their new places, whatever order the routes are declared in.

const lands = (url: string) => {
	const found = AppRoute.resolve(url)
	if (found._tag !== "Some") {
		return { tag: "none", redirected: false, params: {} }
	}
	const { route, redirected } = found.value
	const params = route._tag === "InboxNotice" || route._tag === "InboxApproval" ? route.params : {}
	return { tag: route._tag, redirected, params }
}

describe("the inbox's addresses", () => {
	it("open a notice or a held command beside the list", () => {
		assert.deepStrictEqual(lands("/inbox"), { tag: "Inbox", redirected: false, params: {} })
		assert.deepStrictEqual(lands("/inbox/notice/7"), {
			tag: "InboxNotice",
			redirected: false,
			params: { notice: "7" },
		})
		assert.deepStrictEqual(lands("/inbox/approval/a1"), {
			tag: "InboxApproval",
			redirected: false,
			params: { approval: "a1" },
		})
	})

	it("send the addresses the filtered lists had to their new places", () => {
		assert.deepStrictEqual(lands("/inbox/mentions"), { tag: "Inbox", redirected: true, params: {} })
		assert.deepStrictEqual(lands("/inbox/bots"), { tag: "Inbox", redirected: true, params: {} })
		assert.deepStrictEqual(lands("/inbox/all/7"), {
			tag: "InboxNotice",
			redirected: true,
			params: { notice: "7" },
		})
		assert.deepStrictEqual(lands("/inbox/approvals/approval/a1"), {
			tag: "InboxApproval",
			redirected: true,
			params: { approval: "a1" },
		})
	})
})
