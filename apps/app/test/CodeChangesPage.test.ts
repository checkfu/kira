import { OLDER_HOST } from "@kira/board/MachineWords"
import { CodeHostOlder } from "@kira/wire/CodeApi"
import { person } from "@kira/board/Values"
import type { FilePatch, SessionWork } from "@kira/board/MachineWords"
import { Clock, Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { byRepo, byViewed, markersOf, stillThere } from "../src/CodeComments.ts"
import type { CodeComment } from "@kira/board/CodeComments"
import { CodeChangesPage, fileByKey, fileShown, pathParts } from "../src/CodeChangesPage.ts"
import {
	CommitFiles,
	PushWork,
	ReadBranch,
	HostWork,
	SendComments,
	SessionPatch,
} from "../src/CodeRun.ts"
import { layoutNamed } from "../src/CodeDiffLayout.ts"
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
	props: Schema.Struct({ id: Schema.optional(Schema.String) }),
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
					view: () => CodeChangesPage(h, { key: "page", props: { id: h.props.id ?? "code_one" } }),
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
	{ on = "host", answers = true }: { on?: "host" | "machine"; answers?: boolean } = {},
) => {
	const asked: Array<string> = []
	const sent: Array<ReadonlyArray<string>> = []
	const { layer, board, sql } = world(
		(board) => {
			board.people.invite(ADA, person(BEA, 1))
			board.people.join(ADA, "Ada", person(ADA, 1))
			if (on === "machine") {
				const who = person(owner, Date.now())
				board.machines.connect({ id: STUDIO, name: "Studio" }, who)
				board.machines.saidAcp(STUDIO, true)
				board.code.start(
					{ id: "code_one", title: "Fix the login", machine: STUDIO, harness: "acp" },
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
					reviewed,
					settle,
				}: {
					readonly reviewed: Readonly<Record<string, string>>
					readonly settle?: "arrived" | "not_arrived" | undefined
				}) =>
					Effect.gen(function* () {
						const now = yield* Clock.currentTimeMillis
						if (settle !== undefined) {
							board.codeComments.settle("code_one", settle === "arrived", now)
							return
						}
						const comments = Object.keys(reviewed)
						sent.push(comments)
						board.codeComments.claim("code_one", comments, `batch_${sent.length}`, reviewed)
						if (!answers) {
							return yield* Effect.fail("Its machine did not answer.")
						}
						board.codeComments.sent(`batch_${sent.length}`, now)
					}),
			),
		),
		HostWork.toLayer(Effect.succeed(() => Effect.succeed(work))),
		SessionPatch.toLayer(
			Effect.succeed(({ path }: { readonly path: string }) =>
				Effect.suspend(() => {
					asked.push(path)
					return Effect.map(patchOf(path), (patch) => ({ path, patch }))
				}),
			),
		),
	)
	return { asked, board, sql, layers, sent }
}

const shownText = (path: string): Effect.Effect<FilePatch> =>
	Effect.succeed({ _tag: "Shown", before: "old line\n", after: `new line of ${path}\n` })

const files = HtmlLocator.role("navigation", { name: "Files this session changed" })
const change = (path: string) => HtmlLocator.role("region", { name: `The change to ${path}` })
const fileRow = (name: string | RegExp) =>
	HtmlLocator.role("button", { name }).pipe(Locator.inside(files))

