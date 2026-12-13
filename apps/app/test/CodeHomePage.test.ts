import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CodeFromMessage, CodeHome } from "../src/CodeHomePage.ts"
import { codeMachinesHref, codeSessionHref } from "../src/routes.ts"
import { GetDoor } from "../src/settings/Door.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Code's home on a real board in memory, driven as a person drives it: what is
// typed there becomes a session in the board, on the person's own machine.

const STUDIO = `machine_${"a".repeat(32)}`

/** The door's address, which the server gives and the board does not: none, as in local dev. */
const door = GetDoor.toLayer(Effect.succeed(() => Effect.succeed({ url: null })))

/** Code's home as the shell draws it: under the words, the clock and the toasts. */
const Home = Html.component({
	name: "Home",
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
							view: () => CodeHome(h, { key: "page", props: { project: null, from: null } }),
						}),
				}),
		}),
})

/** Code's start in the project "p1", as the shell draws it. */
const InProject = Html.component({
	name: "InProject",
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
							view: () => CodeHome(h, { key: "page", props: { project: "p1", from: null } }),
						}),
				}),
		}),
})

/** Code's start from the message "m1", as the shell draws it. */
const FromMessage = Html.component({
	name: "FromMessage",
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
							view: () => CodeFromMessage(h, { key: "page", props: { message: "m1" } }),
						}),
				}),
		}),
})

/** A workspace with a host and the project "p1", with this repository or none. */
const seeded = (repo: string | null) =>
	world(
		(board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
			if (repo !== null) {
				board.projects.edit("p1", "repo", null, repo, person(BEA, 3), "k2")
				board.projects.edit("p1", "vaults", null, "vault_gh", person(BEA, 4), "k3")
			}
		},
		[],
		["sonnet"],
	)

/** A step of Code's first run, by its name and whether it is done. */
const steps = (name: string) => HtmlLocator.role("listitem", { name })

