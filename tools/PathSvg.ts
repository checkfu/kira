import { readFile } from "node:fs/promises"
import pixelmatch from "pixelmatch"
import { PNG } from "pngjs"
import { lockup } from "../apps/app/scenes/designs.ts"
import { must, seen } from "./PathWalk.ts"
import type { Path } from "./PathWalk.ts"

// A frame saved as an SVG, drawn again by a browser and held against the PNG saved of it. The page
// says what of it had to be a picture.

/** How unlike two dots' colors may be, from 0 to 1, and what part of the dots may be. */
const DOT_APART = 0.1
const DOTS_APART = 0.005

export const savedSvg: Path = {
	name: "a frame saved as an SVG is shapes and words, and is drawn as the frame is",
	walk: async ({ page, open }) => {
		await open(lockup.path, page.locator("[data-plane] [data-layer]"))
		await page.getByRole("button", { name: "Lockup", exact: true }).first().click()
		const section = page.getByRole("region", { name: "Export", exact: true })
		const saved = async (format: string) => {
			await section.getByLabel("Format", { exact: true }).selectOption(format)
			if (format === "png") {
				await section.getByLabel("Size", { exact: true }).selectOption("1")
			}
			const [file] = await Promise.all([
				page.waitForEvent("download"),
				section.getByRole("button", { name: "Export", exact: true }).click(),
			])
			return readFile(await file.path())
		}
		const png = PNG.sync.read(await saved("png"))
		const svg = (await saved("svg")).toString("utf8")
		await seen(page.getByText("Dial and Cut are pictures in the SVG"))
		must(!svg.includes("foreignObject"), "The SVG holds HTML")
		must(svg.includes(">Northwind "), "The SVG's words are no words")
		const { width, height } = png
		const drawn = await page.evaluate(
			async ({ text, across, down }) => {
				const image = new Image()
				image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`
				await image.decode()
				const canvas = document.createElement("canvas")
				canvas.width = across
				canvas.height = down
				canvas.getContext("2d")?.drawImage(image, 0, 0, across, down)
				return canvas.toDataURL().replace(/^[^,]*,/u, "")
			},
			{ text: svg, across: width, down: height },
		)
		const again = PNG.sync.read(Buffer.from(drawn, "base64"))
		const apart = pixelmatch(png.data, again.data, undefined, width, height, {
			threshold: DOT_APART,
		})
		must(apart <= width * height * DOTS_APART, `${apart} dots of the SVG are drawn otherwise`)
	},
}
