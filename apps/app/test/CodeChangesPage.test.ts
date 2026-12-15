import { OLDER_HOST } from "@kira/board/MachineWords"
import { person } from "@kira/board/Values"
import type { ReviewOffer } from "@kira/board/CodeReviews"
import type { FilePatch, SessionWork } from "@kira/board/MachineWords"
import { Clock, Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { byViewed, markersOf, stillThere } from "../src/CodeComments.ts"
import type { CodeComment } from "@kira/board/CodeComments"
import { CodeChangesPage, fileByKey, fileShown, pathParts } from "../src/CodeChangesPage.ts"
import { layoutNamed } from "../src/CodeDiffLayout.ts"
import { HostReview, HostWork, SendComments, SessionPatch } from "../src/CodeRun.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A session's changes on a page of their own: the files at the side and the one being read beside
// them. The host is not here: what it would answer is given.

const ADA = "ada@example.com"
const STUDIO = `machine_${"a".repeat(32)}`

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
				ToastProvider(h, {
					view: () => CodeChangesPage(h, { key: "page", props: { id: "code_one" } }),
				}),
		}),
})

const WORK: SessionWork = {
	files: [
		{ path: "src/login.ts", kind: "changed", lines: { added: 2, removed: 1 } },
		{ path: "src/new.ts", kind: "added", lines: { added: 4, removed: 0 } },
		{ path: "README.md", kind: "removed", lines: { added: 0, removed: 9 } },
	],
	more: 0,
}

/**
 * Ada's session on the host, read by Bea unless it is hers (`owner`). `asked` is each file asked of
 * the host, in order; `sent` is each batch of comments asked to be sent to its agent.
 */
const page = (
	work: SessionWork,
	patchOf: (path: string) => Effect.Effect<FilePatch, string>,
	owner = ADA,
	/** where the session is, and whether its agent is heard to take what it is sent */
	{
		on = "host",
		answers = true,
		offer = { _tag: "Offered" },
	}: { on?: "host" | "machine"; answers?: boolean; offer?: ReviewOffer } = {},
) => {
	const asked: Array<string> = []
	const sent: Array<ReadonlyArray<string>> = []
	const { layer, board } = world(
		(board) => {
			board.people.invite(ADA, person(BEA, 1))
			board.people.join(ADA, "Ada", person(ADA, 1))
			if (on === "machine") {
				const who = person(owner, Date.now())
				board.machines.connect({ id: STUDIO, name: "Studio" }, who)
				board.code.start(
					{ id: "code_one", title: "Fix the login", machine: STUDIO, harness: "codex" },
					who,
					"s1",
				)
				board.code.placed("code_one", "t1", who, "p1")
				board.code.housed(
					"code_one",
					{ _tag: "Worktree", path: "/w/one", branch: "kira/one", base: "0123abc" },
					who,
				)
				board.code.worked("code_one", work, who)
				return
			}
			board.code.host(
				{ id: "code_one", title: "Fix the login", prompt: "Fix the login", model: "sonnet" },
				person(owner, Date.now()),
				"s1",
			)
			board.code.attach("code_one", "cf_1", person(owner, Date.now()), "a1")
		},
		["sonnet"],
	)
	const layers = Layer.mergeAll(
		layer,
		// its agent takes whatever it is sent, unless it is not heard to
		SendComments.toLayer(
			Effect.succeed(
				({
					comments,
					settle,
				}: {
					readonly comments: ReadonlyArray<string>
					readonly settle?: "arrived" | "not_arrived" | undefined
				}) =>
					Effect.gen(function* () {
						const now = yield* Clock.currentTimeMillis
						if (settle !== undefined) {
							board.codeComments.settle("code_one", settle === "arrived", now)
							return
						}
						sent.push(comments)
						board.codeComments.claim("code_one", comments, `batch_${sent.length}`)
						if (!answers) {
							return yield* Effect.fail("Its machine did not answer.")
						}
						board.codeComments.sent(`batch_${sent.length}`, now)
					}),
			),
		),
		HostWork.toLayer(Effect.succeed(() => Effect.succeed(work))),
		HostReview.toLayer(Effect.succeed(() => Effect.succeed(offer))),
		SessionPatch.toLayer(
			Effect.succeed(({ path }: { readonly path: string }) =>
				Effect.suspend(() => {
					asked.push(path)
					return Effect.map(patchOf(path), (patch) => ({ path, patch }))
				}),
			),
		),
	)
	return { asked, board, layers, sent }
}

