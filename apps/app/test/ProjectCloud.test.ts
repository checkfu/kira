import { NO_CLOUD } from "@kira/board/CloudEnvironment"
import { NO_HOST } from "@kira/board/CodeSessions"
import type { CloudEnvironment } from "@kira/board/CloudEnvironment"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { PICKED_NOTE, ProjectCloud, SaveCloud } from "../src/ProjectCloud.ts"
import { HostHookOf } from "../src/settings/HostHook.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// A project's cloud environment, set from its page: the form, its limits, what it sends, and what it
// says when the server says no.

const STORED = JSON.stringify({
	cloud: { ...NO_CLOUD, apt: ["jq"], size: "standard-2" },
	env: "env_1",
})

const Stage = (stored: string | null, picked = false) =>
	Html.component({
		name: "CloudStage",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					ProjectCloud(h, { key: "cloud", props: { id: "p1", archived: false, stored, picked } }),
			}),
	})

const saving = (
	sent: Array<{ cloud: CloudEnvironment | null; was: string | null }>,
	refuse: string | null = null,
	/** the models the agent service runs: none is a workspace with no agent service */
	models: ReadonlyArray<string> = ["a-model"],
) =>
	Layer.merge(
		world(undefined, models).layer,
		SaveCloud.toLayer(
			Effect.succeed(({ cloud, was }) =>
				refuse === null ? Effect.sync(() => void sent.push({ cloud, was })) : Effect.fail(refuse),
			),
		),
	)

const open = HtmlLocator.role("button", { name: /^Cloud environment/u })

