import { CodeHostFailed } from "@kira/wire/CodeApi"
import { KeepAsks, ReadAsks } from "../src/AsksKept.ts"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Command, Component } from "effect/ui"
import { Effect } from "effect"
import { makeBoard } from "@kira/board/Board"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { DatabaseSync } from "node:sqlite"
import { assert, describe, it } from "vitest"
import { StartCode } from "../src/Code.ts"
import { HostCode } from "../src/CodeRun.ts"
import { HoldForNewSession } from "../src/CodeStartFiles.ts"
import { ASKS, StartSession, StartSessionEvents } from "../src/CodeStart.ts"
import { codeMachinesHref } from "../src/routes.ts"
import { EFFORT_NOTE, LIMIT_LABEL, LIMIT_NOTE, limitFrom } from "../src/SpendWords.ts"
import { Menu } from "../src/ui/uicontext/components/Menu.ts"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"
import { showToast, ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KeepDraft } from "../src/ui/uicontext/components/KeptDraft.ts"

// Starting a session, driven as a person drives it: on the agents' host where there is one, or on
// one of the person's own machines that is online. With neither, it says what a person can do.

/** What the control in the box's row says when it is picked from. */
const pickWay = (value: "work" | "plan" | "answer") =>
	({ _tag: "RequestedPickRadio", group: "way", value }) as const
const turnAsks = (checked: boolean) =>
	({ _tag: "RequestedToggle", value: "asks", checked }) as const

const BEA = "bea@example.com"
const STUDIO = `machine_${"a".repeat(32)}`
const LAPTOP = `machine_${"b".repeat(32)}`
const tool = (id: "claude-code" | "codex", installed: boolean) => ({
	tool: id,
	installed,
	model: null,
	usual: null,
	command: null,
})
/** The tool of its owner's own: there where they set its command line. */
const other = (command: string | null) => ({
	tool: "other" as const,
	installed: command !== null,
	model: null,
	usual: null,
	command,
})

/** What a machine says of how it is set up: which tools are installed on it. */
const setUp = (claude: boolean, codex: boolean, command: string | null = null) => ({
	_tag: "Stands" as const,
	arrangement: {
		start: "/Users/bea",
		folders: [],
		offered: [],
		tools: [tool("claude-code", claude), tool("codex", codex), other(command)],
	},
})
const SET_UP = setUp(true, true)

const machine = (id: string, name: string, owner: string, online = true) => ({
	id,
	name,
	owner,
	connectedAt: 1,
	lastSeenAt: 1,
	revokedAt: null,
	online,
})

/** The start, with what comes back from it left aside: a scene matches it by its arguments. */
const answered = Command.match({ onSuccess: () => "started", onFailure: () => "failed" })
const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))
const start = () => HtmlScene.make(StartSession, { project: null, from: null })
/** What this browser kept of the ask-first choice: nothing, for one who never chose. */
const NEVER_CHOSEN = { _tag: "NeverChosen" } as const

const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => work(),
	}
}

