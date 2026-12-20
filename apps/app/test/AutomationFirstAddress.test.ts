import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AutomationNewPage } from "../src/AutomationNewPage.ts"
import { AutomationPage } from "../src/AutomationPage.ts"
import { MadeAddressProvider } from "../src/MadeAddress.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { startsWith } from "./automationStarts.ts"
import { inStep } from "./stepPanel.ts"
import { BEA, world } from "./world.ts"

// SEEN 2026-12-19 (KIR-1236): a new webhook automation's page offered only "Make a new address": the
// address its first save made was never shown anywhere.

const BOT = `agent_${"c".repeat(32)}`
const DOOR = "https://kira-door-test.example.workers.dev"

const StageMessage = UiSchema.TaggedEnum({ ChangedRoute: { route: AppRoute } })

/** New automation, then the page it opens, in the one shell, as the app has them. */
const Shell = Html.component({
	name: "Shell",
	props: Schema.Struct({ route: AppRoute }),
	model: Schema.Struct({ route: AppRoute }),
	message: StageMessage,
}).make({
	init: ($) => ({ route: $.props.route }),
	update: (_, message) => StageMessage.match(message, { ChangedRoute: ({ route }) => ({ route }) }),
	subscriptions: ({ model }) => [
		Router.subscription(AppRoute, model.route, (route) => StageMessage.ChangedRoute({ route })),
	],
	view: (h, { route }) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						MadeAddressProvider(h, {
							key: "made-address",
							view: () =>
								ToastProvider(h, {
									props: {},
									view: () =>
										h.div.children(
											route._tag === "AutomationNew" &&
												AutomationNewPage(h, { key: "new", props: {} }),
											route._tag === "Automation" &&
												AutomationPage(h, { key: "page", props: { id: route.params.id } }),
										),
								}),
						}),
				}),
		}),
})

describe("a new webhook automation's first address", () => {
	it("is made by its first save and shown on the page that opens, the once", async () => {
		const { board, layer } = world(
			(made) => {
				made.bots.connect(BOT, "Claude", person(BEA, 2))
			},
			["anthropic/model-1"],
			undefined,
			DOOR,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shell, { route: AppRoute.Issues({ search: {} }) })
			const router = yield* Router.Router
			yield* router.push(AppRoute.AutomationNew({ search: {} }))
			yield* TestHost.settle
			yield* startsWith(page, "When its webhook is called")
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Say hello."),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* TestHost.settle
			const [made] = board.automations.list()
			const id = made?.id ?? ""
			const at = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual(at, AppRoute.Automation({ params: { id }, search: {} }))
			assert.strictEqual(board.automations.hookDigests(id, 10).length, 1)
			const address = HtmlLocator.label("Webhook address")
			yield* page.expect(address).toExist()
			// opened again, the address is not shown again: it was given the once
			yield* router.push(AppRoute.Issues({ search: {} }))
			yield* TestHost.settle
			yield* router.push(AppRoute.Automation({ params: { id }, search: {} }))
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "Make a new address" })).toExist()
			yield* page.expect(address).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN (KIR-1263): a draft's first save on its own page showed the address as a bare
	// /api/hooks/… path, where "Make a new address" gives it whole on the public door
	it("is shown whole on the public door when the first save is on the automation's own page", async () => {
		const { board, layer } = world(
			(made) => {
				made.bots.connect(BOT, "Claude", person(BEA, 2))
				made.automations.create({ id: "a1", title: "Hooked" }, person(BEA, 3), "a1")
			},
			["anthropic/model-1"],
			undefined,
			DOOR,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shell, { route: AppRoute.Issues({ search: {} }) })
			const router = yield* Router.Router
			yield* router.push(AppRoute.Automation({ params: { id: "a1" }, search: {} }))
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Write a draft" }))
			yield* startsWith(page, "When its webhook is called")
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Say hello."),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* TestHost.settle
			assert.strictEqual(board.automations.hookDigests("a1", 10).length, 1)
			// whole: on the public door, not a bare path
			const onTheDoor = Locator.make("a value on the public door", (root) =>
				Locator.elements(root).filter((node) =>
					(HtmlLocator.value(node) ?? "").startsWith(`${DOOR}/api/hooks/automation/a1/`),
				),
			)
			yield* page.expect(Locator.and(HtmlLocator.label("Webhook address"), onTheDoor)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
