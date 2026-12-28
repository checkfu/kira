import { person } from "@kira/board/Values"
import { Deferred, Effect, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { LiveIssues } from "../src/LiveIssues.ts"
import { CodeAfter, CodeFromMessage, CodeHome } from "../src/CodeHomePage.ts"
import { READ_BY_ALL } from "../src/CodeStart.ts"
import { AppRoute, codeNewHref, codeSessionHref, codeProjectHref } from "../src/routes.ts"
import { CodeModels } from "../src/CodeRun.ts"
import { MachineSetupOf } from "../src/MachineSetup.ts"
import { ModelKeysOf } from "../src/ModelKeys.ts"
import { GetDoor } from "../src/settings/Door.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Code's home on a real board in memory, driven as a person drives it: what is
// typed there becomes a session in the board, on the agents' host.

/** The door's address, which the server gives and the board does not: none, as in local dev. */
const door = GetDoor.toLayer(Effect.succeed(() => Effect.succeed({ url: null })))

const STUDIO = `machine_${"a".repeat(32)}`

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

/** Code's home beside what listens for the board's pulse, so a change made elsewhere reaches it. */
const LiveHome = Html.component({
	name: "LiveHome",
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
								h.div.children(
									LiveIssues(h, { key: "live" }),
									CodeHome(h, { key: "page", props: { project: null, from: null } }),
								),
						}),
				}),
		}),
})

/** The "Connect a machine" beside Local in the start box: the checklist has one of its own. */
const startBoxConnect = Locator.and(
	HtmlLocator.role("button", { name: "Connect a machine" }),
	Locator.not(
		Locator.inside(
			HtmlLocator.role("listitem", { name: /^Run sessions on your computer/u }),
			HtmlLocator.role("button", { name: "Connect a machine" }),
		),
	),
)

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
			board.projects.create({ id: "p1", title: "Launch", code: true }, person(BEA, 2), "k1")
			if (repo !== null) {
				board.projects.edit("p1", "repo", null, repo, person(BEA, 3), "k2")
				board.projects.edit("p1", "vaults", null, "vault_gh", person(BEA, 4), "k3")
			}
		},
		["sonnet"],
	)

/** A step of Code's first run, by its name and whether it is done. */
const steps = (name: string) => HtmlLocator.role("listitem", { name })

