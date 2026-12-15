import { OLDER_HOST } from "@kira/board/MachineWords"
import type { FileRead, FilesFound, FolderRead } from "@kira/board/MachineWords"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { bytesWords, FileOf, FilesPanel, FolderOf, FoundIn, parentOf } from "../src/CodeFiles.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// A hosted session's saved files, browsed from its page: a folder at a time, one file read in place
// of the list, and a search. What each read answers is stood in for here; the secret-name rule is the
// server's, tested with its routes.

const SESSION = "code_a"

const Stage = Html.component({
	name: "FilesStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () => FilesPanel(h, { key: "panel", props: { kind: "code", session: SESSION } }),
		}),
})

const folder = (
	entries: ReadonlyArray<{
		readonly name: string
		readonly folder?: boolean
		readonly size?: number
	}>,
	more: Partial<FolderRead> = {},
	base = "",
): FolderRead => ({
	entries: entries.map((entry) => ({
		kind: entry.folder === true ? "folder" : "file",
		name: entry.name,
		path: `${base}/${entry.name}`,
		size: entry.folder === true ? null : (entry.size ?? 10),
	})),
	next: null,
	hidden: 0,
	saved: true,
	...more,
})

/** The reads answered from what a test sets: folders by `path@page`, files by path, one search. */
const host = (
	folders: Record<string, FolderRead>,
	files: Record<string, FileRead> = {},
	found: FilesFound = { matches: [], truncated: false },
) => {
	const asked: Array<string> = []
	const layer = Layer.mergeAll(
		FolderOf.toLayer(
			Effect.succeed(({ path, page }) =>
				Effect.sync(() => {
					asked.push(`folder ${path} ${page ?? ""}`.trim())
					return (
						folders[`${path}${page === null ? "" : `@${page}`}`] ?? {
							entries: [],
							next: null,
							hidden: 0,
							saved: false,
						}
					)
				}),
			),
		),
		FileOf.toLayer(
			Effect.succeed(({ path }) =>
				Effect.sync(() => {
					asked.push(`file ${path}`)
					return files[path] ?? { _tag: "Gone", path }
				}),
			),
		),
		FoundIn.toLayer(
			Effect.succeed(({ query }) =>
				Effect.sync(() => {
					asked.push(`search ${query}`)
					return found
				}),
			),
		),
	)
	// the shell's own services (the host the scenes run on) beside them
	return { asked, layer: Layer.merge(world().layer, layer) }
}

const entry = (name: string) => HtmlLocator.role("button", { name: new RegExp(`^${name}`, "u") })

