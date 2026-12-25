import { Effect, Layer, Redacted, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import type { ProjectSecretShown, RepoAccessShown } from "@kira/board/ProjectSecrets"
import {
	ProjectRepoAccess,
	Secrets,
	RemoveRepoAccess,
	RemoveSecret,
	RepoAccessOf,
	SecretsOf,
	SetRepoAccess,
	UseGitHubApp,
	SetSecret,
} from "../src/ProjectSecrets.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// A project's repository access and secrets, given in its page: what each form sends and what it
// says. The value is typed once, goes in one request, and is not in the page afterwards.

const REPO = "https://github.com/acme/api"
const TOKEN = "ghp-4d7a1c-never-shown"
const NEXT = "ghp-7b31-the-one-after"

interface Sent {
	readonly line: string
}

const Stage = (repo: string | null, archived = false) =>
	Html.component({
		name: "SecretsStage",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					h.div.children(
						ProjectRepoAccess(h, { key: "access", props: { id: "p1", archived, repo } }),
						Secrets(h, { key: "secrets", props: { of: "projects", id: "p1", archived } }),
					),
			}),
	})

const serving = (
	state: {
		access: RepoAccessShown
		secrets: ReadonlyArray<ProjectSecretShown>
	},
	sent: Array<Sent>,
	refuse: string | null = null,
) => {
	const act = (line: string, value?: string) =>
		refuse === null
			? Effect.sync(() => void sent.push({ line: value === undefined ? line : `${line} ${value}` }))
			: Effect.fail(refuse)
	return Layer.mergeAll(
		world().layer,
		RepoAccessOf.toLayer(Effect.succeed(() => Effect.succeed(state.access))),
		SecretsOf.toLayer(Effect.succeed(() => Effect.succeed({ secrets: state.secrets }))),
		SetRepoAccess.toLayer(Effect.succeed(({ value }) => act("set access", Redacted.value(value)))),
		UseGitHubApp.toLayer(Effect.succeed(() => act("use the app"))),
		RemoveRepoAccess.toLayer(Effect.succeed(() => act("remove access"))),
		SetSecret.toLayer(
			Effect.succeed(({ of, name, value, hosts, header }) =>
				act(
					`set ${name} to ${hosts.join(",")}${header === undefined ? "" : ` in ${header}`}${of === "bots" ? " for a bot" : ""}`,
					Redacted.value(value),
				),
			),
		),
		RemoveSecret.toLayer(Effect.succeed(({ name }) => act(`remove ${name}`))),
	)
}

const NONE = { access: { _tag: "None" } as const, secrets: [] }
const openAccess = HtmlLocator.role("button", { name: /^Repository access/u })
const openSecrets = HtmlLocator.role("button", { name: /^Secrets/u })

describe("a project's repository access, in its page", () => {
	it("offers the workspace's GitHub app where it is on the repository, and then says so", async () => {
		const sent: Array<Sent> = []
		const use = HtmlLocator.role("button", { name: "Use the GitHub app" })
		const opened = (access: RepoAccessShown, offered: boolean) =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Stage(REPO), {})
				yield* page.click(openAccess)
				yield* page.expect(HtmlLocator.role("dialog", { name: "Repository access" })).toExist()
				yield* offered ? page.click(use) : page.expect(use).toBeAbsent()
				if (access._tag === "Set") {
					yield* page.expect(Locator.text("replaced every hour", { exact: false })).toExist()
				}
			}).pipe(
				Effect.scoped,
				Effect.provide(serving({ access, secrets: [] }, sent)),
				Effect.runPromise,
			)
		await opened({ _tag: "None" }, false)
		await opened({ _tag: "None", canApp: true }, true)
		const set = { _tag: "Set", canApp: true, byApp: true, repo: REPO, by: "Ada", at: null } as const
		await opened(set, false)
		assert.deepStrictEqual(sent, [{ line: "use the app" }])
	})

	it("sends the token typed, once, and the page does not keep it", async () => {
		const sent: Array<Sent> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(REPO), {})
			yield* page.click(openAccess)
			yield* page.expect(Locator.text("No access yet", { exact: false })).toExist()
			yield* page.expect(Locator.text("smallest rights", { exact: false })).toExist()
			yield* page.expect(Locator.text("Contents: Read-only", { exact: false })).toExist()
			yield* page.type(HtmlLocator.label("Token"), `${TOKEN}\n`)
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
		}).pipe(Effect.scoped, Effect.provide(serving(NONE, sent)), Effect.runPromise)
		assert.deepStrictEqual(sent, [{ line: `set access ${TOKEN}` }])
	})

	it("is a password box, says who set what is set, and takes it away on request", async () => {
		const sent: Array<Sent> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(REPO), {})
			yield* page.click(openAccess)
			yield* page.expect(Locator.text("was set by Ada on 15 Dec 2026", { exact: false })).toExist()
			yield* page.expect(HtmlLocator.label("New token")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Take it away" }))
			// asked first, with what it means and a way back
			yield* page.expect(Locator.text("can't be read back", { exact: false })).toExist()
			assert.deepStrictEqual(sent, [])
			yield* page.click(HtmlLocator.role("button", { name: "Keep it" }))
			yield* page.click(HtmlLocator.role("button", { name: "Take it away" }))
			yield* page.click(HtmlLocator.role("button", { name: "Take access away" }))
		}).pipe(
			Effect.scoped,
			Effect.provide(
				serving(
					{
						access: { _tag: "Set", repo: REPO, by: "Ada", at: "2026-12-15T10:00:00.000Z" },
						secrets: [],
					},
					sent,
				),
			),
			Effect.runPromise,
		)
		assert.deepStrictEqual(sent, [{ line: "remove access" }])
	})

	it("says the access was for another address, so it is not used, and asks again", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(REPO), {})
			yield* page.click(openAccess)
			yield* page.expect(Locator.text("so it is not used", { exact: false })).toExist()
			yield* page
				.expect(Locator.text("for https://github.com/acme/old", { exact: false }))
				.toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(
				serving(
					{
						access: {
							_tag: "ForAnother",
							was: "https://github.com/acme/old",
							by: "Ada",
							at: null,
						},
						secrets: [],
					},
					[],
				),
			),
			Effect.runPromise,
		)
	})

	it("sends nothing for a token that is too short, and says the server's words when it will not", async () => {
		const sent: Array<Sent> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(REPO), {})
			yield* page.click(openAccess)
			yield* page.type(HtmlLocator.label("Token"), "short")
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.expect(Locator.text("8 characters or more", { exact: false })).toExist()
			yield* page.type(HtmlLocator.label("Token"), TOKEN)
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.expect(Locator.text("Only the project's lead may.", { exact: false })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(serving(NONE, sent, "Only the project's lead may.")),
			Effect.runPromise,
		)
		assert.deepStrictEqual(sent, [])
	})

	it("has no row to open for a project with no repository", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(null), {})
			yield* page
				.expect(
					HtmlLocator.role("button", {
						name: "Repository access: give the project a repository first",
					}),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(serving(NONE, [])), Effect.runPromise)
	})
})

