import type { Page } from "playwright-core"
import { large8000 } from "../apps/app/scenes/large.ts"
import { SIZES } from "./Camera.ts"

// How the design editor does on the design open: the elements it holds, the elements one style
// change touches, and how long it takes to draw, to go about the canvas and to show an edit.
// bun run look design-large-8000 --do tools/DesignSpeed.ts
//
// The counts are the same on every machine. The times are of the machine it runs on: compare them
// only with others from the same one, with little else running.

const PICKED = "s1c1"

/** One layer given an opacity in the inspector: when it is painted so, and how many elements changed. */
const edited = (page: Page, percent: number) =>
	page.evaluate(
		async ({ picked, percent }) => {
			const layer = document.querySelector(`[data-plane] [data-kind][data-layer="${picked}"]`)
			const field = document.querySelector<HTMLInputElement>('input[aria-label="Opacity"]')
			const plane = document.querySelector("[data-plane]")
			if (layer === null || field === null || plane === null) {
				throw new Error("The layer to change is not picked.")
			}
			const canvas = new Set<Node>()
			const beside = new Set<Node>()
			const watch = new MutationObserver((records) => {
				for (const { target } of records) {
					;(plane.contains(target) ? canvas : beside).add(target)
				}
			})
			watch.observe(document.body, { subtree: true, childList: true, attributes: true })
			const wanted = String(percent / 100)
			const began = performance.now()
			field.value = String(percent)
			field.dispatchEvent(new Event("change", { bubbles: true }))
			while (getComputedStyle(layer).opacity !== wanted && performance.now() - began < 20_000) {
				await new Promise(requestAnimationFrame)
			}
			await new Promise(requestAnimationFrame)
			const took = Math.round(performance.now() - began)
			if (getComputedStyle(layer).opacity !== wanted) {
				watch.disconnect()
				throw new Error(`The layer did not reach ${percent}% opacity.`)
			}
			// the board's answer draws again
			await new Promise((done) => {
				setTimeout(done, 4000)
			})
			watch.disconnect()
			return { took, canvas: canvas.size, beside: beside.size }
		},
		{ picked: PICKED, percent },
	)

/** The longest and the middle time between frames while the wheel turns over the canvas. */
const turned = async (page: Page, zooming: boolean) => {
	const canvas = page.getByRole("application", { name: "Canvas" })
	return canvas.evaluate(async (node, ctrlKey) => {
		const { x, y, width, height } = node.getBoundingClientRect()
		const frames: Array<number> = []
		let last = performance.now()
		for (let step = 0; step < 60; step += 1) {
			node.dispatchEvent(
				new WheelEvent("wheel", {
					bubbles: true,
					cancelable: true,
					ctrlKey,
					clientX: x + width / 2,
					clientY: y + height / 2,
					deltaX: ctrlKey ? 0 : 24,
					deltaY: ctrlKey ? (step < 30 ? 6 : -6) : 12,
				}),
			)
			await new Promise(requestAnimationFrame)
			const now = performance.now()
			frames.push(now - last)
			last = now
		}
		frames.sort((one, other) => one - other)
		return {
			middle: Math.round(frames[Math.floor(frames.length / 2)] ?? 0),
			longest: Math.round(frames.at(-1) ?? 0),
		}
	}, zooming)
}

export default async (page: Page) => {
	// a link to the layer picks it, and shows its frame
	const address = new URL(page.url())
	address.searchParams.set("layer", PICKED)
	const began = Date.now()
	await page.goto(address.href)
	await page.locator("[data-plane] [data-kind]").first().waitFor({ timeout: 120_000 })
	const drawn = Date.now() - began
	const elements = await page.evaluate(() => ({
		canvas: document.querySelectorAll("[data-plane] *").length,
		page: document.querySelectorAll("*").length,
	}))
	const width = page.viewportSize()?.width
	// Count only the canvas. The rest of the page changes as panels and notices appear.
	if (address.pathname === large8000.path && elements.canvas > 8092) {
		throw new Error(`The 8,000-layer canvas held ${elements.canvas} elements, up from 8,092.`)
	}
	// On a phone the canvas is for viewing, presenting and commenting. There is no inspector.
	if (width === SIZES.phone.width) {
		process.stdout.write(`${JSON.stringify({ width, drawn, elements })}\n`)
		return
	}
	const opacity = page.getByLabel("Opacity", { exact: true })
	await opacity.waitFor()
	await edited(page, 90)
	const edit = await edited(page, 80)
	if (address.pathname === large8000.path && edit.canvas !== 1) {
		throw new Error(`Changing one opacity touched ${edit.canvas} canvas elements instead of one.`)
	}
	const pan = await turned(page, false)
	const zoom = await turned(page, true)
	process.stdout.write(`${JSON.stringify({ width, drawn, elements, edit, pan, zoom })}\n`)
}
