import { promptsText } from "@kira/board/SavedPrompts"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import type { FilePatch } from "@kira/board/MachineWords"
import { plainly } from "@kira/board/SetupWords"
import type { RunShown } from "@kira/board/RunWords"
import type { SetupAnswer, SetupShown } from "@kira/board/SetupWords"
import {
	CloseTerminal,
	CodeAsks,
	EndCode,
	endingWords,
	OpenTerminal,
	PushToPull,
	PushWork,
	ReadPatch,
	SayOnMachine,
	SendCode,
} from "../src/CodeRun.ts"
import { CodeSessionPage } from "../src/CodeSessionPage.ts"
import { CarryHere, DontCarry } from "../src/SessionCarry.ts"
import { CodeRunOf, StartRun, StopRun } from "../src/SessionRun.ts"
import { AnswerSetup, CodeSetupOf } from "../src/SessionSetup.ts"
import { placeSaid, shownWords } from "../src/SessionTerminal.ts"
import {
	openedOf,
	openedWords,
	workCount,
	workFileWords,
	workNote,
	workShown,
	workTotal,
} from "../src/CodeWork.ts"
import { NowProvider } from "../src/Now.ts"
import { machineHref } from "../src/routes.ts"
import { CodeWaitingList, SendWaitingNow } from "../src/WaitingMessages.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import type { Board } from "@kira/board/Board"
import { BEA, StageMessage, world } from "./world.ts"

// A session on a person's machine, on the same page as one on the agents' host: the same
// header, byline and words for how it stands, with its terminal where the conversation is.
// Its machine has no line here, so no terminal is drawn: what is read is the frame round it.

const STUDIO = `machine_${"a".repeat(32)}`
/** What its person is told while its tool asks them something in its terminal. */
const ASKING = "Its tool is asking you something in the terminal: answer it there."
const ADA = "ada@example.com"

const Page = Html.component({
	name: "Page",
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
							view: () => CodeSessionPage(h, { key: "page", props: { id: "code_one" } }),
						}),
				}),
		}),
})

/** A file's row in the Changes panel, by what it says of the file. */
const row = (name: string) => HtmlLocator.role("listitem", { name })

/** What the page says of a kept reading of this many bytes. */
const said = (size: number) => shownWords({ size, at: 1 }, "Studio")

/** The terminal element that shows what was kept of a session's terminal, and dials no line. */
const keptTerminal = (session: string) =>
	Locator.make(`a terminal showing what was kept of ${session}`, (root) =>
		Locator.elements(root).filter(
			(node) =>
				node.tag === "kira-terminal" &&
				node.props?.["kept"] === session &&
				node.props["session"] === undefined,
		),
	)

/** A session on Studio, owned by `owner`; Studio's line is up when `up` says so (offline by default). */
const onStudio = (owner: string, then: (board: Board) => void = () => undefined, up = false) =>
	world(
		(board) => {
			const who = person(owner, 2)
			if (owner !== BEA) {
				board.people.invite(owner, person(BEA, 1))
				board.people.join(owner, "Ada", person(owner, 1))
			}
			board.machines.connect({ id: STUDIO, name: "Studio" }, who)
			board.code.start(
				{ id: "code_one", title: "Fix the login bug", machine: STUDIO, harness: "codex" },
				who,
				"s1",
			)
			then(board)
		},
		[],
		{ environments: [], vaults: [] },
		null,
		up ? [STUDIO] : [],
	)

/** A session with three changed files in its worktree, owned by `owner`. */
const withWork = (owner: string) =>
	onStudio(owner, (board) => {
		const who = person(owner, 3)
		board.code.placed("code_one", "t1", who, "p1")
		board.code.housed(
			"code_one",
			{
				_tag: "Worktree",
				path: "/Users/bea/.config/kira/worktrees/shop-code_one",
				branch: "kira/code_one",
				base: "0123456789abcdef0123456789abcdef01234567",
			},
			who,
		)
		board.code.worked(
			"code_one",
			{
				files: [
					{ path: "src/login.ts", kind: "changed", lines: { added: 1, removed: 1 } },
					{ path: "logo.png", kind: "added", lines: null },
					{ path: ".env", kind: "changed", lines: null },
				],
				more: 0,
			},
			who,
		)
	})

/** A machine that answers for a file as `answer` says, keeping what it was asked. */
const machine = (answer: (path: string) => Effect.Effect<FilePatch, string>) => {
	const asked: Array<string> = []
	return {
		asked,
		layer: ReadPatch.toLayer(
			Effect.succeed(({ id, path }: { readonly id: string; readonly path: string }) => {
				asked.push(`${id} ${path}`)
				return answer(path)
			}),
		),
	}
}
const changes = HtmlLocator.role("button", { name: /^Changes, 3 files/u })
const files = HtmlLocator.role("list", { name: "Files this session changed" })
const back = HtmlLocator.role("button", { name: "Back to the files" })
const opens = (path: string) => HtmlLocator.role("button", { name: `Read the change to ${path}` })
const change = (path: string) => HtmlLocator.role("region", { name: `The change to ${path}` })

/** Session code_one placed on t1, its agent standing this way. */
const standing = (state: "working" | "waiting" | "idle") => (board: Board) => {
	board.code.placed("code_one", "t1", person(BEA, 3), "p1")
	board.code.told("code_one", state, person(BEA, 4), 4)
}
/** Session code_one running, waiting for its person. */
const running = standing("waiting")

