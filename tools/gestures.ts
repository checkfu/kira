import type { Json } from "@kira/board/Json"
import { Console, Effect } from "effect"
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { chromium } from "playwright-core"
import type { CDPSession, Page } from "playwright-core"
import { contract, scenes } from "../apps/app/test/gestures/contract.ts"
import type { Act, Part, Place, Scenario, SceneSeed } from "../apps/app/test/gestures/contract.ts"
import { known } from "../apps/app/test/gestures/known.ts"
import { LookFailed, staged } from "./Stage.ts"
import { ZOOM_STEPS } from "../apps/app/src/ui/uicontext/components/canvas/Camera.ts"
import { fromHtml } from "@kira/board/CanvasHtml"
import { FIRST_PAGE } from "@kira/board/CanvasStore"
import { makeBoard } from "@kira/board/Board"
import { bea, BEA } from "../apps/app/scenes/scene.ts"
import type { Scene } from "../apps/app/scenes/scene.ts"
import { memory } from "../packages/board/test/sqlite.ts"
import { mkdirSync } from "node:fs"
import { parseArgs } from "node:util"

// The gesture suite: the contract of apps/app/test/gestures/contract.ts replayed by a real pointer
// in a real browser, on a local stage of its own. One file of the board for a scenario, so what one
// drag moves stays where it left it, and a camera as the board opens it, with nothing kept. It
// reads what happened from the page: what is picked, where each shape went, whether a drag said
// where it would drop. A failure whose finding is not in test/gestures/known.ts fails the run, and
// so does a finding whose scenarios all pass now: its fix has landed, and the line is past due.

const USAGE = `bun run gestures [--grep <words>] [--list]

--grep runs the scenarios whose name says one of the words, or whose finding is the word.
--list only names them. Fails on any failure that known.ts does not list, and on any finding
of known.ts that fails nothing any more.`

const OUT = new URL("../.look/gestures", import.meta.url).pathname

/** How far a box may be off, in page pixels, and still be where it was said to be. */
const TOLERANCE = 2

/** How long a gesture's changes have to settle before they are read. */
const SETTLE = 400

interface Box {
	readonly x: number
	readonly y: number
	readonly w: number
	readonly h: number
}

interface Snapshot {
	/** what is picked, by the scene's own ids */
	readonly picked: ReadonlyArray<string>
	/** each shape's box on the page, in page pixels */
	readonly boxes: Readonly<Record<string, Box>>
}

