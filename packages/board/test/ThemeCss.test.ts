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
		assert.deepStrictEqual(readTheme(themeCss(tokens)), { tokens, skipped: 0 })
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
			skipped: 1,
		})
	})

	it("is read from a bare list, and is nothing in other words", () => {
		assert.deepStrictEqual(readTheme("--a: 1px;\n--b: 2px").tokens, [
			{ name: "a", value: "1px" },
			{ name: "b", value: "2px" },
		])
		assert.deepStrictEqual(readTheme(".card { color: red }"), { tokens: [], skipped: 0 })
	})

	it("keeps what a token is for on one line, and within its comment", () => {
		assert.strictEqual(describedAs("  For */ the\n buttons "), "For the buttons")
	})
})
