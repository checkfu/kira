import { Refused } from "@kira/board/Refused"
import * as stylex from "@stylexjs/stylex"
import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CreateLabel, EditLabel } from "../src/Kira.ts"
import { Labels } from "../src/settings/Labels.ts"
import { sx } from "../src/ui/uicontext/components/Sx.ts"
import { withOutside } from "./outside.ts"
import { BEA, world } from "./world.ts"

// The Labels section of Settings, on a real board in memory: a label made, renamed, recoloured,
// archived and restored, each as the board keeps it.

const down = () => Effect.fail(new Refused({ tag: "Unavailable", message: "Not now." }))

const seeded = () =>
	world((board) => {
		board.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 1), "l1")
		board.labels.create({ id: "l_perf", name: "Perf", color: "blue" }, person(BEA, 1), "l2")
	})

// The host draws no layout: what is pinned is that each part carries the place the section's own
// styles give it on a phone. StyleX writes one class per declaration, so the same declaration
// written here is the same class there.
const NARROW = "@media (max-width: 639px)"
const places = stylex.create({
	wideOnly: { display: { default: "flex", [NARROW]: "none" } },
	wraps: { flexWrap: { default: "nowrap", [NARROW]: "wrap" } },
	alone: { flexBasis: { default: "auto", [NARROW]: "100%" } },
})
type Place = (typeof places)[keyof typeof places]
const carries = (node: Locator.Node | undefined, style: Place) => {
	const has = new Set(String(node?.attrs?.["class"] ?? "").split(/\s+/u))
	return String(sx(style).class ?? "")
		.split(/\s+/u)
		.filter((one) => one !== "")
		.every((one) => has.has(one))
}