/** A scenario's own file on the board, seeded with its scene and nothing else. */
const asScene = (id: string, seed: SceneSeed, title: string): Scene => {
	// the board takes shapes by name: only what is there counts, and nothing left undefined
	const shapes =
		seed.app === "board"
			? (JSON.parse(JSON.stringify(seed.shapes)) as Array<Record<string, Json>>)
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

/** Where of a shape's box on the page a part names, in page pixels. */
const atPart = (b: Box, part: Part): { readonly x: number; readonly y: number } => {
	const cx = b.x + b.w / 2
	const cy = b.y + b.h / 2
	switch (part) {
		case "middle":
			return { x: cx, y: cy }
		case "top":
		case "inside-top":
			return { x: cx, y: b.y + 1 }
		case "bottom":
		case "inside-bottom":
			return { x: cx, y: b.y + b.h - 1 }
		case "left":
		case "inside-left":
			return { x: b.x + 1, y: cy }
		case "right":
		case "inside-right":
			return { x: b.x + b.w - 1, y: cy }
		case "corner-nw":
			return { x: b.x + 2, y: b.y + 2 }
		case "corner-ne":
			return { x: b.x + b.w - 2, y: b.y + 2 }
		case "corner-se":
			return { x: b.x + b.w - 2, y: b.y + b.h - 2 }
		case "corner-sw":
			return { x: b.x + 2, y: b.y + b.h - 2 }
		case "beside-left":
			return { x: b.x - 4, y: cy }
		case "beside-right":
			return { x: b.x + b.w + 4, y: cy }
		case "beside-top":
			return { x: cx, y: b.y - 4 }
		case "beside-bottom":
			return { x: cx, y: b.y + b.h + 4 }
	}
}

/**
 * The page read in one go: what is picked, where each shape stands. A shape's box is the union of
 * its own and its children's: an svg of a line is a one-pixel thing with its line drawn outside it,
 * so the too-small boxes are left out.
 */
const readSnapshot = (page: Page, attribute: "shape" | "layer"): Promise<Snapshot> =>
	page.evaluate((attribute): Snapshot => {
		const stage = document.querySelector('[role="application"][aria-label="Canvas"]')
		const said =
			attribute === "shape"
				? (document.querySelector("[data-selection]")?.getAttribute("data-selection") ?? "")
				: `${stage?.getAttribute("data-selected") ?? ""} ${stage?.getAttribute("data-also") ?? ""}`
		const boxes: Record<string, { x: number; y: number; w: number; h: number }> = {}
		for (const el of document.querySelectorAll(`[data-${attribute}]`)) {
			const id = el.getAttribute(`data-${attribute}`)
			if (id === null) {
				continue
			}
			const all = [el, ...el.querySelectorAll("*")].map((each) => each.getBoundingClientRect())
			const kept = all.filter((r) => r.width >= 2 || r.height >= 2)
			const rects = kept.length > 0 ? kept : all
			const left = Math.min(...rects.map((r) => r.left))
			const top = Math.min(...rects.map((r) => r.top))
			boxes[id] = {
				x: Math.round(left),
				y: Math.round(top),
				w: Math.round(Math.max(...rects.map((r) => r.right)) - left),
				h: Math.round(Math.max(...rects.map((r) => r.bottom)) - top),
			}
		}
		return {
			picked: [...new Set(said.split(" ").filter((each) => each !== ""))],
			boxes,
		}
	}, attribute)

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
const zoomClicks = (zoom: number): ReadonlyArray<string> => {
	const from = ZOOM_STEPS.indexOf(1)
	const to = ZOOM_STEPS.findIndex((step) => step === zoom)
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
	const seedIds =
		scenario.app === "board"
			? (scenes[scenario.scene] as Extract<SceneSeed, { app: "board" }>).shapes.map((s) => s.id)
			: []
	await page.goto(`${address}/${scenario.app === "board" ? "whiteboard" : "design"}/${doc}`, {
		waitUntil: "domcontentloaded",
	})
	try {
		await page.waitForSelector(scenario.app === "board" ? "[data-shape]" : "[data-plane]", {
			timeout: 20_000,
		})
	} catch {
		const said = await page
			.evaluate(() => document.body.innerText.replaceAll("\n", " ⏎ ").slice(0, 300))
			.catch(() => "the page said nothing")
		throw new Error(`${doc} never showed its ${scenario.app}: the page says “${said}”`)
	}
	await page.waitForTimeout(600)
	const before = await readSnapshot(page, attribute)
	// what a draw made, by the name the scenario gives it; the pointer's place, kept for moveBy
	const named: Record<string, string> = {}
	let pointer = { x: 0, y: 0 }
	let mark = false

	const byId = (shape: string) => named[shape] ?? shape
	const placeNow = async (place: Place) => {
		if ("x" in place) {
			return place
		}
		const snapshot = await readSnapshot(page, attribute)
		const b = snapshot.boxes[byId(place.shape)]
		if (b === undefined) {
			throw new Error(`No box for ${place.shape} (as ${byId(place.shape)}) on the page`)
		}
		return atPart(b, place.part)
	}
	const press = async (p: { readonly x: number; readonly y: number }) => {
		if (scenario.pointer === "touch") {
			await touch.send("Input.dispatchTouchEvent", {
				type: "touchStart",
				touchPoints: [{ x: p.x, y: p.y }],
			})
			return
		}
		await page.mouse.move(p.x, p.y)
		await page.mouse.down()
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
			switch (act.act) {
				case "tool": {
					await page.click(`[data-tool="${act.tool}"]`)
					await page.waitForTimeout(200)
					break
				}
				case "zoom": {
					for (const name of zoomClicks(act.zoom)) {
						await page.click(`[aria-label="${name}"]`)
						await page.waitForTimeout(150)
					}
					await page.waitForTimeout(SETTLE)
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
					if (made.length === 0) {
						throw new Error(`The draw of ${act.name} picked nothing`)
					}
					named[act.name] = made.at(-1)!
					break
				}
			}
		}
	} catch (error) {
		return { ok: false, why: String(error).slice(0, 300), mark }
	}
	const after = await readSnapshot(page, attribute)
	// what this browser kept of where it was looking goes, so the scenario's next run opens the same
	await page.evaluate((doc) => {
		for (const key of Object.keys(localStorage)) {
			if (key.includes(doc)) {
				localStorage.removeItem(key)
			}
		}
	}, doc)

	const wrong: string[] = []
	if (scenario.expect.picked !== undefined) {
		const said = [...scenario.expect.picked].sort()
		const got = [...after.picked].sort()
		if (said.join(" ") !== got.join(" ")) {
			wrong.push(
				`picked ${got.length > 0 ? got.join(", ") : "nothing"}, wanted ${said.join(", ") || "nothing"}`,
			)
		}
	}
	for (const move of scenario.expect.moved ?? []) {
		const was = before.boxes[byId(move.shape)]
		const now = after.boxes[byId(move.shape)]
		if (was === undefined || now === undefined) {
			wrong.push(`${move.shape} has no box ${was === undefined ? "before" : "after"}`)
			continue
		}
		const dx = now.x - was.x
		const dy = now.y - was.y
		if (Math.abs(dx - move.by[0]) > TOLERANCE || Math.abs(dy - move.by[1]) > TOLERANCE) {
			wrong.push(`${move.shape} went ${dx},${dy}, wanted ${move.by[0]},${move.by[1]}`)
		}
	}
	const movedNames = new Set((scenario.expect.moved ?? []).map((m) => m.shape))
	const excused = new Set([...(scenario.expect.excused ?? []), ...Object.keys(named)])
	for (const [id, was] of Object.entries(before.boxes)) {
		if (!seedIds.includes(id) || movedNames.has(id) || excused.has(id)) {
			continue
		}
		const now = after.boxes[id]
		if (now === undefined) {
			wrong.push(`${id} is gone`)
			continue
		}
		if (
			Math.abs(now.x - was.x) > TOLERANCE ||
			Math.abs(now.y - was.y) > TOLERANCE ||
			Math.abs(now.w - was.w) > TOLERANCE ||
			Math.abs(now.h - was.h) > TOLERANCE
		) {
			wrong.push(`${id} went from ${was.x},${was.y} to ${now.x},${now.y} unasked`)
		}
	}
	if (scenario.expect.mark === true && !mark) {
		wrong.push("no drop mark showed on the way")
	}
	wrong.push(...kits.threw())
	return { ok: wrong.length === 0, why: wrong.join("; "), mark }
}

