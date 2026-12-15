import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CodeAfter, CodeFromMessage, CodeHome } from "../src/CodeHomePage.ts"
import { ASKS, READ_BY_ALL, WAYS } from "../src/CodeStart.ts"
import { carriedFrom } from "../src/CodeCarryOn.ts"
import { codeMachinesHref, codeSessionHref } from "../src/routes.ts"
import { CodeModels } from "../src/CodeRun.ts"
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
		["sonnet"],
	)

/** A step of Code's first run, by its name and whether it is done. */
const steps = (name: string) => HtmlLocator.role("listitem", { name })

describe("Code's home", () => {
	it("starts a session on the person's own machine, and the board holds it after", async () => {
		const { board, layer } = world(
			(board) => {
				board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
			},
			[],
			undefined,
			undefined,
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

	it("starts a session on the agents' host where there is one, on its first model", async () => {
		const { board, layer } = world(undefined, ["sonnet"])
		const prompt = HtmlLocator.role("textbox", { name: "Start a session" })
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

	it("offers files with a session's first words on the agent service: they go ahead of its start", async () => {
		const { layer } = world(undefined, ["sonnet"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(HtmlLocator.role("textbox", { name: "Start a session" })).toExist()
			yield* page.expect(HtmlLocator.label("Attach files")).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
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
			// taking one shuts the list: the next keys are the brief's, not the list's
			yield* page.click(launch)
			yield* page.expect(HtmlLocator.role("menuitemradio")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Launch" })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([seeded("https://github.com/acme/api").layer, door]),
			Effect.runPromise,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.click(HtmlLocator.role("button", { name: "No project" }))
			const launch = HtmlLocator.role("menuitemradio", { name: /Launch/u })
			// SEEN: every project without one said "No repository" down the list; it says it once,
			// on the one picked
			yield* page.expect(launch).toHaveText(/^\s*Launch\s*$/u)
			yield* page.click(launch)
			yield* page.click(HtmlLocator.role("button", { name: "Launch" }))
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

	// SEEN on live: three switches with long names and a paragraph of four lines stood under an empty box
	it("says how a session works in one control in the box's row, its few words meaning all they did", async () => {
		const how = (stands: string) => HtmlLocator.role("button", { name: `How it works: ${stands}` })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(InProject, {})
			// until a person turns it off, a session asks: said on the control, and all of it on hover
			yield* page
				.expect(how("Asks first"))
				.toHaveAttribute("title", `${WAYS.work.means} ${ASKS.means}`)
			yield* page.expect(HtmlLocator.role("switch")).toHaveCount(0)
			yield* page.click(how("Asks first"))
			for (const { label, means } of Object.values(WAYS)) {
				yield* page
					.expect(HtmlLocator.role("menuitemradio", { name: `${label}${means}` }))
					.toExist()
			}
			// a session that will not ask says so where it is started, not only in the list
			yield* page.click(HtmlLocator.role("menuitemcheckbox"))
			yield* page
				.expect(how("Doesn't ask"))
				.toHaveAttribute("title", `${WAYS.work.means} ${ASKS.not}`)
			yield* page.click(
				HtmlLocator.role("menuitemradio", { name: `${WAYS.plan.label}${WAYS.plan.means}` }),
			)
			yield* page.expect(how("Plans first, doesn't ask")).toExist()
			yield* page.click(
				HtmlLocator.role("menuitemradio", { name: `${WAYS.answer.label}${WAYS.answer.means}` }),
			)
			yield* page.expect(how("Only answers")).toHaveAttribute("title", WAYS.answer.means)
		}).pipe(Effect.scoped, Effect.provide([seeded(null).layer, door]), Effect.runPromise)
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
		assert.deepStrictEqual(board.code.askedIn(["m1"]), [{ message: "m1", session: session.id }])
	})

	it("says so when the message is gone, and starts from nothing", async () => {
		const { layer } = world(undefined, ["sonnet"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(FromMessage, {})
			yield* page
				.expect(Locator.text("That message is gone, so there is nothing to start from."))
				.toExist()
			yield* page.expect(HtmlLocator.role("textbox", { name: "Start a session" })).toHaveValue("")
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
			const field = HtmlLocator.role("textbox", { name: "Start a session" })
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

	it("before any session, says what it takes, each step ticking itself, then gives way", async () => {
		// no host, no repository
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Getting started" })).toExist()
			// SEEN on a fresh install: the step and the note under the card each said how to connect a
			// machine and set up the host, with a "Connect a machine" each. The step names what to
			// do and is numbered as a step; how, and the one way there, are the note's under it.
			const where = steps("Connect a machine of your own, or set up the agent service: to do")
			yield* page
				.expect(where)
				.toHaveText(/^1Connect a machine of your own, or set up the agent service$/u)
			yield* page
				.expect(Locator.inside(where, HtmlLocator.role("link", { name: "Connect a machine" })))
				.toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Connect a machine" }))
				.toHaveAttribute("href", codeMachinesHref())
			yield* page
				.expect(HtmlLocator.role("status"))
				.toHaveText(/Nothing here can run a session yet.*CHECKFU_URL and CHECKFU_API_KEY/u)
			yield* page.expect(steps("Give a project its repository (optional): to do")).toExist()
			yield* page
				.expect(steps("Let GitHub tell Kira about pull requests (optional): to do"))
				.toHaveText(/says "Fixes KIR-12"/u)
			yield* page.expect(steps("Start your first session: to do")).toExist()
		}).pipe(Effect.scoped, Effect.provide([world(undefined).layer, door]), Effect.runPromise)
		// no host, and a machine of the person's own: somewhere to run one, so that step is done
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			// done, it says what stands: a fact, not the instruction it was
			yield* page
				.expect(steps("A machine of your own is connected: done"))
				.toHaveText(/^A machine of your own is connected$/u)
			yield* page.expect(HtmlLocator.role("textbox", { name: "Start a session" })).toExist()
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
		// a host, and a project with its repository: both ticked
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page
				.expect(steps("The agent service is connected: done"))
				.toHaveText(/^The agent service is connected$/u)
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
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(HtmlLocator.role("textbox", { name: "Start a session" })).toExist()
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
			board.projects.create({ id: "p1", title: "Launch" }, bea, "k1")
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
	const prompt = HtmlLocator.role("textbox", { name: "Start a session" })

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
		const asked = board.code.get(started.id)?.prompt ?? null
		assert.strictEqual(
			asked,
			'Fix the login bug\nand the logout one\n\n---\nThis carries on from an earlier session, "Fix the login bug" (code_one), which ran out of time.\nIts work was on the branch kira/code_one. If that branch is on the repository, begin your own branch from it and go on from what is there. If it is not there, that work was never pushed and is gone: begin again from what is asked above.',
		)
		// which is how the new session's page finds the earlier one
		assert.deepStrictEqual(carriedFrom(asked), { id: "code_one", title: "Fix the login bug" })
	})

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
							"That session isn't yours to carry on: only a session of your own on the agent service, once it is over, can be.",
						),
					)
					.toExist()
				yield* page.expect(prompt).toHaveValue("")
			}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
		}
	})
})
