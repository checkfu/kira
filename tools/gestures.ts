import { Console, Effect, Schema } from "effect"
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { chromium } from "playwright-core"
import type { CDPSession, Page } from "playwright-core"
import { atPart, contract, judge, scenes } from "../apps/app/test/gestures/contract.ts"
import type { Place, Scenario, SceneSeed } from "../apps/app/test/gestures/contract.ts"
import type { Point } from "../packages/board/src/SketchGeometry.ts"
import { known, listed } from "../apps/app/test/gestures/known.ts"
import { Shape as BoardShape } from "@kira/board/Whiteboards"
import { isRefused } from "./Camera.ts"
import { LookFailed, staged } from "./Stage.ts"
import { ZOOM_STEPS } from "../apps/app/src/ui/uicontext/components/canvas/Camera.ts"
import { fromHtml } from "@kira/board/CanvasHtml"
import { FIRST_PAGE } from "@kira/board/CanvasStore"
import { bea } from "../apps/app/scenes/scene.ts"
import type { Scene } from "../apps/app/scenes/scene.ts"
import { mkdirSync } from "node:fs"
import { parseArgs } from "node:util"

// The gesture suite: the contract of apps/app/test/gestures/contract.ts replayed by a real pointer
// in a real browser, on a local stage of its own. One file of the board for a scenario, so what one
// drag moves stays where it left it, and a camera as the board opens it, with nothing kept. It
// reads what happened from the page: what is picked, where each shape went, whether a drag said
// where it would drop. A failure that test/gestures/known.ts does not list fails the run, and so does
// a listed scenario that holds now: its fix has landed, and the line is past due.

const USAGE = `bun run gestures [--grep <words>] [--list]

--grep runs the scenarios whose name says one of the words, or whose finding is the word.
--list only names them. Fails on any failure that known.ts does not list. A finding of known.ts
that fails nothing any more, or that no scenario serves, is named to be taken out: ledger
housekeeping, which the run reports and does not fail on.`

const OUT = new URL("../.look/gestures", import.meta.url).pathname

/** Says everything the runner reads, to the run's own output: for the one who is debugging it. */
const GESTURE_DEBUG = process.env["GESTURE_DEBUG"] === "1"

/** How long a gesture's changes have to settle before they are read. */
const SETTLE = 400

/** A box on the page, in the page's own pixels. */
interface Box {
	readonly x: number
	readonly y: number
	readonly w: number
	readonly h: number
}

interface Snapshot {
	readonly picked: ReadonlyArray<string>
	readonly boxes: Record<string, Box>
	/** what the picked selection draws, by its handle's name: where each of its elements stands */
	readonly handles: Record<string, ReadonlyArray<Box>>
	/** where the camera stands: the pan in world units, the zoom, and the plane's own corner
	 * on the page, where its layout puts it before the camera moves it */
	readonly plane: {
		readonly x: number
		readonly y: number
		readonly s: number
		readonly left: number
		readonly top: number
	}
	/** what each drawn or seeded shape goes by, by the name its scene gave it */
	readonly names: Record<string, string>
}

/** A page box read back into the world, through the plane it was read by: the page place is the
 * plane's own corner, then the world carried by the zoom, then the camera's translate. */
const worldOf = (b: Box, plane: Snapshot["plane"]) => ({
	x: (b.x - plane.left) / plane.s - plane.x,
	y: (b.y - plane.top) / plane.s - plane.y,
	w: b.w / plane.s,
	h: b.h / plane.s,
})

/** A scenario's own file on the board, seeded with its scene and nothing else. */
const asScene = (id: string, seed: SceneSeed, title: string): Scene => {
	// the board takes shapes by name: only what is there counts, and nothing left undefined
	// the board takes shapes by name: only what is there counts, and nothing left undefined
	const shapes =
		seed.app === "board"
			? Schema.decodeUnknownSync(Schema.Array(BoardShape))([...structuredClone(seed.shapes)])
			: []
	return {
		path: seed.app === "board" ? `/whiteboard/${id}` : `/design/${id}`,
		seed: (board) => {
			board.docs.create(
				{ id, kind: seed.app === "board" ? "whiteboard" : "design", title },
				bea(1),
				id,
			)
			if (seed.app === "board") {
				board.whiteboards.change(id, [{ _tag: "Create", shapes }], bea(2), `${id}-draw`)
				return
			}
			const read = fromHtml(seed.html)
			if (typeof read === "string") {
				throw new Error(`The scene's HTML is not a design: ${read}`)
			}
			board.designs.draw(id, { page: FIRST_PAGE }, read.layers, bea(2), `${id}-draw`)
		},
	}
}

