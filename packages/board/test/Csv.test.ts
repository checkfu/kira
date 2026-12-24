import { assert, describe, it } from "vitest"
import { csvOf } from "../src/Csv.ts"

describe("a sheet of comma-separated text", () => {
	it("quotes what would end a cell, and says it is UTF-8", () => {
		assert.strictEqual(
			csvOf([
				["Name", "Notes"],
				['Say "hi", twice', "One\nTwo"],
				["Zoë", 3.5],
			]),
			'\uFEFFName,Notes\r\n"Say ""hi"", twice","One\nTwo"\r\nZoë,3.5\r\n',
		)
	})

	it("never hands a spreadsheet words it would run, and leaves signed numbers alone", () => {
		assert.strictEqual(
			csvOf([
				['=HYPERLINK("https://example.com")', "@SUM(A1)", "+1+cmd", "-2+3a"],
				["+1 (555) 010-0100", "-4", -4, "a=b"],
			]),
			`\uFEFF"'=HYPERLINK(""https://example.com"")",'@SUM(A1),'+1+cmd,'-2+3a\r\n+1 (555) 010-0100,-4,-4,a=b\r\n`,
		)
	})
})