describe("Code's home", () => {
	it("starts a session on the person's own machine, and the board holds it after", async () => {
		const { board, layer } = world(
			(board) => {
				board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
				// it said it runs agents that are not in a terminal
				board.machines.saidAcp(STUDIO, true)
			},
			[],
			undefined,
			undefined,
			[STUDIO],
		)
		const prompt = HtmlLocator.role("combobox", { name: "Start a session" })
		const ready = Deferred.makeUnsafe<void>()
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.type(prompt, "Fix the login bug")
			const send = HtmlLocator.role("button", { name: "Send" })
			yield* page.expect(send).toBeDisabled()
			yield* page.keydown(prompt, "Enter")
			yield* Deferred.succeed(ready, undefined)
			yield* TestHost.settle
			yield* page.expect(prompt).toHaveValue("Fix the login bug")
			yield* page.expect(Locator.text("Reading how Studio is set up…")).toBeAbsent()
			yield* page.expect(send).toBeDisabled(false)
			yield* page.keydown(prompt, "Enter")
			// its answer takes the person to the session
			const router = yield* Router.Router
			return router.location().url
		}).pipe(
			Effect.scoped,
			// the machine keeps an agent: a session on a machine is an agent's, in the chat
			Effect.provide([
				layer,
				door,
				MachineSetupOf.toLayer(
					Effect.succeed(() =>
						Effect.as(Deferred.await(ready), {
							_tag: "Stands",
							arrangement: {
								start: "/Users/bea",
								folders: [],
								offered: [],
								tools: [],
								agents: [{ id: "omp", name: "omp", command: "omp acp" }],
								plans: {},
							},
						} as const),
					),
				),
			]),
			Effect.runPromise,
		)
		const [session] = board.code.list(BEA, {}, { take: 10 }).entries
		assert.deepStrictEqual(
			[session?.owner, session?.machine, session?.harness, session?.life],
			[BEA, STUDIO, "acp", { _tag: "Starting" }],
		)
		assert.strictEqual(board.code.get(session?.id ?? "")?.prompt, "Fix the login bug")
		assert.strictEqual(at, codeSessionHref(session?.id ?? ""))
	})

	// KIR-842
	it("with no active project, says so in one line and offers to make one: there is no picker to choose from", async () => {
		const { layer } = world((board) => {
			board.people.join(BEA, "Bea", person(BEA, 1))
			board.projects.create({ id: "p1", title: "Old site", code: true }, person(BEA, 2), "k1")
			board.projects.edit("p1", "archived", false, true, person(BEA, 3), "k2")
			// they have started sessions before, so this is not the first run, which has its own list
			board.code.host({ id: "s1", title: "Old", prompt: "Go" }, person(BEA, 4), "ka")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page
				.expect(
					Locator.text("No project is active, so a session starts with no repository.", {
						exact: false,
					}),
				)
				.toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "New project" }))
				.toHaveAttribute("href", codeNewHref())
			yield* page.expect(HtmlLocator.role("combobox", { name: "Project" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
	})

	it("with some, picks the project the person last started a session in", async () => {
		const { layer } = world((board) => {
			board.people.join(BEA, "Bea", person(BEA, 1))
			board.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
			board.projects.create({ id: "p2", title: "Api", code: true }, person(BEA, 2), "k2")
			board.code.host({ id: "s1", title: "Old", prompt: "Go", project: "p1" }, person(BEA, 3), "ka")
			board.code.host({ id: "s2", title: "New", prompt: "Go", project: "p2" }, person(BEA, 5), "kb")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(HtmlLocator.role("combobox", { name: "Project" })).toHaveValue("p2")
			// and it is theirs to change, back to none
			yield* page.change(HtmlLocator.role("combobox", { name: "Project" }), "")
			yield* page.expect(HtmlLocator.role("combobox", { name: "Project" })).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
	})

	it("with some and no session yet, starts on no project", async () => {
		const { layer } = world((board) => {
			board.people.join(BEA, "Bea", person(BEA, 1))
			board.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(HtmlLocator.role("combobox", { name: "Project" })).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
	})

	it("lists archived projects folded, each leading to its page where Restore is", async () => {
		const { layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
			made.projects.create({ id: "p2", title: "Old site", code: true }, person(BEA, 2), "k2")
			made.projects.edit("p2", "archived", false, true, person(BEA, 3), "k3")
		})
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			// folded: the archived one is not in the list until it is opened
			yield* page.expect(Locator.text("Old site")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Archived projects (1)" }))
			yield* page.click(HtmlLocator.role("button", { name: "Old site" }))
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
		assert.strictEqual(at, codeProjectHref("p2"))
	})

	it("offers no Archived projects while none is archived", async () => {
		const { layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			// the page has read its projects: the list of them is there
			yield* page.expect(HtmlLocator.role("combobox", { name: "Project" })).toExist()
			yield* page.expect(Locator.text("Archived projects")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
	})

	it("starts a session on the agents' host where there is one, on its first model", async () => {
		const { board, layer } = world(undefined, ["sonnet"])
		const prompt = HtmlLocator.role("combobox", { name: "Start a session" })
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			// the page is its one question: its field is asked to take the caret as it opens, where
			// the pointer is fine (the host records mounts instead of running them)
			const { host } = yield* TestHost.TestHost
			assert.deepStrictEqual(
				host
					.mounts()
					.filter((m) => m.mount.name === "Composer.FocusDraft")
					.map((m) => m.mount.args),
				[{ focus: true, fine: true }],
			)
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

	it("on Code's own page asks which project a session is for, and starts it there", async () => {
		const { board, layer } = world(
			(board) => {
				board.projects.create({ id: "p1", title: "Launch", code: true }, person(BEA, 2), "k1")
			},
			["sonnet"],
		)
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.change(HtmlLocator.role("combobox", { name: "Project" }), "p1")
			const prompt = HtmlLocator.role("combobox", { name: "Start a session" })
			yield* page.type(prompt, "Fix the login bug")
			yield* page.keydown(prompt, "Enter")
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
		const [session] = board.code.list(BEA, {}, { take: 10 }).entries
		assert.strictEqual(session?.project, "p1")
		assert.strictEqual(at, codeSessionHref(session?.id ?? ""))
	})

	// KIR-1121: with nothing to run a session on, the last step pointed at a box that isn't drawn
	it("with nothing to run a session, points at no box below: what comes first is said", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(Locator.text("through the kira connector", { exact: false })).toExist()
			yield* page.expect(Locator.text("Ask for something below")).toBeAbsent()
			yield* page.expect(Locator.text("Once step 1 is done, ask")).toExist()
		}).pipe(Effect.scoped, Effect.provide([world().layer, door]), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(Locator.text("Ask for something below")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([world(undefined, ["sonnet"]).layer, door]),
			Effect.runPromise,
		)
	})

	it("offers no Cloud when there is no agent service, and says the machine it runs on", async () => {
		const { layer } = world(
			(board) => {
				board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
			},
			[],
			undefined,
			undefined,
			[STUDIO],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(HtmlLocator.role("radio", { name: "Cloud" })).toBeAbsent()
			yield* page.expect(Locator.text("On Studio")).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(HtmlLocator.role("radio", { name: "Cloud" })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([world(undefined, ["sonnet"]).layer, door]),
			Effect.runPromise,
		)
	})

	it("offers files with a session's first words on the agent service: they go ahead of its start", async () => {
		const { layer } = world(undefined, ["sonnet"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(HtmlLocator.role("combobox", { name: "Start a session" })).toExist()
			yield* page.expect(HtmlLocator.label("Attach files")).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
	})

	it("says the one line to know before sending, and keeps the rest behind What's sent", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(InProject, {})
			yield* page
				.expect(HtmlLocator.role("note"))
				.toHaveText(new RegExp(`^${READ_BY_ALL} What's sent`, "u"))
		}).pipe(
			Effect.scoped,
			Effect.provide([seeded("https://github.com/acme/api").layer, door]),
			Effect.runPromise,
		)
	})

	it("says, in a project with a repository and vaults on the host, that the session can push to it, with their secrets", async () => {
		const note = HtmlLocator.role("note")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(InProject, {})
			yield* page
				.expect(note)
				.toHaveText(
					/It works on a copy of acme\/api, on a branch of its own, and can push that branch if the agent service holds a credential for the repository\.\s*It gets the secrets saved in 1 vault on the agent service, and with a GitHub token among them it can open a pull request on acme\/api\./u,
				)
		}).pipe(
			Effect.scoped,
			Effect.provide([seeded("https://github.com/acme/api").layer, door]),
			Effect.runPromise,
		)
		// a project with none: what is sent is said, and nothing of pushing
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(InProject, {})
			yield* page
				.expect(note)
				.toHaveText(
					/sent to the agent service.*of its issues\.\s*Each session spends model time on this workspace's key\.$/u,
				)
		}).pipe(Effect.scoped, Effect.provide([seeded(null).layer, door]), Effect.runPromise)
	})

	it("starts from a message: its words are in the field, and the board keeps where the session came from", async () => {
		const { board, layer } = world(
			(board) => {
				const bea = person(BEA, 2)
				board.channels.create({ id: "c1", title: "general" }, bea, "c1")
				board.messages.post(
					{ id: "m1", homeType: "channel", home: "c1", body: "Fix the login bug" },
					bea,
					"m1",
				)
			},
			["sonnet"],
		)
		const prompt = HtmlLocator.role("combobox", { name: "Start a session" })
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
		assert.deepStrictEqual(board.code.askedIn(["m1"]), [{ message: "m1", session: session.id }])
	})

	it("names the people and bots of the message there, never their addresses or ids", async () => {
		const max = `agent_${"a".repeat(32)}`
		const { layer } = world(
			(board) => {
				const bea = person(BEA, 2)
				board.hosted.make({ id: max, name: "Max", emoji: "🦊", instructions: "" }, bea, null)
				board.hosted.made(max, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 3)
				board.channels.create({ id: "c1", title: "general" }, bea, "c1")
				board.messages.post(
					{ id: "m1", homeType: "channel", home: "c1", body: `@${max} and @${BEA} fix the login` },
					bea,
					"m1",
				)
			},
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(FromMessage, {})
			yield* page
				.expect(HtmlLocator.role("combobox", { name: "Start a session" }))
				.toHaveValue("@Max and @Bea fix the login")
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
	})

	it("says so when the message is gone, and starts from nothing", async () => {
		const { layer } = world(undefined, ["sonnet"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(FromMessage, {})
			yield* page
				.expect(Locator.text("That message is gone, so there is nothing to start from."))
				.toExist()
			yield* page.expect(HtmlLocator.role("combobox", { name: "Start a session" })).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
	})

	it("lists what waits on the person first, apart from the rest", async () => {
		const { layer } = world(
			(board) => {
				for (const [id, title, standing] of [
					["code_a", "Pick a queue library", "waiting"],
					["code_b", "Split the billing module", "working"],
					["code_c", "Finish the date upgrade", "idle"],
				] as const) {
					board.code.host({ id, title, prompt: "Go" }, person(BEA, 2), `k${id}`)
					board.code.attach(id, `run_${id}`, person(BEA, 2), `a${id}`)
					board.code.stood(id, standing, 3)
				}
				// one whose start failed is theirs to try again
				board.code.host(
					{ id: "code_d", title: "Add a dark theme", prompt: "Go" },
					person(BEA, 2),
					"kd",
				)
				board.code.fail("code_d", "unreachable", person(BEA, 3), "fd")
			},
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			const waiting = HtmlLocator.role("navigation", { name: "Sessions waiting on you" })
			const recent = HtmlLocator.role("navigation", { name: "Recent sessions" })
			yield* page.expect(waiting).toHaveText(/^Waiting on you/u)
			for (const words of [
				"Pick a queue libraryNeeds you",
				// asleep is the machine's state: its person is still waited on, and the row says so
				"Finish the date upgradeReady for you, asleep",
				"Add a dark themeDidn't start",
			]) {
				yield* page.expect(waiting).toHaveText(new RegExp(words, "u"))
				yield* page.expect(recent).toHaveText(new RegExp(`^(?!.*${words})`, "su"))
			}
			// one at work waits on nobody: it is with the rest
			yield* page.expect(recent).toHaveText(/Split the billing moduleWorking/u)
			yield* page.expect(waiting).toHaveText(/^(?!.*Split the billing module)/su)
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
	})

	it("lists nothing under the start field until the field draws, so a row a person is about to press never moves down", async () => {
		const { layer } = world(
			(board) => {
				board.code.host(
					{ id: "code_a", title: "Pick a queue library", prompt: "Go" },
					person(BEA, 2),
					"ka",
				)
				board.code.attach("code_a", "run_a", person(BEA, 2), "aa")
				board.code.stood("code_a", "waiting", 3)
			},
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			const field = HtmlLocator.role("combobox", { name: "Start a session" })
			const waiting = HtmlLocator.role("navigation", { name: "Sessions waiting on you" })
			// the headline is up and the sessions are read: the field is not, and neither is the list
			yield* page.expect(Locator.text("What should we build?")).toExist()
			yield* page.expect(field).toBeAbsent()
			yield* page.expect(waiting).toBeAbsent()
			yield* TestClock.adjust("2 seconds")
			yield* page.expect(field).toExist()
			yield* page.expect(waiting).toHaveText(/Pick a queue libraryNeeds you/u)
		}).pipe(
			Effect.scoped,
			// the host's models answer late, as the last thing the start field reads
			Effect.provide([
				layer,
				door,
				CodeModels.toLayer(Effect.succeed(() => Effect.as(Effect.sleep("1 second"), ["sonnet"]))),
				TestClock.layer(),
			]),
			Effect.runPromise,
		)
	})

	it("names the model key, not the service, as the first step where the service is connected and has no model", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			const where = steps("Add a model key, or connect a machine of your own: to do")
			yield* page.expect(where).toExist()
			yield* page
				.expect(Locator.inside(where, HtmlLocator.role("link", { name: "Settings → AI models" })))
				.toHaveAttribute("href", AppRoute.SettingsSection.href({ params: { section: "models" } }))
			yield* page.expect(Locator.text("set up the agent service")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([
				world(undefined).layer,
				door,
				ModelKeysOf.toLayer(
					Effect.succeed(() =>
						Effect.succeed({ service: { connected: true, canKeepKeys: true }, providers: [] }),
					),
				),
			]),
			Effect.runPromise,
		)
	})

	it("before any session, says what it takes, and a machine of your own ticks its step", async () => {
		// no host, no repository
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Getting started" })).toExist()
			// SEEN (KIR-1379): the step and a note under the card each said how to connect a machine
			// and set up the host; on a phone half the page repeated. Step 1 says it, once, and holds
			// the one Connect a machine; the start field says nothing more
			const where = steps("Connect a machine of your own, or set up the agent service: to do")
			yield* page
				.expect(where)
				.toHaveText(
					/^1Connect a machine of your own, or set up the agent serviceA machine of your own runs sessions .*through the kira connector\. Or whoever runs kira here turns on the agent service, which runs them in the cloud\./u,
				)
			yield* page
				.expect(Locator.inside(where, HtmlLocator.role("button", { name: "Connect a machine" })))
				.toHaveCount(1)
			yield* page.expect(HtmlLocator.role("link", { name: "Connect a machine" })).toBeAbsent()
			yield* page.expect(Locator.text("Nothing here can run a session yet")).toBeAbsent()
			yield* page.expect(Locator.text("ask whoever runs kira here", { exact: false })).toBeAbsent()
			// SEEN 2026-12-19 (KIR-1330): "workspace" meant both a repository's own place (step 2) and
			// all of kira ("whoever runs this workspace"); the first is a project now
			yield* page.expect(Locator.text("runs this workspace", { exact: false })).toBeAbsent()
			yield* page.expect(steps("Add a project for your repository: to do")).toExist()
			yield* page
				.expect(steps("Let GitHub tell kira about pull requests (optional): to do"))
				.toHaveText(/shows its pull request and how its checks stand/u)
			yield* page
				.expect(HtmlLocator.role("link", { name: "Settings → GitHub" }))
				.toHaveAttribute("href", "/settings/github")
			yield* page.expect(steps("Start your first session: to do")).toExist()
		}).pipe(Effect.scoped, Effect.provide([world(undefined).layer, door]), Effect.runPromise)
		// no host, and a machine of the person's own: somewhere to run one, so that step is done
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			// done, it says what stands: a fact, not the instruction it was
			yield* page
				.expect(steps("A machine of your own is connected: done"))
				.toHaveText(/^A machine of your own is connected/u)
			yield* page.expect(HtmlLocator.role("combobox", { name: "Start a session" })).toExist()
			yield* page.expect(Locator.text("CHECKFU_URL")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([
				world(
					(board) => {
						board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
					},
					[],
					undefined,
					undefined,
					[STUDIO],
				).layer,
				door,
			]),
			Effect.runPromise,
		)
	})

	it("ticks the host's, the project's and GitHub's steps, then gives way to the first session", async () => {
		// a host, and a project with its repository: both ticked
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page
				.expect(steps("The agent service is connected: done"))
				.toHaveText(/^The agent service is connected$/u)
			yield* page.expect(steps("Add a project for your repository: Launch is one: done")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([seeded("https://github.com/acme/api").layer, door]),
			Effect.runPromise,
		)
		// GitHub told of a pull request on it: its hook is set up
		const told = world(
			(board) => {
				board.projects.create({ id: "p1", title: "Launch", code: true }, person(BEA, 2), "k1")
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
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page
				.expect(steps("Let GitHub tell kira about pull requests (optional): done"))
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
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(HtmlLocator.role("combobox", { name: "Start a session" })).toExist()
			yield* page.expect(HtmlLocator.role("heading", { name: "Getting started" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([started.layer, door]), Effect.runPromise)
	})
})

/** Code's start carrying on the session "code_one", as the shell draws it. */
const After = Html.component({
	name: "After",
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
							view: () => CodeAfter(h, { key: "page", props: { id: "code_one" } }),
						}),
				}),
		}),
})

