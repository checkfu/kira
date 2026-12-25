import { refusal } from "@kira/board/Refused"
import { assert, describe, it } from "vitest"
import { failureText } from "../src/kira/Selectors.ts"
import { goneToast } from "../src/design/GoneUnder.ts"
import { lostWordsToast } from "../src/LostWords.ts"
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

	it("stays until it is closed when it has someone's words, or offers their work back", () => {
		const lost = { id: "t", what: "the title", reason: "It was archived." }
		assert.strictEqual(lostWordsToast({ ...lost, words: "Ship it" }).toast.timeout, 0)
		assert.strictEqual(goneToast("f", [{ id: "card", name: "Card" }]).toast.timeout, 0)
		// with no words to give back it goes as any refusal does
		assert.strictEqual(lostWordsToast({ ...lost, words: null }).toast.timeout, ACTION_TOAST_TIMEOUT)
	})

	it("is said in the board's words", () => {
		assert.strictEqual(failureText(refusal("NotYours", "Only Bea can.")), "Only Bea can.")
	})
})
