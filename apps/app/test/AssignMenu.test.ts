import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { assignPick } from "../src/IssuePickers.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NewIssueKey } from "../src/NewIssueKey.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on live: a person who had just made a bot pressed A on an issue and found only people; giving
// the issue to the bot was under "+ Add". One menu gives an issue to a person or to a bot, wherever
// it opens: people first, then the bots under their own heading.

const CAS = "cas@example.com"
const REX = `agent_${"e".repeat(32)}`
const MAX = `agent_${"f".repeat(32)}`

const PLACES = ["page", "list", "board", "new"] as const

const Stage = Html.component({
	name: "Stage",
	props: Schema.Struct({ place: Schema.Literals(PLACES) }),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () =>
								// beside each other, not one or another: each part asks for services of its own
								h.div.children(
									h.props.place === "page" && IssuePage(h, { key: "page", props: { number: 1 } }),
									h.props.place === "new" &&
										NewIssueKey(h, { key: "new", props: { project: null } }),
									(h.props.place === "list" || h.props.place === "board") &&
										IssuesPage(h, {
											key: "list",
											props: { project: null, list: "all", layout: h.props.place },
										}),
								),
						}),
				}),
		}),
})

/** Bea and Cas, an issue that is Cas's, and two bots connected. */
const seeded = () =>
	world((board) => {
		board.people.invite(CAS, person(BEA, 1))
		board.people.join(CAS, "Cas", person(CAS, 2))
		board.bots.connect(REX, "Rex", person(BEA, 2))
		board.bots.connect(MAX, "Max", person(BEA, 3))
		board.issues.file(
			{ id: "i1", title: "Fix the login", status: "todo", assignee: CAS },
			person(BEA, 4),
			"i",
		)
	})

const choice = (name: string) => HtmlLocator.role("menuitem", { name })
const bots = HtmlLocator.role("group", { name: "Bots" })
const inBots = (name: string) => Locator.inside(bots, choice(name))

/** The menu's choices in their order, with the digit each is picked by. */
const offered = (root: Parameters<typeof Locator.elements>[0]) =>
	Locator.elements(root)
		.filter((node) => node.attrs?.["role"] === "menuitem")
		.map((node) =>
			Locator.textOf(node)
				.replaceAll(/[\s✓]+/gu, " ")
				.trim(),
		)

/** The Assign menu opened where it is: by its trigger, or by A on the issue's row or card. */
const opened = (place: (typeof PLACES)[number]) =>
	Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Stage, { place })
		yield* TestHost.settle
		if (place === "page") {
			yield* page.click(HtmlLocator.role("button", { name: "Assignee: Cas" }))
		} else if (place === "new") {
			yield* page.press("c", { code: "KeyC" })
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Assign" }))
		} else {
			yield* page.press("j", { code: "KeyJ" })
			yield* TestHost.settle
			yield* page.press("a", { code: "KeyA" })
		}
		yield* TestHost.settle
		return page
	})

describe("a pick in the Assign menu", () => {
	it("is a person, nobody, a bot, or no bot", () => {
		assert.deepStrictEqual(assignPick(CAS), { _tag: "Person", email: CAS })
		assert.deepStrictEqual(assignPick(":none"), { _tag: "Nobody" })
		assert.deepStrictEqual(assignPick(`:also:delegate:${REX}`), { _tag: "Bot", id: REX })
		assert.deepStrictEqual(assignPick(":also:delegate:"), { _tag: "NoBot" })
	})
})

