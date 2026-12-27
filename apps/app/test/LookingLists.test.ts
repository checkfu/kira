import { LOOKS_ONLY } from "@kira/board/People"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { LookingLine, LookingProvider } from "../src/Looking.ts"
import { NowProvider } from "../src/Now.ts"
import { ProjectsPage } from "../src/ProjectsPage.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, beaIsMember, StageMessage, world } from "./world.ts"

const Shell = Html.component({
	name: "LookingLists",
	props: Schema.Struct({ page: Schema.Literals(["list", "board", "projects"]) }),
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
								LookingProvider(h, {
									key: "access",
									view: () =>
										h.div.children(
											LiveIssues(h, { key: "live" }),
											LookingLine(h, { key: "line" }),
											h.a.attrs({ href: "/inbox" }).children("Inbox"),
											h.props.page === "projects"
												? ProjectsPage(h, { key: "page", props: { layout: "list", zoom: "month" } })
												: IssuesPage(h, {
														key: "page",
														props: { project: null, list: "all", layout: h.props.page },
													}),
										),
								}),
						}),
				}),
		}),
})

const ada = (at: number) => person("ada@example.com", at)
const seeded = () => {
	const { board, layer, pulse } = world((made) => {
		beaIsMember(made)
		made.issues.file({ id: "i", title: "Fix login" }, ada(2), "i")
		made.projects.create({ id: "p", title: "Launch" }, ada(3), "p")
	})
	const change = (role: "viewer" | "member", at: number) =>
		Effect.gen(function* () {
			board.people.setRole(BEA, role, ada(at))
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
		})
	return { board, layer: Layer.merge(layer, TestClock.layer()), change }
}

const priority = HtmlLocator.role("gridcell", { name: "Priority: No priority" })
const urgent = HtmlLocator.role("menuitem", { name: /Urgent/u })
const done = HtmlLocator.role("menuitem", { name: /Done/u })
const inbox = HtmlLocator.role("link", { name: "Inbox" })

describe("a viewer's lists", () => {
	for (const list of ["list", "projects"] as const) {
		it(`closes the ${list} priority picker on access loss and allows edits again once restored`, async () => {
			const { layer, board, change } = seeded()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Shell, { page: list })
				yield* page.click(priority)
				yield* page.expect(urgent).toExist()
				yield* change("viewer", 4)
				yield* page.expect(Locator.text(LOOKS_ONLY)).toExist()
				yield* page.expect(urgent).toBeAbsent()
				yield* page.expect(priority).toHaveAttribute("aria-readonly", "true")
				yield* page.click(priority)
				yield* page.expect(urgent).toBeAbsent()
				yield* change("member", 5)
				yield* page.expect(urgent).toBeAbsent()
				yield* page.click(priority)
				yield* page.click(urgent)
				assert.strictEqual(
					list === "list" ? board.issues.get("i")?.priority : board.projects.get("p")?.priority,
					"urgent",
				)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})
	}

	it("drops bulk Actions and selection but keeps filtering and copying", async () => {
		const { layer, change } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shell, { page: "list" })
			const actions = HtmlLocator.role("button", { name: "Actions" })
			const archive = HtmlLocator.role("option", { name: /Archive issue/u })
			yield* page.click(HtmlLocator.role("checkbox", { name: /Fix login/u }))
			yield* page.click(actions)
			yield* page.expect(archive).toExist()
			yield* change("viewer", 4)
			yield* page.expect(archive).toBeAbsent()
			yield* page.focus(inbox)
			yield* page.press("k", { meta: true })
			yield* page.expectIgnored()
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Priority" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "No priority" }))
			yield* page.press("Escape")
			yield* page.fire(HtmlLocator.role("row", { name: /Fix login/u }), "contextmenu", {
				clientX: 40,
				clientY: 40,
				button: 2,
			})
			yield* page.expect(HtmlLocator.role("menuitem", { name: /^Copy key/u })).toExist()
			yield* page.expect(HtmlLocator.role("menuitem", { name: /^Status/u })).toBeAbsent()
			yield* change("member", 5)
			yield* page.expect(archive).toBeAbsent()
			yield* page.expect(actions).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("leaves board cards navigable without drag or edit shortcuts", async () => {
		const { layer, change } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shell, { page: "board" })
			const card = HtmlLocator.role("link", { name: /Fix login/u })
			const automate = HtmlLocator.role("link", { name: /Automate issues that come to Backlog/u })
			yield* page.expect(automate).toExist()
			yield* page.focus(inbox)
			yield* page.press("j")
			yield* TestHost.settle
			yield* page.press("s")
			yield* page.expect(done).toExist()
			yield* change("viewer", 4)
			yield* page.expect(done).toBeAbsent()
			yield* page.expect(automate).toBeAbsent()
			yield* page.focus(inbox)
			yield* page.press("j")
			yield* TestHost.settle
			yield* page.expect(card).toBeFocused()
			assert.isUndefined(Locator.all(page.root.container, card)[0]?.attrs["data-drag-item"])
			yield* page.press("s")
			yield* page.expectIgnored()
			yield* page.expect(done).toBeAbsent()
			yield* page.press("Enter")
			assert.strictEqual((yield* Router.currentRoute(AppRoute))._tag, "Issue")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers no first issue to a viewer on an empty list", async () => {
		const { layer } = world((made) => {
			beaIsMember(made)
			made.people.setRole(BEA, "viewer", ada(2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shell, { page: "list" })
			yield* page.expect(Locator.text("No issues yet")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "New issue" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
