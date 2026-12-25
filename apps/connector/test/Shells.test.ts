import { NodeServices } from "@effect/platform-node"
import { afterEach, assert, describe, it, vi } from "@effect/vitest"
import { SHELLS_MOST } from "@kira/wire/MachineApi"
import type { ShellsWant } from "@kira/wire/MachineApi"
import { SHELL_AHEAD, unpackView } from "@kira/wire/Machine"
import type { FromMachine, Size } from "@kira/wire/Machine"
import type * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PtyError } from "../src/Pty.ts"
import type { OpenPty } from "../src/Pty.ts"
import { makeShells } from "../src/Shells.ts"
import { terminals as terminalsSwitch } from "../src/Switches.ts"

// The shells a machine's owner opens from kira: when one is opened at all, whose it is, how long it
// lasts and what a page is sent of it. The terminals are the test's own, so nothing here runs a shell.

const bytes = (text: string) => new TextEncoder().encode(text)
const text = (parts: ReadonlyArray<Uint8Array>) => Buffer.concat(parts).toString("utf8")
const id = (letter: string) => `shell_${letter.repeat(16)}`
const A = id("a")
const B = id("b")

/** Terminals that print what the test says, and keep what was typed into each and which were ended. */
const fakeTerminals = () => {
	const opened: Array<{
		readonly cwd: string
		readonly env: Readonly<Record<string, string>>
		readonly sizes: Array<Size>
		readonly typed: Array<Uint8Array>
		readonly prints: (printed: Uint8Array) => Effect.Effect<void>
		readonly exits: Effect.Effect<void>
		ended: boolean
	}> = []
	const broken = { now: false }
	const open: OpenPty = ({ cwd, env, size }) =>
		Effect.gen(function* () {
			if (broken.now) {
				return yield* new PtyError({ message: "A shell could not be started in that folder." })
			}
			const printed = yield* Queue.unbounded<Uint8Array, Cause.Done>()
			const one = {
				cwd,
				env,
				sizes: [size],
				typed: new Array<Uint8Array>(),
				prints: (more: Uint8Array) => Effect.asVoid(Queue.offer(printed, more)),
				exits: Effect.asVoid(Queue.end(printed)),
				ended: false,
			}
			opened.push(one)
			yield* Effect.addFinalizer(() =>
				Effect.sync(() => {
					one.ended = true
				}),
			)
			return {
				output: Stream.fromQueue(printed),
				write: (keys) => Effect.sync(() => void one.typed.push(keys)),
				resize: (to) => Effect.sync(() => void one.sizes.push(to)),
			}
		})
	return { open, opened, broken }
}

/** What a page over a line was sent. */
const line = () => {
	const said: Array<FromMachine> = []
	const sent: Array<{ readonly view: number; readonly bytes: Uint8Array }> = []
	return {
		said,
		sent,
		say: (words: FromMachine) => Effect.sync(() => void said.push(words)),
		send: (message: Uint8Array) =>
			Effect.sync(() => {
				const read = unpackView(message)
				if (read !== undefined) {
					sent.push(read)
				}
			}),
		/** All that was printed to a view since the last look. */
		printed: () => text(sent.splice(0).map((each) => each.bytes)),
	}
}

const soon = TestClock.adjust("20 millis")

const setUp = Effect.gen(function* () {
	const terminals = fakeTerminals()
	const state = { allowed: true, running: new Set(["s1", "s2"]) }
	const logged: Array<string> = []
	const shells = yield* makeShells(
		{ allowed: Effect.sync(() => state.allowed), open: terminals.open },
		(session) =>
			Effect.sync(() =>
				state.running.has(session)
					? { cwd: `/work/${session}`, env: { KIRA_SESSION: session } }
					: undefined,
			),
		(words) => Effect.sync(() => void logged.push(words)),
	)
	const ask = (want: ShellsWant, session = "s1") => shells.ask(session, want)
	const page = line()
	const views = yield* shells.over(page.say, page.send)
	const show = (shell: string, view = 1, session = "s1") =>
		Effect.andThen(views.show({ _tag: "open", view, session, shell, cols: 90, rows: 30 }), soon)
	return { ...terminals, state, logged, shells, ask, page, views, show }
})