describe("a project's secrets, in its page", () => {
	it("lists names and hosts, never values, and takes one away", async () => {
		const sent: Array<Sent> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(REPO), {})
			yield* page.click(openSecrets)
			yield* page.expect(Locator.text("NPM_TOKEN", { exact: false })).toExist()
			yield* page.expect(Locator.text("registry.npmjs.org", { exact: false })).toExist()
			yield* page.expect(Locator.text("outside the machine", { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Take NPM_TOKEN away" }))
			yield* page.expect(Locator.text("can't be read back", { exact: false })).toExist()
			assert.deepStrictEqual(sent, [])
			yield* page.click(HtmlLocator.role("button", { name: "Keep" }))
			yield* page.click(HtmlLocator.role("button", { name: "Take NPM_TOKEN away" }))
			yield* page.click(HtmlLocator.role("button", { name: "Take NPM_TOKEN away for good" }))
		}).pipe(
			Effect.scoped,
			Effect.provide(
				serving(
					{
						...NONE,
						secrets: [
							{
								name: "NPM_TOKEN",
								hosts: ["registry.npmjs.org"],
								by: "Ada",
								at: "2026-12-15T10:00:00.000Z",
							},
						],
					},
					sent,
				),
			),
			Effect.runPromise,
		)
		assert.deepStrictEqual(sent, [{ line: "remove NPM_TOKEN" }])
	})

	it("sends a name, a value and its hosts, and nothing without a host", async () => {
		const sent: Array<Sent> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(REPO), {})
			yield* page.click(openSecrets)
			yield* page.type(HtmlLocator.label("Name (the variable the machine sees)"), "NPM_TOKEN")
			yield* page.type(HtmlLocator.label("Value"), NEXT)
			yield* page.click(HtmlLocator.role("button", { name: "Save secret" }))
			yield* page.expect(Locator.text("Hosts: at least one", { exact: false })).toExist()
			yield* page.type(
				HtmlLocator.label("Hosts it may be sent to (one a line, exact names)"),
				"registry.npmjs.org",
			)
			yield* page.click(HtmlLocator.role("button", { name: "Save secret" }))
		}).pipe(Effect.scoped, Effect.provide(serving(NONE, sent)), Effect.runPromise)
		assert.deepStrictEqual(sent, [{ line: `set NPM_TOKEN to registry.npmjs.org ${NEXT}` }])
	})
})

describe("a bot's own secrets, in its page", () => {
	const Page = Html.component({
		name: "BotSecretsStage",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					Secrets(h, { key: "secrets", props: { of: "bots", id: "b1", archived: false } }),
			}),
	})

	it("say who gets one and from when, and are sent for the bot, in the header named", async () => {
		const sent: Array<Sent> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(openSecrets)
			yield* page
				.expect(Locator.text("A teammate's conversations never get it", { exact: false }))
				.toExist()
			yield* page.type(HtmlLocator.label("Name (the variable the machine sees)"), "ACME_KEY")
			yield* page.type(HtmlLocator.label("Value"), NEXT)
			yield* page.type(
				HtmlLocator.label("Hosts it may be sent to (one a line, exact names)"),
				"api.acme.test",
			)
			yield* page.type(
				HtmlLocator.label("Header (empty: Authorization, as a bearer token)"),
				"X-Api-Key",
			)
			yield* page.click(HtmlLocator.role("button", { name: "Save secret" }))
		}).pipe(Effect.scoped, Effect.provide(serving(NONE, sent)), Effect.runPromise)
		assert.deepStrictEqual(sent, [
			{ line: `set ACME_KEY to api.acme.test in X-Api-Key for a bot ${NEXT}` },
		])
	})
})
