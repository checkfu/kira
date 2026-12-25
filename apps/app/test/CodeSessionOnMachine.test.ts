import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import type { FilePatch } from "@kira/board/MachineWords"
import type { PushedWork, RepoPush } from "../src/CodeRun.ts"
import { endingWords, ReadBranch, PushWork, ReadPatch } from "../src/CodeRun.ts"
import { CodeSessionPage } from "../src/CodeSessionPage.ts"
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
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import type { Board } from "@kira/board/Board"
import type { Sql } from "@kira/board/Sql"
import { BEA, inTerminal, StageMessage, world } from "./world.ts"

// A session on a person's machine, on the same page as one on the agents' host: the same
// header, byline and words for how it stands. One that ran in a terminal, as sessions once did, is
// read only: what its machine kept of its work (its files, where it is, how to push it) is shown, and
// kira no longer draws a terminal.

const STUDIO = `machine_${"a".repeat(32)}`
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

/** A session on Studio, owned by `owner`; Studio's line is up when `up` says so (offline by default). */
const onStudio = (
	owner: string,
	then: (board: Board, sql: Sql) => void = () => undefined,
	up = false,
) =>
	world(
		(board, sql) => {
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
			then(board, sql)
		},
		[],
		{ environments: [], vaults: [] },
		null,
		up ? [STUDIO] : [],
	)

/** A session with three changed files in its folder, owned by `owner`. */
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

const reviewed = ReadBranch.toLayer(
	Effect.succeed(() =>
		Effect.succeed([
			{
				repo: null,
				review: {
					_tag: "Reviewed" as const,
					branch: "kira/code_one",
					snapshot: "a".repeat(64),
					head: "a".repeat(40),
					base: "b".repeat(40),
					target: "main",
					remote: "b".repeat(40),
					commits: ["Fix login"],
					more: 0,
					files: [],
				},
			},
		]),
	),
)
const confirmPush = HtmlLocator.role("button", { name: "Push reviewed commits" })

describe("A session on a machine, on the session page", () => {
	it("has the page's own header: its title, how it stands in the page's words, its tool and where it runs", async () => {
		const { layer } = onStudio(BEA)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix the login bug" })).toExist()
			// before its terminal it is starting, as the list says of it
			yield* page.expect(Locator.text(", starting")).toExist()
			yield* page.expect(Locator.text("an agent")).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Runs on Studio, offline" }))
				.toHaveAttribute("href", machineHref(STUDIO))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-744: kira draws no terminal; one that ran in a terminal is read only, with the one plain line
	it("that ran in a terminal says so, and offers nothing to write in or to end: its work is in Changes", async () => {
		const { layer } = onStudio(
			BEA,
			(board, sql) => {
				standing("working")(board)
				inTerminal(sql, "code_one")
			},
			true,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(
					Locator.text(
						"This session ran in a terminal, which kira no longer shows. What it changed is in its folder on Studio, and in Changes.",
					),
				)
				.toExist()
			yield* page.expect(HtmlLocator.role("combobox", { name: "Message the agent" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("textbox")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "End session" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Stop" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("has its files for its person, and says to anyone else why they are not here", async () => {
		const files = HtmlLocator.role("button", { name: "Files" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(files)
			yield* page
				.expect(
					Locator.text(
						"As they are on your machine now. kira passes them to this page and keeps none of them. Files whose names look like secrets are not shown.",
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(onStudio(BEA).layer), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(files)
			yield* page
				.expect(
					Locator.text(
						"Only its person reads the files here: they are on their machine, and kira keeps no copy.",
					),
				)
				.toExist()
			yield* page.expect(HtmlLocator.role("search")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(onStudio("ada@example.com").layer), Effect.runPromise)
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
		const on = { machine: "Studio", askedAt: 1000 }
		assert.strictEqual(endingWords({ ...on, up: true, now: 2000 }), "Ending on Studio…")
		assert.include(endingWords({ ...on, up: true, now: 99_000 }), "Update the kira connector")
		assert.strictEqual(endingWords({ ...on, up: false, now: 99_000 }), "Ends when Studio is back.")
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
			// over the message box, how it lands is a sentence, without the commands: they'd take its room
			const lands = HtmlLocator.role("status", { name: "How it lands" })
			yield* page
				.expect(lands)
				.toHaveText(
					"Its work is on branch kira/code_one on its machine. No pull request is open for it.",
				)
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

	it("in a folder that is no folder of its own, says why there are no changes to show", async () => {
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
						"It works in its folder itself, not in a folder of its own, so there is nothing to compare its work with. What it changed is in that folder on its machine.",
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
		const folder = {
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
			[folder, null, "none"],
			[folder, none, "none"],
			[folder, one, "files"],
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

	it("once its terminal is over, has its machine push its work and open the pull request, after review", async () => {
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
		const answers: Array<Effect.Effect<PushedWork, string>> = [
			Effect.fail("gh isn't signed in on that machine, so nothing was done."),
			Effect.succeed({
				pushed: [{ repo: null, onto: false, url: "https://github.com/acme/web/pull/7", left: 1 }],
				failed: null,
			}),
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
			yield* page.click(confirmPush)
			yield* page.expect(Locator.text("gh isn't signed in on that machine")).toExist()
			yield* page.click(open)
			yield* page.click(confirmPush)
			yield* page
				.expect(Locator.text("1 changed file was not committed, so only its machine has it."))
				.toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Open it on GitHub" })).toExist()
			yield* page.expect(open).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([over(BEA).layer, machinePushes, reviewed]),
			Effect.runPromise,
		)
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
					board.machines.saidAcp(STUDIO, true)
					board.projects.create({ id: "p1", title: "Shop", code: true }, who, "p1")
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
							harness: "acp",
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
			const answers: Array<Effect.Effect<PushedWork, string>> = [
				Effect.fail("git didn't push to that pull request's branch."),
				Effect.succeed({ pushed: [{ repo: null, onto: true, url: null, left: 1 }], failed: null }),
			]
			const machinePushes = PushWork.toLayer(
				Effect.succeed(
					({ id, pushes }: { readonly id: string; readonly pushes: ReadonlyArray<RepoPush> }) =>
						Effect.suspend(() => {
							pushed.push(`${id} ${pushes.map(({ onto }) => onto).join()}`)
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
				yield* page.click(confirmPush)
				yield* page.expect(Locator.text("git didn't push to that pull request's branch.")).toExist()
				yield* page.click(toPull)
				yield* page.click(confirmPush)
				yield* page
					.expect(Locator.text("1 changed file was not committed, so only its machine has it."))
					.toExist()
				yield* page.expect(toPull).toBeAbsent()
			}).pipe(
				Effect.scoped,
				Effect.provide([fromPull(false).layer, machinePushes, reviewed]),
				Effect.runPromise,
			)
			assert.deepStrictEqual(pushed, ["code_one true", "code_one true"])
		})

		it("offers it for none from a fork: that is someone else's code, and nothing is pushed to it", async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(Locator.text("Fix the login bug")).toExist()
				yield* page.expect(toPull).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(fromPull(true).layer), Effect.runPromise)
		})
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