describe("Code's home", () => {
	it("starts a session on the agents' host where there is one: no machine, the first model", async () => {
		const { board, layer } = world(undefined, [], ["sonnet"])
		const prompt = HtmlLocator.role("textbox", { name: "Start a session" })
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.type(prompt, "Fix the login bug")
			yield* page.keydown(prompt, "Enter")
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
		const [session] = board.code.list(BEA, {}, { take: 10 }).entries
		assert.deepStrictEqual(
			[session?.owner, session?.machine, session?.harness, session?.model, session?.life],
			[BEA, null, "pi", "sonnet", { _tag: "Starting" }],
		)
		assert.strictEqual(board.code.get(session?.id ?? "")?.prompt, "Fix the login bug")
		assert.strictEqual(at, codeSessionHref(session?.id ?? ""))
	})

	it("offers each project with the repository its sessions work on, and nothing of where they run", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.click(HtmlLocator.role("button", { name: "No project" }))
			const launch = HtmlLocator.role("menuitemradio", { name: /Launch/u })
			// its name and its repository, and nothing more
			yield* page.expect(launch).toHaveText(/^\s*Launch\s*acme\/api\s*$/u)
			// a few projects are picked from the list; it isn't searched
			yield* page.expect(HtmlLocator.role("searchbox")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([seeded("https://github.com/acme/api").layer, door]),
			Effect.runPromise,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.click(HtmlLocator.role("button", { name: "No project" }))
			yield* page
				.expect(HtmlLocator.role("menuitemradio", { name: /Launch/u }))
				.toHaveText(/No repository/u)
		}).pipe(Effect.scoped, Effect.provide([seeded(null).layer, door]), Effect.runPromise)
	})

	it("finds a project by typing when there are many", async () => {
		const many = world(
			(board) => {
				for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) {
					board.projects.create({ id: `p${n}`, title: `Project ${n}` }, person(BEA, n), `k${n}`)
				}
			},
			[],
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.click(HtmlLocator.role("button", { name: "No project" }))
			const find = HtmlLocator.role("searchbox", { name: "Find a project…" })
			yield* page.type(find, "7")
			yield* page.expect(HtmlLocator.role("menuitemradio")).toHaveCount(1)
			yield* page.expect(HtmlLocator.role("menuitemradio", { name: /Project 7/u })).toExist()
		}).pipe(Effect.scoped, Effect.provide([many.layer, door]), Effect.runPromise)
	})

	it("says, in a project with a repository and vaults on the host, that the session can push to it, with their secrets", async () => {
		const note = HtmlLocator.role("note")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(InProject, {})
			yield* page
				.expect(note)
				.toHaveText(
					/It works on a copy of acme\/api, on a branch of its own, and can push that branch if the host holds a credential for the repository\. It gets the secrets saved in 1 vault on the host, and with a GitHub token among them it can open a pull request on acme\/api\./u,
				)
		}).pipe(
			Effect.scoped,
			Effect.provide([seeded("https://github.com/acme/api").layer, door]),
			Effect.runPromise,
		)
		// a project with none: what is sent is said, and nothing of pushing
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(InProject, {})
			yield* page.expect(note).toHaveText(/sent to the agents' host.*of its issues\.$/u)
		}).pipe(Effect.scoped, Effect.provide([seeded(null).layer, door]), Effect.runPromise)
	})

	it("starts a session on the person's own machine, and the board holds it after", async () => {
		const { board, layer } = world(
			(board) => {
				board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
			},
			[STUDIO],
		)
		const prompt = HtmlLocator.role("textbox", { name: "Start a session" })
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.type(prompt, "Fix the login bug")
			yield* page.keydown(prompt, "Enter")
			// its answer takes the person to the session
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
		const [session] = board.code.list(BEA, {}, { take: 10 }).entries
		assert.deepStrictEqual(
			[session?.owner, session?.machine, session?.harness, session?.life],
			[BEA, STUDIO, "claude-code", { _tag: "Starting" }],
		)
		assert.strictEqual(board.code.get(session?.id ?? "")?.prompt, "Fix the login bug")
		assert.strictEqual(at, codeSessionHref(session?.id ?? ""))
	})

	it("starts from a message: its words are in the field, and the board keeps where the session came from", async () => {
		const { board, layer } = world(
			(board) => {
				const bea = person(BEA, 2)
				board.machines.connect({ id: STUDIO, name: "Studio" }, bea)
				board.channels.create({ id: "c1", title: "general" }, bea, "c1")
				board.messages.post(
					{ id: "m1", homeType: "channel", home: "c1", body: "Fix the login bug" },
					bea,
					"m1",
				)
			},
			[STUDIO],
		)
		const prompt = HtmlLocator.role("textbox", { name: "Start a session" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(FromMessage, {})
			// the message's words, there to change before sending, and where they came from
			yield* page.expect(prompt).toHaveValue("Fix the login bug")
			yield* page
				.expect(HtmlLocator.role("link", { name: "Bea in # general" }))
				.toHaveAttribute("href", "/chat/c1")
			yield* page.keydown(prompt, "Enter")
			yield* page.expect(prompt).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
		const [session] = board.code.list(BEA, {}, { take: 10 }).entries
		assert.isDefined(session)
		assert.strictEqual(session.askedIn, "m1")
		assert.strictEqual(board.code.get(session.id)?.prompt, "Fix the login bug")
		assert.deepStrictEqual(board.code.askedInThread("channel", "c1"), [
			{ message: "m1", session: session.id },
		])
	})

	it("says so when the message is gone, and starts from nothing", async () => {
		const { layer } = world(
			(board) => {
				board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
			},
			[STUDIO],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(FromMessage, {})
			yield* page
				.expect(Locator.text("That message is gone, so there is nothing to start from."))
				.toExist()
			yield* page.expect(HtmlLocator.role("textbox", { name: "Start a session" })).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
	})

	it("before any session, says what it takes, each step ticking itself, then gives way", async () => {
		// no host, no repository
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Getting started" })).toExist()
			yield* page
				.expect(steps("Connect a machine of your own, or set up the agents' host: to do"))
				.toHaveText(/CHECKFU_URL and CHECKFU_API_KEY and deploys again; the README says how/u)
			yield* page
				.expect(
					Locator.inside(
						steps("Connect a machine of your own, or set up the agents' host: to do"),
						HtmlLocator.role("link", { name: "Connect a machine" }),
					),
				)
				.toHaveAttribute("href", codeMachinesHref())
			yield* page.expect(steps("Give a project its repository (optional): to do")).toExist()
			yield* page
				.expect(steps("Let GitHub tell Kira about pull requests (optional): to do"))
				.toHaveText(/says "Fixes KIR-12"/u)
			yield* page.expect(steps("Start your first session: to do")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([world(undefined, [], []).layer, door]),
			Effect.runPromise,
		)
		// no host, and a machine of the person's own: somewhere to run one, so that step is done
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(steps("Connect a machine of your own: done")).toExist()
			yield* page.expect(HtmlLocator.role("textbox", { name: "Start a session" })).toExist()
			yield* page.expect(Locator.text("CHECKFU_URL")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([
				world(
					(board) => {
						board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
					},
					[STUDIO],
					[],
				).layer,
				door,
			]),
			Effect.runPromise,
		)
		// a host, and a project with its repository: both ticked
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(steps("Connect the agents' host: done")).toExist()
			yield* page.expect(steps("Give a project its repository: Launch has one: done")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([seeded("https://github.com/acme/api").layer, door]),
			Effect.runPromise,
		)
		// GitHub told of a pull request on it: its hook is set up
		const told = world(
			(board) => {
				board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
				board.projects.edit("p1", "repo", null, "https://github.com/acme/api", person(BEA, 3), "k2")
				board.pullRequests.seen(
					{
						repo: "acme/api",
						number: 1,
						title: "First",
						url: "https://github.com/acme/api/pull/1",
						state: "merged",
						body: "",
						branch: "first",
					},
					4,
				)
			},
			[],
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page
				.expect(steps("Let GitHub tell Kira about pull requests (optional): done"))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide([told.layer, door]), Effect.runPromise)
		// once a session was started, it is gone
		const started = world(
			(board) => {
				board.code.host(
					{ id: "code_1", title: "Go", project: null, prompt: "Go" },
					person(BEA, 2),
					"h",
					null,
				)
			},
			[],
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(HtmlLocator.role("textbox", { name: "Start a session" })).toExist()
			yield* page.expect(HtmlLocator.role("heading", { name: "Getting started" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([started.layer, door]), Effect.runPromise)
	})
})