const { values } = parseArgs({
	args: process.argv.slice(2),
	options: { grep: { type: "string" }, list: { type: "boolean" } },
	allowPositionals: true,
})

const wanted = (each: Scenario): boolean =>
	values.grep === undefined ||
	values.grep === "" ||
	each.name.toLowerCase().includes(values.grep.toLowerCase()) ||
	each.id.toLowerCase() === values.grep.toLowerCase()

/**
 * The page read in one go: what is picked, where each shape stands, and what handles the picked
 * selection draws. A shape's box is the union of its own and its children's: an svg of a line is a
 * one-pixel thing with its line drawn outside it, so the too-small boxes are left out.
 */

const readSnapshot = (page: Page, attribute: "shape" | "layer"): Promise<Snapshot> =>
	page.evaluate(
		(args): Snapshot => {
			const { attribute } = args
			const stage = document.querySelector('[role="application"][data-selected]')
			const said =
				attribute === "shape"
					? (document.querySelector("[data-selection]")?.getAttribute("data-selection") ?? "")
					: `${stage?.getAttribute("data-selected") ?? ""} ${stage?.getAttribute("data-also") ?? ""}`
			// where the camera stands: the board's shapes hang off a plane the animated transform
			// moves, and the design's plane says its own. A connector is an svg, and an svg has no
			// offsetParent, so the plane is named by a top-level shape's own parent
			const plane =
				attribute === "shape"
					? (document.querySelector("[data-canvas] > div > [data-shape]")?.parentElement ??
						document.querySelector("[data-shape]")?.parentElement ??
						null)
					: document.querySelector("[data-plane]")
			// the camera stands where it is drawn: the plane carries translate then scale, and its
			// scale is the zoom. Whichever moves is the pan, in the world's own units. The plane's
			// own corner on the page — where its layout puts it, before the camera moves it — is
			// what the world's read is taken from: a page place is the corner, then the world
			// carried by the zoom, then the camera's translate
			const style = plane === null || plane === undefined ? "" : getComputedStyle(plane).transform
			const at =
				/matrix\(([-0-9.]+),\s*([-0-9.]+),\s*[-0-9.]+,\s*[-0-9.]+,\s*([-0-9.]+),\s*([-0-9.]+)\)/u.exec(
					style,
				)
			const rect = plane === null || plane === undefined ? null : plane.getBoundingClientRect()
			const camera =
				at === null
					? { x: 0, y: 0, s: 1, left: rect?.left ?? 0, top: rect?.top ?? 0 }
					: {
							x: Number(at[3]) / Number(at[1]),
							y: Number(at[4]) / Number(at[1]),
							s: Number(at[1]),
							left: (rect?.left ?? 0) - Number(at[3]),
							top: (rect?.top ?? 0) - Number(at[4]),
						}
			const boxes: Record<string, { x: number; y: number; w: number; h: number }> = {}
			const names: Record<string, string> = {}
			for (const el of document.querySelectorAll(`[data-${attribute}]`)) {
				const id = el.getAttribute(`data-${attribute}`)
				if (id === null) {
					continue
				}
				const name = el.getAttribute("data-name")
				if (name !== null) {
					names[name] = id
				}
				const all = [el, ...el.querySelectorAll("*")].map((each) => each.getBoundingClientRect())
				// an svg of a line is a one-pixel viewport with its line drawn outside it, so its own
				// rect never bounds the shape. What is drawn in it is the shape's geometry at every
				// zoom alike — a head of an arrow is a pixel far off and eleven close up, and it is
				// the shape's own either way — so an svg counts every drawn piece
				const isSvg = el.tagName === "svg" || el.tagName === "SVG"
				const drawn = isSvg ? all.slice(1) : all
				const kept = drawn.filter((r) => r.width >= 2 || r.height >= 2)
				const rects = isSvg ? (drawn.length > 0 ? drawn : all) : kept.length > 0 ? kept : all
				const left = Math.min(...rects.map((r) => r.left))
				const top = Math.min(...rects.map((r) => r.top))
				boxes[id] = {
					// the hundredth stays: a world place read off a far-off zoom carries the page's own
					// fractions, and a whole page pixel of one is several of the world's
					x: Math.round(left * 100) / 100,
					y: Math.round(top * 100) / 100,
					// the size too, to the hundredth: whole page pixels, read at 10%, are ten world units, so a
					// size that crosses a half pixel by a hair would read as a shape that grew
					w: Math.round((Math.max(...rects.map((r) => r.right)) - left) * 100) / 100,
					h: Math.round((Math.max(...rects.map((r) => r.bottom)) - top) * 100) / 100,
				}
			}
			// what the picked selection draws for the hand to take: each handle's own piece of the page
			const handles: Record<string, Array<{ x: number; y: number; w: number; h: number }>> = {}
			for (const el of document.querySelectorAll("[data-handle]")) {
				const name = el.getAttribute("data-handle")
				if (name === null) {
					continue
				}
				const r = el.getBoundingClientRect()
				const piece = {
					x: Math.round(r.left),
					y: Math.round(r.top),
					w: Math.round(r.width),
					h: Math.round(r.height),
				}
				const same = handles[name] ?? []
				handles[name] = [...same, piece]
			}
			return {
				picked: [...new Set(said.split(" ").filter((each) => each !== ""))],
				boxes,
				handles,
				plane: camera,
				names,
			}
		},
		{ attribute },
	)