describe("settings: labels", () => {
	it("makes a label, renames it, recolours it, archives and restores it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Labels, {})
			yield* page.expect(HtmlLocator.role("group", { name: "Bug" })).toExist()
			yield* page.type(HtmlLocator.label("New label's name"), "Docs")
			yield* page.click(HtmlLocator.role("button", { name: "Create" }))
			const made = board.labels.named("Docs")
			assert.isDefined(made)
			yield* page.expect(HtmlLocator.role("group", { name: "Docs" })).toExist()
			// Enter, or leaving the field, sends the name typed: the field's change
			yield* page.type(HtmlLocator.label("Rename Bug"), "Defect")
			yield* page.change(HtmlLocator.label("Rename Bug"), "Defect")
			assert.strictEqual(board.labels.get("l_bug")?.name, "Defect")
			yield* page.click(HtmlLocator.role("button", { name: "Colour of Perf: Blue" }))
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Purple" }))
			assert.strictEqual(board.labels.get("l_perf")?.color, "purple")
			yield* page.expect(HtmlLocator.role("menu")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Archive Perf" }))
			assert.isTrue(board.labels.get("l_perf")?.archived)
			yield* page.expect(Locator.text("Archived")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Restore Perf" }))
			assert.isFalse(board.labels.get("l_perf")?.archived)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1360): three archived labels named Bug each had a "Restore Bug" button,
	// so a screen reader could not tell which row a Restore acted on
	it("names each archived label's Restore apart where their names are the same", async () => {
		const { board, layer } = world((board) => {
			for (const [id, color] of [
				["l_1", "red"],
				["l_2", "red"],
				["l_3", "blue"],
			] as const) {
				board.labels.create({ id, name: "Bug", color }, person(BEA, 1), `make:${id}`)
				board.labels.edit(id, "archived", false, true, person(BEA, 2), `archive:${id}`)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Labels, {})
			yield* page
				.expect(HtmlLocator.role("button", { name: "Restore Bug (Red, 1 of 2)" }))
				.toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Restore Bug (Red, 2 of 2)" }))
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Restore Bug (Blue)" }))
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.isFalse(board.labels.get("l_3")?.archived)
	})

	// SEEN 2026-12-19 (KIR-1292): at 390 wide an archived label's row read only "Archived" and
	// Restore, with no name, and a live label's name field was cut to "Defec"
	it("names every label on a phone: an archived one by its chip, a live one on a line of its own", async () => {
		const { layer } = world((board) => {
			board.labels.create({ id: "l_bug", name: "Defect", color: "red" }, person(BEA, 1), "l1")
			board.labels.create({ id: "l_old", name: "Spacey", color: "blue" }, person(BEA, 1), "l2")
			board.labels.edit("l_old", "archived", false, true, person(BEA, 2), "a2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Labels, {})
			yield* page.expect(HtmlLocator.role("group", { name: "Spacey" })).toExist()
			const [old] = page.root.all(HtmlLocator.role("group", { name: "Spacey" }))
			const [live] = page.root.all(HtmlLocator.role("group", { name: "Defect" }))
			const inside = (row: Locator.Node | undefined) =>
				row === undefined ? [] : Locator.elements(row)
			// the live row's preview is left out on a phone, the archived row's chip is not
			assert.lengthOf(
				inside(live).filter((node) => carries(node, places.wideOnly)),
				1,
			)
			assert.lengthOf(
				inside(old).filter((node) => carries(node, places.wideOnly)),
				0,
			)
			assert.include(Locator.textOf(old!), "Spacey")
			assert.isTrue(carries(live, places.wraps))
			assert.lengthOf(
				inside(live).filter((node) => carries(node, places.alone)),
				1,
			)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("says why when a rename takes a name another label has", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Labels, {})
			yield* page.type(HtmlLocator.label("Rename Bug"), "perf")
			yield* page.change(HtmlLocator.label("Rename Bug"), "perf")
			yield* page.expect(HtmlLocator.role("alert")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.strictEqual(board.labels.get("l_bug")?.name, "Bug")
	})

	it("keeps a new label's name in its field when the board did not keep the label", async () => {
		const { board, layer } = seeded()
		const services = Layer.merge(withOutside(layer), CreateLabel.toLayer(Effect.succeed(down)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Labels, {})
			yield* page.type(HtmlLocator.label("New label's name"), "Docs")
			yield* page.click(HtmlLocator.role("button", { name: "Create" }))
			yield* page.expect(HtmlLocator.label("New label's name")).toHaveValue("Docs")
			yield* page.expect(HtmlLocator.role("alert")).toHaveText("Not now.")
			yield* page.expect(HtmlLocator.role("group", { name: "Docs" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
		assert.isUndefined(board.labels.named("Docs"))
	})

	it("empties the new label's field once the board has kept the label", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Labels, {})
			yield* page.type(HtmlLocator.label("New label's name"), "Docs")
			yield* page.click(HtmlLocator.role("button", { name: "Create" }))
			yield* page.expect(HtmlLocator.label("New label's name")).toHaveValue("")
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.isDefined(board.labels.named("Docs"))
	})

	it("keeps a rename in its field when the board did not keep it", async () => {
		const { board, layer } = seeded()
		const services = Layer.merge(withOutside(layer), EditLabel.toLayer(Effect.succeed(down)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Labels, {})
			yield* page.type(HtmlLocator.label("Rename Bug"), "Defect")
			yield* page.change(HtmlLocator.label("Rename Bug"), "Defect")
			yield* page.expect(HtmlLocator.label("Rename Bug")).toHaveValue("Defect")
			yield* page.expect(HtmlLocator.role("alert")).toHaveText("Not now.")
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
		assert.strictEqual(board.labels.get("l_bug")?.name, "Bug")
	})

	it("shows the board's name once it has kept a rename", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Labels, {})
			yield* page.type(HtmlLocator.label("Rename Bug"), "Defect")
			yield* page.change(HtmlLocator.label("Rename Bug"), "Defect")
			yield* page.expect(HtmlLocator.label("Rename Defect")).toHaveValue("Defect")
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.strictEqual(board.labels.get("l_bug")?.name, "Defect")
	})
})