const main = Effect.gen(function* () {
	if (values.list === true) {
		yield* Console.log(
			contract
				.filter(wanted)
				.map((each) => `[${each.id}] ${each.name}`)
				.join("\n"),
		)
		return
	}
	const plan = contract.filter(wanted)
	if (plan.length === 0) {
		yield* Console.log(USAGE)
		return
	}
	const boardSeeds = plan.map((each, i) => ({
		scenario: each,
		doc: `look_g_${String(i).padStart(3, "0")}`,
		seed: scenes[each.scene],
	}))
	const missing = boardSeeds.filter((each) => each.seed === undefined).map((each) => each.scene)
	if (missing.length > 0) {
		return yield* new LookFailed({ message: `No scene named ${missing.join(", ")}` })
	}
	mkdirSync(OUT, { recursive: true })
	// the stage, the browser and the tab live as long as the run does
	yield* Effect.gen(function* () {
		const address = yield* staged(
			"gestures",
			boardSeeds.map((each) => asScene(each.doc, each.seed!, each.scenario.name)),
		)
		const app = yield* Effect.acquireRelease(
			Effect.tryPromise({
				try: () => chromium.launch(),
				catch: (error) =>
					new LookFailed({ message: `The browser did not start: ${String(error)}` }),
			}),
			(opened) => Effect.ignore(Effect.tryPromise(() => opened.close())),
		)
		const context = yield* Effect.tryPromise({
			try: () => app.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true }),
			catch: (error) => new LookFailed({ message: `The page did not open: ${String(error)}` }),
		})
		const page = yield* Effect.tryPromise({
			try: () => context.newPage(),
			catch: (error) => new LookFailed({ message: `The tab did not open: ${String(error)}` }),
		})
		const broken: string[] = []
		page.on("pageerror", (error) => broken.push(`the page threw: ${error.message}`))
		const touch = yield* Effect.tryPromise({
			try: () => context.newCDPSession(page),
			catch: (error) =>
				new LookFailed({ message: `The touch session did not open: ${String(error)}` }),
		})
		const runs: Array<{ readonly scenario: Scenario; readonly run: Run }> = []
		for (const [index, each] of boardSeeds.entries()) {
			broken.length = 0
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
			})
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
		const failed = runs.filter((each) => !each.run.ok)
		const unlisted = failed.filter((each) => known[each.scenario.id] === undefined)
		const passing = new Set(runs.filter((each) => each.run.ok).map((each) => each.scenario.id))
		const fixed = Object.keys(known).filter(
			(id) => passing.has(id) && boardSeeds.some((each) => each.scenario.id === id),
		)
		const unserved =
			values.grep === undefined
				? Object.keys(known).filter((id) => !boardSeeds.some((each) => each.scenario.id === id))
				: []
		yield* Console.log(
			`\n${runs.length - failed.length} of ${runs.length} scenarios hold.` +
				(failed.length > 0
					? ` ${failed.length} fail: ${[...new Set(failed.map((f) => f.scenario.id))].join(", ")}.`
					: ""),
		)
		if (unlisted.length > 0) {
			yield* Console.error(
				`\nFailures with no finding in test/gestures/known.ts:\n` +
					unlisted
						.map(
							(each) => `  [${each.scenario.id}] ${each.scenario.name}\n         ${each.run.why}`,
						)
						.join("\n"),
			)
		}
		if (fixed.length > 0) {
			yield* Console.error(
				`\nFindings of known.ts that fail nothing any more — take them out:\n` +
					fixed.map((id) => `  ${id}: ${known[id]}`).join("\n"),
			)
		}
		if (unserved.length > 0) {
			yield* Console.error(`\nFindings of known.ts no scenario serves: ${unserved.join(", ")}`)
		}
		if (unlisted.length > 0 || fixed.length > 0 || unserved.length > 0) {
			process.exitCode = 1
		}
	}).pipe(Effect.scoped)
}).pipe(Effect.withSpan("gestures"))

NodeRuntime.runMain(
	main.pipe(
		Effect.tapError((error) => Console.error(`failed: ${error.message}`)),
		Effect.tapDefect((defect) => Console.error(`defect: ${String(defect)}`)),
		Effect.provide(NodeServices.layer),
	),
)
