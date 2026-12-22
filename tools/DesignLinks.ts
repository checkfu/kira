import type { Page } from "playwright-core"

// bun run look design-components --do tools/DesignLinks.ts
export default async (page: Page) => {
	if (await page.evaluate(() => window.matchMedia("(pointer: coarse)").matches)) {
		return
	}
	const button = (name: string) => page.getByRole("button", { name, exact: true })
	await button("Open the list").last().click()
	await page.getByLabel("Link to", { exact: true }).selectOption({ label: "Danger" })
	await button("Present").click()
	const dialog = page.getByRole("dialog", { name: /Presenting/ })
	const frame = dialog.locator("iframe")
	const shown = async (title: string, count: string) => {
		await dialog.locator(`iframe[title="${title}"]`).waitFor()
		await dialog.getByText(count, { exact: true }).waitFor()
	}
	const follow = async () => {
		await shown("Button", "1 / 5")
		await frame.contentFrame().locator('[data-link="danger"]').first().click()
		await shown("Danger", "Back")
		await frame.focus()
	}
	for (const advance of [
		() => page.keyboard.press("ArrowRight"),
		() => button("Next frame").click(),
		() =>
			frame
				.contentFrame()
				.locator("body")
				.click({ position: { x: 4, y: 4 } }),
	]) {
		await follow()
		await advance()
		await shown("Plain", "2 / 5")
		await button("Previous frame").click()
	}
	await follow()
	await page.keyboard.press("Escape")
	await shown("Button", "1 / 5")
}