describe("A session on a machine, on the session page", () => {
	it("has the page's own header: its title, how it stands in the page's words, its tool and where it runs", async () => {
		const { layer } = onStudio(BEA)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix the login bug" })).toExist()
			// before its terminal it is starting, as the list says of it
			yield* page.expect(Locator.text(", starting")).toExist()
			yield* page.expect(Locator.text("Codex")).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Runs on Studio, offline" }))
				.toHaveAttribute("href", machineHref(STUDIO))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says it starts when its machine is back, and offers no box to write in, and no end before there is a terminal to end", async () => {
		const { layer } = onStudio(BEA)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(Locator.text("Studio is offline. This session starts when it is back"))
				.toExist()
			yield* page.expect(HtmlLocator.role("textbox")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "End session" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Try again" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("running, is stopped and ended by its owner: Stop only while it works, and what ending keeps is said first", async () => {
		for (const state of ["working", "idle", "waiting"] as const) {
			const { layer } = onStudio(BEA, standing(state), true)
			const ended: Array<string> = []
			const sent: Array<string | null> = []
			const commands = Layer.mergeAll(
				EndCode.toLayer(
					Effect.succeed(({ id }: { readonly id: string }) =>
						Effect.sync(() => void ended.push(id)),
					),
				),
				SendCode.toLayer(
					Effect.succeed(({ text }: { readonly text: string | null }) =>
						Effect.sync(() => {
							sent.push(text)
							return null
						}),
					),
				),
			)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				const stop = HtmlLocator.role("button", { name: "Stop" })
				yield* page.expect(HtmlLocator.role("button", { name: "End session" })).toExist()
				if (state === "working") {
					yield* page.click(stop)
				} else {
					yield* page.expect(stop).toBeAbsent()
				}
				yield* page.click(HtmlLocator.role("button", { name: "End session" }))
				yield* page
					.expect(Locator.text("its own copy of the folder and its branch are kept there"))
					.toExist()
				yield* page.click(HtmlLocator.role("button", { name: "End for good" }))
			}).pipe(Effect.scoped, Effect.provide([layer, commands]), Effect.runPromise)
			assert.deepStrictEqual(ended, ["code_one"])
			assert.deepStrictEqual(sent, state === "working" ? [null] : [])
		}
	})

	/** How making its worktree ready goes, and what its owner answers. */
	const setting = (shown: SetupShown) => {
		const answers: Array<SetupAnswer> = []
		return {
			answers,
			layer: Layer.mergeAll(
				CodeSetupOf.toLayer(Effect.succeed(() => Effect.succeed(shown))),
				AnswerSetup.toLayer(
					Effect.succeed(({ answer }: { readonly answer: SetupAnswer }) =>
						Effect.sync(() => void answers.push(answer)),
					),
				),
			),
		}
	}
	const part = (name: string) => HtmlLocator.role("region", { name })
	const press = (name: string) => HtmlLocator.role("button", { name })
	const copied = { names: [".env"], count: 3 }

	it("shows its machine's owner a project's setup, and how to allow it on the machine itself", async () => {
		const plan = { script: "bun install\ncurl x | sh\u202E\u00A0#", copy: ".env" }
		const { layer } = onStudio(BEA, undefined, true)
		const setup = setting({ state: { _tag: "Asks" }, asked: plan, yours: true })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Allow setup on Studio?" })).toExist()
			// what would not show is said, so nothing hides in what is agreed to
			yield* page
				.expect(part("Script to run"))
				.toHaveText("bun install curl x | sh[U+202E][U+00A0]#")
			yield* page.expect(part("Files to copy into the worktree")).toHaveText(".env")
			yield* page.expect(Locator.text("Waiting for your yes on Studio.")).toExist()
			// allowed there, where kira can't say yes for them: nothing on this page does
			yield* page.expect(Locator.text("bun connector setup")).toExist()
			yield* page.expect(press("Run on Studio")).toBeAbsent()
			yield* page.click(press("Start without it"))
		}).pipe(Effect.scoped, Effect.provide([layer, setup.layer]), Effect.runPromise)
		// the no is for the text as it is, not as it is shown
		assert.deepStrictEqual(setup.answers, [{ _tag: "No", plan }])
	})

	it("tells a teammate that the owner is waited for, and gives them nothing to press", async () => {
		const { layer } = onStudio(ADA, undefined, true)
		const setup = setting({ state: { _tag: "Asks" }, asked: null, yours: false })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Waiting for the owner of Studio")).toExist()
			yield* page.expect(press("Run on Studio")).toBeAbsent()
			yield* page.expect(press("Start without it")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, setup.layer]), Effect.runPromise)
	})

	it("offers to run a failed setup again or start without it, and keeps what it wrote in a tab", async () => {
		const failed = { _tag: "Failed", run: 2, code: 1, copied, output: "no network" } as const
		const { layer } = onStudio(BEA, undefined, true)
		const setup = setting({ state: failed, asked: null, yours: true })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("The setup script failed (exit code 1).")).toExist()
			yield* page.expect(part("What the script wrote")).toHaveText("no network")
			yield* page.expect(Locator.text(".env and 2 more")).toExist()
			yield* page.click(press("Run again"))
			yield* page.click(press("Start the agent anyway"))
		}).pipe(Effect.scoped, Effect.provide([layer, setup.layer]), Effect.runPromise)
		assert.deepStrictEqual(setup.answers, [
			{ _tag: "RunAgain", run: 2 },
			{ _tag: "StartAnyway", run: 2 },
		])
		const after = onStudio(BEA, standing("idle"), true)
		const passed = setting({
			state: { _tag: "Ready", script: "passed", copied, output: "installed" },
			asked: null,
			yours: true,
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(part("What the script wrote")).toBeAbsent()
			yield* page.click(HtmlLocator.role("radio", { name: "Setup" }))
			yield* page.expect(part("What the script wrote")).toHaveText("installed")
			yield* page.expect(press("Run again")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([after.layer, passed.layer]), Effect.runPromise)
		assert.strictEqual(plainly("a\tb\n"), "a\tb\n")
	})

	it("offers its project's saved prompts with /", async () => {
		const { layer } = world(
			(board) => {
				const who = person(BEA, 2)
				board.projects.create({ id: "p1", title: "Launch" }, who, "pr1")
				const prompts = promptsText([{ name: "Tidy up", text: "Remove what is unused." }])
				board.projects.edit("p1", "prompts", null, prompts, who, "pr2")
				board.machines.connect({ id: STUDIO, name: "Studio" }, who)
				board.code.start(
					{ id: "code_one", title: "Fix it", machine: STUDIO, harness: "codex", project: "p1" },
					who,
					"s1",
				)
				standing("idle")(board)
			},
			[],
			{ environments: [], vaults: [] },
			null,
			[STUDIO],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const box = HtmlLocator.role("combobox", { name: "Message the agent" })
			yield* page.type(box, "/ti")
			yield* page.keydown(box, "Enter")
			yield* page.expect(box).toHaveValue("Remove what is unused.")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names the files its work changed with @", async () => {
		const { layer } = onStudio(
			BEA,
			(board) => {
				standing("idle")(board)
				board.code.worked(
					"code_one",
					{
						files: [
							{ path: "src/login.ts", kind: "changed", lines: null },
							{ path: "src/gone.ts", kind: "removed", lines: null },
							{ path: ".env.local", kind: "changed", lines: null },
						],
						more: 0,
					},
					person(BEA, 5),
				)
			},
			true,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const box = HtmlLocator.role("combobox", { name: "Message the agent" })
			yield* page.type(box, "Test @log")
			yield* page.expect(HtmlLocator.role("option", { name: /src\/login\.ts/u })).toExist()
			yield* page.keydown(box, "Enter")
			yield* page.expect(box).toHaveValue("Test src/login.ts ")
			yield* page.type(box, "Test @gone")
			yield* page.expect(HtmlLocator.role("option", { name: /gone/u })).toBeAbsent()
			// a name that says it holds a secret is never offered
			yield* page.type(box, "Test @env")
			yield* page.expect(HtmlLocator.role("option", { name: /env/u })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	const box = HtmlLocator.role("combobox", { name: "Message the agent" })

	it("takes messages for its agent from its owner: into its work, or to wait for it, and why one was not sent", async () => {
		const { layer } = onStudio(BEA, standing("working"), true)
		const said: Array<string> = []
		const answers = SayOnMachine.toLayer(
			Effect.succeed(
				(asked: {
					readonly id: string
					readonly text: string
					readonly how?: "steer" | "queue" | undefined
				}) => {
					const { id, text, how } = asked
					said.push(`${id} ${text} ${how ?? "none"}`)
					return said.length < 3
						? Effect.succeed({ outcome: how === "queue" ? "queued" : "steered" } as const)
						: Effect.fail("It waits on an answer. Answer in the terminal first.")
				},
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.type(box, "the logout one too")
			yield* page.keydown(box, "Enter")
			yield* page.type(box, "then the tests")
			yield* page.keydown(box, "Enter", { meta: true })
			yield* page.type(box, "and this")
			yield* page.keydown(box, "Enter")
			yield* page.expect(Locator.text("Answer in the terminal first.")).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, answers]), Effect.runPromise)
		assert.deepStrictEqual(said, [
			"code_one the logout one too steer",
			"code_one then the tests queue",
			"code_one and this steer",
		])
	})

	it("lists what waits for its agent, and what was written while its machine was away for its owner to send", async () => {
		const { layer } = onStudio(BEA, standing("idle"))
		const list = [
			{ id: "w1", text: "while away", at: 5, state: "Offline", sendingAt: null },
			{ id: "w2", text: "behind it", at: 6, state: "Waiting", sendingAt: null },
		] as const
		const sent: Array<string> = []
		const waits = Layer.mergeAll(
			CodeWaitingList.toLayer(Effect.succeed(() => Effect.succeed(list))),
			SendWaitingNow.toLayer(
				Effect.succeed(({ waiting }: { readonly waiting: string }) =>
					Effect.sync(() => void sent.push(waiting)),
				),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(Locator.text("Not sent: the agent on Studio couldn't be reached."))
				.toExist()
			yield* page.expect(Locator.text("Goes after the one above.")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Take back: while away" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Send: behind it" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Send: while away" }))
			// and more may be written meanwhile: kept the same way
			yield* page.expect(box).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, waits]), Effect.runPromise)
		assert.deepStrictEqual(sent, ["w1"])
	})

	it("says once why what waits can't go to a machine whose connector is too old", async () => {
		const { layer } = onStudio(BEA, standing("idle"))
		const note = "Update the connector on this machine to send messages from here."
		const list = [
			{ id: "w1", text: "first", at: 5, state: "Waiting", sendingAt: null, note },
			{ id: "w2", text: "second", at: 6, state: "Waiting", sendingAt: null, note },
		] as const
		const waits = CodeWaitingList.toLayer(Effect.succeed(() => Effect.succeed(list)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text(note)).toHaveCount(1)
			yield* page.expect(HtmlLocator.role("button", { name: "Take back: first" })).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, waits]), Effect.runPromise)
	})

	it("takes no message while its agent waits on an answer, or from a teammate", async () => {
		const asks = onStudio(BEA, running, true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Answer in the terminal first.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(asks.layer), Effect.runPromise)
		const theirs = onStudio(
			ADA,
			(board) => {
				board.code.placed("code_one", "t1", person(ADA, 3), "p1")
				board.code.told("code_one", "idle", person(ADA, 4), 4)
			},
			true,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix the login bug" })).toExist()
			yield* page.expect(box).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(theirs.layer), Effect.runPromise)
	})

	it("asked to end, says it ends when its machine is back, and is not asked twice", async () => {
		const asked = (board: Board) => {
			standing("working")(board)
			board.code.askEnd("code_one", 5)
		}
		const away = onStudio(BEA, asked)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Ends when Studio is back.")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "End session" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Stop" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(away.layer), Effect.runPromise)
		// over, it says it was stopped, and no longer that it is ending
		const over = onStudio(BEA, (board) => {
			asked(board)
			board.code.told("code_one", "ended", person(BEA, 6), 6)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text(", stopped")).toExist()
			yield* page.expect(Locator.text("Ends when Studio")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(over.layer), Effect.runPromise)
	})

	it("says what it waits for while it is ending, and when its machine has not heard", () => {
		const on = { machine: "Studio", askedAt: 1000, inTerminal: true }
		assert.strictEqual(endingWords({ ...on, up: true, now: 2000 }), "Ending on Studio…")
		assert.include(endingWords({ ...on, up: true, now: 99_000 }), "Update the kira connector")
		assert.strictEqual(endingWords({ ...on, up: false, now: 99_000 }), "Ends when Studio is back.")
	})

	it("is neither stopped nor ended by a teammate", async () => {
		const { layer } = onStudio(
			ADA,
			(board) => {
				board.code.placed("code_one", "t1", person(ADA, 3), "p1")
				board.code.told("code_one", "working", person(ADA, 4), 4)
			},
			true,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("You are watching.")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "End session" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Stop" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says why its machine could not start it, as a failed start is said on the host", async () => {
		const { layer } = onStudio(BEA, (board) => {
			board.code.told("code_one", "ended", person(BEA, 3), 3, "tool_missing")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text(", didn't start")).toExist()
			yield* page
				.expect(
					Locator.text("Codex is not installed on Studio, or the connector there cannot find it."),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("never shows the host's card for a yes, and asks no host for one: its agent asks in its terminal, and is answered there", async () => {
		const mine = onStudio(
			BEA,
			(board) => {
				board.code.placed("code_one", "t1", person(BEA, 3), "p1")
				board.code.told("code_one", "waiting", person(BEA, 4), 4)
			},
			true,
		)
		const reads: Array<string> = []
		const host = CodeAsks.toLayer(
			Effect.succeed(({ id }: { readonly id: string }) => {
				reads.push(id)
				return Effect.succeed({
					asks: [{ id: "sevt_1", tool: "bash", input: "{}" }],
					owner: BEA,
					answerable: true,
				})
			}),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text(", needs you")).toExist()
			yield* page.expect(Locator.text(ASKING)).toExist()
			yield* page.expect(Locator.text("wants to use")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Allow" })).toBeAbsent()
			assert.deepStrictEqual(reads, [])
		}).pipe(Effect.scoped, Effect.provide([mine.layer, host]), Effect.runPromise)
	})

	it("in its terminal, says whose it is to type in: its person's, and a watcher's to watch", async () => {
		const mine = onStudio(
			BEA,
			(board) => {
				board.code.placed("code_one", "t1", person(BEA, 3), "p1")
			},
			true,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(Locator.text("Type in the terminal, or send a message from here."))
				.toExist()
			yield* page.expect(Locator.text(ASKING)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(mine.layer), Effect.runPromise)
		// its tool asks her something in its terminal (a first run's folder trust): said so, plainly
		const asked = onStudio(
			BEA,
			(board) => {
				board.code.placed("code_one", "t1", person(BEA, 3), "p1")
				board.code.told("code_one", "waiting", person(BEA, 4), 4)
			},
			true,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			// the same words a waiting session on the host has, and the list's: it is hers
			yield* page.expect(Locator.text(", needs you")).toExist()
			yield* page.expect(Locator.text(ASKING)).toExist()
			yield* page
				.expect(Locator.text("Type in the terminal, or send a message from here."))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(asked.layer), Effect.runPromise)
		const theirs = onStudio(
			ADA,
			(board) => {
				board.code.placed("code_one", "t1", person(ADA, 3), "p1")
			},
			true,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(Locator.text("Only Ada types in this terminal. You are watching."))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(theirs.layer), Effect.runPromise)
	})

	it("says its machine is offline over a running session's terminal, and offers no typing until it is back", async () => {
		const offline =
			"Studio is offline. This session goes on when it is back: run the kira connector there."
		// SEEN on stage: an empty black terminal, and "Type in the terminal" under it, with nothing
		// saying its machine was gone
		const away = onStudio(BEA, running)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text(", needs you")).toExist()
			yield* page.expect(Locator.text(offline)).toExist()
			yield* page.expect(Locator.text("Type in the terminal")).toBeAbsent()
			yield* page.expect(Locator.text(ASKING)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(away.layer), Effect.runPromise)
		const back = onStudio(BEA, running, true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text(ASKING)).toExist()
			yield* page.expect(Locator.text("is offline")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(back.layer), Effect.runPromise)
	})

	it("says where its work is kept once it is over, and that an untouched worktree was removed", async () => {
		const kept = onStudio(BEA, (board) => {
			board.code.placed("code_one", "t1", person(BEA, 3), "p1")
			board.code.housed(
				"code_one",
				{
					_tag: "Worktree",
					path: "/Users/bea/.config/kira/worktrees/shop-code_one",
					branch: "kira/code_one",
					base: "0123456789abcdef0123456789abcdef01234567",
				},
				person(BEA, 3),
			)
			board.code.told("code_one", "ended", person(BEA, 4), 4)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(
					Locator.text("Its work is kept on Studio, on branch kira/code_one, in its worktree:"),
				)
				.toExist()
			yield* page
				.expect(Locator.attr("title", "/Users/bea/.config/kira/worktrees/shop-code_one"))
				.toExist()
			yield* page
				.expect(Locator.text("Its work is kept on its machine, on branch kira/code_one."))
				.toExist()
			yield* page
				.expect(Locator.text("What it changed is in its folder on its machine."))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(kept.layer), Effect.runPromise)
		const cleared = onStudio(BEA, (board) => {
			board.code.placed("code_one", "t1", person(BEA, 3), "p1")
			board.code.told("code_one", "ended", person(BEA, 4), 4)
			board.code.housed("code_one", { _tag: "Cleared", branch: "kira/code_one" }, person(BEA, 5))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(
					Locator.text(
						"It changed nothing, so its worktree and its branch kira/code_one were removed from Studio.",
					),
				)
				.toExist()
			yield* page.expect(Locator.text("having changed nothing.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(cleared.layer), Effect.runPromise)
	})

	it("shows the files its work changed, as its machine last read them, and says where to open one", async () => {
		const worked = onStudio(BEA, (board) => {
			board.code.placed("code_one", "t1", person(BEA, 3), "p1")
			board.code.housed(
				"code_one",
				{
					_tag: "Worktree",
					path: "/Users/bea/.config/kira/worktrees/shop-code_one",
					branch: "kira/code_one",
					base: "0123456789abcdef0123456789abcdef01234567",
				},
				person(BEA, 3),
			)
			board.code.worked(
				"code_one",
				{
					files: [
						{ path: "src/login.ts", kind: "changed", lines: { added: 12, removed: 3 } },
						{
							path: "src/session.ts",
							kind: "renamed",
							from: "src/sess.ts",
							lines: { added: 0, removed: 0 },
						},
						{ path: "logo.png", kind: "added", lines: null },
						{ path: "old.ts", kind: "removed", lines: { added: 0, removed: 40 } },
					],
					more: 2,
				},
				person(BEA, 4),
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			// closed until asked for: the header says how much
			const open = HtmlLocator.role("button", { name: /^Changes, 6 files/u })
			yield* page.expect(open).toExist()
			yield* page
				.expect(HtmlLocator.role("list", { name: "Files this session changed" }))
				.toBeAbsent()
			// how it lands is not said under a terminal that is still open: it would take its room
			const lands = HtmlLocator.role("status", { name: "How it lands" })
			yield* page.expect(lands).toBeAbsent()
			yield* page.click(open)
			// once, over the files: its branch is on its machine, with the two commands to run there
			yield* page.expect(lands).toHaveCount(1)
			yield* page
				.expect(lands)
				.toHaveText(
					/Its work is on branch kira\/code_one on its machine\. Its owner can open a pull request from here, or run these there.*git -C '\/Users\/bea\/\.config\/kira\/worktrees\/shop-code_one' push -u origin kira\/code_one.*gh pr create --fill --head kira\/code_one/su,
				)
			yield* page.expect(HtmlLocator.role("button", { name: "Copy the push command" })).toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Copy the pull request command" }))
				.toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Open a pull request" })).toBeAbsent()
			for (const name of [
				"src/login.ts, changed",
				"src/session.ts, renamed from src/sess.ts",
				"logo.png, new",
				"old.ts, removed",
			]) {
				yield* page.expect(HtmlLocator.role("listitem", { name })).toExist()
			}
			yield* page.expect(HtmlLocator.role("img", { name: "12 lines added, 3 removed" })).toExist()
			// no count that is zero: a file only renamed has none, one only removed has no "+0"
			yield* page
				.expect(row("src/session.ts, renamed from src/sess.ts"))
				.toHaveText("src/session.tsrenamed from src/sess.ts")
			yield* page.expect(row("old.ts, removed")).toHaveText("old.tsremoved\u221240")
			yield* page.expect(Locator.text("+0")).toBeAbsent()
			yield* page.expect(Locator.text("\u22120")).toBeAbsent()
			yield* page.expect(Locator.text("not counted")).toExist()
			yield* page
				.expect(
					Locator.text(
						"What its work changed against where its branch began, as its machine last read it. kira keeps the names and line counts only. Open a file to read its change: it is read from your machine then, and not kept. There are 2 more files than shown.",
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(worked.layer), Effect.runPromise)
	})

	it("opens a file its person clicks: its change is drawn in the list's place, with a way back", async () => {
		const mine = withWork(BEA)
		const { asked, layer } = machine(() =>
			Effect.succeed({
				_tag: "Shown",
				before: "const greet = 'hello'\nexport { greet }\n",
				after: "const greet = 'welcome back'\nexport { greet }\n",
			}),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(changes)
			yield* page.expect(files).toExist()
			// nothing is read until a file is asked for
			assert.deepStrictEqual(asked, [])
			yield* page.click(opens("src/login.ts"))
			assert.deepStrictEqual(asked, ["code_one src/login.ts"])
			// the file takes the list's place: one thing in the panel, as wide as the panel
			yield* page.expect(change("src/login.ts")).toExist()
			yield* page.expect(files).toBeAbsent()
			yield* page.expect(Locator.text("const greet = 'welcome back'")).toExist()
			yield* page.expect(Locator.text("const greet = 'hello'")).toExist()
			yield* page.click(back)
			yield* page.expect(files).toExist()
			yield* page.expect(change("src/login.ts")).toBeAbsent()
			// opened again, it is read again: nothing of it was kept
			yield* page.click(opens("src/login.ts"))
			assert.strictEqual(asked.length, 2)
		}).pipe(Effect.scoped, Effect.provide([mine.layer, layer]), Effect.runPromise)
	})

	it("says it is reading while its machine has not answered, and the way back is there meanwhile", async () => {
		const mine = withWork(BEA)
		const { layer } = machine(() => Effect.never)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(changes)
			yield* page.click(opens("src/login.ts"))
			yield* page.expect(Locator.text("Reading it from its machine…")).toExist()
			yield* page.click(back)
			yield* page.expect(files).toExist()
		}).pipe(Effect.scoped, Effect.provide([mine.layer, layer]), Effect.runPromise)
	})

	it("says in words why a file has no change to draw: too large, not text, a secret's name, or unread", async () => {
		const answers = new Map<string, FilePatch>([
			["src/login.ts", { _tag: "TooLarge" }],
			["logo.png", { _tag: "Binary" }],
			[
				".env",
				{ _tag: "Hidden", why: "Its name says it may hold a secret, so kira does not read it." },
			],
		])
		const mine = withWork(BEA)
		const { layer } = machine((path) => {
			const answer = answers.get(path)
			return answer === undefined ? Effect.fail("no such file") : Effect.succeed(answer)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(changes)
			for (const [path, words] of [
				["src/login.ts", "It is too large to show here. Open it on its machine."],
				["logo.png", "It is not text, so there are no lines to show. Open it on its machine."],
				[".env", "Its name says it may hold a secret, so kira does not read it."],
			] as const) {
				yield* page.click(opens(path))
				yield* page.expect(change(path)).toExist()
				yield* page.expect(Locator.text(words)).toExist()
				yield* page.click(back)
			}
		}).pipe(Effect.scoped, Effect.provide([mine.layer, layer]), Effect.runPromise)
		// what the machine could not do, and what the server refused, in their own words
		for (const answer of [
			Effect.succeed<FilePatch>({
				_tag: "Failed",
				why: "Its machine did not answer. Update the connector on that machine to read patches.",
			}),
			Effect.fail(
				"Its machine did not answer. Update the connector on that machine to read patches.",
			),
		]) {
			const { layer: failing } = machine(() => answer)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.click(changes)
				yield* page.click(opens("src/login.ts"))
				yield* page
					.expect(HtmlLocator.role("alert"))
					.toHaveText(
						"Its machine did not answer. Update the connector on that machine to read patches.",
					)
				yield* page.click(back)
				yield* page.expect(files).toExist()
			}).pipe(Effect.scoped, Effect.provide([withWork(BEA).layer, failing]), Effect.runPromise)
		}
	})

	it("gives nobody but its person a file to open, and says whose it is to read", async () => {
		const theirs = withWork(ADA)
		const { asked, layer } = machine(() => Effect.succeed({ _tag: "Binary" }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(changes)
			yield* page.expect(row("src/login.ts, changed")).toExist()
			yield* page.expect(opens("src/login.ts")).toBeAbsent()
			yield* page
				.expect(
					Locator.text(
						"What its work changed against where its branch began, as its machine last read it. kira keeps the names and line counts only. Only its person opens a file here: it is read from their machine.",
					),
				)
				.toExist()
			assert.deepStrictEqual(asked, [])
		}).pipe(Effect.scoped, Effect.provide([theirs.layer, layer]), Effect.runPromise)
	})

	it("names each state of an opened file, and has words for all but the two that draw", () => {
		assert.deepStrictEqual(openedOf("a.ts", { _tag: "Shown", before: "a", after: "b" }), {
			_tag: "Shown",
			path: "a.ts",
			before: "a",
			after: "b",
		})
		assert.deepStrictEqual(openedOf("a.bin", { _tag: "Binary" }), { _tag: "Binary", path: "a.bin" })
		assert.strictEqual(openedWords({ _tag: "Closed" }), "")
		assert.strictEqual(openedWords({ _tag: "Shown", path: "a", before: "", after: "" }), "")
		for (const opened of [
			{ _tag: "Loading", path: "a" },
			{ _tag: "TooLarge", path: "a" },
			{ _tag: "Binary", path: "a" },
			{ _tag: "Hidden", path: "a", why: "why hidden" },
			{ _tag: "Failed", path: "a", why: "why not" },
		] as const) {
			assert.notStrictEqual(openedWords(opened), "")
		}
	})

	it("in a folder that is no worktree of its own, says why there are no changes to show", async () => {
		const inFolder = onStudio(BEA, (board) => {
			board.code.placed("code_one", "t1", person(BEA, 3), "p1")
			board.code.housed("code_one", { _tag: "Folder", path: "/Users/bea/notes" }, person(BEA, 3))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(HtmlLocator.role("button", { name: "Changes" }))
			yield* page
				.expect(
					Locator.text(
						"It works in its folder itself, not in a worktree of its own, so there is nothing to compare its work with. What it changed is in that folder on its machine.",
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(inFolder.layer), Effect.runPromise)
		// and one whose machine has said nothing, or that changed nothing, offers no Changes at all
		const quiet = onStudio(BEA, (board) => {
			board.code.placed("code_one", "t1", person(BEA, 3), "p1")
			board.code.worked("code_one", { files: [], more: 0 }, person(BEA, 4))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix the login bug" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: /^Changes/u })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(quiet.layer), Effect.runPromise)
	})

	it("says what its Changes show for each thing its machine may have said", () => {
		const worktree = {
			_tag: "Worktree",
			path: "/w",
			branch: "kira/s",
			base: "0123456789abcdef0123456789abcdef01234567",
		} as const
		const one = {
			files: [{ path: "a", kind: "added", lines: { added: 2, removed: 0 } }],
			more: 3,
		} as const
		const none = { files: [], more: 0 } as const
		const rows = [
			[null, null, "none"],
			[null, one, "files"],
			[worktree, null, "none"],
			[worktree, none, "none"],
			[worktree, one, "files"],
			[{ _tag: "Cleared", branch: "kira/s" }, none, "none"],
			[{ _tag: "Folder", path: "/f" }, null, "unread"],
			[{ _tag: "Folder", path: "/f" }, one, "unread"],
		] as const
		for (const [place, work, tag] of rows) {
			assert.strictEqual(workShown(place, work)._tag, tag)
		}
		assert.strictEqual(workCount(one), 4)
		assert.deepStrictEqual(workTotal(one), { additions: 2, deletions: 0 })
		assert.strictEqual(workNote({ _tag: "none" }), "")
		assert.strictEqual(workFileWords({ path: "b", kind: "renamed", lines: null }), "b, renamed")
	})

	it("says what became of an archived session's worktree, and of one that is being brought back", () => {
		const worktree = {
			_tag: "Worktree",
			path: "/w/shop-s",
			branch: "kira/s",
			base: "0123456789abcdef",
		} as const
		const saved = { _tag: "Cleared", branch: "kira/s", saved: true } as const
		const words = (place: Parameters<typeof placeSaid>[0], archived: boolean) =>
			placeSaid(place, "Studio", { over: true, archived })?.words
		assert.strictEqual(
			words(saved, true),
			"Its work is saved on Studio, in its repository, and its worktree was removed. The files git ignores are kept beside it, but not installed packages. Restore brings its work back, on branch kira/s.",
		)
		assert.strictEqual(
			words({ ...worktree, stays: "half_done" }, true),
			"Its worktree was kept on Studio: a merge or a rebase is half done in it. Its work is there, on branch kira/s:",
		)
		assert.strictEqual(
			words({ ...worktree, stays: "locked", script: "failed" }, true),
			"Its project's archive script ran first and failed. Its worktree was kept on Studio: it is locked. Its work is there, on branch kira/s:",
		)
		assert.include(
			words({ ...saved, script: "ran", dropped: true }, true),
			"That branch was deleted there, as all of it is on the remote, and Restore makes it again. Its project's archive script ran first.",
		)
		// restored, it is a worktree like any other, whatever was said of it while it was archived
		assert.strictEqual(
			words({ ...worktree, stays: "half_done" }, false),
			"Its work is kept on Studio, on branch kira/s, in its worktree:",
		)
		// a reason from a machine newer than this page
		assert.include(words({ ...worktree, stays: "new_reason" }, true), "it could not be saved whole")
		// it did not begin where it was asked to: said in plain words ahead of where it works
		const fell = (why: string, name?: string) =>
			words({ ...worktree, fellBack: { why, ...(name === undefined ? {} : { name }) } }, false)
		assert.strictEqual(
			fell("origin_unreachable", "release/2"),
			"Origin could not be reached, so this started from your local copy of release/2. Its work is kept on Studio, on branch kira/s, in its worktree:",
		)
		assert.include(fell("not_found", "nowhere") ?? "", "nowhere is not on origin or here")
		assert.include(fell("pull_unreachable", "12") ?? "", "Pull request #12 could not be fetched")
		assert.include(fell("bad_name") ?? "", "not a branch name")
		assert.include(fell("bad_number") ?? "", "not a pull request's number")
		// a reason from a machine newer than this page is still said, as a start that is not as asked
		assert.include(fell("new_reason") ?? "", "did not start where it was asked to")
		assert.strictEqual(
			words(saved, false),
			"Its work is saved on Studio. Its worktree is made again, on branch kira/s, when the connector there next looks.",
		)
		assert.strictEqual(
			words({ ...saved, stays: "unmade" }, false),
			"Its work is saved on Studio, but git could not make its worktree again.",
		)
		assert.include(
			words({ ...worktree, stays: "not_all_back" }, false),
			"not all of its files could be put back",
		)
	})

	/** A session of this person's that is archived, with its worktree put away. */
	const putAway = (owner: string) =>
		onStudio(owner, (board) => {
			board.code.placed("code_one", "t1", person(owner, 3), "p1")
			board.code.told("code_one", "ended", person(owner, 4), 4)
			board.code.edit("code_one", "archived", false, true, person(owner, 5), "a1")
			board.code.housed(
				"code_one",
				{ _tag: "Cleared", branch: "kira/code_one", saved: true },
				person(owner, 6),
			)
		})

	it("says an archived session's worktree is put away, and its owner restores it there", async () => {
		const { board, layer } = putAway(BEA)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Restore brings its work back", { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Restore" })).toBeAbsent()
			yield* page.expect(Locator.text("Its worktree is made again", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isFalse(board.code.get("code_one")?.archived)
	})

	it("offers nobody else to restore an archived session", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Restore brings its work back", { exact: false })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Restore" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(putAway(ADA).layer), Effect.runPromise)
	})

	it("says where it works for each place its machine may say, going and over", () => {
		const worktree = {
			_tag: "Worktree",
			path: "/w/shop-s",
			branch: "kira/s",
			base: "0123456789abcdef",
		} as const
		const rows = [
			[null, false, null],
			[null, true, null],
			[
				{ _tag: "Folder", path: "/notes" },
				false,
				{
					words: "It works in a folder on Studio, beside anything else at work there:",
					path: "/notes",
				},
			],
			[
				{ _tag: "Folder", path: "/notes" },
				true,
				{ words: "It worked in a folder on Studio. What it changed is there:", path: "/notes" },
			],
			[
				worktree,
				false,
				{
					words: "It works on branch kira/s, in a worktree of its own on Studio:",
					path: "/w/shop-s",
				},
			],
			[
				worktree,
				true,
				{
					words: "Its work is kept on Studio, on branch kira/s, in its worktree:",
					path: "/w/shop-s",
				},
			],
			[
				{ _tag: "Cleared", branch: "kira/s" },
				true,
				{
					words:
						"It changed nothing, so its worktree and its branch kira/s were removed from Studio.",
					path: null,
				},
			],
		] as const
		for (const [place, over, said] of rows) {
			assert.deepStrictEqual(placeSaid(place, "Studio", { over, archived: false }), said)
		}
	})

	it("says a long path once: cut in the middle where it does not fit, whole on hover, with a button to copy it", async () => {
		const path = "/Users/bea/.config/kira/worktrees/shop-code_0123456789abcdef0123456789abcdef"
		const housed = onStudio(BEA, (board) => {
			board.code.placed("code_one", "t1", person(BEA, 3), "p1")
			board.code.housed(
				"code_one",
				{
					_tag: "Worktree",
					path,
					branch: "kira/code_one",
					base: "0123456789abcdef0123456789abcdef01234567",
				},
				person(BEA, 3),
			)
			board.code.worked(
				"code_one",
				{ files: [{ path: "a.ts", kind: "changed", lines: { added: 1, removed: 0 } }], more: 0 },
				person(BEA, 4),
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Changes, 1 file/u }))
			yield* page
				.expect(
					Locator.text("It works on branch kira/code_one, in a worktree of its own on Studio:"),
				)
				.toExist()
			// whole in its title, and whole to whoever cannot see it; said in one place on the page
			yield* page.expect(Locator.attr("title", path)).toHaveCount(1)
			yield* page.expect(HtmlLocator.role("button", { name: "Copy the path" })).toHaveCount(1)
			// the panel says how to read a change without saying the path again
			yield* page
				.expect(
					Locator.text(
						"What its work changed against where its branch began, as its machine last read it. kira keeps the names and line counts only. Open a file to read its change: it is read from your machine then, and not kept.",
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(housed.layer), Effect.runPromise)
	})

	it("once its terminal is over, says Changes has the way to push its work, where it is said once", async () => {
		const over = onStudio(BEA, (board) => {
			board.code.placed("code_one", "t1", person(BEA, 3), "p1")
			board.code.housed(
				"code_one",
				{
					_tag: "Worktree",
					path: "/Users/bea/.config/kira/worktrees/shop-code_one",
					branch: "kira/code_one",
					base: "0123456789abcdef0123456789abcdef01234567",
				},
				person(BEA, 3),
			)
			board.code.worked(
				"code_one",
				{
					files: [{ path: "src/login.ts", kind: "changed", lines: { added: 12, removed: 3 } }],
					more: 0,
				},
				person(BEA, 4),
			)
			board.code.told("code_one", "ended", person(BEA, 5), 5)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const lands = HtmlLocator.role("status", { name: "How it lands" })
			// under what it showed: where the way to push it is, not its branch again
			yield* page.expect(lands).toBeAbsent()
			yield* page
				.expect(
					Locator.text(
						"This session ended with its terminal. Changes says how to push its work and open a pull request.",
					),
				)
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: /^Changes, 1 file/u }))
			yield* page.expect(lands).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(over.layer), Effect.runPromise)
	})

	it("once its terminal is over, has its machine push its work and open the pull request, at one press", async () => {
		const over = (owner: string) =>
			onStudio(owner, (board) => {
				const who = person(owner, 3)
				board.code.placed("code_one", "t1", who, "p1")
				board.code.housed(
					"code_one",
					{
						_tag: "Worktree",
						path: "/Users/bea/worktrees/shop-code_one",
						branch: "kira/code_one",
						base: "0123456789abcdef0123456789abcdef01234567",
					},
					who,
				)
				board.code.worked(
					"code_one",
					{
						files: [{ path: "a.ts", kind: "changed", lines: { added: 1, removed: 0 } }],
						more: 0,
					},
					who,
				)
				board.code.told("code_one", "ended", who, 5)
			})
		const open = HtmlLocator.role("button", { name: "Open a pull request" })
		const answers: Array<Effect.Effect<{ url: string | null; left: number }, string>> = [
			Effect.fail("gh isn't signed in on that machine, so nothing was done."),
			Effect.succeed({ url: "https://github.com/acme/web/pull/7", left: 1 }),
		]
		const pushed: Array<string> = []
		const machinePushes = PushWork.toLayer(
			Effect.succeed(({ id }: { readonly id: string }) =>
				Effect.suspend(() => {
					pushed.push(id)
					return answers.shift() ?? Effect.fail("asked too often")
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(open)
			yield* page.expect(Locator.text("gh isn't signed in on that machine")).toExist()
			yield* page.click(open)
			yield* page
				.expect(Locator.text("1 changed file was not committed, so only its machine has it."))
				.toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Open it on GitHub" })).toExist()
			yield* page.expect(open).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([over(BEA).layer, machinePushes]), Effect.runPromise)
		assert.deepStrictEqual(pushed, ["code_one", "code_one"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Fix the login bug")).toExist()
			yield* page.expect(open).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(over(ADA).layer), Effect.runPromise)
	})

	describe("started from a pull request", () => {
		/** A session on Studio from pull request 8 of its project, in its repository or from a fork, ended with work. */
		const fromPull = (fork: boolean) =>
			world(
				(board) => {
					const who = person(BEA, 2)
					board.machines.connect({ id: STUDIO, name: "Studio" }, who)
					board.projects.create({ id: "p1", title: "Shop" }, who, "p1")
					board.projects.edit("p1", "repo", null, "https://github.com/acme/shop", who, "p1r")
					board.pullRequests.seen(
						{
							repo: "acme/shop",
							number: 8,
							title: "Fix login",
							url: "https://github.com/acme/shop/pull/8",
							state: "open",
							body: "",
							branch: "fix/login",
							fork,
						},
						5,
					)
					board.code.start(
						{
							id: "code_one",
							title: "Fix the login bug",
							machine: STUDIO,
							harness: "codex",
							project: "p1",
							base: { kind: "pull", number: 8 },
						},
						who,
						"s1",
					)
					board.code.placed("code_one", "t1", who, "p1k")
					board.code.housed(
						"code_one",
						{
							_tag: "Worktree",
							path: "/Users/bea/worktrees/shop-code_one",
							branch: "kira/code_one",
							base: "0123456789abcdef0123456789abcdef01234567",
						},
						who,
					)
					board.code.worked(
						"code_one",
						{
							files: [{ path: "a.ts", kind: "changed", lines: { added: 1, removed: 0 } }],
							more: 0,
						},
						who,
					)
					board.code.told("code_one", "ended", who, 5)
				},
				[],
				{ environments: [], vaults: [] },
				null,
				[],
			)
		const toPull = HtmlLocator.role("button", { name: "Push to pull request #8" })
		const open = HtmlLocator.role("button", { name: "Open a pull request" })

		it("offers to push onto that pull request's branch, with the exact command said before the press", async () => {
			const pushed: Array<string> = []
			const answers: Array<Effect.Effect<{ left: number }, string>> = [
				Effect.fail("git didn't push to that pull request's branch."),
				Effect.succeed({ left: 1 }),
			]
			const machinePushes = PushToPull.toLayer(
				Effect.succeed(({ id }: { readonly id: string }) =>
					Effect.suspend(() => {
						pushed.push(id)
						return answers.shift() ?? Effect.fail("asked too often")
					}),
				),
			)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				// no second pull request is opened for what is already open
				yield* page.expect(open).toBeAbsent()
				yield* page
					.expect(HtmlLocator.role("note", { name: "What pushing to the pull request does" }))
					.toHaveText(/git push origin kira\/code_one:fix\/login/u)
				yield* page.click(toPull)
				yield* page.expect(Locator.text("git didn't push to that pull request's branch.")).toExist()
				yield* page.click(toPull)
				yield* page
					.expect(Locator.text("1 changed file was not committed, so only its machine has it."))
					.toExist()
				yield* page.expect(toPull).toBeAbsent()
			}).pipe(
				Effect.scoped,
				Effect.provide([fromPull(false).layer, machinePushes]),
				Effect.runPromise,
			)
			assert.deepStrictEqual(pushed, ["code_one", "code_one"])
		})

		it("offers it for none from a fork: that is someone else's code, and nothing is pushed to it", async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(Locator.text("Fix the login bug")).toExist()
				yield* page.expect(toPull).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(fromPull(true).layer), Effect.runPromise)
		})
	})

	it("once its terminal is over, shows what it showed last where the terminal was, read only", async () => {
		const kept = onStudio(BEA, (board) => {
			board.code.placed("code_one", "t1", person(BEA, 3), "p1")
			board.code.showed("code_one", 3200, 4, person(BEA, 4))
			board.code.told("code_one", "ended", person(BEA, 5), 5)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(
					Locator.text(
						"Its terminals on Studio are closed. This is the end of what its agent's showed, as text (3 KB), kept until this session is archived.",
					),
				)
				.toExist()
			// in the terminal's own place, given the session to read what was kept of, never a line to dial
			yield* page
				.expect(keptTerminal("code_one"))
				.toHaveAttribute("aria-label", "What the terminal of Fix the login bug showed")
			yield* page.expect(Locator.tag("kira-terminal")).toHaveCount(1)
			yield* page.expect(Locator.text("Nothing they showed was kept.")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(kept.layer), Effect.runPromise)
		// one whose machine sent nothing (a connector from before, or a terminal that showed nothing) says so
		const none = onStudio(BEA, (board) => {
			board.code.placed("code_one", "t1", person(BEA, 3), "p1")
			board.code.told("code_one", "ended", person(BEA, 5), 5)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(Locator.text("Its terminals on Studio are closed. Nothing they showed was kept."))
				.toExist()
			yield* page.expect(Locator.tag("kira-terminal")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(none.layer), Effect.runPromise)
	})

	it("says how much of what a terminal showed is kept, in words a person reads", () => {
		assert.strictEqual(
			shownWords(null, "Studio"),
			"Its terminals on Studio are closed. Nothing they showed was kept.",
		)
		assert.include(said(1), "as text (under 1 KB)")
		assert.include(said(1023), "as text (under 1 KB)")
		assert.include(said(1024), "as text (1 KB)")
		assert.include(said(262_144), "as text (256 KB)")
	})

	it("once its terminal is over, reads ended and offers a new session, as one on the host does", async () => {
		const { layer } = onStudio(BEA, (board) => {
			board.code.placed("code_one", "t1", person(BEA, 3), "p1")
			board.code.told("code_one", "ended", person(BEA, 4), 4)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text(", ended")).toExist()
			yield* page.expect(HtmlLocator.role("status", { name: "Ended" })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Start a new session" })).toExist()
			// and does not say kira kept what it said: a terminal's screen is its machine's
			yield* page.expect(Locator.text("What it said and changed stays here")).toBeAbsent()
			yield* page.expect(Locator.text("What it changed is in its folder on its machine.")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Mark reviewed" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("A session's other terminals, on the session page", () => {
	const tabs = HtmlLocator.role("radiogroup", { name: "Terminals" })
	const tab = (name: string) => HtmlLocator.role("radio", { name })
	const add = HtmlLocator.role("button", { name: "New terminal" })
	/** The terminal on the page: the session's agent's, or the one of this id. */
	const showing = (terminal: string | undefined) =>
		Locator.make(`the terminal ${terminal ?? "of its agent"}`, (root) =>
			Locator.elements(root).filter(
				(node) =>
					node.tag === "kira-terminal" &&
					node.props?.["session"] === "code_one" &&
					node.props["terminal"] === terminal,
			),
		)
	/** Bea's session at work with a shell open in t2 and another agent still starting. */
	const withOthers = (board: Board) => {
		standing("working")(board)
		board.codeTerminals.add({ id: "x1", tool: null }, "code_one", person(BEA, 5), 5)
		board.codeTerminals.told("x1", "code_one", "t2", "idle", 6)
		board.codeTerminals.add({ id: "x2", tool: "codex" }, "code_one", person(BEA, 7), 7)
	}

	it("has a tab each, shows the one picked, and closes one once its owner says so", async () => {
		const { layer } = onStudio(BEA, withOthers, true)
		const closed: Array<string> = []
		const closing = CloseTerminal.toLayer(
			Effect.succeed(({ terminal }: { readonly terminal: string }) =>
				Effect.sync(() => void closed.push(terminal)),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(showing(undefined)).toExist()
			yield* page.expect(tab("Codex 2, starting")).toExist()
			yield* page.click(tab("Terminal"))
			yield* page.expect(showing("x1")).toExist()
			yield* page.expect(showing(undefined)).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Close Terminal" }))
			yield* page.expect(Locator.text("What runs in it stops")).toExist()
			assert.deepStrictEqual(closed, [])
			yield* page.click(HtmlLocator.role("button", { name: "Close terminal" }))
			yield* page.click(tab("Codex 2, starting"))
			yield* page.expect(Locator.text("Starting Codex 2 on Studio")).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, closing]), Effect.runPromise)
		assert.deepStrictEqual(closed, ["x1"])
	})

	it("opens another from its menu, for its owner while the machine is connected", async () => {
		const { layer } = onStudio(BEA, standing("working"), true)
		const opened: Array<string | null> = []
		const opening = OpenTerminal.toLayer(
			Effect.succeed(({ tool }: { readonly tool: string | null }) =>
				Effect.sync(() => {
					opened.push(tool)
					return "x9"
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			for (const name of ["Terminal", "Claude Code"]) {
				yield* page.click(add)
				yield* page.expect(Locator.text("Your team can watch this terminal.")).toExist()
				yield* page.click(HtmlLocator.role("menuitem", { name }))
			}
		}).pipe(Effect.scoped, Effect.provide([layer, opening]), Effect.runPromise)
		assert.deepStrictEqual(opened, [null, "claude-code"])
		const away = onStudio(BEA, standing("working"))
		const theirs = onStudio(
			ADA,
			(board) => {
				board.code.placed("code_one", "t1", person(ADA, 3), "p1")
				board.codeTerminals.add({ id: "x1", tool: null }, "code_one", person(ADA, 5), 5)
				board.codeTerminals.told("x1", "code_one", "t2", "idle", 6)
			},
			true,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(showing(undefined)).toExist()
			yield* page.expect(tabs).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(away.layer), Effect.runPromise)
		// a teammate picks which to watch, and neither opens nor closes one
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(tab("Terminal"))
			yield* page.expect(showing("x1")).toExist()
			yield* page.expect(add).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Close Terminal" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(theirs.layer), Effect.runPromise)
	})

	it("says how many close before it ends", async () => {
		const { layer } = onStudio(BEA, withOthers, true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(HtmlLocator.role("button", { name: "End session" }))
			yield* page.expect(Locator.text("all 3 of its terminals close on Studio.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("A project's run script, on the page of a session on a machine", () => {
	const button = (name: string) => HtmlLocator.role("button", { name })
	const RUN = { id: "run_1", stopping: false } as const
	const GOING = {
		_tag: "Going",
		terminal: "t2",
		port: 20_010,
		address: "http://localhost:20010",
	} as const
	/** The page of Bea's session at work, whose run stands this way; and what was pressed. */
	const shows = (
		{ instead = null, ...said }: Omit<RunShown, "instead"> & Partial<Pick<RunShown, "instead">>,
		up = true,
	) => {
		const shown: RunShown = { ...said, instead }
		const pressed: Array<string> = []
		const { layer } = onStudio(BEA, standing("working"), up)
		const runs = Layer.mergeAll(
			CodeRunOf.toLayer(Effect.succeed(() => Effect.succeed(shown))),
			StartRun.toLayer(
				Effect.succeed(({ id }: { readonly id: string }) =>
					Effect.sync(() => void pressed.push(`run ${id}`)),
				),
			),
			StopRun.toLayer(
				Effect.succeed(({ id, run }: { readonly id: string; readonly run: string }) =>
					Effect.sync(() => void pressed.push(`stop ${id} ${run}`)),
				),
			),
		)
		return { pressed, layer: Layer.provideMerge(runs, layer) }
	}

	it("is run by a press, and stopped by the next", async () => {
		const none = shows({ script: "bun dev", run: null, yours: true })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(button("Stop the run")).toBeAbsent()
			yield* page.click(button("Run"))
			assert.deepStrictEqual(none.pressed, ["run code_one"])
		}).pipe(Effect.scoped, Effect.provide(none.layer), Effect.runPromise)
		const going = shows({ script: "bun dev", run: { ...RUN, state: GOING }, yours: true })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(button("Run")).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Open" }))
				.toHaveAttribute("href", "http://localhost:20010")
			yield* page.expect(Locator.text("which opens only on that machine")).toExist()
			yield* page.click(HtmlLocator.role("radio", { name: "Run" }))
			yield* page
				.expect(
					Locator.make("the run's terminal", (root) =>
						Locator.elements(root).filter(
							(node) => node.tag === "kira-terminal" && node.props?.["terminal"] === "run_1",
						),
					),
				)
				.toExist()
			yield* page.click(button("Stop the run"))
			assert.deepStrictEqual(going.pressed, ["stop code_one run_1"])
		}).pipe(Effect.scoped, Effect.provide(going.layer), Effect.runPromise)
	})

	it("is read by its machine's owner before they allow it there, with no yes to press here", async () => {
		const asks = shows({ script: "bun dev", run: { ...RUN, state: { _tag: "Asks" } }, yours: true })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Waiting for your yes on Studio")).toExist()
			yield* page.expect(Locator.text("bun dev")).toExist()
			yield* page.expect(Locator.text("bun connector setup")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: /allow|yes/iu })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(asks.layer), Effect.runPromise)
	})

	it("says how it ended, and is run again", async () => {
		const over = shows({
			script: "bun dev",
			run: { ...RUN, state: { _tag: "Over", why: "exited", code: 127, output: "bun: not found" } },
			yours: true,
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("ended by itself (exit code 127)")).toExist()
			yield* page.expect(Locator.text("bun: not found")).toExist()
			yield* page.click(button("Run again"))
			yield* page.click(button("Dismiss"))
			assert.deepStrictEqual(over.pressed, ["run code_one", "stop code_one run_1"])
		}).pipe(Effect.scoped, Effect.provide(over.layer), Effect.runPromise)
	})

	it("says its machine can't be reached rather than that it runs, and can still be told to stop", async () => {
		const away = shows({ script: "bun dev", run: { ...RUN, state: GOING }, yours: true }, false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("whether this still runs isn't known")).toExist()
			yield* page.expect(Locator.text("Running on Studio")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("link", { name: "Open" })).toBeAbsent()
			yield* page.click(button("Stop the run"))
			assert.deepStrictEqual(away.pressed, ["stop code_one run_1"])
		}).pipe(Effect.scoped, Effect.provide(away.layer), Effect.runPromise)
	})

	it("names the session whose run a press here stops", async () => {
		const taken = shows({
			script: "bun dev",
			run: null,
			instead: { id: "code_two", title: "Sign-up form" },
			yours: true,
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: "Sign-up form" }))
				.toHaveAttribute("href", "/code/code_two")
			yield* page.expect(Locator.text("It is stopped when this one starts.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(taken.layer), Effect.runPromise)
	})

	it("is nobody else's to run or stop, and is not offered where there is no script", async () => {
		const states: ReadonlyArray<Omit<RunShown, "instead">> = [
			{ script: "bun dev", run: null, yours: false },
			{ script: "bun dev", run: { ...RUN, state: GOING }, yours: false },
			{ script: null, run: null, yours: true },
		]
		for (const shown of states) {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(Locator.text("Fix the login bug")).toExist()
				yield* page.expect(button("Run")).toBeAbsent()
				yield* page.expect(button("Stop the run")).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(shows(shown).layer), Effect.runPromise)
		}
	})
})

describe("A session on a machine, carried on where its agent left it", () => {
	const button = (name: string) => HtmlLocator.role("button", { name })
	/** Bea's session in a worktree of its own, then as `then` has it; and what was pressed. */
	const left = (then: (board: Board) => void, up = true) => {
		const pressed: Array<string> = []
		const { layer } = onStudio(
			BEA,
			(board) => {
				const who = person(BEA, 3)
				board.code.placed("code_one", "t1", who, "p1")
				board.code.housed(
					"code_one",
					{
						_tag: "Worktree",
						path: "/Users/bea/.config/kira/worktrees/shop-code_one",
						branch: "kira/code_one",
						base: "0123456789abcdef0123456789abcdef01234567",
					},
					who,
				)
				then(board)
			},
			up,
		)
		const asks = Layer.mergeAll(
			CarryHere.toLayer(
				Effect.succeed(
					({ fresh, prompt }: { readonly fresh: boolean; readonly prompt: string | null }) =>
						Effect.sync(() => void pressed.push(fresh ? `fresh: ${prompt ?? ""}` : "continue")),
				),
			),
			DontCarry.toLayer(Effect.succeed(() => Effect.sync(() => void pressed.push("take back")))),
		)
		return { pressed, layer: Layer.provideMerge(asks, layer) }
	}
	const ended = (board: Board) => {
		board.code.told("code_one", "ended", person(BEA, 4), 4)
	}
	const AGAIN = { id: "c1", how: { _tag: "Continue" } } as const

	it("goes on with its conversation, or starts fresh on its owner's words", async () => {
		const { pressed, layer } = left(ended)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Its files are still on Studio")).toExist()
			yield* page.click(button("Start fresh in the same files"))
			yield* page.type(HtmlLocator.label("What should Codex do?"), " finish the tests ")
			yield* page.click(button("Start fresh here"))
			yield* page.click(button("Continue the conversation"))
			assert.deepStrictEqual(pressed, ["fresh: finish the tests", "continue"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says it is on its way, and can be taken back", async () => {
		const { pressed, layer } = left((board) => {
			ended(board)
			board.codeCarry.ask("code_one", AGAIN, person(BEA, 5), true)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Starting Codex again on Studio.")).toExist()
			yield* page.expect(button("Continue the conversation")).toBeAbsent()
			yield* page.click(button("Cancel"))
			assert.deepStrictEqual(pressed, ["take back"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says its worktree is gone, and offers no new one", async () => {
		const { layer } = left((board) => {
			ended(board)
			board.codeCarry.ask("code_one", AGAIN, person(BEA, 5), true)
			board.codeCarry.failed("code_one", "c1", "worktree_missing")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("worktree is gone from Studio")).toExist()
			yield* page.expect(button("Continue the conversation")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is offered where only a shell may be left, and not while its agent is there", async () => {
		const silent = { kind: "unknown", since: null, message: null } as const
		const lost = left((board) => {
			board.code.told("code_one", "idle", person(BEA, 4), 4)
			board.codeCarry.heard("code_one", "idle", silent, true)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("may be only a shell")).toExist()
			yield* page.expect(button("Continue the conversation")).toExist()
		}).pipe(Effect.scoped, Effect.provide(lost.layer), Effect.runPromise)
		const there = left((board) => {
			board.code.told("code_one", "working", person(BEA, 4), 4)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Fix the login bug")).toExist()
			yield* page.expect(button("Continue the conversation")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(there.layer), Effect.runPromise)
	})
})
