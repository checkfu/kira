import { CodeHostFailed } from "@kira/wire/CodeApi"
import { OLDER_HOST } from "@kira/board/MachineWords"
import type { FileRead, FileSaved, FilesFound, FolderRead } from "@kira/board/MachineWords"
import { Deferred, Effect, Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { FilesPanel } from "../src/CodeFiles.ts"
import type { SavedKind } from "../src/SavedFiles.ts"
import { askedIn, localNames, parentOf } from "../src/CodeNames.ts"
import { FileOf, FolderOf, FoundIn, SaveFile } from "../src/SavedFiles.ts"
import { bytesWords } from "../src/SizeWords.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// A hosted session's saved files, browsed from its page: a folder at a time, one file read in place
// of the list, and a search. What each read answers is stood in for here; the secret-name rule is the
// server's, tested with its routes.

const SESSION = "code_a"

const stageOf = (kind: SavedKind, edits = false) =>
	Html.component({
		name: "FilesStage",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () => FilesPanel(h, { key: "panel", props: { kind, session: SESSION, edits } }),
			}),
	})
const Stage = stageOf("code")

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

/** Every read fails, for this reason. */
const failing = (why: string) =>
	Layer.mergeAll(
		world().layer,
		FolderOf.toLayer(Effect.succeed(() => Effect.fail(new CodeHostFailed({ error: why })))),
		FileOf.toLayer(Effect.succeed(() => Effect.fail(new CodeHostFailed({ error: why })))),
		FoundIn.toLayer(Effect.succeed(() => Effect.fail(new CodeHostFailed({ error: why })))),
	)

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
			yield* page.expect(entry("src, folder")).toExist()
			yield* page.expect(entry("README.md, 2 KB")).toExist()
			yield* page.click(entry("src, folder"))
			yield* page.expect(entry("app.ts, 12 B")).toExist()
			yield* page.expect(entry("README.md")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Up one folder" }))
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
			yield* page
				.expect(Locator.text("2 files are not shown: their names look like a secret."))
				.toExist()
			yield* page.expect(entry("z.txt")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Show more" }))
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
			yield* page.click(entry("a.txt"))
			yield* page.expect(HtmlLocator.label("The text of /a.txt")).toHaveText("hi")
			yield* page.click(HtmlLocator.role("button", { name: "Back to the folder" }))
			yield* page.click(entry("big.log"))
			yield* page
				.expect(
					Locator.text(
						"It is larger than 1 MB, so it is not shown here. Ask its agent for the part you need.",
					),
				)
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Back to the folder" }))
			yield* page.click(entry("logo.png"))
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
			yield* page.type(HtmlLocator.label("Search for text in the files"), "token")
			yield* page.click(HtmlLocator.role("button", { name: "Search" }))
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

	const search = HtmlLocator.label("Search for text in the files")
	const none = Locator.text("Nothing is saved yet: its agent has not run a command.")

	it("says why it can't show the files, and never that nothing is saved", async () => {
		const why = "The agent service answered: starting up"
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text(`Couldn't read this folder just now. ${why}`)).toExist()
			yield* page.expect(none).toBeAbsent()
			yield* page.type(search, "token")
			yield* page.click(HtmlLocator.role("button", { name: "Search" }))
			yield* page
				.expect(Locator.text(`Couldn't read the files to search them just now. ${why}`))
				.toExist()
			yield* page.expect(Locator.text("No lines like that")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(failing(why)), Effect.runPromise)
	})

	it("offers no search where the agent service is too old to have one, and says so once", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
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

describe("the files of a session on its person's machine", () => {
	const OnMachine = stageOf("machine")

	it("are read as they are there now, a file in colours, and the size its machine reads is said", async () => {
		const { layer } = host(
			{ "/": folder([{ name: "app.ts" }, { name: "big.json", size: 900_000 }]) },
			{
				"/app.ts": { _tag: "Text", path: "/app.ts", size: 13, text: "const one = 1" },
				"/big.json": { _tag: "TooLarge", path: "/big.json", most: 204_800 },
			},
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(OnMachine, {})
			yield* page
				.expect(
					Locator.text(
						"As they are on your machine now. kira passes them to this page and keeps none of them. Files whose names look like secrets are not shown.",
					),
				)
				.toExist()
			yield* page.click(entry("app.ts"))
			// drawn a word at a time: its first is a keyword, apart from the rest
			yield* page.expect(Locator.text("const")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Back to the folder" }))
			yield* page.click(entry("big.json"))
			yield* page
				.expect(
					Locator.text(
						"It is larger than 200 KB, so it is not shown here. Ask its agent for the part you need.",
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("ignores blank searches and keeps leading and trailing spaces in exact searches", async () => {
		const lines = ["return value", "if (ok) return;"].map((text, index) => ({
			path: "/a.ts",
			line: index + 1,
			text,
		}))
		const layer = Layer.merge(
			host({ "/": folder([{ name: "a.ts" }]) }).layer,
			FoundIn.toLayer(
				Effect.succeed(({ query }) =>
					Effect.succeed({
						matches: lines.filter(({ text }) => text.includes(query)),
						truncated: false,
					}),
				),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(OnMachine, {})
			const search = HtmlLocator.label("Search for text in the files")
			const submit = HtmlLocator.role("button", { name: "Search" })
			const first = entry("/a.ts, line 1")
			const second = entry("/a.ts, line 2")
			yield* page.click(submit)
			yield* page.type(search, "   ")
			yield* page.click(submit)
			yield* page.expect(entry("a.ts")).toExist()
			yield* page.type(search, "return ")
			yield* page.click(submit)
			yield* page.expect(first).toExist()
			yield* page.expect(second).toBeAbsent()
			yield* page.type(search, " return")
			yield* page.click(submit)
			yield* page.expect(second).toExist()
			yield* page.expect(first).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("can retry the failed folder after the machine reconnects", async () => {
		let connected = false
		const layer = Layer.merge(
			host({}).layer,
			FolderOf.toLayer(
				Effect.succeed(() =>
					connected
						? Effect.succeed(folder([{ name: "back.txt" }]))
						: Effect.fail(new CodeHostFailed({ error: "Offline" })),
				),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(OnMachine, {})
			yield* page.expect(Locator.text("Couldn't read this folder just now. Offline")).toExist()
			connected = true
			yield* page.click(HtmlLocator.role("button", { name: "Try again" }))
			yield* page.expect(entry("back.txt")).toExist()
			yield* page.expect(HtmlLocator.label("Search for text in the files")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers no search while the machine can't be read, and says why", async () => {
		const why = "Its machine is not connected right now."
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(OnMachine, {})
			yield* page.expect(Locator.text(`Couldn't read this folder just now. ${why}`)).toExist()
			yield* page.expect(HtmlLocator.label("Search for text in the files")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(failing(why)), Effect.runPromise)
	})
})

describe("a file changed by its person", () => {
	const Changing = stageOf("machine", true)
	const [ONE, TWO, THREE] = ["1".repeat(64), "2".repeat(64), "3".repeat(64)] as const
	const textOf = (text: string, version: string) =>
		({ _tag: "Text", path: "/a.txt", size: text.length, text, version }) as const
	const box = HtmlLocator.role("textbox", { name: "The text of /a.txt" })
	const button = (name: string) => HtmlLocator.role("button", { name })

	/** The panel with one file, and what each save of it answers. */
	const saving = (
		read: FileRead,
		answers: ReadonlyArray<FileSaved | string | Effect.Effect<FileSaved>>,
	) => {
		const sent: Array<readonly [string, string]> = []
		const files = host({ "/": folder([{ name: "a.txt" }]) }, { "/a.txt": read })
		const layer = Layer.merge(
			files.layer,
			SaveFile.toLayer(({ was, text }) =>
				Effect.suspend(() => {
					sent.push([was, text])
					const answer = answers[sent.length - 1]
					if (Effect.isEffect(answer)) {
						return answer
					}
					return answer === undefined || typeof answer === "string"
						? Effect.fail(answer ?? "asked too often")
						: Effect.succeed(answer)
				}),
			),
		)
		return { sent, layer }
	}

	it("restores the original spaces when a selected line is indented and outdented", async () => {
		const text = "hello\n  world\n"
		const { layer } = saving(textOf(text, ONE), [])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Changing, {})
			yield* page.click(entry("a.txt"))
			yield* page.click(button("Edit"))
			yield* page.keydown(box, "Tab", { selectionStart: 6, selectionEnd: 14 })
			yield* page.expect(box).toHaveValue("hello\n    world\n")
			yield* page.keydown(box, "Tab", { shift: true, selectionStart: 8, selectionEnd: 16 })
			yield* page.expect(box).toHaveValue(text)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is saved over the version it was opened at, with its own line ends", async () => {
		const { sent, layer } = saving(textOf("one\r\n", ONE), [
			"Its agent is at work.",
			{ _tag: "Saved", version: TWO },
			{ _tag: "Saved", version: THREE },
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Changing, {})
			yield* page.click(entry("a.txt"))
			yield* page.click(button("Edit"))
			yield* page.expect(box).toBeFocused()
			yield* page.type(box, "two\n")
			yield* page.click(button("Save"))
			yield* page.expect(Locator.text("Its agent is at work.")).toExist()
			yield* page.keydown(box, "s", { meta: true })
			yield* page.expect(button("Close")).toExist()
			yield* page.type(box, "three\n")
			yield* page.click(button("Save"))
			yield* page.click(button("Close"))
			yield* page.expect(button("Back to the folder")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(sent, [
			[ONE, "two\r\n"],
			[ONE, "two\r\n"],
			[TWO, "three\r\n"],
		])
	})

	it("that its agent changed meanwhile shows both, and is written over only when they say so", async () => {
		const { sent, layer } = saving(textOf("one", ONE), [
			{ _tag: "Changed", read: textOf("theirs", TWO) },
			{ _tag: "Saved", version: THREE },
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Changing, {})
			yield* page.click(entry("a.txt"))
			yield* page.click(button("Edit"))
			yield* page.type(box, "mine")
			yield* page.click(button("Save"))
			yield* page.expect(HtmlLocator.role("group", { name: "Two versions" })).toExist()
			assert.strictEqual(sent.length, 1)
			yield* page.click(button("Keep mine"))
			yield* page.expect(box).toBeFocused()
			yield* page.expect(button("Close")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(sent, [
			[ONE, "mine"],
			[TWO, "mine"],
		])
	})

	// the machine wrote it and its answer was lost: pressed again, the page said the file had changed
	// there, and showed its person their own words as someone else's
	it("whose saved answer was lost is saved again over their own words, not asked about", async () => {
		const { sent, layer } = saving(textOf("one", ONE), [
			"Couldn't reach the server.",
			{ _tag: "Changed", read: textOf("two", TWO) },
			{ _tag: "Saved", version: THREE },
			"Couldn't reach the server.",
			{ _tag: "Changed", read: textOf("four", ONE) },
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Changing, {})
			yield* page.click(entry("a.txt"))
			yield* page.click(button("Edit"))
			yield* page.type(box, "two")
			yield* page.click(button("Save"))
			// typed on before it is pressed again
			yield* page.type(box, "three")
			yield* page.click(button("Save"))
			yield* page.expect(button("Close")).toExist()
			// and the very same words again
			yield* page.type(box, "four")
			yield* page.click(button("Save"))
			yield* page.click(button("Save"))
			yield* page.expect(HtmlLocator.role("group", { name: "Two versions" })).toBeAbsent()
			yield* page.expect(button("Close")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(sent, [
			[ONE, "two"],
			[ONE, "three"],
			[TWO, "three"],
			[THREE, "four"],
			[THREE, "four"],
		])
	})

	it.each(["Take theirs", "Keep mine"])(
		"asks again after %s if the agent reverts to an earlier save whose reply was lost",
		async (choice) => {
			const { sent, layer } = saving(textOf("one", ONE), [
				"Couldn't reach the server.",
				{ _tag: "Changed", read: textOf("agent edit", THREE) },
				{ _tag: "Changed", read: textOf("two", TWO) },
			])
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Changing, {})
				yield* page.click(entry("a.txt"))
				yield* page.click(button("Edit"))
				yield* page.type(box, "two")
				yield* page.click(button("Save"))
				yield* page.type(box, "draft")
				yield* page.click(button("Save"))
				yield* page.click(button(choice))
				if (choice === "Take theirs") {
					yield* page.expect(box).toHaveValue("agent edit")
					yield* page.type(box, "draft")
					yield* page.click(button("Save"))
				}
				assert.deepStrictEqual(sent, [
					[ONE, "two"],
					[ONE, "draft"],
					[THREE, "draft"],
				])
				yield* page.expect(HtmlLocator.role("group", { name: "Two versions" })).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		},
	)

	it("retries only the submitted text and leaves later typing for the next Save", async () => {
		const held = Deferred.makeUnsafe<FileSaved>()
		const { sent, layer } = saving(textOf("one\r\n", ONE), [
			"Couldn't reach the server.",
			Deferred.await(held),
			{ _tag: "Saved", version: THREE },
			{ _tag: "Saved", version: ONE },
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Changing, {})
			yield* page.click(entry("a.txt"))
			yield* page.click(button("Edit"))
			yield* page.type(box, "two")
			yield* page.click(button("Save"))
			yield* page.type(box, "three\n")
			yield* page.click(button("Save"))
			yield* page.type(box, "unfinished\n")
			yield* Deferred.succeed(held, { _tag: "Changed", read: textOf("two", TWO) })
			yield* TestHost.settle
			assert.deepStrictEqual(sent, [
				[ONE, "two"],
				[ONE, "three\r\n"],
				[TWO, "three\r\n"],
			])
			yield* page.expect(box).toHaveValue("unfinished\n")
			yield* page.expect(button("Discard")).toExist()
			yield* page.click(button("Save"))
			assert.deepStrictEqual(sent[3], [THREE, "unfinished\r\n"])
			yield* page.expect(button("Close")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("asks before retrying over a file with different line endings from the lost save", async () => {
		const { sent, layer } = saving(textOf("one\r\n", ONE), [
			"Couldn't reach the server.",
			{ _tag: "Changed", read: textOf("two\n", TWO) },
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Changing, {})
			yield* page.click(entry("a.txt"))
			yield* page.click(button("Edit"))
			yield* page.type(box, "two\n")
			yield* page.click(button("Save"))
			yield* page.type(box, "three\n")
			yield* page.click(button("Save"))
			assert.strictEqual(sent.length, 2)
			yield* page.expect(HtmlLocator.role("group", { name: "Two versions" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is offered only where it can be saved whole", async () => {
		const says = (read: FileRead, words: string) =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Changing, {})
				yield* page.click(entry("a.txt"))
				yield* page.expect(Locator.text(words)).toExist()
				yield* page.expect(button("Edit")).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(saving(read, []).layer), Effect.runPromise)
		await says(
			{ _tag: "Text", path: "/a.txt", size: 3, text: "one" },
			"Update the connector on your machine to change files here.",
		)
		await says(
			textOf("a\r\nb\n", ONE),
			"Its lines end in more than one way, so changing it here would change every line. Open it on your machine.",
		)
	})
})

it("names a file of one of several repositories by the folder the session has it in, typed or not", () => {
	const read = (query: string, paths: ReadonlyArray<string>) =>
		AsyncResult.success({ id: "p1", machine: "m1", query, paths })
	const named = (typed: string, folder: string | null) =>
		localNames([], typed, "p1", "m1", read(askedIn(folder, typed), ["src/login.ts"]), folder).map(
			({ text }) => text,
		)
	assert.deepStrictEqual(named("login", null), ["src/login.ts"])
	assert.deepStrictEqual(named("login", "web"), ["web/src/login.ts"])
	assert.deepStrictEqual(named("Web/src", "web"), ["web/src/login.ts"])
	assert.isEmpty(named("api/src", "web"))
})
