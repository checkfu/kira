// Local, synthetic comparison only. No service credentials, workspace reads or outbound requests.
import { strict as assert } from "node:assert"
import { readFileSync } from "node:fs"
import { chromium } from "playwright-core"
import { PNG } from "pngjs"
import { applyAll, empty } from "@kira/board/Canvas"
import { lookedAt, LOOK_BYTES, LOOK_SIDE } from "@kira/board/Looks"
import { readVersion, versionText } from "@kira/board/CanvasStore"
import { groundOf, lookPicture } from "../apps/app/src/design/Look.ts"
import { facesOf, storedIn } from "../apps/app/src/design/Export.ts"

const file = "/api/files/file_fixture"
const { canvas, outcomes } = applyAll(
	empty,
	[
		{ _tag: "AddPage", id: "a", page: "p", name: "Probe", place: "a" },
		{
			_tag: "AddLayer",
			id: "b",
			layer: "root",
			kind: "frame",
			home: { page: "p" },
			place: "a",
			styles: { display: "flex", width: "320px", height: "120px", "background-color": "#ffffff" },
		},
		{
			_tag: "AddLayer",
			id: "c",
			layer: "component",
			kind: "frame",
			home: { page: "p" },
			place: "b",
		},
		{ _tag: "SetLayer", id: "d", layer: "component", slot: "component", value: "1" },
		{
			_tag: "AddLayer",
			id: "e",
			layer: "label",
			kind: "text",
			home: { parent: "component" },
			place: "a",
			content: "Read only",
			styles: { "font-family": "Inter", "font-size": "24px" },
		},
		{
			_tag: "AddLayer",
			id: "f",
			layer: "instance",
			kind: "frame",
			home: { parent: "root" },
			place: "a",
		},
		{ _tag: "SetLayer", id: "g", layer: "instance", slot: "master", value: "component" },
		{
			_tag: "AddLayer",
			id: "h",
			layer: "picture",
			kind: "image",
			home: { parent: "root" },
			place: "b",
			content: file,
			styles: { width: "48px", height: "48px" },
		},
	],
	(src) => src === file,
)
assert(
	outcomes.every((v) => v === "applied"),
	outcomes.join(", "),
)
const saved = versionText(canvas)
const font = readFileSync(
	new URL(
		"../apps/app/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
		import.meta.url,
	),
)
const sample = new PNG({ width: 2, height: 2 })
sample.data.fill(Buffer.from([12, 102, 202, 255]))
const picture = "data:image/png;base64," + PNG.sync.write(sample).toString("base64")
const fonts = [{ family: "Inter", data: "data:font/woff2;base64," + font.toString("base64") }]
const box = { x: 0, y: 0, width: 320, height: 120 }
const prepare = (
	enabled: boolean,
	authorized: boolean,
	revision: number,
	elapsed: number,
	assets: ReadonlyMap<string, string>,
	hasFont: boolean,
) => {
	if (
		!enabled ||
		!authorized ||
		revision !== 1 ||
		elapsed >= 30_000 ||
		Math.max(box.width, box.height) > LOOK_SIDE
	) {
		throw new Error("Refused")
	}
	const { html } = lookedAt(readVersion(saved), "root")
	assert(html.includes("Read only"))
	assert.deepEqual(storedIn(html), [file])
	if (!hasFont || !assets.has(file)) {
		throw new Error("Incomplete")
	}
	return groundOf(html, assets)
}
const assets = new Map([[file, picture]])
for (const input of [
	[false, true, 1, 0],
	[true, false, 1, 0],
	[true, true, 2, 0],
	[true, true, 1, 30_000],
] as const) {
	assert.throws(() => prepare(input[0], input[1], input[2], input[3], assets, true), /Refused/u)
}
assert.throws(() => prepare(true, true, 1, 0, new Map(), true), /Incomplete/u)
assert.throws(() => prepare(true, true, 1, 0, assets, false), /Incomplete/u)
const started = performance.now()
const ground = prepare(true, true, 1, 0, assets, true)
const browser = await chromium.launch({ timeout: 30_000 })
try {
	const remaining = () => Math.max(1, 30_000 - (performance.now() - started))
	const page = await browser.newPage({
		viewport: { width: box.width, height: box.height },
		deviceScaleFactor: 1,
		serviceWorkers: "block",
	})
	await page.route("**/*", (route) => route.abort())
	await page.setContent("<style>body{margin:0}</style>" + facesOf(fonts) + ground, {
		timeout: remaining(),
	})
	await page.evaluate(async () => {
		const loaded = await document.fonts.load("24px Inter")
		if (!loaded.length || document.images.length !== 1) {
			throw new Error("Incomplete")
		}
		await document.images[0]?.decode()
	})
	const shot = await page.screenshot({ timeout: remaining() })
	const reference = await page.evaluate(
		async (svg) => {
			const img = new Image()
			img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)
			await img.decode()
			const surface = document.createElement("canvas")
			surface.width = img.width
			surface.height = img.height
			surface.getContext("2d")?.drawImage(img, 0, 0)
			return surface.toDataURL()
		},
		lookPicture(ground, box, fonts),
	)
	const a = PNG.sync.read(shot)
	const b = PNG.sync.read(Buffer.from(reference.slice(reference.indexOf(",") + 1), "base64"))
	assert.equal(a.width, b.width)
	assert.equal(a.height, b.height)
	assert(shot.length <= LOOK_BYTES)
	let different = 0
	for (let i = 0; i < a.data.length; i += 4) {
		if (a.data.readUInt32BE(i) !== b.data.readUInt32BE(i)) {
			different++
		}
	}
	const ms = Math.round(performance.now() - started)
	assert(ms < 30_000)
	process.stdout.write(
		JSON.stringify({ pixels: a.width * a.height, different, bytes: shot.length, ms }) + "\n",
	)
} finally {
	await browser.close()
}
