import { refusal } from "@kira/board/Refused"
import { assert, describe, it } from "vitest"
import { failureText } from "../src/kira/Selectors.ts"
import { failedToast } from "../src/Toasts.ts"
import { ACTION_TOAST_TIMEOUT, showToast } from "../src/ui/uicontext/components/Toast.core.ts"

describe("a refusal", () => {
	it("stays long enough to be read, where news goes sooner", () => {
		const why = refusal("Changed").message
		assert.strictEqual(
			failedToast("edit", "Couldn't save", why).toast.timeout,
			ACTION_TOAST_TIMEOUT,
		)
		assert.isUndefined(showToast({ id: "saved", title: "Saved", variant: "success" }).toast.timeout)
	})

	it("is said in the board's words", () => {
		assert.strictEqual(failureText(refusal("NotYours", "Only Bea can.")), "Only Bea can.")
	})
})
