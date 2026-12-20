import { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CreateLabel, EditLabel } from "../src/Kira.ts"
import { Labels } from "../src/settings/Labels.ts"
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