const shownText = (path: string): Effect.Effect<FilePatch> =>
	Effect.succeed({ _tag: "Shown", before: "old line\n", after: `new line of ${path}\n` })

const files = HtmlLocator.role("navigation", { name: "Files this session changed" })
const change = (path: string) => HtmlLocator.role("region", { name: `The change to ${path}` })
const fileRow = (name: string | RegExp) =>
	HtmlLocator.role("button", { name }).pipe(Locator.inside(files))

describe("a session's changes on a page of their own", () => {
	it("shows the first file at once, and the one picked from the list, to any member", async () => {
		const { asked, layers } = page(WORK, shownText)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* play.expect(change("src/login.ts")).toHaveText(/new line of src\/login\.ts/u)
			yield* play.click(fileRow("src/new.ts, new"))
			yield* TestHost.settle
			yield* play.expect(change("src/new.ts")).toHaveText(/new line of src\/new\.ts/u)
			yield* play.expect(change("src/login.ts")).toBeAbsent()
			assert.deepStrictEqual(asked, ["src/login.ts", "src/new.ts"])
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("says why a file has no lines to show, in the server's words when it could not be read", async () => {
		const { layers } = page(WORK, (path) =>
			path === "src/login.ts"
				? Effect.succeed({ _tag: "Binary" } as const)
				: Effect.fail("The agent service is busy."),
		)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* play.expect(change("src/login.ts")).toHaveText(/It is not text/u)
			yield* play.click(fileRow("src/new.ts, new"))
			yield* TestHost.settle
			yield* play.expect(change("src/new.ts")).toHaveText(/The agent service is busy\./u)
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("says why its changes can't be read, and never that there are none", async () => {
		const { layers } = page({ files: [], more: 0 }, shownText)
		const older = HostWork.toLayer(Effect.succeed(() => Effect.fail(OLDER_HOST)))
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* play.expect(Locator.text(OLDER_HOST)).toExist()
			yield* play.expect(Locator.text("No changes yet")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layers, older)), Effect.runPromise)
	})

	it("says there is nothing yet for a session that changed nothing", async () => {
		const { asked, layers } = page({ files: [], more: 0 }, shownText)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* play.expect(Locator.text("No changes yet")).toExist()
			assert.deepStrictEqual(asked, [])
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})
})

const MARKED: SessionWork = {
	files: WORK.files.map((file) => ({ ...file, mark: "run_1" })),
	more: 0,
}
const THREE: FilePatch = {
	_tag: "Shown",
	before: "one\ntwo\nthree\n",
	after: "one\n2\n3\nfour\n",
}
const lineButton = (line: number) => HtmlLocator.role("button", { name: `Comment on line ${line}` })
/** The row of a line: entering it is heard by nothing inside it. */
const lineRow = (line: number) =>
	Locator.make(`the row of line ${line}`, (root) =>
		Locator.all(root, Locator.tag("tr")).filter(
			(row) => Locator.query(row, lineButton(line)) !== undefined,
		),
	)
const box = HtmlLocator.role("textbox", { name: /^Comment on line/u })

describe("what is said of a session's changes", () => {
	it("moves a file its reader looked at under Viewed, and back when it changes again", async () => {
		const { board, layers } = page(MARKED, shownText)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			const toReview = HtmlLocator.role("region", { name: /^To review/u })
			const viewed = HtmlLocator.role("region", { name: /^Viewed/u })
			yield* play.expect(viewed).toBeAbsent()
			yield* play.click(HtmlLocator.role("checkbox", { name: "Viewed" }))
			yield* TestHost.settle
			yield* play.expect(viewed).toHaveText(/login\.ts/u)
			yield* play.expect(toReview).toHaveText(/To review 2/u)
			// the file stays open
			yield* play.expect(change("src/login.ts")).toExist()
			assert.deepStrictEqual(board.codeComments.of("code_one", person(BEA, 9)).viewed, [
				{ path: "src/login.ts", mark: "run_1" },
			])
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
		const changed = MARKED.files.map((file) => ({ ...file, mark: "run_2" }))
		assert.strictEqual(
			byViewed(changed, [{ path: "src/login.ts", mark: "run_1" }]).viewed.length,
			0,
		)
	})

	it("offers no Viewed for a file the host gives no mark for: it is to review", async () => {
		const { layers } = page(WORK, shownText)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* play
				.expect(HtmlLocator.role("region", { name: /^To review/u }))
				.toHaveText(/To review 3/u)
			yield* play.expect(HtmlLocator.role("checkbox")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("keeps a comment on a line and one dragged over lines, and its owner sends both at once", async () => {
		const { board, layers, sent } = page(MARKED, () => Effect.succeed(THREE), BEA)
		const kept = () => board.codeComments.of("code_one", person(BEA, 9)).comments
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* play.click(lineButton(4))
			yield* TestHost.settle
			yield* play.type(box, "Why four?")
			yield* play.click(HtmlLocator.role("button", { name: "Comment" }))
			yield* TestHost.settle
			// down on line 2, over line 3, and let go
			yield* play.fire(lineButton(2), "pointerdown", { button: 0 })
			yield* play.fire(lineRow(3), "pointerenter", {})
			yield* play.fire(lineButton(3), "pointerup", {})
			yield* TestHost.settle
			yield* play.type(box, "Words, please")
			yield* play.click(HtmlLocator.role("button", { name: "Comment" }))
			yield* TestHost.settle
			assert.deepStrictEqual(
				kept().map(({ from, to, quoted, text }) => ({ from, to, quoted, text })),
				[
					{ from: 4, to: 4, quoted: "four", text: "Why four?" },
					{ from: 2, to: 3, quoted: "2\n3", text: "Words, please" },
				],
			)
			yield* play.click(HtmlLocator.role("button", { name: "Send 2 comments to the agent" }))
			yield* TestHost.settle
			assert.deepStrictEqual(sent, [kept().map(({ id }) => id)])
			yield* play.expect(HtmlLocator.role("button", { name: /^Send/u })).toBeAbsent()
			assert.deepStrictEqual(
				kept().map(({ state }) => state._tag),
				["Sent", "Sent"],
			)
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("asks for a review, one at a time, and says it is going", async () => {
		const { board, layers } = page(MARKED, () => Effect.succeed(THREE))
		const review = HtmlLocator.role("button", { name: "Review" })
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			// whoever reads the changes may ask: the review is theirs
			yield* play.click(review)
			yield* TestHost.settle
			assert.deepStrictEqual(
				board.codeReviews.of("code_one").map(({ owner, stands }) => [owner, stands._tag]),
				[[BEA, "Working"]],
			)
			yield* play.expect(review).toBeDisabled()
			yield* play.expect(HtmlLocator.role("status", { name: "" })).toHaveText(/A review is going/u)
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("shows what a review found on its lines: each is sent to the agent, or dismissed", async () => {
		const { board, layers, sent } = page(MARKED, () => Effect.succeed(THREE), BEA)
		board.codeReviews.ask("code_one", "code_review", person(BEA, 5), "r1")
		const found = { path: "src/login.ts" }
		const at = (line: number, quoted: string) =>
			({ _tag: "Line", side: "after", line, quoted }) as const
		board.codeComments.found(
			"code_review",
			[
				{ ...found, at: at(2, "2"), text: "Two is never used" },
				{ ...found, at: at(4, "four"), text: "Say what four is" },
			],
			"sevt_1",
			6,
		)
		const kept = () => board.codeComments.of("code_one", person(BEA, 9)).comments
		const [first, second] = kept()
		const button = (name: string) => HtmlLocator.role("button", { name })
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* play.expect(button("Review")).toBeDisabled(false)
			yield* play.click(button("1 comment on line 2"))
			yield* TestHost.settle
			const here = HtmlLocator.role("list", { name: "Comments on line 2" })
			yield* play.expect(here).toHaveText(/Reviewer/u)
			// an agent's words are in a quote
			yield* play
				.expect(Locator.inside(here, Locator.tag("blockquote")))
				.toHaveText("Two is never used")
			// nobody rewrites what a reviewer said
			yield* play.expect(button("Edit")).toBeAbsent()
			yield* play.click(button("Send to the agent"))
			yield* TestHost.settle
			assert.deepStrictEqual(sent, [first === undefined ? [] : [first.id]])
			yield* play.click(button("1 comment on line 4"))
			yield* TestHost.settle
			yield* play.click(button("Dismiss the comment by Reviewer"))
			yield* TestHost.settle
			assert.deepStrictEqual(
				kept().map(({ id }) => id),
				first === undefined ? [] : [first.id],
			)
			assert.deepStrictEqual(
				board.history("code_comment", second?.id ?? "").map(({ field, by }) => [field, by]),
				[
					["created", "reviewer"],
					["archived", BEA],
				],
			)
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("keeps a finding on no shown line with its file, and names what the review left out", async () => {
		const { board, layers } = page(MARKED, () => Effect.succeed(THREE), BEA)
		board.codeReviews.ask("code_one", "code_review", person(BEA, 5), "r1")
		board.codeReviews.give("code_review", {
			from: { _tag: "Session", run: "turn_1" },
			unseen: { files: [{ path: "src/big.ts", why: "no_room" }], more: 2 },
		})
		board.codeComments.found(
			"code_review",
			[{ path: "src/login.ts", at: { _tag: "File" }, text: "Line 40: No newline" }],
			"sevt_1",
			6,
		)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* play
				.expect(HtmlLocator.role("region", { name: "Comments on the whole file" }))
				.toHaveText(/login\.ts, the whole file.*Line 40: No newline/u)
			yield* play
				.expect(Locator.text("The last review did not look at", { exact: false }))
				.toHaveText(/src\/big\.ts \(past what one review reads\), 2 more/u)
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("says why there is no review where its changes cannot be read", async () => {
		const why = "A review needs a pull request here."
		const { layers } = page(MARKED, () => Effect.succeed(THREE), BEA, {
			offer: { _tag: "Unreadable", why },
		})
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* play.expect(Locator.text(why)).toExist()
			yield* play.expect(HtmlLocator.role("button", { name: "Review" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("offers no review of a session on a machine: its files are its person's alone to read", async () => {
		const { layers } = page(MARKED, () => Effect.succeed(THREE), BEA, { on: "machine" })
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* play.expect(lineButton(2)).toExist()
			yield* play.expect(HtmlLocator.role("button", { name: "Review" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("lets any member comment, and only the owner send", async () => {
		const { board, layers } = page(MARKED, () => Effect.succeed(THREE))
		board.codeComments.add(
			{
				id: "comment_1",
				session: "code_one",
				path: "src/login.ts",
				side: "after",
				from: 4,
				to: 4,
				quoted: "four",
				text: "Ada's",
			},
			person(ADA, 5),
			"c1",
		)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* play.expect(lineButton(2)).toExist()
			yield* play.expect(HtmlLocator.role("button", { name: "1 comment" })).toExist()
			yield* play.expect(HtmlLocator.role("button", { name: /^Send/u })).toBeAbsent()
			// its words are Ada's to change, and it can be read where it is
			yield* play.click(HtmlLocator.role("button", { name: "1 comment on line 4" }))
			yield* TestHost.settle
			yield* play
				.expect(HtmlLocator.role("list", { name: "Comments on line 4" }))
				.toHaveText(/Ada's/u)
			yield* play.expect(HtmlLocator.role("button", { name: "Edit" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("takes its person's comments on a machine's session, and asks them of any not heard of", async () => {
		const { board, layers } = page(MARKED, () => Effect.succeed(THREE), BEA, {
			on: "machine",
			answers: false,
		})
		const kept = () => board.codeComments.of("code_one", person(BEA, 9)).comments
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* play.expect(HtmlLocator.role("checkbox", { name: "Viewed" })).toExist()
			yield* play.click(lineButton(4))
			yield* TestHost.settle
			yield* play.type(box, "Why four?")
			yield* play.click(HtmlLocator.role("button", { name: "Comment" }))
			yield* TestHost.settle
			yield* play.click(HtmlLocator.role("button", { name: "Send 1 comment to the agent" }))
			yield* TestHost.settle
			yield* play.expect(Locator.text("Its machine did not answer.")).toExist()
			assert.strictEqual(kept().at(0)?.state._tag, "Sending")
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
		// opened again, as the server's push has an open page do: it asks what became of it
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* play.click(HtmlLocator.role("button", { name: "It did not" }))
			yield* TestHost.settle
			assert.strictEqual(kept().at(0)?.state._tag, "Draft")
			yield* play.expect(HtmlLocator.role("button", { name: "It did not" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("says nothing of them to anyone else, whose machine it is not", async () => {
		const { asked, board, layers } = page(MARKED, () => Effect.succeed(THREE), ADA, {
			on: "machine",
		})
		board.codeComments.add(
			{
				id: "comment_1",
				session: "code_one",
				path: "src/login.ts",
				side: "after",
				from: 4,
				to: 4,
				quoted: "four",
				text: "Ada's own",
			},
			person(ADA, 5),
			"c1",
		)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* play.expect(fileRow(/login/u)).toExist()
			yield* play.expect(HtmlLocator.role("button", { name: /comment/iu })).toBeAbsent()
			yield* play.expect(HtmlLocator.role("checkbox")).toBeAbsent()
			assert.deepStrictEqual(asked, [])
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("tells a comment on code that changed since apart from one whose lines are as they were", () => {
		const comment: CodeComment = {
			id: "c",
			session: "code_one",
			path: "a.ts",
			side: "after",
			from: 2,
			to: 3,
			quoted: "2\n3",
			cut: false,
			text: "Hm",
			by: BEA,
			at: 1,
			on: "lines",
			state: { _tag: "Draft" },
			review: null,
		}
		assert.isTrue(stillThere(comment, THREE))
		assert.isFalse(stillThere(comment, { ...THREE, after: "new\none\n2\n3\n" }))
		assert.isTrue(stillThere({ ...comment, quoted: "2", cut: true }, THREE))
		assert.deepStrictEqual(
			markersOf([comment, { ...comment, id: "d", from: 3, state: { _tag: "Sent", at: 2 } }]),
			[{ id: "after:3", side: "after", line: 3, count: 2, resolved: false }],
		)
	})
})

describe("which file is read", () => {
	const at = (path: string, key: string) => fileByKey(WORK.files, path, key)?.path

	it("moves with the keys, and stays at each end", () => {
		assert.strictEqual(at("src/login.ts", "ArrowDown"), "src/new.ts")
		assert.strictEqual(at("src/new.ts", "ArrowUp"), "src/login.ts")
		assert.strictEqual(at("src/login.ts", "ArrowUp"), undefined)
		assert.strictEqual(at("README.md", "ArrowDown"), undefined)
		assert.strictEqual(at("src/login.ts", "End"), "README.md")
		assert.strictEqual(at("README.md", "Home"), "src/login.ts")
		assert.strictEqual(at("README.md", "Enter"), undefined)
	})

	it("is the first again when the one opened is no longer changed", () => {
		assert.strictEqual(
			fileShown(WORK.files, { _tag: "File", path: "gone.ts" })?.path,
			"src/login.ts",
		)
		assert.strictEqual(fileShown([], { _tag: "Files" }), undefined)
	})

	it("names a file apart from its folder", () => {
		assert.deepStrictEqual(pathParts("src/a/b.ts"), { folder: "src/a", name: "b.ts" })
		assert.deepStrictEqual(pathParts("README.md"), { folder: "", name: "README.md" })
	})

	it("reads side by side until its reader chose otherwise", () => {
		assert.strictEqual(layoutNamed(null), "split")
		assert.strictEqual(layoutNamed("unified"), "unified")
		assert.strictEqual(layoutNamed("sideways"), "split")
	})
})
