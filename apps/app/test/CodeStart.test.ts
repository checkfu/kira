import { CodeHostFailed, CodeNotFound } from "@kira/wire/CodeApi"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator, Scene } from "effect/ui/testing"
import { Checkbox as KitCheckbox, RadioGroup as KitRadioGroup } from "effect/ui/kit"
import { Command, Component } from "effect/ui"
import { Effect, Schema } from "effect"
import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import type { Project } from "@kira/board/Projects"
import { digestOfUse } from "@kira/board/ProjectTools"
import { assert, describe, it } from "vitest"
import { StartCode } from "../src/Code.ts"
import { HostCode } from "../src/CodeRun.ts"
import { KeepLeeway, ReadLeeway } from "../src/SessionLeeway.ts"
import { Menu } from "../src/ui/uicontext/components/Menu.ts"
import { HoldForNewSession } from "../src/CodeStartFiles.ts"
import { AsyncResult } from "effect/reactivity"
import { offeredOn, runsOf, StartSession, StartSessionEvents } from "../src/CodeStart.ts"
import { ArrangeMachine } from "../src/MachineSetup.ts"
import { codeMachinesHref } from "../src/routes.ts"
import { StartFromPicker } from "../src/StartFromPicker.ts"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"
import { showToast, ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KeepDraft } from "../src/ui/uicontext/components/KeptDraft.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// Starting a session, driven as a person drives it: on the agents' host where there is one, or on
// one of the person's own machines that is online. With neither, it says what a person can do.

const BEA = "bea@example.com"
const STUDIO = `machine_${"a".repeat(32)}`
const LAPTOP = `machine_${"b".repeat(32)}`
const AGENTS = [
	{ id: "omp", name: "omp", command: "omp acp" },
	{ id: "helper", name: "Helper", command: "helper --acp" },
]

/** What a machine says of how it is set up: the agents it runs. */
const setUp = (agents: ReadonlyArray<{ id: string; name: string; command: string }>) => ({
	_tag: "Stands" as const,
	arrangement: {
		start: "/Users/bea",
		folders: [],
		offered: [],
		tools: [],
		plans: {},
		agents,
	},
})
const SET_UP = setUp(AGENTS)
/** What opens the ticks of what a session is given besides its project. */
const gives = HtmlLocator.role("button", { name: "Change what it is given" })
const readDisabled = Schema.decodeUnknownSync(Schema.Struct({ sendDisabled: Schema.Boolean }))
/** Why a start was refused, as the Composer is told it. */
const readRefused = Schema.decodeUnknownSync(
	Schema.Struct({ outcome: Schema.TaggedStruct("Refused", { reason: Schema.String }) }),
)

/** What a person sends to start: the words alone. */
const sent = { _tag: "Sent" as const, text: "Tidy up", mode: null, queued: false }

const machine = (id: string, name: string, owner: string, online = true) => ({
	id,
	name,
	owner,
	connectedAt: 1,
	lastSeenAt: 1,
	revokedAt: null,
	connector: null,
	online,
})

/** The start, with what comes back from it left aside: a scene matches it by its arguments. */
const answered = Command.match({ onSuccess: () => "started", onFailure: () => "failed" })
const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))
/** The form as it opens for one who never chose what a session may do by itself, with nobody named to ask. */
const opened = (props: Parameters<typeof HtmlScene.make<typeof StartSession>>[1]) =>
	Effect.map(HtmlScene.make(StartSession, props), (s) =>
		s.resolve(ReadLeeway, "works").loaded("people", []),
	)
const start = () => opened({ project: null, from: null })
/** A project as its own page reads it. */
const detailOf = (project: Project | undefined) => {
	assert.isDefined(project)
	return { project, history: [], earlier: null, outside: [], links: [], left: [] }
}
/** The one these forms start in, with no tool servers. */
const WEB = detailOf(
	(() => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		return board.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "k1")
	})(),
)

/**
 * A session on one of the machine's agents: an agent session of the machine, told which, with the
 * name its person knows it by.
 */
const startsOnAgent = (agent: string, machine = STUDIO) =>
	StartCode.make({
		prompt: "Tidy up",
		project: null,
		machine,
		agent,
		agentName: AGENTS.find((each) => each.id === agent)?.name ?? agent,
		askedIn: null,
	}).pipe(answered)