/** One scenario worked to the end, and what went wrong, if anything did. */
interface Run {
	readonly ok: boolean
	readonly why: string
	readonly mark: boolean
}

const slug = (name: string) =>
	name
		.replaceAll(/[^a-z0-9]+/gu, "-")
		.replaceAll(/^-|-$/gu, "")
		.slice(0, 60)

/** The steps the zoom buttons take from 100% to the zoom a scenario asks for. */
/** A place's own words, to read a hover's cursor back by. */
const placeKey = (place: Place): string => JSON.stringify(place)

const zoomClicks = (zoom: (typeof ZOOM_STEPS)[number]): ReadonlyArray<string> => {
	const from = ZOOM_STEPS.indexOf(1)
	const to = ZOOM_STEPS.indexOf(zoom)
	if (from < 0 || to < 0) {
		throw new Error(`The zoom ${zoom} is not one the buttons step through`)
	}
	return Array.from({ length: Math.abs(to - from) }, () => (to < from ? "Zoom out" : "Zoom in"))
}
const run = async (kits: {
	readonly page: Page
	readonly touch: CDPSession
	readonly address: string
	readonly doc: string
	readonly scenario: Scenario
	readonly threw: () => ReadonlyArray<string>
}): Promise<Run> => {
	const { page, touch, address, doc, scenario } = kits
	const attribute = scenario.app === "board" ? "shape" : "layer"
	const seed = scenario.app === "board" ? scenes[scenario.scene] : undefined
	const seedIds = seed?.app === "board" ? seed.shapes.map((s) => s.id) : []
	// the stage prints its address a moment before its workers answer: the first page waits for them
	const url = `${address}/${scenario.app === "board" ? "whiteboard" : "design"}/${doc}`
	const waited = Date.now()
	for (let tries = 0; ; tries++) {
		try {
			// a hard limit on each try: a page that neither loads nor refuses must not hold the suite
			await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15_000 })
			break
		} catch (error) {
			if (tries % 10 === 0) {
				process.stdout.write(
					`        ${doc}: the page is not up yet after ${Math.round((Date.now() - waited) / 1000)}s (${String(error).slice(0, 90)})\n`,
				)
			}
			if (tries >= 150 || !String(error).includes("ERR_CONNECTION_REFUSED")) {
				throw error
			}
			await page.waitForTimeout(1000)
		}
	}
	try {
		// attached, not visible: a design with nothing drawn yet has a plane no bigger than a point
		await page.waitForSelector(scenario.app === "board" ? "[data-shape]" : "[data-plane]", {
			timeout: 20_000,
			state: "attached",
		})
	} catch {
		const said = await page
			.evaluate(() =>
				JSON.stringify({
					plane: document.querySelectorAll("[data-plane]").length,
					application: document.querySelectorAll('[role="application"]').length,
					layer: document.querySelectorAll("[data-layer]").length,
					tool: document.querySelectorAll("[data-tool]").length,
				}),
			)
			.catch(() => "the page said nothing")
		throw new Error(`${doc} never showed its ${scenario.app}: the page says ${said}`)
	}
	await page.waitForTimeout(600)
	let before = await readSnapshot(page, attribute)
	// what a draw made, by the name the scenario gives it; the pointer's place, kept for moveBy
	const named: Record<string, string> = {}
	const drawnBox: Record<string, Box | undefined> = {}
	// the plane each drawn box was read on: the view may move between the start and a draw (a picture
	// laid out again brings it into view), so what a box is in the world is its own plane's to say
	const drawnPlane: Record<string, Snapshot["plane"] | undefined> = {}
	let pointer = { x: 0, y: 0 }
	let mark = false
	let gestured = false

	// the zoom the live press began at, read off the plane when the press lands: what a carried
	// `by` of page pixels moved in the world is that zoom's to divide
	let pressedAt = 1
	const byId = (shape: string) => named[shape] ?? before.names[shape] ?? shape
	const placeNow = async (place: Place): Promise<Point> => {
		if ("x" in place) {
			return place
		}
		if ("button" in place) {
			// a control of the page floating over the canvas: its own middle
			const box = await page.locator(`[aria-label="${place.button}"]`).first().boundingBox()
			if (box === null) {
				throw new Error(`No control named "${place.button}" on the page`)
			}
			return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
		}
		const snapshot = await readSnapshot(page, attribute)
		const b = snapshot.boxes[byId(place.shape)]
		if (b === undefined) {
			throw new Error(`No box for ${place.shape} (as ${byId(place.shape)}) on the page`)
		}
		return atPart(b, place.part)
	}
	/** The cursor the page shows at a point of the page: the first one named, from the element under it up. */
	const cursorAt = (p: Point) =>
		page.evaluate((at) => {
			let el = document.elementFromPoint(at.x, at.y)
			while (el !== null) {
				const cursor = getComputedStyle(el).cursor
				if (cursor !== "auto") {
					return cursor
				}
				el = el.parentElement
			}
			return null
		}, p)
	/** the cursor read at each place the pointer was hovered over, by the place's own words */
	const cursors = new Map<string, string>()
	/** Mod, as the platform's keyboard names it. */
	const MOD = process.platform === "darwin" ? "Meta" : "Control"
	const press = async (p: { readonly x: number; readonly y: number }) => {
		if (scenario.pointer === "touch") {
			await touch.send("Input.dispatchTouchEvent", {
				type: "touchStart",
				touchPoints: [{ x: p.x, y: p.y }],
			})
		} else {
			await page.mouse.move(p.x, p.y)
			await page.mouse.down()
		}
		// what a carried `by` of page pixels says in the world is told by the zoom the press began
		// at: a press that picks at a far-off zoom may bring what it took close at once, so the
		// zoom is read after the press has landed, once the camera has had a frame to answer
		await page.waitForTimeout(100)
		pressedAt = (await readSnapshot(page, attribute)).plane.s
	}
	const carry = async (p: { readonly x: number; readonly y: number }) => {
		if (scenario.pointer === "touch") {
			await touch.send("Input.dispatchTouchEvent", {
				type: "touchMove",
				touchPoints: [{ x: p.x, y: p.y }],
			})
			return
		}
		await page.mouse.move(p.x, p.y, { steps: 5 })
	}
	const letGo = async () => {
		if (scenario.pointer === "touch") {
			await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
			return
		}
		await page.mouse.up()
	}
	const tap = async (p: { readonly x: number; readonly y: number }) => {
		if (scenario.pointer === "touch") {
			await touch.send("Input.dispatchTouchEvent", {
				type: "touchStart",
				touchPoints: [{ x: p.x, y: p.y }],
			})
			await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
			return
		}
		await page.mouse.click(p.x, p.y)
	}
	const sawMark = async () => {
		if (await page.$("[data-drop-mark]")) {
			mark = true
		}
	}

	try {
		for (const act of scenario.acts) {
			if (act.act !== "zoom" && act.act !== "tool") {
				gestured = true
			}
			switch (act.act) {
				case "tool": {
					await page.click(`[data-tool="${act.tool}"]`)
					await page.waitForTimeout(200)
					break
				}
				case "zoom": {
					// a person zooms about the shape they are looking at: the pointer rests on what the
					// scene holds, and the buttons turn about it, so it stays under the pointer at
					// every zoom
					const focus = await page.evaluate(() => {
						const rs = [...document.querySelectorAll("[data-shape]")].map((el) =>
							el.getBoundingClientRect(),
						)
						if (rs.length === 0) {
							return null
						}
						const left = Math.min(...rs.map((r) => r.left))
						const right = Math.max(...rs.map((r) => r.right))
						const top = Math.min(...rs.map((r) => r.top))
						const bottom = Math.max(...rs.map((r) => r.bottom))
						return {
							x: Math.min(Math.max((left + right) / 2, 8), 1272),
							y: Math.min(Math.max((top + bottom) / 2, 8), 792),
						}
					})
					if (focus !== null) {
						await page.mouse.move(focus.x, focus.y)
					}
					for (const name of zoomClicks(act.zoom)) {
						await page.click(`[aria-label="${name}"]`)
						await page.waitForTimeout(150)
					}
					await page.waitForTimeout(SETTLE)
					// the boxes of one zoom are not the boxes of another: what the gestures begin on
					// is read again, for as long as no gesture has begun
					if (!gestured) {
						before = await readSnapshot(page, attribute)
					}
					break
				}
				case "press": {
					pointer = await placeNow(act.at)
					await press(pointer)
					break
				}
				case "moveBy": {
					pointer = { x: pointer.x + act.by[0], y: pointer.y + act.by[1] }
					await carry(pointer)
					await sawMark()
					break
				}
				case "release": {
					await letGo()
					await page.waitForTimeout(SETTLE)
					break
				}
				case "second": {
					if (scenario.pointer !== "touch") {
						throw new Error("A second finger lands only on a coarse pointer")
					}
					const at = { x: pointer.x + act.by[0], y: pointer.y + act.by[1] }
					// both fingers are said together, the carried one at its place, so the page keeps it
					// and the new one lands beside it; `release` lifts them both
					await touch.send("Input.dispatchTouchEvent", {
						type: "touchStart",
						touchPoints: [
							{ x: pointer.x, y: pointer.y },
							{ x: at.x, y: at.y },
						],
					})
					pointer = at
					break
				}
				case "click": {
					await tap(await placeNow(act.at))
					await page.waitForTimeout(SETTLE)
					break
				}
				case "drag": {
					pointer = await placeNow(act.from)
					const to = { x: pointer.x + act.by[0], y: pointer.y + act.by[1] }
					await press(pointer)
					await carry({ x: pointer.x + act.by[0] / 2, y: pointer.y + act.by[1] / 2 })
					pointer = to
					await carry(to)
					await sawMark()
					await letGo()
					await page.waitForTimeout(SETTLE)
					break
				}
				case "hover": {
					pointer = await placeNow(act.at)
					await page.mouse.move(pointer.x, pointer.y)
					await page.waitForTimeout(SETTLE)
					const cursor = await cursorAt(pointer)
					if (cursor !== null) {
						cursors.set(placeKey(act.at), cursor)
					}
					break
				}
				case "draw": {
					const from = await placeNow(act.from)
					const to = await placeNow(act.to)
					await press(from)
					await carry({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 })
					await carry(to)
					await sawMark()
					await letGo()
					await page.waitForTimeout(SETTLE)
					// what the draw made is what the board picked with it
					const made = (await readSnapshot(page, attribute)).picked
					const last = made.at(-1)
					if (last === undefined) {
						const why = await page.evaluate(() =>
							JSON.stringify({
								selected: document
									.querySelector('[role="application"]')
									?.getAttribute("data-selected"),
								layers: document.querySelectorAll("[data-layer]").length,
							}),
						)
						throw new Error(`The draw of ${act.name} picked nothing: ${why}`)
					}
					named[act.name] = last
					// where what the draw made stands, for a move said of it: it had no box before
					// the scenario began, so its own first place is the one the drag is measured from
					const read = await readSnapshot(page, attribute)
					drawnBox[act.name] = read.boxes[last]
					drawnPlane[act.name] = read.plane
					break
				}
				case "menu": {
					pointer = await placeNow(act.at)
					await page.mouse.click(pointer.x, pointer.y, { button: "right" })
					await page.waitForTimeout(SETTLE)
					break
				}
				case "double": {
					pointer = await placeNow(act.at)
					if (act.mod === true) {
						await page.keyboard.down(MOD)
					}
					// Design listens for the browser's dblclick. The whiteboard counts presses in Track.
					if (scenario.app === "design") {
						await page.mouse.dblclick(pointer.x, pointer.y, { delay: 80 })
					} else {
						await page.mouse.click(pointer.x, pointer.y)
						await page.mouse.click(pointer.x, pointer.y)
					}
					if (act.mod === true) {
						await page.keyboard.up(MOD)
					}
					await page.waitForTimeout(SETTLE)
					break
				}
				case "pen": {
					for (const point of act.points) {
						const at = await placeNow(point)
						await tap(at)
						await page.waitForTimeout(150)
					}
					// Enter keeps the path the clicks made, and the path is what is picked
					await page.keyboard.press("Enter")
					await page.waitForTimeout(SETTLE)
					const last = (await readSnapshot(page, attribute)).picked.at(-1)
					if (last === undefined) {
						throw new Error(`The pen's path ${act.name} picked nothing`)
					}
					named[act.name] = last
					const read = await readSnapshot(page, attribute)
					drawnBox[act.name] = read.boxes[last]
					drawnPlane[act.name] = read.plane
					break
				}
				case "dropPicture": {
					const at = await placeNow(act.at)
					// a picture made in the page, let go on the stage as a file from outside is
					const carried = await page.evaluateHandle(() => {
						const canvas = document.createElement("canvas")
						canvas.width = 120
						canvas.height = 80
						const context = canvas.getContext("2d")
						if (context !== null) {
							context.fillStyle = "#3b82f6"
							context.fillRect(0, 0, 120, 80)
						}
						const data = new DataTransfer()
						data.items.add(
							new File([canvas.toDataURL("image/png")], "dropped.png", { type: "image/png" }),
						)
						return data
					})
					await page.dispatchEvent(
						scenario.app === "board"
							? "[data-canvas]"
							: '[role="application"][aria-label="Canvas"]',
						"drop",
						{ dataTransfer: carried, clientX: at.x, clientY: at.y },
					)
					await page.waitForTimeout(SETTLE)
					const made = (await readSnapshot(page, attribute)).picked.at(-1)
					if (made === undefined) {
						throw new Error(`The picture let go at ${at.x},${at.y} made nothing`)
					}
					named[act.name] = made
					const read = await readSnapshot(page, attribute)
					drawnBox[act.name] = read.boxes[made]
					drawnPlane[act.name] = read.plane
					break
				}
			}
		}
	} catch (error) {
		return {
			ok: false,
			why:
				String(error).slice(0, 300) +
				(error instanceof Error
					? " :: " + (error.stack ?? "").split("\n").slice(1, 3).join(" | ")
					: ""),
			mark,
		}
	}
	// the camera comes to rest before what the acts did is read: a pick at a zoom can bring the
	// shape into view, and the pan animates for a few frames
	await page.evaluate(async () => {
		// the same plane readSnapshot reads: a top-level shape's own parent, for a connector is
		// an svg and an svg has no offsetParent
		const el =
			document.querySelector("[data-canvas] > div > [data-shape]")?.parentElement ??
			document.querySelector("[data-shape]")?.parentElement ??
			document.querySelector("[data-plane]")
		if (el === null || el === undefined) {
			return
		}
		let last = ""
		for (let n = 0; n < 40; n++) {
			const now = getComputedStyle(el).transform
			if (now === last && now !== "none") {
				return
			}
			last = now
			await new Promise((resolve) => {
				setTimeout(resolve, 100)
			})
		}
	})
	const after = await readSnapshot(page, attribute)
	// what this browser kept of where it was looking goes, so the scenario's next run opens the same
	await page.evaluate((doc) => {
		for (const key of Object.keys(localStorage)) {
			if (key.includes(doc)) {
				localStorage.removeItem(key)
			}
		}
	}, doc)

	// both snapshots come back to the world through the plane each was read by, so a camera that
	// panned or zoomed under the acts (a pick at a far-off zoom brings what it took close) cancels
	// and only a shape moved in the world shows; the scenario's own names are what the judge reads
	const inWorld = (snapshot: Snapshot, drawn: Record<string, Box | undefined>) => {
		const out: Record<string, Box> = {}
		for (const id of seedIds) {
			const b = snapshot.boxes[id]
			if (b !== undefined) {
				out[id] = worldOf(b, snapshot.plane)
			}
		}
		for (const move of scenario.expect.moved ?? []) {
			const seen = snapshot.boxes[byId(move.shape)]
			const b = seen ?? drawn[move.shape]
			if (b !== undefined) {
				out[move.shape] = worldOf(
					b,
					seen === undefined ? (drawnPlane[move.shape] ?? snapshot.plane) : snapshot.plane,
				)
			}
		}
		return out
	}
	const menuOpen = await page.evaluate(() =>
		[...document.querySelectorAll('[role="menu"]')].some((each) => each.checkVisibility()),
	)
	const typing = await page.evaluate((app) => {
		const active = document.activeElement
		if (app === "design") {
			return active !== null && active.matches("[data-plane] [contenteditable]")
		}
		return (
			active !== null && active.tagName === "TEXTAREA" && active.closest("[data-canvas]") !== null
		)
	}, scenario.app)
	let altDistances: ReadonlyArray<number> = []
	if (scenario.expect.altDistances !== undefined) {
		await page.keyboard.down("Alt")
		try {
			await page.waitForTimeout(SETTLE)
			altDistances = (await page.locator("[data-plane] ~ svg text").allTextContents()).map(Number)
		} finally {
			await page.keyboard.up("Alt")
		}
	}
	const wrong = judge(scenario, {
		zoom: pressedAt,
		// a design's layers have ids made when the scene is read in; the scenario names them as
		// the scene's own HTML does, by data-name
		picked: after.picked.map(
			(id) => Object.entries(after.names).find(([, held]) => held === id)?.[0] ?? id,
		),
		before: inWorld(before, drawnBox),
		after: inWorld(after, {}),
		excused: Object.keys(named),
		menuOpen,
		typing,
		altDistances,
		zoomAfter: after.plane.s,
		cursorAt: (at) => cursors.get(placeKey(at)) ?? null,
		handleAt: (at) => {
			const b = after.boxes[byId(at.shape)]
			if (b === undefined) {
				return null
			}
			const spot = atPart(b, at.part)
			// the handle whose drawn piece the place falls in, with a point on a piece's edge left out
			return (
				Object.entries(after.handles).find(([, pieces]) =>
					pieces.some(
						(piece) =>
							spot.x > piece.x &&
							spot.x < piece.x + piece.w &&
							spot.y > piece.y &&
							spot.y < piece.y + piece.h,
					),
				)?.[0] ?? null
			)
		},
		mark,
	})
	wrong.push(...kits.threw())
	return { ok: wrong.length === 0, why: wrong.join("; "), mark }
}

