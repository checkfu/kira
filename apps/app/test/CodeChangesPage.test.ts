import { person } from "@kira/board/Values"
import type { FilePatch, SessionWork } from "@kira/board/MachineWords"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CodeChangesPage, fileByKey, fileShown, pathParts } from "../src/CodeChangesPage.ts"
import { layoutNamed } from "../src/CodeDiffLayout.ts"
import { HostWork, SessionPatch } from "../src/CodeRun.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A session's changes on a page of their own: the files at the side and the one being read beside
// them. The host is not here: what it would answer is given.

const ADA = "ada@example.com"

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
			view: () => CodeChangesPage(h, { key: "page", props: { id: "code_one" } }),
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

/** Ada's session on the host, read by Bea; `asked` is each file asked of the host, in order. */
const page = (work: SessionWork, patchOf: (path: string) => Effect.Effect<FilePatch, string>) => {
	const asked: Array<string> = []
	const { layer } = world(
		(board) => {
			board.people.invite(ADA, person(BEA, 1))
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.code.host(
				{ id: "code_one", title: "Fix the login", prompt: "Fix the login", model: "sonnet" },
				person(ADA, Date.now()),
				"s1",
			)
			board.code.attach("code_one", "cf_1", person(ADA, Date.now()), "a1")
		},
		["sonnet"],
	)
	const layers = [
		layer,
		HostWork.toLayer(Effect.succeed(() => Effect.succeed(work))),
		SessionPatch.toLayer(
			Effect.succeed(({ path }: { readonly path: string }) =>
				Effect.suspend(() => {
					asked.push(path)
					return Effect.map(patchOf(path), (patch) => ({ path, patch }))
				}),
			),
		),
	] as const
	return { asked, layers }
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