/** Starting "Tidy up" on the studio machine, on one of its tools. */
const starts = (harness: "claude-code" | "codex" | "other") =>
	StartCode.make({
		prompt: "Tidy up",
		project: null,
		machine: STUDIO,
		harness,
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
				.mounted(ReadAsks, NEVER_CHOSEN)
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
						issue: null,
						// a person's first session asks before it runs commands or changes files
						asks: "commands_and_files",
					}).pipe(answered),
				)
				.resolve(HostCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
			// what leaves Kira is said before the first word is typed
			s.expect(HtmlLocator.role("note")).toHaveText(/sent to the agent service/u)
		})
	})

	it("says before anything is typed that a session on the host spends model time on the workspace's key, and a machine's does not", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [])
				.loaded("projects", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.mounted(ReadAsks, NEVER_CHOSEN)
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
				.mounted(ReadAsks, NEVER_CHOSEN)
				.expect(Locator.text("model time", { exact: false }))
				.toBeAbsent()
		})
	})

	// SEEN: a first session ran commands and changed files with nobody asked, the switch being off
	it("on the host, asks first until its person turns that off, and keeps their choice for next time", () => {
		// never chosen: on, and a session asks
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [])
				.loaded("projects", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.mounted(ReadAsks, NEVER_CHOSEN)
				// turned off: kept for next time, and this one runs without asking
				.childEmit(Menu, "how", turnAsks(false))
				.expectExact(KeepAsks.make({ on: false }).pipe(Command.asNoop))
				.resolve(KeepAsks, Component.noop)
				.childEmit(Composer, "start", {
					_tag: "Sent",
					text: "Clean up the build",
					mode: null,
					queued: false,
				})
				.expectExact(
					HostCode.make({
						prompt: "Clean up the build",
						project: null,
						model: "sonnet",
						askedIn: null,
						issue: null,
					}).pipe(answered),
				)
				.resolve(HostCode, { id: "code_2" })
				.emitted(StartSessionEvents.Started({ id: "code_2" }))
		})
		// chosen off before: stays off on the next visit
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [])
				.loaded("projects", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.mounted(ReadAsks, { _tag: "Chosen", on: false })
				.childEmit(Composer, "start", {
					_tag: "Sent",
					text: "Clean up the build",
					mode: null,
					queued: false,
				})
				.expectExact(
					HostCode.make({
						prompt: "Clean up the build",
						project: null,
						model: "sonnet",
						askedIn: null,
						issue: null,
					}).pipe(answered),
				)
				.resolve(HostCode, { id: "code_3" })
				.emitted(StartSessionEvents.Started({ id: "code_3" }))
		})
	})

	it("on a machine, offers no choice of asking: its own tool asks in its terminal", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", SET_UP)
				.mounted(ReadAsks, NEVER_CHOSEN)
				.expect(Locator.text(ASKS.label, { exact: false }))
				.toBeAbsent()
		})
	})

	it("on a machine, offers the tools installed there and starts on one of them", () => {
		const sent = { _tag: "Sent" as const, text: "Tidy up", mode: null, queued: false }
		for (const { has, command, on } of [
			{ has: [false, true], command: null, on: "codex" },
			{ has: [true, true], command: null, on: "claude-code" },
			// with neither, both stay: the tool of its owner's own is not offered where no command line is set
			{ has: [false, false], command: null, on: "claude-code" },
			// where it is set it is offered, and is the one there is when neither of the others is
			{ has: [false, false], command: "aider", on: "other" },
			{ has: [true, true], command: "aider", on: "claude-code" },
		] as const) {
			scene((s) => {
				s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
					.loaded("machines", [machine(STUDIO, "Studio", BEA)])
					.loaded("projects", [])
					.loaded("models", [])
					.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
					.loaded("setup", setUp(has[0], has[1], command))
					.mounted(ReadAsks, NEVER_CHOSEN)
					.childEmit(Composer, "start", sent)
					.expectExact(starts(on))
					.resolve(StartCode, { id: "code_1" })
					.emitted(StartSessionEvents.Started({ id: "code_1" }))
			})
		}
	})

	it("on a machine that does not say how it is set up, starts as it always did", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loadFailed("setup", "The machine's connector is an earlier one.")
				.mounted(ReadAsks, NEVER_CHOSEN)
				.childEmit(Composer, "start", {
					_tag: "Sent",
					text: "Tidy up",
					mode: null,
					queued: false,
				})
				.expectExact(starts("claude-code"))
				.resolve(StartCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	it("with a host and no machine, offers no choice of where it runs: there is one place", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				// someone else's machine is not one of yours to run on
				.loaded("machines", [machine(LAPTOP, "Ada's laptop", "ada@example.com")])
				.loaded("projects", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.mounted(ReadAsks, NEVER_CHOSEN)
				.expect(HtmlLocator.role("button", { name: /Runs on/u }))
				.toBeAbsent()
				.expect(HtmlLocator.role("status"))
				.toBeAbsent()
				.expectNone()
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
				.mounted(ReadAsks, NEVER_CHOSEN)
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
						harness: "claude-code",
						askedIn: null,
					}).pipe(answered),
				)
				.resolve(StartCode, { id: "code_1" })
				// and tells its page, which takes the person there
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
			// who can read it and who types is said as on the host
			s.expect(HtmlLocator.role("note")).toHaveText(
				/watch the terminal\. Only you can type in it\./u,
			)
		})
	})

	it("from an issue, with no host and a machine, starts there and tells the board which issue", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(
					HtmlScene.make(StartSession, {
						project: null,
						from: null,
						issue: { id: "i1", key: "KIR-1", title: "Login fails", path: "/issue/KIR-1" },
					}),
					(s) => {
						s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
							.loaded("machines", [machine(STUDIO, "Studio", BEA)])
							.loaded("projects", [])
							.loaded("models", [])
							.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
							.loaded("setup", SET_UP)
							.mounted(ReadAsks, NEVER_CHOSEN)
							// no host is no reason to say a session from an issue cannot run
							.expect(HtmlLocator.role("status"))
							.toBeAbsent()
							.childEmit(Composer, "start", {
								_tag: "Sent",
								text: "Start with the form",
								mode: null,
								queued: false,
							})
							.expectExact(
								StartCode.make({
									prompt: "Start with the form",
									project: null,
									machine: STUDIO,
									harness: "claude-code",
									askedIn: null,
									issue: "i1",
								}).pipe(answered),
							)
							.resolve(StartCode, { id: "code_1" })
							.emitted(StartSessionEvents.Started({ id: "code_1" }))
					},
				),
			),
		)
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
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.mounted(ReadAsks, NEVER_CHOSEN)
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
						issue: null,
						asks: "commands_and_files",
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
				.mounted(ReadAsks, NEVER_CHOSEN)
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
						harness: "claude-code",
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
				.mounted(ReadAsks, NEVER_CHOSEN)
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

	it("on the host, starts to plan first when that is picked (an ordinary start sends no such word)", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [])
				.loaded("projects", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.mounted(ReadAsks, NEVER_CHOSEN)
				.childEmit(Menu, "how", pickWay("plan"))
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
						issue: null,
						asks: "commands_and_files",
						planFirst: true,
					}).pipe(answered),
				)
				.resolve(HostCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	it("on the host, starts to only answer when that is picked, and no longer to plan first", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [])
				.loaded("projects", [])
				.loaded("models", ["sonnet"])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.mounted(ReadAsks, NEVER_CHOSEN)
				.childEmit(Menu, "how", pickWay("plan"))
				.childEmit(Menu, "how", pickWay("answer"))
				.childEmit(Composer, "start", {
					_tag: "Sent",
					text: "How does login work?",
					mode: null,
					queued: false,
				})
				.expectExact(
					HostCode.make({
						prompt: "How does login work?",
						project: null,
						model: "sonnet",
						askedIn: null,
						issue: null,
						asks: "commands_and_files",
						askOnly: true,
					}).pipe(answered),
				)
				.resolve(HostCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	describe("what it may spend, and its effort", () => {
		const spend = HtmlLocator.role("textbox", { name: LIMIT_LABEL })
		/** A project that gives each session $5 and a low effort, as the server lists it. */
		const limited = () => {
			const board = makeBoard(memory())
			board.people.join(BEA, "Bea", person(BEA, 1))
			board.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "k1")
			board.projects.edit("p1", "spend_limit", null, 5_000_000, person(BEA, 3), "k2")
			board.projects.edit("p1", "effort", null, "low", person(BEA, 3), "k3")
			return board.projects.list({}, { take: 1 }).entries
		}
		const sent = { _tag: "Sent", text: "Fix it", mode: null, queued: false } as const
		const asked = {
			prompt: "Fix it",
			model: "sonnet",
			askedIn: null,
			issue: null,
			asks: "commands_and_files",
		} as const
		const on = (
			project: string | null,
			work: (s: Effect.Success<ReturnType<typeof start>>) => void,
		) =>
			Effect.runSync(
				Effect.scoped(
					Effect.map(HtmlScene.make(StartSession, { project, from: null }), (s) => {
						s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
							.loaded("machines", [])
							.loaded("projects", limited())
							.loaded("models", ["sonnet"])
							.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
							.mounted(ReadAsks, NEVER_CHOSEN)
						work(s)
					}),
				),
			)

		it("goes with the start as it was typed, and says what a limit does once there is one", () => {
			on(null, (s) => {
				s.expect(Locator.text(LIMIT_NOTE))
					.toBeAbsent()
					.type(spend, "$2.50")
					.expect(Locator.text(LIMIT_NOTE))
					.toExist()
					.childEmit(Composer, "start", sent)
					.expectExact(
						HostCode.make({ ...asked, project: null, spendLimit: 2_500_000 }).pipe(answered),
					)
					.resolve(HostCode, { id: "code_1" })
					.emitted(StartSessionEvents.Started({ id: "code_1" }))
			})
		})

		it("that is no amount starts nothing, and says what one is", () => {
			on(null, (s) => {
				s.type(spend, "five").childEmit(Composer, "start", sent)
				// a scene fails on a command it was not told of: nothing was asked of the server
			})
			const read = (typed: string) => {
				const limit = limitFrom(typed)
				return limit._tag === "Limit" ? limit.micros : limit._tag
			}
			assert.deepStrictEqual(
				["five", "0", "0.001", "-1", ".", "1e3", "", " $1,200.50 ", "0.29", ".5"].map(read),
				[...Array.from({ length: 6 }, () => "Refused"), "None", 1_200_500_000, 290_000, 500_000],
			)
		})

		it("shows its project's, sent by nobody: the server gives it; emptied, it has no limit", () => {
			on("p1", (s) => {
				s.expect(spend)
					.toHaveValue("5")
					// an effort can't be changed later: said where one is set
					.expect(Locator.text(EFFORT_NOTE, { exact: false }))
					.toExist()
					.childEmit(Composer, "start", sent)
					.expectExact(HostCode.make({ ...asked, project: "p1" }).pipe(answered))
					.resolve(HostCode, { id: "code_1" })
					.emitted(StartSessionEvents.Started({ id: "code_1" }))
			})
			on("p1", (s) => {
				s.type(spend, "")
					.childEmit(Composer, "start", sent)
					.expectExact(HostCode.make({ ...asked, project: "p1", spendLimit: null }).pipe(answered))
					.resolve(HostCode, { id: "code_1" })
					.emitted(StartSessionEvents.Started({ id: "code_1" }))
			})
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
					/^Nothing here can run a session yet\. Connect a machine of your own: your computer, or any machine or container that runs the Kira connector \(the small program that links a machine to Kira\), with the coding tools signed in there\.Connect a machineOr set up the agent service, which runs sessions in the cloud for the whole workspace: whoever runs it sets CHECKFU_URL and CHECKFU_API_KEY and deploys again\. The README says how\.$/u,
				)
				.expect(HtmlLocator.role("link", { name: "Connect a machine" }))
				.toHaveAttribute("href", codeMachinesHref())
				// and nothing to type in until there is somewhere to run it
				.expect(HtmlLocator.role("textbox"))
				.toBeAbsent()
				.expectNone()
		})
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
					/^The agent service could not be reached, so a session cannot start there now\. Reload to try again\.Or run sessions on a machine of your own: your computer, or any machine or container that runs the Kira connector \(the small program that links a machine to Kira\)\.Connect a machine$/u,
				)
				.expect(Locator.text("CHECKFU_URL"))
				.toBeAbsent()
				.expectNone()
		})
	})

	it("one that carries a session on says before a word is typed that the host could not be reached, or that there is none", () => {
		const after = {
			id: "code_one",
			title: "Fix the login bug",
			path: "/code/code_one",
			asked: "Fix the login bug",
			model: null,
			preface: "",
		}
		const carrying = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
			Effect.runSync(
				Effect.scoped(
					Effect.map(HtmlScene.make(StartSession, { project: null, from: null, after }), work),
				),
			)
		// a machine of its person's own is online: one that carries on does not run there
		carrying((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loadFailed("models", new CodeHostFailed({ error: "The agent service answered 404" }))
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.expect(HtmlLocator.role("status"))
				.toHaveText(
					"A session that carries one on runs on the agent service, and it could not be reached. Reload to try again.",
				)
				.expect(HtmlLocator.role("textbox"))
				.toBeAbsent()
				.expectNone()
		})
		carrying((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.expect(HtmlLocator.role("status"))
				.toHaveText(
					"A session that carries one on runs on the agent service, and none is set up here.",
				)
				.expect(HtmlLocator.role("textbox"))
				.toBeAbsent()
				.expectNone()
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
					/^Studio is offline\. Run the Kira connector there and a session can start on it\.MachinesOr set up the agent service/u,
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
				.mounted(ReadAsks, NEVER_CHOSEN)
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
						harness: "claude-code",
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
					KeepDraft.make({ key: `${BEA}:code:code_1`, text: "cat e2" }).pipe(Command.as("carried")),
				)
				.resolve(KeepDraft, Component.noop)
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	it("none written, the page is told at once and nothing is kept", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(STUDIO, "Studio", BEA)])
				.loaded("projects", [])
				.loaded("models", [])
				.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
				.loaded("setup", SET_UP)
				.mounted(ReadAsks, NEVER_CHOSEN)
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
	const begun = () => HtmlScene.make(StartSession, { project: "p1", from: null })
	const ready = (s: Effect.Success<ReturnType<typeof begun>>) =>
		s
			.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
			.loaded("machines", [])
			.loaded("projects", web())
			.loaded("models", ["sonnet"])
			.loaded("keys", { service: { connected: false, canKeepKeys: false }, providers: [] })
			.mounted(ReadAsks, NEVER_CHOSEN)
	const sent = { _tag: "Sent", text: "Fix the login bug", mode: null, queued: false } as const
	const START_FROM = "Start from a branch or a pull request"

	it("a branch, typed, is where it starts", () => {
		fromWeb((s) => {
			ready(s)
				.type(HtmlLocator.label(START_FROM), "release/2")
				.childEmit(Composer, "start", sent)
				.expectExact(
					HostCode.make({
						prompt: "Fix the login bug",
						project: "p1",
						model: "sonnet",
						askedIn: null,
						issue: null,
						asks: "commands_and_files",
						base: { kind: "branch", name: "release/2" },
					}).pipe(answered),
				)
				.resolve(HostCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	it("a pull request, by its number, says before it starts that a fork's is someone else's code", () => {
		fromWeb((s) => {
			ready(s).type(HtmlLocator.label(START_FROM), "#12")
			s.expect(HtmlLocator.role("status", { name: "Starting from a pull request" })).toHaveText(
				/from a fork.*someone else's code.*none of the project's secrets/u,
			)
			s.childEmit(Composer, "start", sent)
				.expectExact(
					HostCode.make({
						prompt: "Fix the login bug",
						project: "p1",
						model: "sonnet",
						askedIn: null,
						issue: null,
						asks: "commands_and_files",
						base: { kind: "pull", number: 12 },
					}).pipe(answered),
				)
				.resolve(HostCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})
})