/** A session of this person's on the host, in the project "p1" with a repository, over or not. */
const earlier = (owner: string, over: boolean, why: "timed_out" | "finished" = "timed_out") =>
	world(
		(board) => {
			const bea = person(BEA, 2)
			if (owner !== BEA) {
				board.people.invite(owner, person(BEA, 1))
				board.people.join(owner, "Ada", person(owner, 1))
			}
			board.projects.create({ id: "p1", title: "Launch", code: true }, bea, "k1")
			board.projects.edit("p1", "repo", null, "https://github.com/acme/web", bea, "k2")
			board.code.host(
				{
					id: "code_one",
					title: "Fix the login bug",
					prompt: "Fix the login bug\nand the logout one",
					model: "opus",
					project: "p1",
				},
				person(owner, 3),
				"s1",
			)
			board.code.attach("code_one", "cf_1", person(owner, 4), "a1")
			if (over) {
				board.code.finished("code_one", 5, why)
			}
		},
		["sonnet", "opus"],
	)
describe("Carrying a session on from Code's home", () => {
	const prompt = HtmlLocator.role("combobox", { name: "Start a session" })

	it("starts with what the earlier one was asked, on its project and model, and tells the new one of it", async () => {
		const { board, layer } = earlier(BEA, true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(After, {})
			yield* page.expect(prompt).toHaveValue("Fix the login bug\nand the logout one")
			yield* page
				.expect(HtmlLocator.role("link", { name: "Fix the login bug" }))
				.toHaveAttribute("href", codeSessionHref("code_one"))
			yield* page.expect(Locator.text("Opus")).toExist()
			yield* page.keydown(prompt, "Enter")
			yield* page.expect(prompt).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
		const started = board.code
			.list(BEA, {}, { take: 10 })
			.entries.find((each) => each.id !== "code_one")
		assert.isDefined(started)
		assert.deepStrictEqual(
			[started.project, started.model, started.machine, started.title],
			["p1", "opus", null, "Fix the login bug"],
		)
		const next = board.code.get(started.id)
		assert.isDefined(next)
		assert.strictEqual(next.prompt, "Fix the login bug\nand the logout one")
		// which session it goes on from is kept, and its agent is told what was said there
		assert.deepStrictEqual(next.goesOn, { session: "code_one", here: false })
		assert.include(board.code.toldOf(started.id) ?? "", "Agent: Half of it is done.")
	})

	for (const primary of [true, false]) {
		it(`continues with ${primary ? "the primary pull request" : "the default branch"} when another repository has a newer pull request`, async () => {
			const { board, layer } = earlier(BEA, true)
			board.projects.edit(
				"p1",
				"more_repos",
				null,
				"https://github.com/acme/docs",
				person(BEA, 6),
				"repos",
			)
			const pull = (repo: string, number: number, branch: string, at: number) =>
				board.pullRequests.seen(
					{
						repo,
						number,
						branch,
						title: "Changes",
						state: "open",
						body: "",
						fork: false,
						url: `https://github.com/${repo}/pull/${number}`,
					},
					at,
				)
			if (primary) {
				pull("acme/web", 7, "kira/code_one", 7)
			}
			pull("acme/web", 8, "unrelated", 8)
			pull("acme/docs", 8, "kira/code_one", 9)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(After, {})
				yield* page.keydown(prompt, "Enter")
				yield* page.expect(prompt).toHaveValue("")
			}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
			const next = board.code.wentOnIn("code_one")
			assert.isNotNull(next)
			assert.deepStrictEqual(
				board.code.get(next.id)?.base,
				primary ? { kind: "pull", number: 7, branch: "kira/code_one", fork: false } : null,
			)
		})
	}

	it("starts empty after one that finished: what comes next is its person's to say, not the same ask again", async () => {
		const { layer } = earlier(BEA, true, "finished")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(After, {})
			yield* page.expect(prompt).toHaveValue("")
			yield* page.expect(prompt).toHaveAttribute("placeholder", "What should it do next?")
			// it still says which one it carries on
			yield* page
				.expect(HtmlLocator.role("link", { name: "Fix the login bug" }))
				.toHaveAttribute("href", codeSessionHref("code_one"))
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
	})

	it("says so for a session that is not the person's to carry on, or is still going, and starts from nothing", async () => {
		for (const { layer } of [earlier("ada@example.com", true), earlier(BEA, false)]) {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(After, {})
				yield* page
					.expect(
						Locator.text(
							"That session can't be gone on from: only one of your own can be, while its agent rests or once it is over.",
						),
					)
					.toExist()
				yield* page.expect(prompt).toHaveValue("")
			}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
		}
	})

	it("with a host and no machine, the checklist offers a machine of your own apart from the host, and the panel opens in place and waits for it", async () => {
		const known = GetDoor.toLayer(
			Effect.succeed(() => Effect.succeed({ url: "https://kira-door.example.workers.dev" })),
		)
		// the machine's line is up once it connects; the board learns of it by the pulse
		const { board, layer, pulse } = world(
			(b) => b.projects.create({ id: "p1", title: "Launch", code: true }, person(BEA, 2), "k1"),
			["sonnet"],
			undefined,
			null,
			[STUDIO],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(LiveHome, {})
			// the host step stands, and the machine's is its own, optional and not done
			yield* page.expect(steps("The agent service is connected: done")).toExist()
			yield* page.expect(steps("Run sessions on your computer (optional): to do")).toExist()
			// the step carries the same link, drawn while the step is to do
			yield* page
				.expect(
					Locator.inside(
						steps("Run sessions on your computer (optional): to do"),
						HtmlLocator.role("button", { name: "Connect a machine" }),
					),
				)
				.toExist()
			// Local is off, and the note beside it opens the panel here: nothing typed is lost
			yield* page.type(HtmlLocator.role("combobox", { name: "Start a session" }), "Tidy up")
			yield* page.click(startBoxConnect)
			yield* page.expect(HtmlLocator.role("region", { name: "Connect a machine" })).toExist()
			yield* page
				.expect(Locator.text("bun connector connect https://kira-door.example.workers.dev"))
				.toExist()
			yield* page
				.expect(Locator.text("git clone https://github.com/checkfu/kira", { exact: false }))
				.toExist()
			yield* page
				.expect(Locator.text("Cloud runs a session on the agent service", { exact: false }))
				.toExist()
			yield* page.expect(Locator.text("Waiting for your machine…")).toExist()
			// the machine connects: the line turns, with no reload
			board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 5))
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* page.expect(Locator.text("Studio is connected")).toExist()
			yield* page.expect(Locator.text("Waiting for your machine…")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Done" }))
			// Local is on, the way to connect is gone, the step is done, and the words are still there
			yield* page.expect(HtmlLocator.role("button", { name: "Connect a machine" })).toBeAbsent()
			yield* page.expect(steps("Run sessions on your computer (optional): done")).toExist()
			// Local, which was off, now takes the press
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("radio", { name: "Local" }))
			yield* page
				.expect(HtmlLocator.role("radio", { name: "Local" }))
				.toHaveAttribute("aria-checked", "true")
			yield* page
				.expect(HtmlLocator.role("combobox", { name: "Start a session" }))
				.toHaveValue("Tidy up")
		}).pipe(Effect.scoped, Effect.provide([layer, known, TestClock.layer()]), Effect.runPromise)
	})

	it("the machine step is done only for a machine of the reader's own", async () => {
		const ADA = "ada@example.com"
		const { layer } = world(
			(board) => {
				board.people.invite(ADA, person(BEA, 1))
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.machines.connect({ id: STUDIO, name: "Ada's laptop" }, person(ADA, 2))
			},
			["sonnet"],
			undefined,
			null,
			[STUDIO],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(steps("Run sessions on your computer (optional): to do")).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
	})

	it("with no host the machine step is not added: the first step says how to connect one", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(steps("Run sessions on your computer (optional): to do")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([world(undefined).layer, door]), Effect.runPromise)
	})
})
