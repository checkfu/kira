import type { OpenShell, ShellsTold } from "@kira/board/MachineWords"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CodeSessionPage } from "../src/CodeSessionPage.ts"
import { NowProvider } from "../src/Now.ts"
import { panesOf } from "../src/TerminalPanel.ts"
import { CloseShell, ShellsOf, StartShell } from "../src/TerminalShells.ts"
import { ShowTerminal, TerminalSaid } from "../src/TerminalView.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Terminals beside a session's conversation. There is no machine and no browser here: what the machine
// would answer is given, and nothing is drawn in a terminal.

const ADA = "ada@example.com"
const STUDIO = `machine_${"a".repeat(32)}`
const shellId = (number: number) => `shell_${String(number).padStart(16, "0")}`

const Stage = Html.component({
	name: "Stage",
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

/** Bea reads a session on `owner`'s machine, which has these shells open, or does not allow any. */
const page = ({
	owner = BEA,
	off = false,
	refuses = false,
}: {
	readonly owner?: string
	readonly off?: boolean
	readonly refuses?: boolean
} = {}) => {
	let shells: ReadonlyArray<OpenShell> = []
	let made = 0
	const told = (): ShellsTold => (off ? { _tag: "Off" } : { _tag: "Shells", shells })
	const { layer } = world(
		(board) => {
			const who = person(owner, 2)
			if (owner !== BEA) {
				board.people.invite(owner, person(BEA, 1))
				board.people.join(owner, "Ada", person(owner, 1))
			}
			board.machines.connect({ id: STUDIO, name: "Studio" }, who)
			board.machines.saidAcp(STUDIO, true)
			board.code.start(
				{ id: "code_one", title: "Fix the login bug", machine: STUDIO, harness: "acp" },
				who,
				"s1",
			)
			board.code.placed("code_one", "t1", who, "p1")
			board.code.told("code_one", "idle", who, 3)
		},
		[],
		{ environments: [], vaults: [] },
		null,
		[STUDIO],
	)
	return Layer.mergeAll(
		layer,
		ShellsOf.toLayer(Effect.succeed(() => Effect.sync(told))),
		StartShell.toLayer(
			Effect.succeed(() =>
				refuses
					? Effect.fail("Studio is offline.")
					: Effect.sync(() => {
							made += 1
							shells = [...shells, { id: shellId(made), number: made }]
							return shellId(made)
						}),
			),
		),
		CloseShell.toLayer(
			Effect.succeed(({ shell }) =>
				Effect.sync(() => {
					shells = shells.filter(({ id }) => id !== shell)
				}),
			),
		),
	)
}

const button = (name: string) => HtmlLocator.role("button", { name })
const tab = (name: string) => HtmlLocator.role("radio", { name })

describe("terminals in a session's folder", () => {
	it("opens two side by side, names one, and closes it", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(button("Terminal"))
			yield* play.click(button("New terminal"))
			yield* play.expectMount(ShowTerminal({ session: "code_one", shell: shellId(1), focus: true }))
			yield* play.click(button("Split right"))
			yield* play.expect(tab("Terminal 1")).toHaveAttribute("aria-checked", "false")
			yield* play.expect(tab("Terminal 2")).toHaveAttribute("aria-checked", "true")
			yield* play.expectMount(
				ShowTerminal({ session: "code_one", shell: shellId(1), focus: false }),
			)
			yield* play.expect(button("Split right")).toBeAbsent()
			yield* play.click(button("Rename"))
			yield* play.type(HtmlLocator.role("textbox", { name: "Name" }), "Dev server")
			yield* play.click(button("Save"))
			yield* play.expect(tab("Dev server")).toExist()
			yield* play.click(button("Close"))
			yield* play.expect(tab("Dev server")).toBeAbsent()
			yield* play.expect(tab("Terminal 1")).toHaveAttribute("aria-checked", "true")
		}).pipe(Effect.scoped, Effect.provide(page()), Effect.runPromise)
	})

	it("says why one can't be typed into, and offers what is selected for the message", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(button("Terminal"))
			yield* play.click(button("New terminal"))
			yield* play.expect(Locator.text("Connecting…")).toExist()
			yield* play.mounted(ShowTerminal, TerminalSaid.Stood({ standing: { _tag: "Open" } }))
			yield* play.expect(Locator.text("Connecting…")).toBeAbsent()
			yield* play.expect(button("Add selection to message")).toBeAbsent()
			yield* play.mounted(ShowTerminal, TerminalSaid.Picked({ some: true }))
			yield* play.expect(button("Add selection to message")).toExist()
			yield* play.mounted(
				ShowTerminal,
				TerminalSaid.Stood({ standing: { _tag: "Ended", why: "The shell ended." } }),
			)
			yield* play.expect(Locator.text("The shell ended.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(page()), Effect.runPromise)
	})

	it("leaves the keys with the tabs as they are gone through, and offers no selection that is gone", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(button("Terminal"))
			yield* play.click(button("New terminal"))
			yield* play.mounted(ShowTerminal, TerminalSaid.Picked({ some: true }))
			yield* play.expect(button("Add selection to message")).toExist()
			yield* play.click(button("New terminal"))
			yield* play.click(tab("Terminal 1"))
			yield* play.mounted(ShowTerminal, TerminalSaid.Stood({ standing: { _tag: "Joining" } }))
			yield* play.expect(button("Add selection to message")).toBeAbsent()
			yield* play.click(tab("Terminal 2"))
			yield* play.expectMount(
				ShowTerminal({ session: "code_one", shell: shellId(2), focus: false }),
			)
		}).pipe(Effect.scoped, Effect.provide(page()), Effect.runPromise)
	})

	it("lists more than a few by name, and Escape leaves a name as it was", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(button("Terminal"))
			for (let opened = 0; opened < 5; opened += 1) {
				yield* play.click(button("New terminal"))
			}
			yield* play.expect(tab("Terminal 1")).toBeAbsent()
			yield* play.change(HtmlLocator.role("combobox", { name: "Terminal" }), shellId(1))
			yield* play.expectMount(
				ShowTerminal({ session: "code_one", shell: shellId(1), focus: false }),
			)
			const name = HtmlLocator.role("textbox", { name: "Name" })
			yield* play.click(button("Rename"))
			yield* play.type(name, "Dev server")
			yield* play.keydown(name, "Escape")
			yield* play.expect(name).toBeAbsent()
			yield* play.expect(HtmlLocator.role("group", { name: "Terminal 1" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(page()), Effect.runPromise)
	})

	it("is offered to nobody but the session's person", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(Locator.text("Fix the login bug")).toExist()
			yield* play.expect(button("Terminal")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(page({ owner: ADA })), Effect.runPromise)
	})

	it("says how to turn them on where the machine does not allow any", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(button("Terminal"))
			yield* play.expect(Locator.text("bun connector setup")).toExist()
			yield* play.expect(button("New terminal")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(page({ off: true })), Effect.runPromise)
	})

	it("says why one was not opened, and offers it again", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(button("Terminal"))
			yield* play.click(button("New terminal"))
			yield* play.expect(Locator.text("Studio is offline.")).toExist()
			yield* play.expect(button("New terminal")).toBeDisabled(false)
		}).pipe(Effect.scoped, Effect.provide(page({ refuses: true })), Effect.runPromise)
	})
})

it("shows the ones picked that are still open, one just opened, or else the first", () => {
	const shells = [1, 2].map((number) => ({ id: shellId(number), number }))
	assert.deepStrictEqual(panesOf([shellId(2), shellId(9)], shells, null), [shellId(2)])
	assert.deepStrictEqual(panesOf([shellId(2), shellId(9)], shells, shellId(9)), [
		shellId(2),
		shellId(9),
	])
	assert.deepStrictEqual(panesOf([shellId(9)], shells, null), [shellId(1)])
	assert.deepStrictEqual(panesOf([], [], null), [])
})