describe.each(PLACES)("the Assign menu (%s)", (place) => {
	it("offers the people, then the bots under their heading, counted on by number", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened(place)
			yield* page.expect(inBots("Rex")).toExist()
			yield* page.expect(inBots("Max")).toExist()
			yield* page.expect(Locator.inside(bots, choice("Cas"))).toBeAbsent()
			const names = offered(page.root.container).map((words) => words.replace(/ ?\d$/u, ""))
			assert.isBelow(names.indexOf("Cas"), names.indexOf("Rex"))
			assert.isBelow(names.indexOf("Bea"), names.indexOf("Rex"))
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe.each(["page", "list", "board"] as const)("a bot picked on an issue (%s)", (place) => {
	it("does it for whoever it belongs to; picked again, it is taken off", async () => {
		const { layer, board } = seeded()
		const stands = () => {
			const issue = board.issues.get("i1")
			return [issue?.assignee, issue?.delegate]
		}
		await Effect.gen(function* () {
			const page = yield* opened(place)
			yield* page.click(inBots("Rex"))
			yield* TestHost.settle
			assert.deepStrictEqual(stands(), [CAS, REX])
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* opened(place)
			yield* page.expect(inBots("Rex")).toHaveAttribute("aria-current", "true")
			yield* page.click(inBots("Rex"))
			yield* TestHost.settle
			assert.deepStrictEqual(stands(), [CAS, null])
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is picked by its number, and so is a person, who leaves the bot be", async () => {
		const { layer, board } = seeded()
		const pressed = (name: string) =>
			Effect.gen(function* () {
				const page = yield* opened(place)
				const digit = offered(page.root.container)
					.find((words) => words.includes(name))
					?.at(-1)
				yield* page.type(HtmlLocator.role("searchbox"), digit ?? "")
				yield* TestHost.settle
			}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		await pressed("Max")
		assert.strictEqual(board.issues.get("i1")?.delegate, MAX)
		await Effect.gen(function* () {
			const page = yield* opened(place)
			yield* page.click(choice("Bea"))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		const issue = board.issues.get("i1")
		assert.deepStrictEqual([issue?.assignee, issue?.delegate], [BEA, MAX])
	})
})

describe("a bot picked for several rows", () => {
	it("is given them all when only some have it, and taken off when all do", async () => {
		const { layer, board } = seeded()
		board.issues.file({ id: "i2", title: "Sort it", status: "todo" }, person(BEA, 5), "i2")
		const onBoth = () => ["i1", "i2"].map((id) => board.issues.get(id)?.delegate)
		const picked = Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { place: "list" })
			yield* TestHost.settle
			yield* page.press("j", { code: "KeyJ" })
			yield* page.press("x", { code: "KeyX" })
			yield* page.press("j", { code: "KeyJ" })
			yield* page.press("x", { code: "KeyX" })
			yield* page.press("a", { code: "KeyA" })
			yield* TestHost.settle
			yield* page.click(inBots("Rex"))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)))
		// whichever of the two the menu opens on
		board.issues.edit("i1", "delegate", null, REX, person(BEA, 6), "d1")
		await Effect.runPromise(picked)
		assert.deepStrictEqual(onBoth(), [REX, REX])
		board.issues.edit("i1", "delegate", REX, null, person(BEA, 7), "d2")
		await Effect.runPromise(picked)
		assert.deepStrictEqual(onBoth(), [REX, REX])
		await Effect.runPromise(picked)
		assert.deepStrictEqual(onBoth(), [null, null])
	})
})

describe("the Assign menu's search", () => {
	it("looks through both: a bot's name finds the bot, a person's hides the bots' heading", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened("list")
			const search = HtmlLocator.role("searchbox")
			yield* page.type(search, "Rex")
			yield* page.expect(inBots("Rex")).toExist()
			yield* page.expect(choice("Cas")).toBeAbsent()
			yield* page.expect(Locator.text("No matches")).toBeAbsent()
			yield* page.type(search, "Cas")
			yield* page.expect(choice("Cas")).toExist()
			yield* page.expect(bots).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("has no heading where nobody has a bot", async () => {
		const { layer } = world((board) => {
			board.people.invite(CAS, person(BEA, 1))
			board.people.join(CAS, "Cas", person(CAS, 2))
			board.issues.file({ id: "i1", title: "Fix", assignee: CAS }, person(BEA, 4), "i")
		})
		await Effect.gen(function* () {
			const page = yield* opened("page")
			yield* page.expect(choice("Cas")).toExist()
			yield* page.expect(bots).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("an issue's page with a bot on it", () => {
	it("shows the bot under its assignee, and Add no longer offers one", async () => {
		const { layer, board } = seeded()
		board.issues.edit("i1", "delegate", null, REX, person(BEA, 5), "d")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { place: "page" })
			yield* page.expect(HtmlLocator.role("button", { name: "Delegate: Rex" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add a property" }))
			yield* page.expect(choice("Estimate")).toExist()
			yield* page.expect(choice("Delegate to a bot")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("a new issue given to a bot", () => {
	it("is filed for it in one step, with its assignee as picked", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened("new")
			yield* page.click(inBots("Rex"))
			yield* page.click(HtmlLocator.role("button", { name: "Assign" }))
			yield* page.click(choice("Cas"))
			yield* page.expect(HtmlLocator.role("button", { name: "Delegate: Rex" })).toExist()
			yield* page.type(HtmlLocator.label("Issue title"), "Sort the invoices")
			yield* page.click(HtmlLocator.role("button", { name: /^Create/u }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		const filed = board.issues
			.list({}, { take: 10 })
			.entries.find((each) => each.title === "Sort the invoices")
		assert.deepStrictEqual([filed?.assignee, filed?.delegate], [CAS, REX])
	})
})
