import type { Milestone } from "@kira/board/Milestones"
import { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { changeOf, milestoneField } from "../src/fields.ts"
import { pickedChange } from "../src/IssuePickers.ts"
import { CreateMilestone } from "../src/Kira.ts"
import { withOutside } from "./outside.ts"
import { TheMilestones } from "./TheMilestones.ts"
import { BEA, world } from "./world.ts"

// A project's milestones on its page: each with its progress, made, renamed, moved to a day and
// deleted as the board keeps them; and what an issue's page picks from them.

const seeded = (target: number | null = null) =>
	world((board) => {
		board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "pk")
		board.milestones.create(
			{ id: "m1", project: "p1", name: "Alpha", target },
			person(BEA, 1),
			"m1",
		)
		board.issues.file({ id: "a", title: "One", project: "p1" }, person(BEA, 2), "k1")
		board.issues.file({ id: "b", title: "Two", project: "p1" }, person(BEA, 2), "k2")
		board.issues.edit("a", "milestone", null, "m1", person(BEA, 3), "e1")
		board.issues.edit("b", "milestone", null, "m1", person(BEA, 3), "e2")
		board.issues.edit("b", "status", "backlog", "done", person(BEA, 4), "e3")
	})

describe("a milestone's count", () => {
	// KIR-666: "1 of 2" was a number to look at; it opens the project's issues that are in it
	it("opens the project's issues in that milestone", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheMilestones, { project: "p1", archived: false })
			yield* page
				.expect(HtmlLocator.role("link", { name: "Alpha: 1 of 2 done, show its issues" }))
				.toHaveAttribute("href", "/project/p1/issues?milestone=m1")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("a project's milestones", () => {
	const due = HtmlLocator.role("group", { name: "Day Alpha is due" })
	const day = Locator.inside(due, HtmlLocator.role("spinbutton", { name: "Day" }))

	it.each(["keyboard", "phone"])(
		"saves a day typed on a %s as one undoable change",
		async (via) => {
			const { board, layer } = seeded(20_270_115)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheMilestones, { project: "p1", archived: false })
				yield* page.focus(day)
				const digit = (value: string) =>
					via === "keyboard" ? page.keydown(day, value) : page.type(day, value)
				yield* digit("2")
				assert.strictEqual(board.milestones.get("m1")?.target, 20_270_115)
				yield* digit("5")
				assert.strictEqual(board.milestones.get("m1")?.target, 20_270_125)
			}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
			board.undoLast(person(BEA, Date.now()), 0, "undo")
			assert.strictEqual(board.milestones.get("m1")?.target, 20_270_115)
		},
	)

	it.each(["Enter", "Tab", "blur"])("keeps a single digit on %s", async (finish) => {
		const { board, layer } = seeded(20_270_115)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheMilestones, { project: "p1", archived: false })
			yield* page.focus(day)
			yield* page.keydown(day, "2")
			assert.strictEqual(board.milestones.get("m1")?.target, 20_270_115)
			if (finish === "blur") {
				yield* page.blur(day)
			} else {
				yield* page.keydown(day, finish)
				if (finish === "Tab") {
					yield* page.expectIgnored()
					yield* page.focus(Locator.inside(due, HtmlLocator.role("spinbutton", { name: "Year" })))
				}
			}
			assert.strictEqual(board.milestones.get("m1")?.target, 20_270_102)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("keeps the original day when a typed date does not exist", async () => {
		const { board, layer } = seeded(20_270_215)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheMilestones, { project: "p1", archived: false })
			yield* page.focus(day)
			yield* page.keydown(day, "2")
			yield* page.keydown(day, "9")
			yield* page.expect(Locator.text("February 2027 has 28 days.")).toExist()
			assert.strictEqual(board.milestones.get("m1")?.target, 20_270_215)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("keeps another member's rename when it arrives during typing", async () => {
		const { board, layer, pulse } = seeded()
		const ada = "ada@example.com"
		board.people.invite(ada, person(BEA, 5))
		board.people.join(ada, "Ada", person(ada, 6))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheMilestones, {
				project: "p1",
				archived: false,
				live: true,
			})
			yield* page.focus(HtmlLocator.label("Rename Alpha"))
			yield* page.type(HtmlLocator.label("Rename Alpha"), "First")
			board.milestones.edit("m1", "name", "Alpha", "Beta", person(ada, 7), "rename")
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			const name = HtmlLocator.label("Rename Beta")
			yield* page.type(name, "First pass")
			yield* page.blur(name)
			assert.strictEqual(board.milestones.get("m1")?.name, "Beta")
			yield* page.expect(name).toHaveValue("Beta")
			yield* page.expect(Locator.text("You wrote: “First pass”")).toExist()
			yield* page.focus(name)
			yield* page.type(name, "Final")
			yield* page.blur(name)
			assert.strictEqual(board.milestones.get("m1")?.name, "Final")
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer()]),
			Effect.runPromise,
		)
	})

	it("show how far along each is, and make, rename and delete one as the board keeps them", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheMilestones, { project: "p1", archived: false })
			yield* page.expect(HtmlLocator.role("group", { name: "Alpha" })).toExist()
			yield* page.expect(Locator.text("1 of 2")).toExist()
			yield* page.expect(HtmlLocator.role("progressbar", { name: "Alpha: 1 of 2 done" })).toExist()
			yield* page.type(HtmlLocator.label("New milestone's name"), "Beta")
			yield* page.click(HtmlLocator.role("button", { name: "Add" }))
			assert.isDefined(board.milestones.named("p1", "Beta"))
			yield* page.expect(HtmlLocator.role("group", { name: "Beta" })).toExist()
			const name = HtmlLocator.label("Rename Alpha")
			yield* page.focus(name)
			yield* page.type(name, "First")
			yield* page.blur(name)
			assert.strictEqual(board.milestones.get("m1")?.name, "First")
			yield* page.click(HtmlLocator.role("button", { name: "Delete First" }))
			assert.isTrue(board.milestones.get("m1")?.archived)
			yield* page.expect(HtmlLocator.role("group", { name: "First" })).toBeAbsent()
			// its issues read as in none
			assert.isNull(board.issues.get("a")?.milestone)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN: the next name, typed while the last was on its way, showed in the field but was not kept:
	// Add stayed off and Enter did nothing
	it("take the next name while the last one is on its way", async () => {
		const { board, layer } = seeded()
		const answers = [
			Deferred.makeUnsafe<Milestone, Refused>(),
			Deferred.makeUnsafe<Milestone, Refused>(),
		] as const
		const asked: Array<string> = []
		const makes = CreateMilestone.toLayer(
			Effect.succeed(({ name }) =>
				Effect.suspend(() => Deferred.await(answers[asked.push(name) === 1 ? 0 : 1])),
			),
		)
		const name = HtmlLocator.label("New milestone's name")
		const add = HtmlLocator.role("button", { name: "Add" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheMilestones, { project: "p1", archived: false })
			yield* page.type(name, "Beta")
			yield* page.click(add)
			yield* page.expect(name).toHaveValue("")
			yield* page.type(name, "Gamma")
			const made = board.milestones.get("m1")
			assert.isDefined(made)
			yield* Deferred.succeed(answers[0], made)
			yield* TestHost.settle
			yield* page.expect(name).toHaveValue("Gamma")
			yield* page.click(add)
			assert.deepStrictEqual(asked, ["Beta", "Gamma"])
			// a refused one is back in the field, to mend
			yield* Deferred.fail(answers[1], new Refused({ tag: "Unavailable", message: "Not now." }))
			yield* TestHost.settle
			yield* page.expect(name).toHaveValue("Gamma")
			yield* page.expect(Locator.text("Not now.")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(withOutside(Layer.mergeAll(layer, makes))),
			Effect.runPromise,
		)
	})

	// SEEN (KIR-1168): Delete took a milestone off its issues with no notice; only ⌘Z on the page undid it
	it.each([false, true])(
		"restores a deleted milestone and its issues with Undo (left the page: %s)",
		async (away) => {
			const { board, layer } = seeded()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheMilestones, { project: "p1", archived: false })
				yield* page.click(HtmlLocator.role("button", { name: "Delete Alpha" }))
				yield* TestHost.settle
				yield* page.expect(HtmlLocator.role("group", { name: "Alpha" })).toBeAbsent()
				const inNotice = (locator: Locator.Locator) =>
					Locator.inside(Locator.attr("data-toast-viewport", ""), locator)
				yield* page.expect(inNotice(Locator.text("Deleted the milestone Alpha"))).toExist()
				page.root.setProps({ project: "p1", archived: false, away })
				yield* TestHost.settle
				yield* page.click(inNotice(HtmlLocator.role("button", { name: "Undo" })))
				yield* TestHost.settle
				page.root.setProps({ project: "p1", archived: false })
				yield* TestHost.settle
				yield* page.expect(HtmlLocator.role("group", { name: "Alpha" })).toExist()
			}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
			assert.isFalse(board.milestones.get("m1")?.archived)
			assert.strictEqual(board.issues.get("a")?.milestone, "m1")
		},
	)

	it("explains a refused restore after someone reuses the name", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheMilestones, { project: "p1", archived: false })
			yield* page.click(HtmlLocator.role("button", { name: "Delete Alpha" }))
			yield* TestHost.settle
			page.root.setProps({ project: "p1", archived: false, away: true })
			yield* TestHost.settle
			board.milestones.create({ id: "m2", project: "p1", name: "Alpha" }, person(BEA, 6), "new")
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Couldn't restore the milestone")).toExist()
			assert.isTrue(board.milestones.get("m1")?.archived)
			assert.isFalse(board.milestones.get("m2")?.archived)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("move with the arrow keys on their handles, and the page says where one now stands", async () => {
		const { board, layer } = seeded()
		for (const name of ["Beta", "Gamma"]) {
			board.milestones.create({ id: name, project: "p1", name }, person(BEA, 5), name)
		}
		const names = () => board.milestones.of("p1").map((each) => each.name)
		const handle = (name: string) => HtmlLocator.role("button", { name: `Move ${name}` })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheMilestones, { project: "p1", archived: false })
			yield* page.keydown(handle("Alpha"), "ArrowDown")
			assert.deepStrictEqual(names(), ["Beta", "Alpha", "Gamma"])
			yield* page.expect(Locator.text("Alpha is now 2 of 3")).toExist()
			yield* page.keydown(handle("Alpha"), "ArrowDown")
			assert.deepStrictEqual(names(), ["Beta", "Gamma", "Alpha"])
			// the last has nowhere further down to go
			yield* page.keydown(handle("Alpha"), "ArrowDown")
			yield* page.expectIgnored()
			yield* page.keydown(handle("Gamma"), "ArrowUp")
			assert.deepStrictEqual(names(), ["Gamma", "Beta", "Alpha"])
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("say why when a name is taken", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheMilestones, { project: "p1", archived: false })
			yield* page.type(HtmlLocator.label("New milestone's name"), "alpha")
			yield* page.click(HtmlLocator.role("button", { name: "Add" }))
			yield* page.expect(HtmlLocator.role("alert")).toExist()
			yield* page.expect(HtmlLocator.label("New milestone's name")).toHaveValue("alpha")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.lengthOf(board.milestones.of("p1"), 1)
	})
})

describe("an issue's milestone as a field", () => {
	it("is one of its project's, each a choice, with none as the way to clear it", () => {
		const listed = [
			{
				id: "m1",
				project: "p1",
				name: "Alpha",
				target: null,
				position: "a",
				archived: false,
				createdAt: 1,
				issues: 0,
				done: 0,
			},
		]
		assert.deepStrictEqual(
			milestoneField(listed).options?.map((option) => [option.value, option.label]),
			[["m1", "Alpha"]],
		)
		assert.deepStrictEqual(changeOf("milestone", "m1"), { milestone: "m1" })
		assert.deepStrictEqual(changeOf("milestone", null), { milestone: null })
		assert.deepStrictEqual(pickedChange("milestone", "m1"), { milestone: "m1" })
		assert.deepStrictEqual(pickedChange("milestone", ":none"), { milestone: null })
	})
})
