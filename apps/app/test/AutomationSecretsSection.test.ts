import type { Definition } from "@kira/board/Automations"
import { person } from "@kira/board/Values"
import { Effect, Layer, Redacted, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it, vi } from "vitest"
import { AutomationPage } from "../src/AutomationPage.ts"
import { typedSecret } from "../src/AutomationSecretsSection.ts"
import { KeepSecret } from "../src/kira.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { inStep } from "./stepPanel.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A person's secrets on an automation's page: added with a value that is sent and never shown,
// picked into a request's header, and taken away.

const BOT = `agent_${"c".repeat(32)}`
const TOKEN = "tok-5f1e0c77-never-shown"

const posting: Definition = {
	trigger: { kind: "manual" },
	start: "post",
	steps: {
		post: {
			kind: "web",
			method: "POST",
			url: "https://api.example.com/v1/notes",
			headers: { "X-Kind": "note" },
			next: null,
		},
	},
	bot: BOT,
	budget: 100,
}

const ThePage = Html.component({
	name: "ThePage",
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
					view: () => AutomationPage(h, { key: "page", props: { id: "a1" } }),
				}),
		}),
})

/** The same page on its Settings tab, where its person's secrets live. */
const TheSettings = Html.component({
	name: "TheSettings",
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
					view: () => AutomationPage(h, { key: "page", props: { id: "a1", tab: "settings" } }),
				}),
		}),
})

const button = (name: string) => HtmlLocator.role("button", { name })

describe("a person's secrets on an automation's page", () => {
	it("are added, picked into a header and removed, the value sent once and shown nowhere", async () => {
		const { layer, board } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Post notes" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, posting, person(BEA, 4), "d1")
		})
		// the warning is a development page's alone
		vi.stubGlobal("location", new URL("http://localhost/"))
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
		const sent: Array<string> = []
		// the server in short: the value is the agent service's, the rest the board's
		const keeps = KeepSecret.toLayer(
			Effect.succeed(({ to, value }) =>
				Effect.sync(() => {
					sent.push(Redacted.value(value))
					if (to._tag === "Add") {
						board.secrets.added(to.secret, { vault: "v1", credential: "c1" }, person(BEA, 5))
					}
					return { error: null }
				}),
			),
		)
		await Effect.gen(function* () {
			// the secrets are the Settings tab's; the steps that use them are the build's
			const settings = yield* HtmlPlay.make(TheSettings, {})
			yield* settings.click(button("Add a secret"))
			yield* settings.type(HtmlLocator.label("Name"), "post key")
			yield* settings.type(
				HtmlLocator.label("Address it may be sent to"),
				"https://api.example.com/v1",
			)
			yield* settings.type(HtmlLocator.label("Value"), TOKEN)
			yield* settings.click(button("Save secret"))
			assert.deepStrictEqual(sent, [TOKEN])
			yield* settings.expect(HtmlLocator.label("Value")).toBeAbsent()
			yield* settings.expect(Locator.text("POST_KEY")).toExist()
			yield* settings.expect(Locator.text(TOKEN)).toBeAbsent()

			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.click(button("More"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			yield* inStep(
				page,
				"Post",
				Effect.gen(function* () {
					yield* page.click(button("Fill in X-Kind"))
					yield* page.click(HtmlLocator.role("menuitem", { name: "Secret: POST_KEY" }))
				}),
			)
			yield* page.click(button("Save draft"))
			const saved = board.automations.version("a1", 2)
			assert.deepStrictEqual(saved?.problems, [])
			const step = saved?.definition.steps["post"]
			assert.deepStrictEqual(step?.kind === "web" ? step.headers : undefined, {
				Authorization: "Bearer {{secrets.POST_KEY}}",
			})

			yield* settings.click(button("Remove POST_KEY"))
			yield* settings.click(button("Remove"))
			assert.deepStrictEqual(board.secrets.list(person(BEA, 9)), [])
			yield* page.expect(button("Remove POST_KEY")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.provideMerge(keeps, layer)), Effect.runPromise)
		// the page, its form and the section all read the reader's locale (KIR-645)
		assert.deepStrictEqual(
			warn.mock.calls
				.map((call) => String(call[0]))
				.filter((line) => line.includes("ignores the LocaleProvider")),
			[],
		)
		warn.mockRestore()
		vi.unstubAllGlobals()
	})

	it("say what is wrong with what was typed, without the value", () => {
		const typed = {
			"secret-name": "key",
			"secret-site": "https://api.example.com",
			"secret-header": "X-Key",
			"secret-before": "",
			"secret-value": TOKEN,
		}
		const made = typedSecret(typed)
		assert.ok("value" in made)
		assert.deepStrictEqual(
			{ ...made, value: Redacted.value(made.value) },
			{
				to: {
					_tag: "Add",
					secret: { name: "KEY", site: "https://api.example.com", header: "X-Key", before: "" },
				},
				value: TOKEN,
			},
		)
		for (const wrong of [
			{ "secret-name": "1" },
			{ "secret-site": "http://api.example.com" },
			{ "secret-header": "Content-Type" },
			{ "secret-value": `${TOKEN} and more` },
		]) {
			const refused = typedSecret({ ...typed, ...wrong })
			assert.ok("why" in refused)
			assert.notInclude(JSON.stringify(refused), TOKEN)
		}
	})
})