describe("starting a session", () => {
	it("starts on the agents' host when there is one, on its first model, with no machine needed", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [])
				.loaded("projects", [])
				.loaded("models", ["sonnet", "other"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.childEmit(Composer, "start", {
					_tag: "Sent",
					text: "Fix the login bug",
					mode: null,
					queued: false,
				})
				.expectExact(
					HostCode.make({
						prompt: "Fix the login bug",
						project: null,
						model: "sonnet",
						askedIn: null,
					}).pipe(answered),
				)
				.resolve(HostCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
			// what leaves kira is said before the first word is typed
			s.expect(HtmlLocator.role("note")).toHaveText(/sent to the agent service/u)
		})
	})

	it("starts as its person picked: to plan first, and the next one stands there", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [])
				.loaded("projects", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.childEmit(Menu, "leeway", {
					_tag: "RequestedPickRadio",
					group: "leeway",
					value: "plans_first",
				})
				.expectExact(KeepLeeway.make({ leeway: "plans_first" }).pipe(Command.asNoop))
				.resolve(KeepLeeway, Component.noop)
				.childEmit(Composer, "start", {
					_tag: "Sent",
					text: "Fix the login bug",
					mode: null,
					queued: false,
				})
				.expectExact(
					HostCode.make({
						prompt: "Fix the login bug",
						project: null,
						model: "sonnet",
						askedIn: null,
						planFirst: true,
					}).pipe(answered),
				)
				.resolve(HostCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	it("says before anything is typed that a session on the host spends model time on the workspace's key, and a machine's does not", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [])
				.loaded("projects", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.expect(HtmlLocator.role("note"))
				.toHaveText(/Each session spends model time on this workspace's key\./u)
		})
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", SET_UP)
				.expect(Locator.text("model time", { exact: false }))
				.toBeAbsent()
		})
	})

	it("on a machine that keeps agents, starts on its first agent, whatever tools are installed", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", setUp(AGENTS))
				.childEmit(Composer, "start", {
					_tag: "Sent",
					text: "Tidy up",
					mode: null,
					queued: false,
				})
				.expectExact(startsOnAgent("omp"))
				.resolve(StartCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	it("on a machine, gives the session kira's tools only once its person ticks it, off as it opens (KIR-841)", () => {
		const TOOLS = HtmlLocator.role("checkbox", {
			name: "Let it read kira and comment, on a key that ends with the session",
		})
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", SET_UP)
				// nobody has to choose any of it before a first session: it is said in a line, and folded
				.expect(TOOLS)
				.toBeAbsent()
				.expect(Locator.text("It is given nothing from kira."))
				.toExist()
				.click(gives)
				.expect(TOOLS)
				.toBeChecked(false)
				.childEmit(KitCheckbox, "kira-tools", { _tag: "Toggled", checked: true })
				.expect(TOOLS)
				.toBeChecked()
				.expect(Locator.text("This key only reads kira and comments.", { exact: false }))
				.toExist()
				.click(gives)
				.expect(Locator.text("It is also given kira's tools."))
				.toExist()
				.childEmit(Composer, "start", sent)
				.expectExact(
					StartCode.make({
						prompt: "Tidy up",
						project: null,
						machine: STUDIO,
						agent: "omp",
						agentName: "omp",
						askedIn: null,
						tools: true,
					}).pipe(answered),
				)
				.resolve(StartCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
		// on the agents' host there is nothing to tick
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [])
				.loaded("projects", [])
				.loaded("models", ["sonnet", "other"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.expect(gives)
				.toBeAbsent()
		})
	})

	it("lets a session on a machine start others only where its person ticks that too", () => {
		const MAY_START = HtmlLocator.role("checkbox", { name: /^Let it start other sessions/u })
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", SET_UP)
				.click(gives)
				// it does so with kira's tools: without those there is nothing to tick
				.expect(MAY_START)
				.toBeAbsent()
				.childEmit(KitCheckbox, "kira-tools", { _tag: "Toggled", checked: true })
				.expect(MAY_START)
				.toBeChecked(false)
				.childEmit(KitCheckbox, "may-start", { _tag: "Toggled", checked: true })
				.childEmit(Composer, "start", sent)
				.expectExact(
					StartCode.make({
						prompt: "Tidy up",
						project: null,
						machine: STUDIO,
						agent: "omp",
						agentName: "omp",
						askedIn: null,
						tools: true,
						mayStart: true,
					}).pipe(answered),
				)
				.resolve(StartCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	it("offers a browser only where the machine has one to give, and gives it where it is ticked", () => {
		const BROWSER = HtmlLocator.role("checkbox", { name: /^Give it a browser on Studio/u })
		const given = {
			_tag: "Stands" as const,
			arrangement: { ...SET_UP.arrangement, browser: true as const },
		}
		for (const setup of [SET_UP, given]) {
			scene((s) => {
				s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
					.loaded("machines", [machine(STUDIO, "Studio", BEA)])
					.loaded("projects", [])
					.loaded("models", [])
					.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
					.loaded("setup", setup)
					.click(gives)
				if (setup === SET_UP) {
					s.expect(BROWSER).toBeAbsent()
					return
				}
				s.expect(BROWSER)
					.toBeChecked(false)
					.childEmit(KitCheckbox, "browser", { _tag: "Toggled", checked: true })
					.childEmit(Composer, "start", sent)
					.expectExact(
						StartCode.make({
							prompt: "Tidy up",
							project: null,
							machine: STUDIO,
							agent: "omp",
							agentName: "omp",
							askedIn: null,
							browser: true,
						}).pipe(answered),
					)
					.resolve(StartCode, { id: "code_1" })
					.emitted(StartSessionEvents.Started({ id: "code_1" }))
			})
		}
	})

	it("gives a session its project's tool servers, less those its person unticks", () => {
		const board = makeBoard(memory())
		const bea = person(BEA, 1)
		board.people.join(BEA, "Bea", bea)
		board.projects.create({ id: "p1", title: "Web" }, bea, "k1")
		const connected = (id: string, server: string) => {
			board.connections.start({ id, owner: "workspace", server }, bea, id)
			const tools = [{ name: "find", description: "", readOnly: true }]
			board.connections.checked(id, { attempt: 1, ok: true, tools }, 2)
			const digest = board.connections.get(id)?.foundDigest ?? ""
			return board.connections.confirm(id, digest, ["find"], bea, `${id}-ok`)
		}
		const errors = connected("c1", "https://mcp.errors.example/v1")
		connected("c2", "https://mcp.notes.example/v1")
		board.projects.edit(
			"p1",
			"tool_servers",
			null,
			JSON.stringify([
				{ _tag: "Connection", connection: "c1", values: [], on: true },
				{ _tag: "Connection", connection: "c2", values: [], on: true },
				{ _tag: "Program", name: "database", command: "db", args: [], values: [], on: true },
			]),
			bea,
			"k2",
		)
		board.projectTools.allow("p1", "c1", digestOfUse(errors), bea, "yes")
		const tick = (name: string) => HtmlLocator.role("checkbox", { name: `Give it ${name}` })
		const ready = (
			s: Effect.Success<ReturnType<typeof start>>,
			machines: ReadonlyArray<ReturnType<typeof machine>>,
			models: ReadonlyArray<string>,
		) =>
			s
				.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", machines)
				.loaded("projects", board.projects.list({}, { take: 1 }).entries)
				.loaded("detail", detailOf(board.projects.get("p1")))
				.loaded("connections", board.connections.list())
				.loaded("models", models)
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
		const inWeb = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
			Effect.runSync(Effect.scoped(Effect.map(opened({ project: "p1", from: null }), work)))
		// in the cloud: the one allowed there, the other said to wait, and no program
		inWeb((s) => {
			ready(s, [], ["sonnet"])
				.expect(Locator.text("It is also given mcp.errors.example."))
				.toExist()
				.expect(Locator.text("Not yet: mcp.notes.example."))
				.toExist()
				.click(gives)
				.expect(tick("mcp.errors.example"))
				.toBeChecked()
				.expect(
					Locator.text("mcp.notes.example isn't given to cloud sessions yet", { exact: false }),
				)
				.toExist()
				.expect(tick("database"))
				.toBeAbsent()
				.childEmit(KitCheckbox, "connection:c1", { _tag: "Toggled", checked: false })
				.childEmit(Composer, "start", sent)
				.expectExact(
					HostCode.make({
						prompt: "Tidy up",
						project: "p1",
						model: "sonnet",
						askedIn: null,
						without: ["connection:c1"],
					}).pipe(answered),
				)
				.resolve(HostCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
		// on a machine: all three, whose owner says yes there
		inWeb((s) => {
			ready(s, [machine(STUDIO, "Studio", BEA)], [])
				.loaded("setup", SET_UP)
				.click(gives)
				.expect(tick("mcp.notes.example"))
				.toBeChecked()
				.childEmit(KitCheckbox, "program:database", { _tag: "Toggled", checked: false })
				.childEmit(Composer, "start", sent)
				.expectExact(
					StartCode.make({
						prompt: "Tidy up",
						project: "p1",
						machine: STUDIO,
						agent: "omp",
						agentName: "omp",
						askedIn: null,
						without: ["program:database"],
					}).pipe(answered),
				)
				.resolve(StartCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	// a session on a machine is an agent's, in the chat: never a tool in a terminal (KIR-744)
	it("on a machine that keeps no agent, starts nothing and says to add one or update its connector", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", setUp([]))
				.expect(
					Locator.text(
						"Studio has no agent to run this. Add one, or update its connector, under Machines.",
					),
				)
				.toExist()
				.childEmit(Composer, "start", sent)
				.expectNone()
		})
	})

	it("on a machine that does not say how it is set up, starts nothing and says so", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loadFailed("setup", "The machine's connector is an earlier one.")
				.expect(
					Locator.text(
						"Studio can't start a session now: The machine's connector is an earlier one.",
					),
				)
				.toExist()
				.childEmit(Composer, "start", sent)
				.expectNone()
				// the box says why now: it is not said beside it as well
				.expect(
					Locator.text(
						"Studio can't start a session now: The machine's connector is an earlier one.",
					),
				)
				.toBeAbsent()
		})
	})

	it("while a machine's setup is still being read, starts nothing and says it is being read", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.keepPending("setup")
				.expect(Locator.text("Reading how Studio is set up…"))
				.toExist()
				.childEmit(Composer, "start", sent)
				.expectNone()
		})
	})

	it("with a host and no machine of yours, Cloud is where it runs and Local says to connect", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				// someone else's machine is not one of yours to run on
				.loaded("machines", [machine(LAPTOP, "Ada's laptop", "ada@example.com")])
				.loaded("projects", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				// Cloud is the one picked, and a reader can tell: Local is off and says why
				.expect(HtmlLocator.role("radio", { name: "Cloud" }))
				.toHaveAttribute("aria-checked", "true")
				.expect(HtmlLocator.role("radio", { name: "Local" }))
				.toHaveAttribute("aria-checked", "false")
				.expect(HtmlLocator.role("radio", { name: "Local" }))
				.toHaveAttribute("disabled", "")
				.expect(HtmlLocator.role("status"))
				.toBeAbsent()
		})
	})

	it("with a machine of yours that is offline, says so", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA, false)])
				.loaded("projects", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.expect(Locator.text("Studio is offline"))
				.toExist()
		})
	})

	it("with nothing in the cloud there is no Cloud to pick, and the machine it runs on is named", () => {
		for (const more of [[], [machine(LAPTOP, "Laptop", BEA)]]) {
			scene((s) => {
				s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
					.loaded("machines", [machine(STUDIO, "Studio", BEA), ...more])
					.loaded("projects", [])
					.loaded("models", [])
					.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
					.keepPending("setup")
					.expect(HtmlLocator.role("radio", { name: "Cloud" }))
					.toBeAbsent()
					// nothing was picked, and still it says which one it starts on
					.expect(Locator.text("Reading how Studio is set up…"))
					.toExist()
				if (more.length === 0) {
					s.expect(Locator.text("On Studio")).toExist()
					return
				}
				s.childEmit(Menu, "machine", {
					_tag: "RequestedPickRadio",
					group: "machine",
					value: LAPTOP,
				})
					.keepPending("setup")
					.expect(Locator.text("Reading how Laptop is set up…"))
					.toExist()
			})
		}
	})

	it("with two machines of yours, Local runs on one, and says which when there are more", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [
					machine(LAPTOP, "Ada's laptop", "ada@example.com"),
					machine(STUDIO, "Studio", BEA),
				])
				.loaded("projects", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.expect(HtmlLocator.role("radio", { name: "Local" }))
				.toExist()
		})
	})

	// SEEN: the machine picked went offline as its person typed, and Send would have started on their other one
	it("keeps the machine picked when it goes offline, and starts nothing on another", () => {
		scene((s) => {
			const mine = (online: boolean) => [
				machine(LAPTOP, "Laptop", BEA),
				machine(STUDIO, "Studio", BEA, online),
			]
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", mine(true))
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", SET_UP)
				.childEmit(Menu, "machine", {
					_tag: "RequestedPickRadio",
					group: "machine",
					value: STUDIO,
				})
				.loaded("setup", SET_UP)
				.loaded("machines", mine(false))
				.childEmit(Composer, "start", sent)
				.expectNone()
			// the Composer says why, from the start's outcome
			assert.deepStrictEqual(
				Scene.children(s.view, Composer).map(({ props }) => readRefused(props).outcome.reason),
				["Studio is offline. Pick another place to run this, or send again once it is back."],
			)
		})
	})

	it("requires a new choice when the selected machine is revoked, even with one alternative", () => {
		scene((s) => {
			const laptop = machine(LAPTOP, "Laptop", BEA)
			const choose = (value: string) => ({
				_tag: "RequestedPickRadio" as const,
				group: "machine",
				value,
			})
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [laptop, machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", SET_UP)
				.childEmit(Menu, "machine", choose(STUDIO))
				.loaded("setup", SET_UP)
				.loaded("machines", [laptop])
				.expect(Locator.text("The machine you chose is no longer connected.", { exact: false }))
				.toExist()
				.childEmit(Composer, "start", sent)
				.expectNone()
			assert.isTrue(readDisabled(Scene.children(s.view, Composer)[0]?.props).sendDisabled)
			s.childEmit(Menu, "machine", choose(LAPTOP))
				.loaded("setup", SET_UP)
				.childEmit(Composer, "start", sent)
				.expectExact(startsOnAgent("omp", LAPTOP))
				.resolve(StartCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	it("keeps an account on its original machine even if another has the same agent id", () => {
		scene((s) => {
			const laptop = machine(LAPTOP, "Laptop", BEA)
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA), laptop])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", SET_UP)
				.childEmit(Menu, "agent", { _tag: "RequestedPickRadio", group: "agent", value: "helper" })
				.loaded("machines", [laptop])
				.expect(Locator.text("The machine you chose is no longer connected.", { exact: false }))
				.toExist()
				.childEmit(Menu, "machine", { _tag: "RequestedPickRadio", group: "machine", value: LAPTOP })
				.loaded("setup", SET_UP)
				.childEmit(Composer, "start", sent)
				.expectExact(startsOnAgent("omp", LAPTOP))
				.resolve(StartCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	it("does not switch accounts when a selected one disappears during editing", () => {
		scene((s) => {
			const choose = (value: string) => ({
				_tag: "RequestedPickRadio" as const,
				group: "agent",
				value,
			})
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", SET_UP)
				.childEmit(Menu, "agent", choose("helper"))
				.loaded("setup", setUp(AGENTS.slice(0, 1)))
				.expect(Locator.text("The agent you chose is no longer available.", { exact: false }))
				.toExist()
				.childEmit(Composer, "start", sent)
				.expectNone()
			assert.isTrue(readDisabled(Scene.children(s.view, Composer)[0]?.props).sendDisabled)
			s.childEmit(Menu, "agent", choose("omp"))
				.childEmit(Composer, "start", sent)
				.expectExact(startsOnAgent("omp"))
				.resolve(StartCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	it("with no host and one machine, starts what was typed there with the tool picked, and warns of nothing", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [
					machine(LAPTOP, "Ada's laptop", "ada@example.com"),
					machine(STUDIO, "Studio", BEA),
				])
				.loaded("projects", [])
				// no host is set up here: the server answers no models
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", SET_UP)
				// nothing says a host is missing: Code works on the machine
				.expect(HtmlLocator.role("status"))
				.toBeAbsent()
				.expect(Locator.text("CHECKFU_URL"))
				.toBeAbsent()
				// the composer is a component of its own: what it emits when a person sends
				.childEmit(Composer, "start", {
					_tag: "Sent",
					text: "Fix the login bug",
					mode: null,
					queued: false,
				})
				.expectExact(
					StartCode.make({
						prompt: "Fix the login bug",
						project: null,
						machine: STUDIO,
						agent: "omp",
						agentName: "omp",
						askedIn: null,
					}).pipe(answered),
				)
				.resolve(StartCode, { id: "code_1" })
				// and tells its page, which takes the person there
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
			// who can read it and who types is said as on the host
			s.expect(HtmlLocator.role("note")).toHaveText(
				/^Everyone in this workspace can read what you ask and what it does\. Only you can message it\.$/u,
			)
		})
	})

	it("on the host, gives the files picked to the session before it, then starts it under the id they were given for", () => {
		const file = new File(["spec"], "spec.pdf", { type: "application/pdf" })
		const attached = { id: "f1", name: "spec.pdf", type: "application/pdf", size: 4, preview: null }
		const held = Command.match({
			onSuccess: (_: {
				readonly id: string
				readonly machine: string | null
				readonly text: string
				readonly failed: ReadonlyArray<{ readonly name: string; readonly why: string }>
			}) => "held",
			onFailure: (_: string) => "failed",
		})
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [])
				.loaded("projects", [])
				.loaded("models", ["sonnet", "other"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.childEmit(Composer, "start", {
					_tag: "Attached",
					names: ["spec.pdf"],
					files: [attached],
					added: [{ id: "f1", file }],
				})
				.childEmit(Composer, "start", {
					_tag: "Sent",
					text: "Read the spec",
					mode: null,
					queued: false,
					files: [attached],
				})
				.expectExact(
					HoldForNewSession.make({ text: "Read the spec", files: [file], machine: null }).pipe(
						held,
					),
				)
				.keepPending(HoldForNewSession)
				.childEmit(Menu, "model", { _tag: "RequestedPickRadio", group: "model", value: "other" })
				// one of two files did not go: the session is told only of the one it has
				.resolve(HoldForNewSession, {
					id: "code_chosen",
					machine: null,
					text: "Read the spec",
					attached: [{ name: "spec.pdf", size: 4, path: "/mnt/session/uploads/a/spec.pdf" }],
					failed: [
						{ name: "big.zip", why: "big.zip is too big: a session takes files up to 20 MB." },
					],
				})
				.expectExact(
					HostCode.make({
						id: "code_chosen",
						prompt: "Read the spec",
						attached: [{ name: "spec.pdf", size: 4, path: "/mnt/session/uploads/a/spec.pdf" }],
						project: null,
						model: "sonnet",
						askedIn: null,
					}).pipe(answered),
				)
				.resolve(HostCode, { id: "code_chosen" })
				// the file that did not go is named, so no one thinks the agent read it
				.sent(
					ToastProvider,
					showToast({
						id: "code-start-files",
						title: "Not attached: big.zip (big.zip is too big: a session takes files up to 20 MB.)",
						timeout: 12_000,
					}),
				)
				.emitted(StartSessionEvents.Started({ id: "code_chosen" }))
		})
	})

	it("keeps the account and machine chosen at Send through a file upload and a place change", () => {
		const file = new File(["spec"], "spec.pdf", { type: "application/pdf" })
		const attached = { id: "f1", name: file.name, type: file.type, size: file.size, preview: null }
		const personal = { id: "personal", name: "Assistant (personal)", command: "assistant acp" }
		const work = { id: "work", name: "Assistant (work)", command: "assistant acp" }
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA), machine(LAPTOP, "Laptop", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", setUp([personal, work]))
				.childEmit(Menu, "agent", { _tag: "RequestedPickRadio", group: "agent", value: work.id })
				.childEmit(Composer, "start", {
					_tag: "Attached",
					names: [file.name],
					files: [attached],
					added: [{ id: attached.id, file }],
				})
				.childEmit(Composer, "start", { ...sent, files: [attached] })
				.keepPending(HoldForNewSession)
				.childEmit(Menu, "machine", { _tag: "RequestedPickRadio", group: "machine", value: LAPTOP })
				.loaded("setup", setUp([personal]))
				.click(gives)
				.childEmit(KitCheckbox, "kira-tools", { _tag: "Toggled", checked: true })
				.resolve(HoldForNewSession, {
					id: "code_chosen",
					machine: STUDIO,
					text: sent.text,
					attached: [],
					failed: [],
				})
				.expectExact(
					StartCode.make({
						id: "code_chosen",
						prompt: sent.text,
						project: null,
						machine: STUDIO,
						agent: work.id,
						agentName: work.name,
						askedIn: null,
					}).pipe(answered),
				)
				.resolve(StartCode, { id: "code_chosen" })
				.emitted(StartSessionEvents.Started({ id: "code_chosen" }))
		})
	})

	it("on a machine, gives the files to it first, then starts there under that id, its words as they were", () => {
		const file = new File(["spec"], "spec.pdf", { type: "application/pdf" })
		const attached = { id: "f1", name: "spec.pdf", type: "application/pdf", size: 4, preview: null }
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", SET_UP)
				.childEmit(Composer, "start", {
					_tag: "Attached",
					names: ["spec.pdf"],
					files: [attached],
					added: [{ id: "f1", file }],
				})
				.childEmit(Composer, "start", {
					_tag: "Sent",
					text: "Read the spec",
					mode: null,
					queued: false,
					files: [attached],
				})
				// where each is, only the machine knows: it says so in the first words itself
				.resolve(HoldForNewSession, {
					id: "code_chosen",
					machine: STUDIO,
					text: "Read the spec",
					attached: [],
					failed: [],
				})
				.expectExact(
					StartCode.make({
						id: "code_chosen",
						prompt: "Read the spec",
						project: null,
						machine: STUDIO,
						agent: "omp",
						agentName: "omp",
						askedIn: null,
					}).pipe(answered),
				)
				.resolve(StartCode, { id: "code_chosen" })
				.emitted(StartSessionEvents.Started({ id: "code_chosen" }))
		})
	})

	it("says why when the files could not be sent, and starts nothing", () => {
		const file = new File(["spec"], "spec.pdf", { type: "application/pdf" })
		const attached = { id: "f1", name: "spec.pdf", type: "application/pdf", size: 4, preview: null }
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [])
				.loaded("projects", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.childEmit(Composer, "start", {
					_tag: "Attached",
					names: ["spec.pdf"],
					files: [attached],
					added: [{ id: "f1", file }],
				})
				.childEmit(Composer, "start", {
					_tag: "Sent",
					text: "Read the spec",
					mode: null,
					queued: false,
					files: [attached],
				})
				.fail(HoldForNewSession, "Couldn't reach the server.")
		})
	})

	it("with no host and no machine, says what to do: connect a machine first, or set up the host", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				// someone else's machine is not somewhere of yours to run a session
				.loaded("machines", [machine(LAPTOP, "Ada's laptop", "ada@example.com")])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.expect(HtmlLocator.role("status"))
				.toHaveText(
					/^Nothing here can run a session yet\. Connect a machine of your own: this computer, or any other\. Sessions run there, on the coding tools signed in there\.Connect a machineOr ask whoever runs kira here to turn on the agent service, which runs sessions in the cloud for everyone\.$/u,
				)
				.expect(HtmlLocator.role("link", { name: "Connect a machine" }))
				.toHaveAttribute("href", codeMachinesHref())
				// and nothing to type in until there is somewhere to run it
				.expect(HtmlLocator.role("textbox"))
				.toBeAbsent()
				.expectNone()
		})
	})

	it("with a host that has no model, says where to add a key only to who can, and whom to ask to anyone else", () => {
		const one = (email: string, name: string, role: "owner" | "member") => ({
			email,
			name,
			role,
			owner: role === "owner",
			joinedAt: 1,
			state: "active" as const,
			invitedBy: null,
			invitedAt: null,
		})
		for (const role of ["owner", "member"] as const) {
			scene((s) => {
				s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
					.loaded("machines", [])
					.loaded("projects", [])
					.loaded("models", [])
					.loaded("keys", { service: { connected: true, canKeepKeys: true }, providers: [] })
					.loaded("people", [one("ada@example.com", "Ada", "owner"), one(BEA, "Bea", role)])
				const link = HtmlLocator.role("link", { name: "Settings → AI models" })
				if (role === "owner") {
					s.expect(link).toExist()
					return
				}
				s.expect(link).toBeAbsent()
				s.expect(HtmlLocator.role("status")).toHaveText(
					/No models yet: a model key has to be added\. Only an admin can do that\. Ask Ada\.$/u,
				)
			})
		}
	})

	it("with a host that could not be reached, says so, not that there is none", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [])
				.loaded("projects", [])
				.loadFailed("models", new CodeHostFailed({ error: "The agent service answered 404" }))
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.expect(HtmlLocator.role("status"))
				.toHaveText(
					/^The agent service could not be reached, so a session cannot start there now\. Reload to try again\.Or run sessions on a machine of your own\.Connect a machine$/u,
				)
				.expect(Locator.text("CHECKFU_URL"))
				.toBeAbsent()
				.expectNone()
		})
	})

	/** The form going on from a session of Bea's that ran on her Studio. */
	const goingOn = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
		Effect.runSync(
			Effect.scoped(
				Effect.map(
					opened({
						project: null,
						from: null,
						after: {
							id: "code_one",
							title: "Fix the login bug",
							path: "/code/code_one",
							asked: "",
							model: null,
							machine: STUDIO,
							pull: null,
						},
					}),
					work,
				),
			),
		)

	it("only defaults to the remaining machine when no machine was chosen", () => {
		const ready = (s: Effect.Success<ReturnType<typeof start>>) =>
			s
				.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(LAPTOP, "Laptop", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
		goingOn((s) => {
			ready(s)
				.expect(Locator.text("The machine you chose is no longer connected.", { exact: false }))
				.toExist()
				.childEmit(Composer, "start", sent)
				.expectNone()
			assert.isTrue(readDisabled(Scene.children(s.view, Composer)[0]?.props).sendDisabled)
		})
		scene((s) => {
			ready(s)
				.loaded("setup", SET_UP)
				.childEmit(Composer, "start", sent)
				.expectExact(startsOnAgent("omp", LAPTOP))
				.resolve(StartCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	it("going on from a session on a machine stands on that machine, and says its folder goes along", () => {
		goingOn((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", SET_UP)
				.expect(Locator.text("works in the same folder, on the same branch"))
				.toExist()
		})
	})

	it("going on from a session whose machine is offline offers the cloud, and says what stays behind", () => {
		goingOn((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA, false)])
				.loaded("projects", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.expect(HtmlLocator.role("textbox"))
				.toBeAbsent()
				.click(HtmlLocator.role("button", { name: "Start in the cloud" }))
				.expect(Locator.text("anything not pushed stays in the earlier one"))
				.toExist()
		})
	})

	it("with no host and a machine that is offline, says to run the connector there", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA, false)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.expect(HtmlLocator.role("status"))
				.toHaveText(
					/^Studio is offline\. Run the kira connector there and a session can start on it\.MachinesOr ask whoever runs kira here/u,
				)
				.expect(HtmlLocator.role("link", { name: "Machines" }))
				.toHaveAttribute("href", codeMachinesHref())
				.expectNone()
		})
	})
})

