import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"
import { BODY_HEADINGS, TITLE_PX } from "../src/RecordPage.ts"

// SEEN: a heading 1 in a doc's body was larger than the doc's own title above it, so the page
// read upside down. The title is the largest text on a record's page.

const sizeIn = (file: string, name: string) =>
	Number.parseFloat(
		new RegExp(`\\t${name}: "([0-9.]+)px"`, "u").exec(
			readFileSync(new URL(file, import.meta.url), "utf8"),
		)?.[1] ?? "NaN",
	)

describe("a record's title", () => {
	it("is larger than any heading written in its body", () => {
		assert.strictEqual(sizeIn("../src/ui/uicontext/components/tokens.stylex.ts", "xxl"), TITLE_PX)
		// a doc's body text is the largest body the headings scale from
		const body = sizeIn("../src/ui/uicontext/components/editor.stylex.ts", "body")
		const [h1, h2, h3] = [BODY_HEADINGS.h1, BODY_HEADINGS.h2, BODY_HEADINGS.h3].map(
			(em) => Number.parseFloat(em) * body,
		)
		assert.isBelow(h1 ?? Number.NaN, TITLE_PX)
		// and the headings still step down from one another, above the body's own size
		assert.isBelow(h2 ?? Number.NaN, h1 ?? Number.NaN)
		assert.isBelow(h3 ?? Number.NaN, h2 ?? Number.NaN)
		assert.isAbove(h3 ?? Number.NaN, body)
	})
})