describe("a shell on this machine, opened from kira", () => {
	it.effect("is never opened while its person has not allowed it here", () =>
		Effect.gen(function* () {
			const { ask, opened, state, page, show, logged } = yield* setUp
			state.allowed = false
			for (const want of [
				{ _tag: "List" },
				{ _tag: "Open", shell: A },
				{ _tag: "Close", shell: A },
			] as const) {
				assert.deepStrictEqual(yield* ask(want), { _tag: "Off" })
			}
			yield* show(A)
			assert.deepStrictEqual(opened, [])
			assert.deepStrictEqual(logged, [])
			assert.deepStrictEqual(
				page.said.map((words) => words._tag),
				["closed"],
			)
		}),
	)

	it.effect("opens in its session's folder, once for an id, and only where its agent runs", () =>
		Effect.gen(function* () {
			const { ask, opened, broken, logged } = yield* setUp
			const one = { _tag: "Shells", shells: [{ id: A, number: 1 }] } as const
			assert.deepStrictEqual(yield* ask({ _tag: "Open", shell: A }), one)
			// asked again: its answer was lost on the way
			assert.deepStrictEqual(yield* ask({ _tag: "Open", shell: A }), one)
			assert.deepStrictEqual(
				opened.map(({ cwd, env }) => [cwd, env]),
				[["/work/s1", { KIRA_SESSION: "s1" }]],
			)
			assert.strictEqual(logged.length, 1)
			// another session neither sees it nor takes its id
			assert.deepStrictEqual(yield* ask({ _tag: "List" }, "s2"), { _tag: "Shells", shells: [] })
			assert.strictEqual((yield* ask({ _tag: "Open", shell: A }, "s2"))._tag, "Not")
			assert.strictEqual((yield* ask({ _tag: "Close", shell: A }, "s2"))._tag, "Not")
			assert.strictEqual((yield* ask({ _tag: "Open", shell: B }, "s3"))._tag, "Not")
			broken.now = true
			assert.deepStrictEqual(yield* ask({ _tag: "Open", shell: B }), {
				_tag: "Not",
				why: "A shell could not be started in that folder.",
			})
			assert.deepStrictEqual(yield* ask({ _tag: "List" }), one)
			assert.isFalse(opened[0]?.ended)
		}),
	)

	it.effect("is one of so many at most, each called by a number of its own", () =>
		Effect.gen(function* () {
			const { ask, opened } = yield* setUp
			const letters = "abcdefgh".slice(0, SHELLS_MOST).split("")
			for (const letter of letters) {
				yield* ask({ _tag: "Open", shell: id(letter) })
			}
			assert.strictEqual((yield* ask({ _tag: "Open", shell: id("z") }))._tag, "Not")
			assert.strictEqual(opened.length, SHELLS_MOST)
			yield* ask({ _tag: "Close", shell: A })
			assert.isTrue(opened[0]?.ended)
			const after = yield* ask({ _tag: "Open", shell: id("z") })
			assert.deepStrictEqual(after._tag === "Shells" ? after.shells.at(-1) : undefined, {
				id: id("z"),
				number: SHELLS_MOST + 1,
			})
		}),
	)

	it.effect("takes its page's keys and size, and nothing from a page of another session", () =>
		Effect.gen(function* () {
			const { ask, opened, page, show, views } = yield* setUp
			yield* ask({ _tag: "Open", shell: A })
			yield* show(A, 9, "s2")
			yield* views.typed(9, bytes("rm -rf /\r"))
			assert.deepStrictEqual(opened[0]?.typed, [])
			assert.deepStrictEqual(
				page.said.map((words) => words._tag),
				["closed"],
			)
			yield* show(A)
			yield* views.typed(1, bytes("ls\r"))
			yield* views.resized(1, { cols: 100, rows: 40 })
			assert.strictEqual(text(opened[0]?.typed ?? []), "ls\r")
			assert.deepStrictEqual(opened[0]?.sizes.slice(1), [
				{ cols: 90, rows: 30 },
				{ cols: 100, rows: 40 },
			])
			yield* opened[0]?.prints(bytes("a.txt\r\n")) ?? Effect.void
			yield* soon
			assert.strictEqual(page.printed(), "a.txt\r\n")
			// the page left: it is typed no more, and the shell goes on
			yield* views.left(1)
			yield* views.typed(1, bytes("x"))
			assert.strictEqual(opened[0]?.typed.length, 1)
			assert.isFalse(opened[0]?.ended)
		}),
	)

	it.effect("shows a page that comes back what it printed, and says how much was before", () =>
		Effect.gen(function* () {
			const { ask, opened, page, show, views } = yield* setUp
			yield* ask({ _tag: "Open", shell: A })
			yield* opened[0]?.prints(bytes("one\r\ntwo\r\n")) ?? Effect.void
			yield* show(A)
			assert.deepStrictEqual(page.said, [{ _tag: "opened", view: 1, bytes: 10 }])
			assert.strictEqual(page.printed(), "one\r\ntwo\r\n")
			yield* views.left(1)
			yield* opened[0]?.prints(bytes("three\r\n")) ?? Effect.void
			yield* show(A, 2)
			assert.deepStrictEqual(page.said.at(-1), { _tag: "opened", view: 2, bytes: 17 })
			assert.strictEqual(page.printed(), "one\r\ntwo\r\nthree\r\n")
			yield* opened[0]?.exits ?? Effect.void
			yield* soon
			assert.deepStrictEqual(page.said.at(-1), {
				_tag: "closed",
				view: 2,
				reason: "The shell ended.",
			})
			assert.deepStrictEqual(yield* ask({ _tag: "List" }), { _tag: "Shells", shells: [] })
		}),
	)

	it.effect("sends no more than a page has room for, and goes on from the end after a flood", () =>
		Effect.gen(function* () {
			const { ask, opened, page, show, views } = yield* setUp
			yield* ask({ _tag: "Open", shell: A })
			yield* show(A)
			const row = `${"x".repeat(1023)}\n`
			const prints = (more: string) => opened[0]?.prints(bytes(more)) ?? Effect.void
			yield* prints(row.repeat(512))
			yield* soon
			assert.strictEqual(page.printed().length, SHELL_AHEAD)
			// it draws none of it, and is sent no more of all that follows
			yield* prints(row.repeat(3 * 1024))
			yield* prints("last\n")
			yield* soon
			assert.strictEqual(page.printed(), "")
			yield* views.drew(1, 1024)
			yield* soon
			assert.strictEqual(page.printed(), "")
			yield* views.drew(1, SHELL_AHEAD - 1024)
			yield* soon
			// what came next is no longer kept: it begins again, from a line's start
			const [begun] = page.said.slice(1)
			const after = page.printed()
			assert.deepStrictEqual(begun, { _tag: "opened", view: 1, bytes: after.length })
			assert.isAtMost(after.length, SHELL_AHEAD)
			assert.isTrue(after.startsWith("x") && after.endsWith("last\n"))
			assert.strictEqual(after.indexOf("\n"), 1023)
			yield* views.drew(1, after.length)
			yield* prints("more\n")
			yield* soon
			assert.strictEqual(page.printed(), "more\n")
		}),
	)

	it.effect(
		"ends with its session, when it is no longer allowed, and unseen for half an hour",
		() =>
			Effect.gen(function* () {
				const { ask, opened, shells, state, page, show, views } = yield* setUp
				yield* ask({ _tag: "Open", shell: A })
				yield* ask({ _tag: "Open", shell: B }, "s2")
				yield* show(A)
				yield* shells.endOf("s1")
				assert.deepStrictEqual(
					opened.map(({ ended }) => ended),
					[true, false],
				)
				assert.strictEqual(page.said.at(-1)?._tag, "closed")
				// one whose session went with nobody saying so
				state.running.delete("s2")
				yield* TestClock.adjust("21 seconds")
				assert.isTrue(opened[1]?.ended)

				yield* ask({ _tag: "Open", shell: A })
				yield* show(A)
				yield* TestClock.adjust("2 hours")
				assert.isFalse(opened[2]?.ended)
				yield* views.left(1)
				yield* TestClock.adjust("29 minutes")
				assert.isFalse(opened[2]?.ended)
				// behind another tab, its page still lists it
				yield* ask({ _tag: "List" })
				yield* TestClock.adjust("29 minutes")
				assert.isFalse(opened[2]?.ended)
				yield* TestClock.adjust("2 minutes")
				assert.isTrue(opened[2]?.ended)

				yield* ask({ _tag: "Open", shell: B })
				state.allowed = false
				yield* TestClock.adjust("21 seconds")
				assert.isTrue(opened[3]?.ended)
			}),
	)

	it.effect("goes on while its line is away, and is shown again over the next", () =>
		Effect.gen(function* () {
			const { ask, opened, shells } = yield* setUp
			yield* ask({ _tag: "Open", shell: A })
			const shown = line()
			const open = { _tag: "open", view: 1, session: "s1", shell: A, cols: 80, rows: 24 } as const
			yield* Effect.scoped(
				Effect.gen(function* () {
					const views = yield* shells.over(shown.say, shown.send)
					yield* views.show(open)
					yield* soon
				}),
			)
			yield* opened[0]?.prints(bytes("meanwhile\n")) ?? Effect.void
			yield* soon
			assert.strictEqual(shown.printed(), "")
			assert.isFalse(opened[0]?.ended)
			const next = line()
			const views = yield* shells.over(next.say, next.send)
			yield* views.show(open)
			yield* soon
			assert.strictEqual(next.printed(), "meanwhile\n")
		}),
	)
})

