import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import type { Page } from "playwright-core"

// bun run look design-components --do tools/DesignExport.ts
export default async (page: Page) => {
	if (await page.evaluate(() => window.matchMedia("(pointer: coarse)").matches)) {
		return
	}
	// The master button's label has fractional bounds and is measured at the stage's fit zoom.
	await page.getByRole("button", { name: "Open the list", exact: true }).last().click()
	const section = page.getByRole("region", { name: "Export", exact: true })
	const save = section.getByRole("button", { name: "Export", exact: true })
	await section.getByLabel("Format", { exact: true }).selectOption("png")
	for (const scale of ["1", "2", "3", "4"]) {
		await section.getByLabel("Size", { exact: true }).selectOption(scale)
		const [file] = await Promise.all([page.waitForEvent("download"), save.click()])
		const png = await readFile(await file.path())
		assert.equal(png.toString("ascii", 12, 16), "IHDR")
		assert.equal(
			await save.getAttribute("title"),
			`${png.readUInt32BE(16)} by ${png.readUInt32BE(20)} pixels`,
			`PNG at ${scale}x`,
		)
	}
}