const main = Effect.gen(function* () {
	if (values.list === true) {
		yield* Console.log(
			contract
				.filter(wanted)
				.map((each) => `${each.id} ${each.name}`)
				.join("\n"),
		)
		return
	}
	// a gesture only the reducer can make is not made here
	const plan = contract.filter((each) => wanted(each) && each.only === undefined)
	if (plan.length === 0) {
		yield* Console.log(USAGE)
		return
	}
	const missing = plan.filter((each) => scenes[each.scene] === undefined).map((each) => each.scene)
	if (missing.length > 0) {
		return yield* new LookFailed({ message: `No scene named ${missing.join(", ")}` })
	}
	const boardSeeds = plan.flatMap((each, i) => {
		const seed = scenes[each.scene]
		return seed === undefined
			? []
			: [{ scenario: each, doc: `look_g_${String(i).padStart(3, "0")}`, seed }]
	})
	mkdirSync(OUT, { recursive: true })
	const runs: Array<{ readonly scenario: Scenario; readonly run: Run }> = []
	// the browser and the tab live as long as the run does, and the stage that holds every scene
	// lives as long as the scenarios do: its starting backup goes to the stack as a file, so one
	// stage holds the whole suite, and nothing is left running between parts of it
	yield* Effect.gen(function* () {
		const app = yield* Effect.acquireRelease(
			Effect.tryPromise({
				try: () => chromium.launch(),
				catch: (error) =>
					new LookFailed({ message: `The browser did not start: ${String(error)}` }),
			}),
			(opened) =>
				Effect.ignore(
					Effect.tryPromise({
						try: () => opened.close(),
						catch: () => new LookFailed({ message: "The browser did not close" }),
					}),
				),
		)
		const context = yield* Effect.tryPromise({
			try: () => app.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true }),
			catch: (error) => new LookFailed({ message: `The page did not open: ${String(error)}` }),
		})
		const page = yield* Effect.tryPromise({
			try: () => context.newPage(),
			catch: (error) => new LookFailed({ message: `The tab did not open: ${String(error)}` }),
		})
		const broken: Array<string> = []
		page.on("pageerror", (error) => broken.push(`the page threw: ${error.message}`))
		page.on("console", (line) => {
			if (isRefused(line.text())) {
				broken.push(line.text())
			}
		})
		// the page's own sayings — the DEBUG camera lines of readSnapshot — reach the run's output
		if (GESTURE_DEBUG) {
			page.on("console", (said) => process.stdout.write(`${said.text()}\n`))
		}
		const touch = yield* Effect.tryPromise({
			try: () => context.newCDPSession(page),
			catch: (error) =>
				new LookFailed({ message: `The touch session did not open: ${String(error)}` }),
		})
		yield* staged(
			"gestures",
			boardSeeds.map((one) => asScene(one.doc, one.seed, one.scenario.name)),
		).pipe(
			// no scope of its own here: the run's scope holds the stage until the last scenario has run
			Effect.flatMap((address) =>
				Effect.gen(function* () {
					for (const [index, each] of boardSeeds.entries()) {
						broken.length = 0
						// a scenario that breaks (its page never showed, a read that did not settle) fails
						// that scenario and says why: the rest of the suite still answers
						const one = yield* Effect.tryPromise({
							try: () =>
								run({
									page,
									touch,
									address,
									doc: each.doc,
									scenario: each.scenario,
									threw: () => broken.splice(0),
								}),
							catch: (error) => new LookFailed({ message: `${each.doc} broke: ${String(error)}` }),
						}).pipe(
							Effect.catchTag("LookFailed", (broke) =>
								Effect.succeed<Run>({ ok: false, why: broke.message, mark: false }),
							),
						)
						runs.push({ scenario: each.scenario, run: one })
						yield* Console.log(
							`${one.ok ? "  ok  " : " FAIL "} [${each.scenario.id}] ${each.scenario.name}` +
								(one.ok ? "" : `\n         ${one.why}`),
						)
						if (!one.ok) {
							yield* Effect.tryPromise({
								try: () =>
									page.screenshot({
										path: `${OUT}/${String(index).padStart(3, "0")}-${slug(each.scenario.name)}.png`,
									}),
								catch: () => new LookFailed({ message: "The picture was not taken" }),
							})
						}
					}
				}),
			),
		)
		const failed = runs.filter((each) => !each.run.ok)
		const unlisted = failed.filter((each) => !listed(each.scenario.name, "browser"))
		// a listed scenario is past due when it holds, in the run as it ran
		const fixed = runs.filter((each) => each.run.ok && listed(each.scenario.name, "browser"))
		const unserved =
			values.grep === undefined
				? Object.keys(known).filter((name) => !contract.some((each) => each.name === name))
				: []
		yield* Console.log(
			`\n${runs.length - failed.length} of ${runs.length} scenarios hold.` +
				(failed.length > 0
					? ` ${failed.length} fail: ${[...new Set(failed.map((f) => f.scenario.id))].join(", ")}.`
					: ""),
		)
		if (unlisted.length > 0) {
			yield* Console.error(
				`\nFailures that test/gestures/known.ts does not list:\n` +
					unlisted
						.map(
							(each) => `  [${each.scenario.id}] ${each.scenario.name}\n         ${each.run.why}`,
						)
						.join("\n"),
			)
		}
		if (fixed.length > 0) {
			yield* Console.error(
				`\nScenarios of known.ts that hold now — take them out:\n` +
					fixed.map((each) => `  [${each.scenario.id}] ${each.scenario.name}`).join("\n"),
			)
		}
		if (unserved.length > 0) {
			yield* Console.error(`\nNames in known.ts that no scenario has: ${unserved.join(", ")}`)
		}
		// only an unlisted failure fails the run: the ledger's own hygiene is reported above, as the
		// two runners share known.ts and do not always agree
		if (unlisted.length > 0) {
			process.exitCode = 1
		}
	}).pipe(Effect.scoped)
}).pipe(Effect.withSpan("gestures"))

NodeRuntime.runMain(
	main.pipe(
		Effect.tapError((error) => Console.error(`failed: ${error.message}`)),
		Effect.tapDefect((defect) =>
			Console.error(`defect: ${String(defect)}\n${defect instanceof Error ? defect.stack : ""}`),
		),
		Effect.provide(NodeServices.layer),
	),
)