describe("whether terminals may be opened from kira", () => {
	afterEach(() => {
		vi.unstubAllEnvs()
	})

	it.effect("is no until its owner types on here, and no again once they type off", () =>
		Effect.gen(function* () {
			const folder = mkdtempSync(join(tmpdir(), "kira-terminals-"))
			vi.stubEnv("KIRA_CONFIG_DIR", folder)
			const types = (typed: string) =>
				Effect.gen(function* () {
					const said: Array<string> = []
					yield* terminalsSwitch.asking({
						say: (words) => Effect.sync(() => void said.push(words)),
						ask: () => Effect.succeed(typed),
					})
					return said.join("\n")
				})
			assert.isFalse(yield* terminalsSwitch.allowed)
			assert.include(yield* types(""), "Left off.")
			assert.include(yield* types("yes"), "Left off.")
			assert.isFalse(yield* terminalsSwitch.allowed)
			const said = yield* types(" On ")
			assert.include(said, "as you, in the session's folder")
			assert.include(said, "take over a browser")
			assert.isTrue(yield* terminalsSwitch.allowed)
			assert.include(yield* types(""), "Left on.")
			assert.isTrue(yield* terminalsSwitch.allowed)
			const file = join(folder, "terminals.json")
			assert.strictEqual(readFileSync(file, "utf8"), '{"allowed":true}\n')
			yield* types("off")
			assert.isFalse(yield* terminalsSwitch.allowed)
			// a file nobody can read says no
			writeFileSync(file, '{"allowed":"tru')
			assert.isFalse(yield* terminalsSwitch.allowed)
		}).pipe(Effect.provide(NodeServices.layer)),
	)
})