describe("a session's changes on a page of their own", () => {
	it("lets the owner commit whole files only after reviewing changes and the hook warning", async () => {
		const { layers, board } = page(WORK, shownText, BEA, { on: "machine" })
		board.code.told("code_one", "ended", person(BEA, Date.now()), Date.now())
		const requests: Array<unknown> = []
		const snapshot = "b".repeat(64)
		const read = ReadBranch.toLayer(
			Effect.succeed(() =>
				Effect.succeed([
					{
						repo: null,
						review: {
							_tag: "Reviewed" as const,
							branch: "kira/one",
							head: "a".repeat(40),
							base: "b".repeat(40),
							target: null,
							remote: null,
							snapshot,
							commits: [],
							more: 0,
							files: [
								{
									side: "Unstaged" as const,
									path: "src/login.ts",
									kind: "changed",
									patch: "+ new",
									omitted: null,
								},
							],
						},
					},
				]),
			),
		)
		const commit = CommitFiles.toLayer(
			Effect.succeed(({ request }) =>
				Effect.sync(() => {
					requests.push(request)
					return { _tag: "Committed", head: "c".repeat(40) } as const
				}),
			),
		)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			const button = (name: string) => HtmlLocator.role("button", { name })
			yield* play.click(button("Review branch changes"))
			yield* play.click(button("src/login.ts"))
			yield* play.type(HtmlLocator.role("textbox", { name: "Commit message" }), "Fix login")
			yield* play.expect(Locator.text("Git will run this repository’s hooks")).toExist()
			assert.lengthOf(requests, 0)
			yield* play.click(button("Commit selected files locally"))
			yield* play.expect(Locator.text("Committed locally")).toExist()
		}).pipe(Effect.scoped, Effect.provide([layers, read, commit]), Effect.runPromise)
		assert.deepStrictEqual(requests, [{ snapshot, paths: ["src/login.ts"], message: "Fix login" }])
	}, 30_000)

	it("commits and opens a pull request between two turns, in its owner's words, and not in one", async () => {
		const { layers, board } = page(WORK, shownText, BEA, { on: "machine" })
		const snapshot = "b".repeat(64)
		const read = ReadBranch.toLayer(
			Effect.succeed(() =>
				Effect.succeed([
					{
						repo: null,
						review: {
							_tag: "Reviewed" as const,
							branch: "kira/one",
							head: "a".repeat(40),
							base: "b".repeat(40),
							target: "main",
							remote: "b".repeat(40),
							snapshot,
							commits: ["abc1234 Fix login"],
							more: 0,
							files: [
								{
									side: "Unstaged" as const,
									path: "src/login.ts",
									kind: "changed",
									patch: "+ new",
									omitted: null,
								},
							],
						},
					},
				]),
			),
		)
		const pushes: Array<unknown> = []
		const push = PushWork.toLayer(
			Effect.succeed((asked) =>
				Effect.suspend(() => {
					pushes.push(asked)
					return pushes.length === 1
						? Effect.fail("Its machine is not connected right now.")
						: Effect.succeed({
								pushed: [
									{ repo: null, onto: false, url: "https://github.com/acme/web/pull/7", left: 1 },
								],
								failed: null,
							})
				}),
			),
		)
		const button = (name: string) => HtmlLocator.role("button", { name })
		const textbox = (name: string) => HtmlLocator.role("textbox", { name })
		const all = Layer.mergeAll(layers, read, push)
		board.code.told("code_one", "working", person(BEA, Date.now()), Date.now())
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(button("Review branch changes"))
			yield* play.expect(Locator.text("Outgoing commits")).toExist()
			yield* play.expect(button("src/login.ts")).toBeAbsent()
			yield* play.expect(button("Open a pull request")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(all), Effect.runPromise)
		board.code.told("code_one", "idle", person(BEA, Date.now()), Date.now())
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(button("Review branch changes"))
			yield* play.expect(button("src/login.ts")).toExist()
			yield* play.click(button("Done"))
			yield* play.click(button("Open a pull request"))
			yield* play.expect(textbox("Title")).toHaveValue("Fix login")
			yield* play.type(textbox("Title"), "Stop the login loop")
			yield* play.click(HtmlLocator.role("checkbox", { name: "Open it as a draft" }))
			yield* play.click(button("Push reviewed commits"))
			// it did not go: what was typed is still there to push again
			yield* play.expect(Locator.text("Its machine is not connected right now.")).toExist()
			yield* play.click(button("Open a pull request"))
			yield* play.expect(textbox("Title")).toHaveValue("Stop the login loop")
			yield* play.click(button("Push reviewed commits"))
			yield* play.expect(HtmlLocator.role("link", { name: "Open it on GitHub" })).toExist()
			yield* play.expect(button("Push to its pull request")).toExist()
		}).pipe(Effect.scoped, Effect.provide(all), Effect.runPromise)
		const asked = {
			id: "code_one",
			pushes: [{ repo: null, snapshot, onto: false }],
			as: { title: "Stop the login loop", draft: true },
		}
		assert.deepStrictEqual(pushes, [asked, asked])
	}, 30_000)

	it("opens a pull request in each repository with commits, and says which one failed", async () => {
		const { layers, board, sql } = page(
			{ files: [{ path: "api/a.ts", kind: "changed", lines: null }], more: 0 },
			shownText,
			BEA,
			{ on: "machine" },
		)
		sql.run(
			"UPDATE code_sessions SET repos = ? WHERE id = 'code_one'",
			JSON.stringify(
				["api", "web", "docs", "ops", "old"].map((name) => ({
					repo: `https://github.com/acme/${name}`,
					name,
					base: null,
				})),
			),
		)
		// merged already: its commits still look like work of its own
		board.projects.create({ id: "p1", title: "Old" }, person(BEA, 2), "old")
		board.projects.edit("p1", "repo", null, "https://github.com/acme/old", person(BEA, 2), "old:r")
		const old = { repo: "acme/old", number: 7, url: "https://github.com/acme/old/pull/7" }
		board.pullRequests.seen(
			{ ...old, title: "Go", state: "merged", body: "", branch: "kira/code_one" },
			2,
		)
		board.code.told("code_one", "ended", person(BEA, Date.now()), Date.now())
		const reviewOf = (letter: string, commits: ReadonlyArray<string>) => ({
			_tag: "Reviewed" as const,
			branch: "kira/one",
			head: "a".repeat(40),
			base: "b".repeat(40),
			target: "main",
			remote: "b".repeat(40),
			snapshot: letter.repeat(64),
			commits,
			more: 0,
			files: [],
		})
		const read = ReadBranch.toLayer(
			Effect.succeed(({ repos }) =>
				Effect.succeed(
					repos.map((repo) =>
						repo === "ops"
							? { repo, unread: "Its worktree is gone." }
							: {
									repo,
									review:
										repo === "docs"
											? reviewOf("d", [])
											: reviewOf(repo === "api" ? "a" : "c", ["1 Go"]),
								},
					),
				),
			),
		)
		const pushes: Array<unknown> = []
		const push = PushWork.toLayer(
			Effect.succeed((asked) =>
				Effect.sync(() => {
					pushes.push(asked.pushes)
					return {
						pushed: [
							{ repo: "api", onto: false, url: "https://github.com/acme/api/pull/1", left: 0 },
						],
						failed: "In web: git didn't push.",
					}
				}),
			),
		)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(HtmlLocator.role("button", { name: "Open pull requests" }))
			yield* play.expect(HtmlLocator.role("region", { name: "web" })).toExist()
			yield* play.expect(HtmlLocator.role("region", { name: "docs" })).toBeAbsent()
			// one that can't be read says so, and holds none of the others back
			yield* play
				.expect(HtmlLocator.role("region", { name: "ops" }))
				.toHaveText(/Its worktree is gone\./u)
			yield* play.click(HtmlLocator.role("button", { name: "Push reviewed commits" }))
			yield* play.expect(Locator.text("In web: git didn't push.")).toExist()
		}).pipe(Effect.scoped, Effect.provide([layers, read, push]), Effect.runPromise)
		assert.deepStrictEqual(pushes, [
			[
				{ repo: "api", snapshot: "a".repeat(64), onto: false },
				{ repo: "web", snapshot: "c".repeat(64), onto: false },
			],
		])
	}, 30_000)

	it("shows the first file at once, and the one picked from the list, to any member", async () => {
		const { asked, layers } = page(WORK, shownText)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(change("src/login.ts")).toHaveText(/new line of src\/login\.ts/u)
			yield* play.click(fileRow("src/new.ts, new"))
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
			yield* play.expect(change("src/login.ts")).toHaveText(/It is not text/u)
			yield* play.click(fileRow("src/new.ts, new"))
			yield* play.expect(change("src/new.ts")).toHaveText(/The agent service is busy\./u)
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("says why its changes can't be read, and never that there are none", async () => {
		const { layers } = page({ files: [], more: 0 }, shownText)
		const older = HostWork.toLayer(
			Effect.succeed(() => Effect.fail(new CodeHostOlder({ error: OLDER_HOST }))),
		)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(Locator.text(OLDER_HOST)).toExist()
			yield* play.expect(Locator.text("No changes yet")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layers, older)), Effect.runPromise)
	})

	it("says there is nothing yet for a session that changed nothing", async () => {
		const { asked, layers } = page({ files: [], more: 0 }, shownText)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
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
			const toReview = HtmlLocator.role("region", { name: /^To review/u })
			const viewed = HtmlLocator.role("region", { name: /^Viewed/u })
			yield* play.expect(viewed).toBeAbsent()
			yield* play.click(HtmlLocator.role("checkbox", { name: "Viewed" }))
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
			yield* play
				.expect(HtmlLocator.role("region", { name: /^To review/u }))
				.toHaveText(/To review 3/u)
			yield* play.expect(HtmlLocator.role("checkbox")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("requires save or cancel before sending a comment being edited", async () => {
		const { board, layers, sent } = page(MARKED, () => Effect.succeed(THREE), BEA)
		const button = (name: string) => HtmlLocator.role("button", { name })
		const batch = button("Send 1 comment to the agent")
		const change = HtmlLocator.role("textbox", { name: "Change your comment" })
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(lineButton(4))
			yield* play.type(box, "Link to the checklist")
			yield* play.click(button("Comment"))
			yield* play.click(button("1 comment on line 4"))
			yield* play.click(button("Edit"))
			yield* play.type(change, "Use docs/checklist.md")
			yield* play.expect(batch).toBeDisabled()
			yield* play.expect(Locator.text("Save or cancel your edit before sending.")).toExist()
			assert.lengthOf(sent, 0)
			yield* play.click(button("Cancel"))
			yield* play.expect(batch).toBeDisabled(false)
			yield* play.click(button("Edit"))
			yield* play.type(change, "Use docs/checklist.md")
			yield* play.click(button("Save"))
			yield* play.click(batch)
			const [saved] = board.codeComments.of("code_one", person(BEA, 9)).comments
			assert.include(saved?.text ?? "", "Use docs/checklist.md")
			assert.isDefined(saved)
			assert.deepStrictEqual(sent, [[saved.id]])
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	}, 30_000)
	it("keeps a draft when sending an unrelated review comment fails", async () => {
		const { sql, layers, sent } = page(MARKED, () => Effect.succeed(THREE), BEA, {
			on: "machine",
			answers: false,
		})
		sql.run(`INSERT INTO code_comments (id, session, path, side, from_line, to_line, quoted, cut, text, by, review, created_at, updated_at)
 VALUES ('comment_old','code_one','src/login.ts','after',2,2,'2',0,'A finding','reviewer','code_review_r',6,6)`)
		const button = (name: string) => HtmlLocator.role("button", { name })
		const change = HtmlLocator.role("textbox", { name: "Change your comment" })
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(lineButton(4))
			yield* play.type(box, "Link")
			yield* play.click(button("Comment"))
			yield* play.click(button("1 comment on line 4"))
			yield* play.click(button("Edit"))
			yield* play.type(change, "Link Revised")
			yield* play.click(button("1 comment on line 2"))
			yield* play.click(button("Send to the agent"))
			assert.deepStrictEqual(sent, [["comment_old"]])
			yield* play.expect(Locator.text("Its machine did not answer.")).toExist()
			yield* play.click(button("Save or cancel your edit before sending."))
			yield* play.expect(change).toHaveValue("Link Revised")
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	}, 30_000)
	it("keeps a comment on a line and one dragged over lines, and its owner sends both at once", async () => {
		const { board, layers, sent } = page(MARKED, () => Effect.succeed(THREE), BEA)
		const kept = () => board.codeComments.of("code_one", person(BEA, 9)).comments
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(lineButton(4))
			yield* play.type(box, "Why four?")
			yield* play.click(HtmlLocator.role("button", { name: "Comment" }))
			// down on line 2, over line 3, and let go
			yield* play.fire(lineButton(2), "pointerdown", { button: 0 })
			yield* play.fire(lineRow(3), "pointerenter", {})
			yield* play.fire(lineButton(3), "pointerup", {})
			yield* play.type(box, "Words, please")
			yield* play.click(HtmlLocator.role("button", { name: "Comment" }))
			assert.deepStrictEqual(
				kept().map(({ from, to, quoted, text }) => ({ from, to, quoted, text })),
				[
					{ from: 4, to: 4, quoted: "four", text: "Why four?" },
					{ from: 2, to: 3, quoted: "2\n3", text: "Words, please" },
				],
			)
			yield* play.click(HtmlLocator.role("button", { name: "Send 2 comments to the agent" }))
			assert.deepStrictEqual(sent, [kept().map(({ id }) => id)])
			yield* play.expect(HtmlLocator.role("button", { name: /^Send/u })).toBeAbsent()
			assert.deepStrictEqual(
				kept().map(({ state }) => state._tag),
				["Sent", "Sent"],
			)
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("shows what was written at the code host on its line, beside kira's own, told apart", async () => {
		const { board, layers } = page(MARKED, () => Effect.succeed(THREE), BEA)
		board.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "p1")
		board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(BEA, 2), "p1r")
		const pull = { repo: "acme/web", number: 7, url: "https://github.com/acme/web/pull/7" }
		board.pullRequests.seen(
			{ ...pull, title: "Go", state: "open", body: "", branch: "kira/code_one" },
			2,
		)
		for (const [line, body] of [
			[3, "Rename this"],
			[90, "On a line long gone"],
		] as const) {
			board.pullComments.heard(
				{
					...pull,
					id: `line:${line}`,
					author: "grace",
					writer: "member",
					verdict: null,
					body,
					path: MARKED.files[0]?.path ?? "",
					line,
					did: "written",
				},
				3,
			)
		}
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(Locator.text("Rename this")).toBeAbsent()
			yield* play.click(HtmlLocator.role("button", { name: /^1 comment/u }))
			yield* play.expect(Locator.text("Rename this")).toExist()
			yield* play.expect(HtmlLocator.role("region", { name: "From the pull request" })).toExist()
			// a comment of kira's own can still be written there
			yield* play.expect(box).toExist()
			yield* play.expect(Locator.text("On a line long gone")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("shows what an older session's review found on its lines: each is sent to the agent, or dismissed", async () => {
		const { board, layers, sent, sql } = page(MARKED, () => Effect.succeed(THREE), BEA)
		// a finding a review left, from when kira asked an agent to review changes
		const finding = (id: string, line: number, quoted: string, text: string) =>
			sql.run(
				`INSERT INTO code_comments (id, session, path, side, from_line, to_line, quoted, cut, text, by, review, created_at, updated_at)
				VALUES (?, 'code_one', 'src/login.ts', 'after', ?, ?, ?, 0, ?, 'reviewer', 'code_review_r', 6, 6)`,
				id,
				line,
				line,
				quoted,
				text,
			)
		finding("comment_one", 2, "2", "Two is never used")
		finding("comment_two", 4, "four", "Say what four is")
		const kept = () => board.codeComments.of("code_one", person(BEA, 9)).comments
		const [first] = kept()
		const button = (name: string) => HtmlLocator.role("button", { name })
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(button("1 comment on line 2"))
			const here = HtmlLocator.role("list", { name: "Comments on line 2" })
			yield* play.expect(here).toHaveText(/Reviewer/u)
			// a review's words are in a quote
			yield* play
				.expect(Locator.inside(here, Locator.tag("blockquote")))
				.toHaveText("Two is never used")
			// nobody rewrites what a reviewer said
			yield* play.expect(button("Edit")).toBeAbsent()
			yield* play.click(button("Send to the agent"))
			assert.deepStrictEqual(sent, [first === undefined ? [] : [first.id]])
			yield* play.click(button("1 comment on line 4"))
			yield* play.click(button("Dismiss the comment by Reviewer"))
			assert.deepStrictEqual(
				kept().map(({ id }) => id),
				first === undefined ? [] : [first.id],
			)
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("keeps an older session's finding on no shown line with its file", async () => {
		const { layers, sql } = page(MARKED, () => Effect.succeed(THREE), BEA)
		sql.run(
			`INSERT INTO code_comments (id, session, path, side, from_line, to_line, quoted, cut, text, by, review, created_at, updated_at)
			VALUES ('comment_file', 'code_one', 'src/login.ts', 'after', 0, 0, '', 0, 'Line 40: No newline', 'reviewer', 'code_review_r', 6, 6)`,
		)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play
				.expect(HtmlLocator.role("region", { name: "Comments on the whole file" }))
				.toHaveText(/login\.ts, the whole file.*Line 40: No newline/u)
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
			yield* play.expect(lineButton(2)).toExist()
			yield* play.expect(HtmlLocator.role("button", { name: "1 comment" })).toExist()
			yield* play.expect(HtmlLocator.role("button", { name: /^Send/u })).toBeAbsent()
			// its words are Ada's to change, and it can be read where it is
			yield* play.click(HtmlLocator.role("button", { name: "1 comment on line 4" }))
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
			yield* play.expect(HtmlLocator.role("checkbox", { name: "Viewed" })).toExist()
			yield* play.click(lineButton(4))
			yield* play.type(box, "Why four?")
			yield* play.click(HtmlLocator.role("button", { name: "Comment" }))
			yield* play.click(HtmlLocator.role("button", { name: "Send 1 comment to the agent" }))
			yield* play.expect(Locator.text("Its machine did not answer.")).toExist()
			assert.strictEqual(kept().at(0)?.state._tag, "Sending")
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
		// opened again, as the server's push has an open page do: it asks what became of it
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(HtmlLocator.role("button", { name: "It did not" }))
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
		const sent: CodeComment = { ...comment, from: 3, state: { _tag: "Sent", at: 2 } }
		assert.deepStrictEqual(markersOf([comment, sent]), [
			{ id: "after:3", side: "after", line: 3, count: 2, resolved: false },
		])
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

it("recovers from a missing session before showing panel errors", async () => {
	const { layers } = page(WORK, shownText)
	await Effect.gen(function* () {
		const play = yield* HtmlPlay.make(Stage, { id: "missing" })
		yield* play.expect(Locator.text("There's no such session")).toExist()
		yield* play
			.expect(HtmlLocator.role("link", { name: "Go to Code" }))
			.toHaveAttribute("href", "/code")
		yield* play.expect(HtmlLocator.role("button", { name: "Try again" })).toBeAbsent()
	}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
})

it("lists a session's changes by repository where it has several, what is in none of them last", () => {
	const file = (path: string) => ({ path, kind: "changed" as const, lines: null })
	const files = ["api/a.ts", "notes.txt", "web/b.ts", "api-old/c.ts"].map(file)
	const repo = (name: string) => ({ repo: `https://github.com/acme/${name}`, name, base: null })
	assert.deepStrictEqual(
		byRepo(files, [repo("web"), repo("api")]).map((each) => [
			each.title,
			each.files.map(({ path }) => path),
		]),
		[
			["acme/web", ["web/b.ts"]],
			["acme/api", ["api/a.ts"]],
			["In no repository", ["notes.txt", "api-old/c.ts"]],
		],
	)
})