describe("words written while a session starts", () => {
	// SEEN: the box takes the next words at once after Send, and the move to the new session dropped them
	it("go with the person to the new session's box, kept where it reads its draft", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", SET_UP)
				.childEmit(Composer, "start", {
					_tag: "Sent",
					text: "Fix the login bug",
					mode: null,
					queued: false,
				})
				.expectExact(
					StartCode.make({
						prompt: "Fix the login bug",
						project: null,
						machine: STUDIO,
						agent: "omp",
						agentName: "omp",
						askedIn: null,
					}).pipe(answered),
				)
				.keepPending(StartCode)
				// the box empties at Send and takes the next words while it starts
				.childEmit(Composer, "start", { _tag: "Drafted", text: "" })
				.childEmit(Composer, "start", { _tag: "Drafted", text: "cat e2" })
				.resolve(StartCode, { id: "code_1" })
				// kept for the session's box before the page is told: it moves only once they are
				.expectExact(
					KeepDraft.make({ key: `${BEA}:code:code_1`, text: "cat e2", now: true }).pipe(
						Command.as("carried"),
					),
				)
				.resolve(KeepDraft, Component.noop)
				// and no more for the next start, whose box kept them as they were typed
				.expectExact(KeepDraft.make({ key: `${BEA}:new-code:`, text: "" }).pipe(Command.asNoop))
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
				.resolve(KeepDraft, Component.noop)
		})
	})

	it("leave what is half written for another start, when this one began from a message", () => {
		const from = { id: "m1", body: "The login bug", words: "Bea in # general", path: null }
		Effect.runSync(
			Effect.scoped(
				Effect.map(opened({ project: null, from }), (s) => {
					s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.loaded("machines", [machine(STUDIO, "Studio", BEA)])
						.loaded("projects", [])
						.loaded("models", [])
						.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
						.loaded("setup", SET_UP)
						.childEmit(Composer, "start", sent)
						.keepPending(StartCode)
						.childEmit(Composer, "start", { _tag: "Drafted", text: "cat e2" })
						.resolve(StartCode, { id: "code_1" })
						.resolve(KeepDraft, Component.noop)
						.emitted(StartSessionEvents.Started({ id: "code_1" }))
						.expectNone()
				}),
			),
		)
	})

	it("none written, the page is told at once and nothing is kept", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", SET_UP)
				.childEmit(Composer, "start", {
					_tag: "Sent",
					text: "Fix the login bug",
					mode: null,
					queued: false,
				})
				.keepPending(StartCode)
				.childEmit(Composer, "start", { _tag: "Drafted", text: "" })
				.resolve(StartCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
				.expectNone()
		})
	})
})

