import { assert, describe, it } from "vitest"
import { describedAs, readTheme, themeCss } from "../src/ThemeCss.ts"

describe("a design's theme as CSS", () => {
	it("comes back as it was copied, what each token is for with it", () => {
		const tokens = [
			{ name: "color-brand", value: "#0a7", description: "Buttons and links" },
			{ name: "spacing-4", value: "16px" },
			{ name: "font-body", value: '"Brand One", sans-serif' },
			{ name: "color-link", value: "var(--color-brand)" },
		]
		assert.strictEqual(
			themeCss(tokens.slice(0, 2)),
			"@theme {\n  --color-brand: #0a7; /* Buttons and links */\n  --spacing-4: 16px;\n}",
		)
		assert.deepStrictEqual(readTheme(themeCss(tokens)), { tokens, styles: [], skipped: 0 })
	})

	it("holds each text style as a class, and reads it back", () => {
		const styles = [
			{
				name: "title",
				fontFamily: '"Brand One", sans-serif',
				fontSize: "var(--text-big)",
				fontWeight: "600",
				lineHeight: "1.2",
				letterSpacing: "-0.01em",
			},
		]
		const css = themeCss([{ name: "text-big", value: "28px" }], styles)
		assert.strictEqual(
			css,
			`@theme {
  --text-big: 28px;
}

@utility type-title {
  font-family: "Brand One", sans-serif;
  font-size: var(--text-big);
  font-weight: 600;
  line-height: 1.2;
  letter-spacing: -0.01em;
}`,
		)
		assert.deepStrictEqual(readTheme(css), {
			tokens: [{ name: "text-big", value: "28px" }],
			styles,
			skipped: 0,
		})
		// one that says only some of it is no text style, and is counted
		assert.deepStrictEqual(readTheme("@utility type-small { font-size: 12px }"), {
			tokens: [],
			styles: [],
			skipped: 1,
		})
	})

	it("is read out of a whole style sheet, and what no token can be is counted", () => {
		const read = readTheme(`@import "tailwindcss";
			:root { --ink: #111 }
			@theme inline {
				/* the brand's own */
				--color-brand: #f00;
				--color-brand: #0a7;
				--animate-spin: spin 1s linear infinite;
				--logo: url("/logo.svg");
				--color-*: initial;
				@keyframes spin { to { --turn: 1; transform: rotate(360deg); } }
				--radius-card: 12px
			}
			.card { --color-card: white; }`)
		assert.deepStrictEqual(read, {
			tokens: [
				{ name: "ink", value: "#111" },
				{ name: "color-brand", value: "#0a7" },
				{ name: "animate-spin", value: "spin 1s linear infinite" },
				{ name: "radius-card", value: "12px" },
			],
			styles: [],
			skipped: 1,
		})
	})

	it("is read from a bare list, and is nothing in other words", () => {
		assert.deepStrictEqual(readTheme("--a: 1px;\n--b: 2px").tokens, [
			{ name: "a", value: "1px" },
			{ name: "b", value: "2px" },
		])
		assert.deepStrictEqual(readTheme(".card { color: red }"), {
			tokens: [],
			styles: [],
			skipped: 0,
		})
	})

	it("keeps what a token is for on one line, and within its comment", () => {
		assert.strictEqual(describedAs("  For */ the\n buttons "), "For the buttons")
	})
})

it("copies dark overrides while leaving default-only aliases linked", () => {
	const tokens = [
		{ name: "color-base", value: "#fff", dark: "#333" },
		{ name: "color-title", value: "var(--color-base)" },
	]
	assert.deepStrictEqual(readTheme(themeCss(tokens)).tokens, tokens)
})