describe("a project's cloud environment, in its page", () => {
	it("says that what is set is not used while an environment is picked, and nothing when none is", async () => {
		await Effect.gen(function* () {
			const picked = yield* HtmlPlay.make(Stage(STORED, true), {})
			yield* picked.click(open)
			yield* picked.expect(Locator.text(PICKED_NOTE)).toExist()
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
		await Effect.gen(function* () {
			const none = yield* HtmlPlay.make(Stage(STORED), {})
			yield* none.click(open)
			yield* none.expect(Locator.text(PICKED_NOTE)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})

	it("is a row that says what it holds, and the form opens on it", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(STORED), {})
			yield* page
				.expect(HtmlLocator.role("button", { name: "Cloud environment: standard-2 · 1 package" }))
				.toExist()
			yield* page.click(open)
			yield* page.expect(HtmlLocator.label("Apt packages")).toHaveValue("jq")
			yield* page
				.expect(Locator.text("Don't put secrets in the script", { exact: false }))
				.toExist()
			yield* page
				.expect(Locator.text("keeps the environment it started with", { exact: false }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(saving([])), Effect.runPromise)
	})

	it("sends what was typed, over what it read, and closes once it is taken", async () => {
		const sent: Array<{ cloud: CloudEnvironment | null; was: string | null }> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(null), {})
			yield* page.click(open)
			yield* page.type(HtmlLocator.label("Apt packages"), "ripgrep")
			yield* page.type(
				HtmlLocator.label("Setup script (bash, up to 16,384 characters)"),
				"echo ready",
			)
			yield* page.change(HtmlLocator.label("Network"), "listed")
			yield* page.type(HtmlLocator.label("Allowed hosts (one a line, exact names)"), "github.com")
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
		}).pipe(Effect.scoped, Effect.provide(saving(sent)), Effect.runPromise)
		assert.deepStrictEqual(sent, [
			{
				cloud: {
					...NO_CLOUD,
					apt: ["ripgrep"],
					setup: "echo ready",
					network: { _tag: "Listed", hosts: ["github.com"] },
				},
				was: null,
			},
		])
	})

	it("has a browser switch that is off unless turned on, says in plain words what it allows, and sends it on", async () => {
		const sent: Array<{ cloud: CloudEnvironment | null; was: string | null }> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(null), {})
			yield* page.click(open)
			const browser = HtmlLocator.role("checkbox", { name: "A browser on the machine" })
			yield* page.expect(browser).toExist()
			yield* page
				.expect(
					Locator.text("opens pages, clicks and types in a browser on its machine", {
						exact: false,
					}),
				)
				.toExist()
			yield* page.expect(Locator.text("Off unless you turn it on", { exact: false })).toExist()
			yield* page.expect(Locator.text("words from outside", { exact: false })).toExist()
			yield* page.click(browser)
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
		}).pipe(Effect.scoped, Effect.provide(saving(sent)), Effect.runPromise)
		assert.deepStrictEqual(sent, [{ cloud: { ...NO_CLOUD, browser: true }, was: null }])
	})

	it("says there is no agent service where there is none, and offers no browser for it", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(null), {})
			yield* page.click(open)
			yield* page.expect(Locator.text(NO_HOST, { exact: false })).toExist()
			yield* page
				.expect(HtmlLocator.role("checkbox", { name: "A browser on the machine" }))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(saving([], null, [])), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(null), {})
			yield* page.click(open)
			yield* page.expect(Locator.text(NO_HOST, { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(saving([])), Effect.runPromise)
	})

	it("shows the switch on when it is stored on, and sends it off when turned off", async () => {
		const sent: Array<{ cloud: CloudEnvironment | null; was: string | null }> = []
		const withBrowser = JSON.stringify({ cloud: { ...NO_CLOUD, browser: true }, env: "env_1" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(withBrowser), {})
			yield* page
				.expect(HtmlLocator.role("button", { name: "Cloud environment: standard-1 · browser" }))
				.toExist()
			yield* page.click(open)
			const browser = HtmlLocator.role("checkbox", { name: "A browser on the machine" })
			yield* page.click(browser)
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
		}).pipe(Effect.scoped, Effect.provide(saving(sent)), Effect.runPromise)
		assert.deepStrictEqual(sent, [{ cloud: { ...NO_CLOUD, browser: false }, was: withBrowser }])
	})

	it("says what is wrong with the form and sends nothing", async () => {
		const sent: Array<{ cloud: CloudEnvironment | null; was: string | null }> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(null), {})
			yield* page.click(open)
			yield* page.type(HtmlLocator.label("Apt packages"), "--allow-unauthenticated")
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.expect(Locator.text("is not a Debian package name", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(saving(sent)), Effect.runPromise)
		assert.deepStrictEqual(sent, [])
	})

	it("says the server's words when it will not, and stays open to try again", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(STORED), {})
			yield* page.click(open)
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page
				.expect(
					Locator.text("Only this project's lead sets where its sessions run", { exact: false }),
				)
				.toExist()
			yield* page.expect(HtmlLocator.label("Apt packages")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(
				saving(
					[],
					"Only this project's lead sets where its sessions run, the secrets they get and what their machines hold.",
				),
			),
			Effect.runPromise,
		)
	})

	it("says a value it cannot read, never taking it for none, and takes it away on request", async () => {
		const sent: Array<{ cloud: CloudEnvironment | null; was: string | null }> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage('{"v":2}'), {})
			yield* page
				.expect(HtmlLocator.role("button", { name: "Cloud environment: Could not be read" }))
				.toExist()
			yield* page.click(open)
			yield* page
				.expect(
					Locator.text("could not be read, so sessions of this project do not start", {
						exact: false,
					}),
				)
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Take it away" }))
		}).pipe(Effect.scoped, Effect.provide(saving(sent)), Effect.runPromise)
		assert.deepStrictEqual(sent, [{ cloud: null, was: '{"v":2}' }])
	})

	it("says the agent service sets no machine's size, where it doesn't, and offers none", async () => {
		const sent: Array<{ cloud: CloudEnvironment | null; was: string | null }> = []
		const older = HostHookOf.toLayer(
			Effect.succeed(() =>
				Effect.succeed({
					state: "off" as const,
					registeredAt: null,
					heardAt: null,
					lacks: [],
					machines: false,
					budgets: null,
					efforts: null,
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(STORED), {})
			yield* page
				.expect(HtmlLocator.role("button", { name: "Cloud environment: 1 package" }))
				.toExist()
			yield* page.click(open)
			yield* page
				.expect(Locator.text("This agent service can't set a machine's size", { exact: false }))
				.toExist()
			yield* page.expect(HtmlLocator.label("Machine size")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(older, saving(sent))),
			Effect.runPromise,
		)
		assert.strictEqual(sent.length, 1)
	})
})
