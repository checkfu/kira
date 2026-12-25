import { CodeHostFailed } from "@kira/wire/CodeApi"
import type { BotLibrary } from "@kira/board/BotLibrary"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { LibraryOf, LibraryPanel } from "../src/bots/Library.ts"
import { DropKeptFile } from "../src/bots/KeptFiles.ts"
import { BotLibraryOf, KeptFilesOf } from "../src/bots/LibraryReads.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// A bot's Library: what it saved for its person over their conversations, each a download with the
// run it came from; and what could not be read or saved, said rather than left out.

const HERE = "chat_00000001"
const MAX = "agent_max"
const EARLIER = "chat_00000002"

const Stage = Html.component({
	name: "LibraryStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				LibraryPanel(h, {
					key: "library",
					props: { of: LibraryOf.Chat({ chat: HERE, bot: MAX, turns: 1 }) },
				}),
		}),
})

const NONE: BotLibrary = { files: [], skipped: [], unread: [], gone: 0, next: null }
const answering = (read: (from: number) => Effect.Effect<BotLibrary, CodeHostFailed>) =>
	Layer.merge(
		world().layer,
		BotLibraryOf.toLayer(Effect.succeed(({ from }: { readonly from: number }) => read(from))),
	)

describe("a bot's Library", () => {
	it("lists each file with its download and its run, and goes on to earlier conversations", async () => {
		const asked: Array<number> = []
		const layer = answering((from) =>
			Effect.sync(() => {
				asked.push(from)
				return from === 0
					? {
							...NONE,
							files: [
								{
									chat: HERE,
									title: "Max",
									bot: MAX,
									id: "file_1",
									name: "report.csv",
									size: 2048,
									turn: 3,
									at: 2,
								},
							],
							next: 10,
						}
					: {
							...NONE,
							files: [
								{
									chat: EARLIER,
									title: "Plans",
									bot: MAX,
									id: "file_2",
									name: "plan.md",
									size: 12,
									turn: 1,
									at: 1,
								},
							],
						}
			}),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: "Download report.csv, 2 KB" }))
				.toHaveAttribute("href", `/api/bots/chats/${HERE}/files/file_1`)
			yield* page.expect(HtmlLocator.role("link", { name: "this conversation" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Show earlier conversations" }))
			yield* page
				.expect(HtmlLocator.role("link", { name: "Download plan.md, 12 B" }))
				.toHaveAttribute("href", `/api/bots/chats/${EARLIER}/files/file_2`)
			yield* page.expect(HtmlLocator.role("link", { name: "Plans" })).toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Show earlier conversations" }))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(asked, [0, 10])
	})

	it("lists the files the bot keeps, and deletes one its person says to", async () => {
		const files = [
			{ id: "mem_1", path: "tools/sum.py", size: 8, at: 9 },
			{ id: "mem_2", path: "budget.csv", size: 2048, at: 9 },
		]
		const dropped: Array<string> = []
		const layer = Layer.mergeAll(
			answering(() => Effect.succeed(NONE)),
			KeptFilesOf.toLayer(
				Effect.succeed(({ bot }: { readonly bot: string }) =>
					Effect.sync(() => ({
						made: true,
						files: bot === MAX ? files.filter(({ id }) => !dropped.includes(id)) : [],
					})),
				),
			),
			DropKeptFile.toLayer(
				Effect.succeed(({ file }: { readonly file: string }) =>
					Effect.sync(() => {
						dropped.push(file)
						return { error: null }
					}),
				),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const sum = HtmlLocator.role("link", { name: "Download tools/sum.py, 8 B" })
			yield* page.expect(sum).toHaveAttribute("href", `/api/bots/${MAX}/kept/mem_1`)
			yield* page.click(HtmlLocator.role("button", { name: "Delete tools/sum.py" }))
			assert.deepStrictEqual(dropped, [])
			yield* page.click(HtmlLocator.role("button", { name: "Delete" }))
			yield* page.expect(sum).toBeAbsent()
			yield* page.expect(HtmlLocator.role("link", { name: "Download budget.csv, 2 KB" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(dropped, ["mem_1"])
	})

	it("says that the files a bot kept are gone once the agent service lost them", async () => {
		const layer = Layer.mergeAll(
			answering(() => Effect.succeed(NONE)),
			KeptFilesOf.toLayer(
				Effect.succeed(() => Effect.succeed({ made: true, lost: true as const, files: [] })),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page
				.expect(Locator.text("Any text files this bot kept for you are gone", { exact: false }))
				.toExist()
			yield* page
				.expect(Locator.text("Couldn't read the kept files", { exact: false }))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says once how many conversations are gone, and not that nothing was saved", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page
				.expect(Locator.text("no longer has 3 of these conversations", { exact: false }))
				.toExist()
			yield* page.expect(Locator.text("Nothing saved yet")).toBeAbsent()
			yield* page.expect(Locator.text("These conversations have no saved files.")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(answering(() => Effect.succeed({ ...NONE, gone: 3 }))),
			Effect.runPromise,
		)
	})

	it("says what could not be read or saved, and never that nothing was", async () => {
		const nothing = Locator.text("Nothing saved yet")
		const part = answering(() =>
			Effect.succeed({
				...NONE,
				unread: [{ chat: EARLIER, title: "Plans", bot: MAX, why: "starting up" }],
				skipped: [
					{ chat: HERE, title: "Max", bot: MAX, path: "film.mov", reason: "Too large.", turn: 2 },
				],
			}),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("could be listed. starting up", { exact: false })).toExist()
			yield* page.expect(Locator.text("film.mov")).toExist()
			yield* page.expect(nothing).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(part), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page
				.expect(Locator.text("Couldn't read the library just now. The server answered 502."))
				.toExist()
			yield* page.expect(nothing).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(
				answering(() => Effect.fail(new CodeHostFailed({ error: "The server answered 502." }))),
			),
			Effect.runPromise,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(nothing).toExist()
		}).pipe(Effect.scoped, Effect.provide(answering(() => Effect.succeed(NONE))), Effect.runPromise)
	})
})
