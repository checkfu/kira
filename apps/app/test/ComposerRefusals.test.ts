import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// SEEN: the composer's refusal ("Couldn't send: …", "This change couldn't be saved.") was bare red
// text, the one error left without the kit's notice and its icon.
describe("the composer's refusals", () => {
	it("are the kit's notice, not a red paragraph of its own", () => {
		const composer = readFileSync(
			new URL("../src/ui/uicontext/components/Composer.ts", import.meta.url),
			"utf8",
		)
		assert.notInclude(composer, "sx(styles.refusal)")
		assert.strictEqual(composer.match(/InlineNotice\(h, \{[^}]*tone: "danger"/gu)?.length, 2)
	})
})