// Where a session starts from: a branch the person types, or a pull request by its number. What is
// typed is checked as a branch name here and again where it is used, and a pull request is said,
// before it starts, to be someone else's code when it comes from a fork.
describe("starting a session from a branch or a pull request", () => {
	const web = () => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "k1")
		board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(BEA, 3), "k2")
		return board.projects.list({}, { take: 1 }).entries
	}
	const fromWeb = (work: (s: Effect.Success<ReturnType<typeof begun>>) => void) =>
		Effect.runSync(Effect.scoped(Effect.map(begun(), work)))
	const begun = () => opened({ project: "p1", from: null })
	const ready = (s: Effect.Success<ReturnType<typeof begun>>) =>
		s
			.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
			.loaded("machines", [])
			.loaded("projects", web())
			.loaded("detail", WEB)
			.loaded("models", ["sonnet"])
			.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
	const sent = { _tag: "Sent", text: "Fix the login bug", mode: null, queued: false } as const

	it("a branch, typed, is where it starts", () => {
		fromWeb((s) => {
			ready(s)
				.childEmit(StartFromPicker, "start-from-p1-host", {
					_tag: "Picked",
					place: "release/2",
					fork: null,
				})
				.childEmit(Composer, "start", sent)
				.expectExact(
					HostCode.make({
						prompt: "Fix the login bug",
						project: "p1",
						model: "sonnet",
						askedIn: null,
						base: { kind: "branch", name: "release/2" },
					}).pipe(answered),
				)
				.resolve(HostCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	// a scene fails on a read asked for with no answer: so nothing is read until an "@", and then this alone
	it("reads the project's files for an @ from the machine picked, by the letters typed", () => {
		fromWeb((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", web())
				.loaded("detail", WEB)
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", SET_UP)
				.childEmit(Composer, "start", { _tag: "Named", query: "log" })
				.loaded("tracked", {
					id: "p1",
					machine: STUDIO,
					query: "log",
					paths: ["app/login.ts"],
				})
		})
	})

	it("reads them in the cloud from what the person's last session of the project saved", () => {
		fromWeb((s) => {
			const board = makeBoard(memory())
			board.people.join(BEA, "Bea", person(BEA, 1))
			board.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "k1")
			board.code.host(
				{ id: "code_9", title: "Go", prompt: "Go", project: "p1", model: "m" },
				person(BEA, 3),
				"k2",
			)
			board.code.attach("code_9", "cf_9", person(BEA, 4), "k3")
			const last = board.code.get("code_9")
			assert.isDefined(last)
			ready(s)
				.childEmit(Composer, "start", { _tag: "Named", query: "lo" })
				.loaded("sessions", [{ ...last, waitsForSlot: false }])
				.loaded("folder", {
					entries: [
						{ kind: "file", name: "login.ts", path: "/workspace/web/login.ts", size: 3 },
						{ kind: "file", name: "other.ts", path: "/workspace/web/other.ts", size: 3 },
					],
					next: null,
					hidden: 0,
					saved: true,
				})
		})
	})

	it("a pull request, by its number, says before it starts that a fork's is someone else's code", () => {
		fromWeb((s) => {
			const pick = (fork: boolean | null) =>
				s.childEmit(StartFromPicker, "start-from-p1-host", { _tag: "Picked", place: "#12", fork })
			const said = HtmlLocator.role("status", { name: "Starting from a pull request" })
			ready(s)
			// one kira has not heard of, then a fork's, then the repository's own
			pick(null)
			s.loaded("pulls", [])
			s.expect(said).toHaveText(
				/^If this.*from a fork.*someone else's code.*none of the project's secrets/u,
			)
			pick(true)
			s.expect(said).toHaveText(/is from a fork.*none of the project's secrets.*can't push back/u)
			pick(false)
			s.expect(said).toBeAbsent()
			s.childEmit(Composer, "start", sent)
				.expectExact(
					HostCode.make({
						prompt: "Fix the login bug",
						project: "p1",
						model: "sonnet",
						askedIn: null,
						base: { kind: "pull", number: 12 },
					}).pipe(answered),
				)
				.resolve(HostCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	it("a pull request the page came with is where it starts, and is read for whether it is a fork's", () => {
		const listed = (fork: boolean) => [
			{ number: 12, title: "Limit", author: null, branch: "limit", fork, checks: null },
		]
		const said = HtmlLocator.role("status", { name: "Starting from a pull request" })
		const from = (work: (s: Effect.Success<ReturnType<typeof begun>>) => void) =>
			Effect.runSync(
				Effect.scoped(Effect.map(opened({ project: "p1", from: null, startFrom: "#12" }), work)),
			)
		from((s) => {
			ready(s).loaded("pulls", listed(true))
			s.expect(said).toHaveText(/is from a fork/u)
		})
		from((s) => {
			ready(s).loaded("pulls", listed(false))
			s.expect(said).toBeAbsent()
			s.childEmit(Composer, "start", sent).expectExact(
				HostCode.make({
					prompt: "Fix the login bug",
					project: "p1",
					model: "sonnet",
					askedIn: null,
					base: { kind: "pull", number: 12 },
				}).pipe(answered),
			)
			s.resolve(HostCode, { id: "code_1" }).emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})
})

// KIR-749: a Local session of a project made from a repository asks, the first time on a machine,
// where that repository is on it: cloned for the person, or one they already have
describe("a Local session of a project asks where its repository is on that machine", () => {
	const REPO = "https://github.com/acme/web"
	const web = (repo: string | null = REPO) => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.projects.create({ id: "p1", title: "acme/web" }, person(BEA, 2), "k1")
		if (repo !== null) {
			board.projects.edit("p1", "repo", null, repo, person(BEA, 3), "k2")
		}
		return board.projects.list({}, { take: 1 }).entries
	}
	const begun = (startFrom = "") => opened({ project: "p1", from: null, startFrom })
	type Scene = Effect.Success<ReturnType<typeof begun>>
	const on = (
		work: (s: Scene) => void,
		kept: ReadonlyArray<{ id: string; path: string; fault: "missing" | null }> = [],
		repo: string | null = REPO,
		startFrom?: string,
	) =>
		Effect.runSync(
			Effect.scoped(
				Effect.map(begun(startFrom), (s) => {
					s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.loaded("machines", [machine(STUDIO, "Studio", BEA)])
						.loaded("projects", web(repo))
						.loaded("detail", WEB)
						// no host: it runs on the machine
						.loaded("models", [])
						.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
						.loaded("setup", {
							...SET_UP,
							arrangement: {
								...SET_UP.arrangement,
								folders: kept.map(({ id, path, fault }) => ({
									project: { id, title: id },
									path,
									fault,
								})),
							},
						})
					work(s)
				}),
			),
		)
	const sent = { _tag: "Sent", text: "Fix the login bug", mode: null, queued: false } as const
	const arranging = (change: Parameters<typeof ArrangeMachine.make>[0]["change"]) =>
		ArrangeMachine.make({ id: STUDIO, change }).pipe(answered)
	const startsHere = StartCode.make({
		prompt: "Fix the login bug",
		project: "p1",
		machine: STUDIO,
		agent: "omp",
		agentName: "omp",
		askedIn: null,
	}).pipe(answered)

	it("asks where it is, with Clone it for me picked and where that puts it", () => {
		on((s) => {
			s.expect(Locator.text("Where is acme/web on Studio?"))
				.toExist()
				.expect(HtmlLocator.role("radio", { name: "Clone it for me" }))
				.toExist()
				.expect(HtmlLocator.role("radio", { name: "I already have it" }))
				.toExist()
				.expect(Locator.text("~/kira-code/acme/web", { exact: false }))
				.toExist()
		})
	})

	it("clones it for the person first, and starts the session once the machine has", () => {
		on((s) => {
			s.childEmit(Composer, "start", sent)
				.expectExact(arranging({ _tag: "Clone", project: "p1", repo: REPO }))
				.keepPending(ArrangeMachine)
				.childEmit(Menu, "agent", { _tag: "RequestedPickRadio", group: "agent", value: "helper" })
				.resolve(ArrangeMachine, { _tag: "Stands", arrangement: SET_UP.arrangement })
				.expectExact(startsHere)
				.resolve(StartCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	it("keeps the folder of one they already have, with the repository it must be, then starts", () => {
		on((s) => {
			s.childEmit(KitRadioGroup, "folder-how", { _tag: "Picked", value: "have" })
				.type(HtmlLocator.label("Where it is on Studio"), "~/code/web")
				.childEmit(Composer, "start", sent)
				.expectExact(arranging({ _tag: "Folder", project: "p1", path: "~/code/web", repo: REPO }))
				.resolve(ArrangeMachine, { _tag: "Stands", arrangement: SET_UP.arrangement })
				.expectExact(startsHere)
				.resolve(StartCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	it("clones each further repository it has no folder of there, but one left out", () => {
		const at = (name: string) => `https://github.com/acme/${name}`
		on(
			(s) => {
				s.loaded("detail", {
					...WEB,
					project: {
						...WEB.project,
						repo: REPO,
						more_repos: [at("api"), at("docs"), at("ops")].join("\n"),
					},
				})
				s.expect(Locator.text("Studio has no folder of acme/api, acme/docs yet", { exact: false }))
					.toExist()
					.click(gives)
					.childEmit(KitCheckbox, at("docs"), { _tag: "Toggled", checked: false })
					.childEmit(Composer, "start", sent)
					.expectExact(arranging({ _tag: "Clone", project: at("api"), repo: at("api") }))
					.resolve(ArrangeMachine, { _tag: "Stands", arrangement: SET_UP.arrangement })
					.expectExact(
						StartCode.make({
							prompt: "Fix the login bug",
							project: "p1",
							machine: STUDIO,
							agent: "omp",
							agentName: "omp",
							askedIn: null,
							withoutRepos: [at("docs")],
						}).pipe(answered),
					)
					.resolve(StartCode, { id: "code_1" })
					.emitted(StartSessionEvents.Started({ id: "code_1" }))
			},
			[
				{ id: "p1", path: "/work/web", fault: null },
				{ id: at("ops"), path: "/work/ops", fault: null },
			],
		)
	})

	it("clones no further repository for a session on a fork's pull request, which is given none", () => {
		on(
			(s) => {
				s.loaded("detail", {
					...WEB,
					project: { ...WEB.project, repo: REPO, more_repos: "https://github.com/acme/api" },
				})
					.loaded("pulls", [
						{ number: 12, title: "Limit", author: null, branch: "limit", fork: true, checks: null },
					])
					.childEmit(Composer, "start", sent)
					.expectExact(
						StartCode.make({
							prompt: "Fix the login bug",
							project: "p1",
							machine: STUDIO,
							agent: "omp",
							agentName: "omp",
							askedIn: null,
							base: { kind: "pull", number: 12 },
						}).pipe(answered),
					)
					.resolve(StartCode, { id: "code_1" })
					.emitted(StartSessionEvents.Started({ id: "code_1" }))
			},
			[{ id: "p1", path: "/work/web", fault: null }],
			REPO,
			"#12",
		)
	})

	it("a folder that is no path is said, and nothing is sent", () => {
		on((s) => {
			s.childEmit(KitRadioGroup, "folder-how", { _tag: "Picked", value: "have" })
				.type(HtmlLocator.label("Where it is on Studio"), "web")
				// the Composer says why, from the start's outcome: nothing is sent to the machine
				.childEmit(Composer, "start", sent)
				.expectNone()
		})
	})

	it("says why the machine could not keep it, and starts nothing", () => {
		on((s) => {
			s.childEmit(Composer, "start", sent)
				.expectExact(arranging({ _tag: "Clone", project: "p1", repo: REPO }))
				.resolve(ArrangeMachine, { _tag: "Refused", why: "no_access" })
				// no session is started: the Composer says why, from the start's outcome
				.expectNone()
		})
	})

	it("does not ask where a folder is kept for it already, and starts at once", () => {
		on(
			(s) => {
				s.expect(Locator.text("Where is acme/web on Studio?"))
					.toBeAbsent()
					.childEmit(Composer, "start", sent)
					.expectExact(startsHere)
					.resolve(StartCode, { id: "code_1" })
					.emitted(StartSessionEvents.Started({ id: "code_1" }))
			},
			[{ id: "p1", path: "/Users/bea/web", fault: null }],
		)
	})

	it("asks again where the folder kept for it is gone", () => {
		on(
			(s) => {
				s.expect(Locator.text("Where is acme/web on Studio?")).toExist()
			},
			[{ id: "p1", path: "/Users/bea/web", fault: "missing" }],
		)
	})

	it("does not ask for a project with no repository", () => {
		on(
			(s) => {
				s.expect(Locator.text("Where is", { exact: false })).toBeAbsent()
			},
			[],
			null,
		)
	})
})

describe("what a machine offers to start a session on", () => {
	const read = (value: ReturnType<typeof setUp>) => offeredOn(AsyncResult.success(value))

	it("offers its agents where it keeps any, and none where it keeps none or has not said", () => {
		assert.deepStrictEqual(read(setUp(AGENTS)), {
			_tag: "Agents",
			agents: AGENTS,
		})
		// the tools installed there are not somewhere a session starts: only an agent is
		assert.deepStrictEqual(read(setUp([])), { _tag: "NoAgent" })
		assert.deepStrictEqual(offeredOn(AsyncResult.initial()), { _tag: "Reading" })
		assert.deepStrictEqual(offeredOn(AsyncResult.fail("an earlier connector")), {
			_tag: "Unread",
			said: "an earlier connector",
		})
		// disconnected since: in the server's words too
		assert.deepStrictEqual(
			offeredOn(AsyncResult.fail(new CodeNotFound({ error: "There is no such machine." }))),
			{ _tag: "Unread", said: "There is no such machine." },
		)
	})

	it("starts on the agent picked where it is offered, and on the first where it is not", () => {
		const offered = read(setUp(AGENTS))
		assert.deepStrictEqual(runsOf({ _tag: "Agent", id: "helper" }, offered), {
			_tag: "Agent",
			id: "helper",
		})
		assert.deepStrictEqual(runsOf({ _tag: "Agent", id: "gone" }, offered), {
			_tag: "Agent",
			id: "omp",
		})
	})
})
