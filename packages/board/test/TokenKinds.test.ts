import { assert, describe, it } from "vitest"
import { apply, empty, TOKEN_NAME } from "../src/Canvas.ts"
import { kindOf, renamedIn, resolved, TOKEN_KINDS } from "../src/TokenKinds.ts"

const token = (name: string, value = "8px") => ({ name, value })

describe("a token's kind", () => {
	it("is read from how its name starts, the longest start first", () => {
		assert.deepStrictEqual(
			["font-body", "font-weight-bold", "text-lg", "radius-card", "spacing-4"].map((name) =>
				kindOf(token(name)),
			),
			["family", "weight", "size", "radius", "spacing"],
		)
	})

	it("is a color for one named otherwise whose value is one, even through another token", () => {
		const brand = token("brand", "#0a7")
		assert.strictEqual(kindOf(brand), "color")
		assert.strictEqual(kindOf(token("accent", "var(--brand)"), [brand]), "color")
		assert.isUndefined(kindOf(token("gutter")))
	})

	it("starts a new one with a name and a value the canvas takes", () => {
		for (const { kind, prefix, first } of TOKEN_KINDS) {
			assert.isTrue(TOKEN_NAME.test(`${prefix}-1`))
			const op = { id: kind, _tag: "SetToken", token: `${prefix}-1`, value: first } as const
			assert.strictEqual(apply(empty, op).outcome, "applied", kind)
			assert.strictEqual(kindOf(token(`${prefix}-1`, first)), kind)
		}
	})
})

describe("what names a token", () => {
	it("is written out through every token on the way, and one that names itself is left", () => {
		const tokens = [token("a", "var(--b)"), token("b", "4px"), token("c", "var(--c)")]
		assert.strictEqual(resolved("var(--a) var( --b )", tokens), "4px 4px")
		assert.strictEqual(resolved("var(--c)", tokens), "var(--c)")
	})

	it("names the new name once it is renamed, and one that only starts alike stays", () => {
		assert.strictEqual(
			renamedIn("var(--brand) var(--brand-2) var(--brand, red)", "brand", "color-brand"),
			"var(--color-brand) var(--brand-2) var(--color-brand, red)",
		)
	})
})