describe("a hosted session's files", () => {
	it("lists the top folder, opens a folder and goes back up, and says when nothing is saved", async () => {
		const { asked, layer } = host({
			"/": folder([
				{ name: "src", folder: true },
				{ name: "README.md", size: 2048 },
			]),
			"/src": folder([{ name: "app.ts", size: 12 }], {}, "/src"),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(entry("src, folder")).toExist()
			yield* page.expect(entry("README.md, 2 KB")).toExist()
			yield* page.click(entry("src, folder"))
			yield* TestHost.settle
			yield* page.expect(entry("app.ts, 12 B")).toExist()
			yield* page.expect(entry("README.md")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Up one folder" }))
			yield* TestHost.settle
			yield* page.expect(entry("README.md, 2 KB")).toExist()
			// a folder with nothing saved says so
			yield* page.click(entry("src, folder"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(asked.slice(0, 2), ["folder /", "folder /src"])
	})

	it("says nothing is saved yet while its agent has run no command", async () => {
		const { layer } = host({})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page
				.expect(Locator.text("Nothing is saved yet: its agent has not run a command."))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows more of a long folder a page at a time, and counts the files left out by their names", async () => {
		const { asked, layer } = host({
			"/": folder([{ name: "a.txt" }], { next: "1:b", hidden: 2 }),
			"/@1:b": folder([{ name: "z.txt" }]),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page
				.expect(Locator.text("2 files are not shown: their names look like a secret."))
				.toExist()
			yield* page.expect(entry("z.txt")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Show more" }))
			yield* TestHost.settle
			yield* page.expect(entry("z.txt, 10 B")).toExist()
			yield* page.expect(entry("a.txt, 10 B")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Show more" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(asked, ["folder /", "folder / 1:b"])
	})

	it("reads a file in place of the list, and says why when there is no text to show", async () => {
		const { layer } = host(
			{ "/": folder([{ name: "a.txt" }, { name: "big.log" }, { name: "logo.png" }]) },
			{
				"/a.txt": { _tag: "Text", path: "/a.txt", size: 3, text: "hi\n" },
				"/big.log": { _tag: "TooLarge", path: "/big.log" },
				"/logo.png": { _tag: "Binary", path: "/logo.png", size: 4096 },
			},
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.click(entry("a.txt"))
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.label("The text of /a.txt")).toHaveText("hi")
			yield* page.click(HtmlLocator.role("button", { name: "Back to the folder" }))
			yield* page.click(entry("big.log"))
			yield* TestHost.settle
			yield* page
				.expect(
					Locator.text(
						"It is larger than 1 MB, so it is not shown here. Ask its agent for the part you need.",
					),
				)
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Back to the folder" }))
			yield* page.click(entry("logo.png"))
			yield* TestHost.settle
			yield* page
				.expect(Locator.text("It is not text (4 KB), so there is nothing to show."))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("searches the saved text, and opens the file of a line found", async () => {
		const { asked, layer } = host(
			{ "/": folder([{ name: "src", folder: true }]) },
			{ "/src/app.ts": { _tag: "Text", path: "/src/app.ts", size: 9, text: "token = 1" } },
			{ matches: [{ path: "/src/app.ts", line: 4, text: "const token = 1" }], truncated: true },
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.type(HtmlLocator.label("Search for text in the files"), "token")
			yield* page.click(HtmlLocator.role("button", { name: "Search" }))
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("button", { name: "/src/app.ts, line 4: const token = 1" }))
				.toExist()
			yield* page
				.expect(
					Locator.text(
						"The search stopped before it read every file. Search in a folder to read the rest.",
					),
				)
				.toExist()
			yield* page.click(
				HtmlLocator.role("button", { name: "/src/app.ts, line 4: const token = 1" }),
			)
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.label("The text of /src/app.ts")).toHaveText("token = 1")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(asked, ["folder /", "search token", "file /src/app.ts"])
	})

	const failing = (why: string) =>
		Layer.mergeAll(
			world().layer,
			FolderOf.toLayer(Effect.succeed(() => Effect.fail(why))),
			FileOf.toLayer(Effect.succeed(() => Effect.fail(why))),
			FoundIn.toLayer(Effect.succeed(() => Effect.fail(why))),
		)
	const search = HtmlLocator.label("Search for text in the files")
	const none = Locator.text("Nothing is saved yet: its agent has not run a command.")

	it("says why it can't show the files, and never that nothing is saved", async () => {
		const why = "The agent service answered 503: starting up"
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text(`Couldn't read this folder just now. ${why}`)).toExist()
			yield* page.expect(none).toBeAbsent()
			yield* page.type(search, "token")
			yield* page.click(HtmlLocator.role("button", { name: "Search" }))
			yield* TestHost.settle
			yield* page
				.expect(Locator.text(`Couldn't read the files to search them just now. ${why}`))
				.toExist()
			yield* page.expect(Locator.text("No lines like that")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(failing(why)), Effect.runPromise)
	})

	it("offers no search where the agent service is too old to have one, and says so once", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page
				.expect(Locator.text(`Couldn't read this folder just now. ${OLDER_HOST}`))
				.toExist()
			yield* page.expect(none).toBeAbsent()
			yield* page.expect(search).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(failing(OLDER_HOST)), Effect.runPromise)
	})
})

describe("the words of the panel", () => {
	it("says a size and finds a path's folder", () => {
		assert.strictEqual(bytesWords(12), "12 B")
		assert.strictEqual(bytesWords(2048), "2 KB")
		assert.strictEqual(bytesWords(1_048_576), "1 MB")
		assert.strictEqual(parentOf("/src/a.ts"), "/src")
		assert.strictEqual(parentOf("/a.ts"), "/")
		assert.strictEqual(parentOf("/"), "/")
	})
})
