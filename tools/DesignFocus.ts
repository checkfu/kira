import assert from "node:assert/strict"
import type { Page } from "playwright-core"

// bun run look design-components --do tools/DesignFocus.ts
export default async (page: Page) => {
	const present = page.getByRole("button", { name: "Present", exact: true })
	await present.click()
	const dialog = page.getByRole("dialog", { name: /Presenting/ })
	const frame = dialog.locator("iframe")
	await frame.focus()
	const first = await frame.getAttribute("title")
	await page.keyboard.press("ArrowRight")
	await page.waitForFunction((title) => {
		const current = document.querySelector('[aria-modal="true"] iframe')
		return current instanceof HTMLIFrameElement && current.title !== title
	}, first)
	for (const key of ["Tab", "Shift+Tab"]) {
		await frame.focus()
		for (let i = 0; i < 10; i++) {
			await page.keyboard.press(key)
			assert.ok(await dialog.evaluate((node) => node.contains(document.activeElement)), key)
		}
	}
	await frame.focus()
	await page.keyboard.press("Escape")
	await dialog.waitFor({ state: "hidden" })
	assert.ok(await present.evaluate((node) => node === document.activeElement))
}
