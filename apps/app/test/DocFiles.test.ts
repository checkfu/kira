import { makeDoor } from "@kira/board/Door"
import type { DoorCall } from "@kira/board/Door"
import { person } from "@kira/board/Values"
import { Refused } from "@kira/board/Refused"
import { Effect, Stream } from "effect"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it, vi } from "vitest"
import { DocBodyMessage } from "../src/doc/Body.ts"
import { fileLine } from "../src/doc/Pictures.ts"
import { withCards, withoutCards } from "../src/DocCards.ts"
import { StoreFile } from "../src/Kira.ts"
import type { Storing } from "../src/kira/Messages.ts"
import { fileEmbed, fromMarkdown, toMarkdown } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { AttachEditor } from "../src/ui/uicontext/components/EditorMount.ts"
import { withOutside } from "./outside.ts"
import { heldOf, typing } from "./docCase.ts"
import { BEA, world } from "./world.ts"

// A file that is not a picture, dropped in a doc: stored with the doc's files, kept in the text
// as a line that links to it, and drawn as its card.

const MINE = `file_${"a".repeat(32)}`
const OTHER = `file_${"b".repeat(32)}`
const LINE = `[report.pdf](/api/files/${MINE})`

const card: Block = {
	id: "up",
	type: "embed",
	content: [],
	embed: fileEmbed({ name: "report.pdf", size: 2048, type: "application/pdf" }, "blob:local"),
}

const sending = (loaded: number) => ({ _tag: "Sending" as const, loaded })
const STORED = { _tag: "Stored" as const, id: MINE }

/** A message sent, then everything it starts, with the waits between a file's tries. */
const sentTo = (send: () => void) =>
	Effect.gen(function* () {
		send()
		yield* TestHost.settle
		yield* TestClock.adjust("8 seconds")
		yield* TestHost.settle
	})

type Sent = ReturnType<typeof sentTo>

/** A doc with the card of a file on its way up put in it. `tries` is what each try of it answers. */
const dropped = <A>(
	tries: ReadonlyArray<Stream.Stream<typeof Storing.Type, Refused>>,
	then: (page: {
		readonly send: (message: typeof DocBodyMessage.Type) => Sent
		/** a message sent and what it starts settled, with no clock moved: what is seen at once */
		readonly now: (
			message: typeof DocBodyMessage.Type,
		) => Effect.Effect<void, Effect.Error<Sent>, TestHost.TestHost>
		/** the blocks the page holds now */
		readonly blocks: () => ReadonlyArray<Block>
		/** the move away the page is holding, if any */
		readonly leaving: () => Router.Attempt | null | undefined
		readonly seen: () => {
			readonly at: ReadonlyArray<unknown> | undefined
			readonly cards: number
			readonly text: string | undefined
			readonly error: string | null | undefined
		}
	}) => Effect.Effect<A, Effect.Error<Sent>, TestHost.TestHost | Router.Router>,
) => {
	const { board, layer } = world((made) => {
		made.docs.create({ id: "d", title: "Plan", text: "Before.\n" }, person(BEA, 2), "k")
	})
	let tried = 0
	const answer = StoreFile.toLayer(() => {
		tried += 1
		return tries[tried - 1] ?? Stream.empty
	})
	return Effect.gen(function* () {
		const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), -1, ""))
		const send = (message: typeof DocBodyMessage.Type) =>
			sentTo(() => {
				page.root.send(message)
			})
		page.root.send(
			DocBodyMessage.ChangedBlocks({ blocks: [...(page.root.model()?.blocks ?? []), card] }),
		)
		yield* send(
			DocBodyMessage.AddedFile({
				block: "up",
				name: "report.pdf",
				size: 2048,
				type: "application/pdf",
				preview: "blob:local",
			}),
		)
		return yield* then({
			send,
			now: (message) =>
				Effect.gen(function* () {
					page.root.send(message)
					yield* TestHost.settle
				}),
			blocks: () => page.root.model()?.blocks ?? [],
			leaving: () => page.root.model()?.leaving,
			seen: () => ({
				at: page.root.model()?.uploads.map((upload) => upload.at),
				cards: page.root.model()?.blocks.filter((block) => block.type === "embed").length ?? 0,
				text: board.docs.get("d")?.text,
				error: page.root.model()?.error,
			}),
		})
	}).pipe(
		Effect.scoped,
		Effect.provide([withOutside(layer), TestClock.layer(), answer]),
		Effect.runPromise,
	)
}

describe("a file in a doc", () => {
	it("is a line of the text that links to it, once stored", async () => {
		const done = await dropped([Stream.make(sending(1024), STORED)], ({ seen }) =>
			Effect.sync(seen),
		)
		assert.deepStrictEqual(done, {
			at: [],
			cards: 0,
			text: `Before.\n\n${LINE}\n`,
			error: null,
		})
	})

	it("says how much of it has gone up, and nothing of it is in the text till it is stored", async () => {
		const going = Stream.concat(Stream.make(sending(512), sending(1024)), Stream.never)
		const done = await dropped([going], ({ seen }) => Effect.sync(seen))
		assert.deepStrictEqual(done, {
			at: [sending(1024)],
			cards: 1,
			text: "Before.\n",
			error: null,
		})
	})

	it("that could not be stored keeps its card, which says why and sends it again", async () => {
		const refused = Stream.concat(
			Stream.make(sending(512)),
			Stream.fail(new Refused({ tag: "BadInput", message: "report.pdf couldn't be sent." })),
		)
		await dropped([refused, Stream.make(STORED)], ({ send, seen }) =>
			Effect.gen(function* () {
				assert.deepStrictEqual(seen(), {
					at: [{ _tag: "Stopped", reason: "report.pdf couldn't be sent." }],
					cards: 1,
					text: "Before.\n",
					error: null,
				})
				yield* send(DocBodyMessage.RetriedFile({ block: "up" }))
				assert.strictEqual(seen().text, `Before.\n\n${LINE}\n`)
				assert.deepStrictEqual(seen().at, [])
			}),
		)
	})

	it("stops being sent when it is canceled", async () => {
		let stopped = false
		const going = Stream.concat(Stream.make(sending(512)), Stream.never).pipe(
			Stream.ensuring(
				Effect.sync(() => {
					stopped = true
				}),
			),
		)
		await dropped([going], ({ send, seen }) =>
			Effect.gen(function* () {
				assert.isFalse(stopped)
				yield* send(DocBodyMessage.CanceledFile({ block: "up" }))
				assert.isTrue(stopped)
				assert.deepStrictEqual(seen().at, [{ _tag: "Stopped", reason: "Canceled" }])
				assert.strictEqual(seen().text, "Before.\n")
			}),
		)
	})

	it("holds a move away to another page while it is still on its way up, and lets it go when it is canceled", async () => {
		const going = Stream.concat(Stream.make(sending(512)), Stream.never)
		await dropped([going], ({ now, seen, leaving, blocks }) =>
			Effect.gen(function* () {
				const router = yield* Router.Router
				const before = router.location().url
				// words typed beside the file, not saved yet: what the move would wait on too
				yield* now(
					DocBodyMessage.ChangedBlocks({
						blocks: [
							{ id: "typed", type: "paragraph", content: [{ text: "Typed." }] },
							...blocks(),
						],
					}),
				)
				// the reader moves on while the file goes up: the move is held, and says why
				yield* router.navigate("/docs")
				yield* TestHost.settle
				assert.strictEqual(router.location().url, before)
				assert.isNotNull(leaving() ?? null)
				assert.match(seen().error ?? "", /uploading/u)
				// canceled: nothing is uploading, so the move goes on by itself, and nothing says otherwise
				yield* now(DocBodyMessage.CanceledFile({ block: "up" }))
				assert.strictEqual(leaving(), null)
				assert.strictEqual(router.location().url, "/docs")
				assert.notMatch(seen().error ?? "", /uploading/u)
			}),
		)
	})

	it("is asked for from the / menu: the words asked with go, and no card comes until one is picked", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "d", title: "Plan", text: "Before.\n" }, person(BEA, 2), "k")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), -1, ""))
			const asking: ReadonlyArray<Block> = [
				...(page.root.model()?.blocks ?? []),
				{ id: "two", type: "paragraph", content: [{ text: "/file" }] },
			]
			const end = { block: "two", offset: 5 }
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* page.mounted(AttachEditor, {
				_tag: "Edited",
				blocks: asking,
				selection: { anchor: end, focus: end },
				change: undefined,
			})
			yield* page.mounted(AttachEditor, {
				_tag: "Triggered",
				trigger: { kind: "slash", block: "two", from: 0, query: "file" },
			})
			yield* page.mounted(AttachEditor, { _tag: "PressedMenuKey", key: "Enter", blocks: asking })
			assert.deepStrictEqual(
				page.root
					.model()
					?.blocks.map((block) => [
						block.type,
						block.content.map((inline) => inline.text).join(""),
					]),
				[
					["paragraph", "Before."],
					["paragraph", ""],
				],
			)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is drawn as its card when it is the doc's own, and the text stays word for word", () => {
		const text = `${LINE}\n\nSee ${LINE}.\n\n[theirs](/api/files/${OTHER})\n`
		const blocks = fromMarkdown(text)
		const drawn = withCards(
			blocks,
			"https://kira.test",
			{
				issues: undefined,
				docs: undefined,
				files: new Map([[MINE, { name: "Q3 report.pdf", size: "2 KB" }]]),
			},
			String,
		)
		assert.deepStrictEqual(
			drawn.map((block) => [block.type, block.embed?.title, block.embed?.detail]),
			[
				["embed", "Q3 report.pdf", "2 KB"],
				["paragraph", undefined, undefined],
				["paragraph", undefined, undefined],
			],
		)
		assert.strictEqual(toMarkdown(withoutCards(drawn)), toMarkdown(blocks))
	})

	it("is read above its card when it is a PDF and the browser can, from the address that serves only PDFs", () => {
		const blocks = fromMarkdown(`${LINE}\n`)
		const embed = (pdf?: "page" | "card") =>
			withCards(
				blocks,
				"https://kira.test",
				{
					issues: undefined,
					docs: undefined,
					files: new Map([[MINE, { name: "report.pdf", size: "2 KB", ...(pdf && { pdf }) }]]),
				},
				String,
			)[0]?.embed
		const page = embed("page")
		assert.deepStrictEqual(
			[page?.kind, page?.media, page?.src, page?.href],
			["PDF", "pdf", `/api/files/${MINE}/pdf`, `/api/files/${MINE}`],
		)
		assert.deepStrictEqual(page?.actions, [
			{ id: "open", label: "Open" },
			{ id: "download", label: "Download" },
		])
		// a browser with no viewer: the card, and the same two things to do with it
		const alone = embed("card")
		assert.isUndefined(alone?.media)
		assert.deepStrictEqual(alone?.actions, page?.actions)
		// any other file is the card it was
		const other = embed()
		assert.deepStrictEqual(
			[other?.kind, other?.media, other?.actions],
			["File", undefined, undefined],
		)
	})

	it("is downloaded when its card is pressed: its address is no page of the app", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "d", title: "Plan", text: `${LINE}\n` }, person(BEA, 2), "k")
		})
		const pressed: Array<unknown> = []
		const link = {
			href: "",
			download: undefined as string | undefined,
			click() {
				pressed.push([this.href, this.download])
			},
		}
		vi.stubGlobal("document", { createElement: () => link })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), -1, ""))
			page.root.send(DocBodyMessage.Followed({ href: `/api/files/${MINE}` }))
			yield* TestHost.settle
		}).pipe(
			Effect.scoped,
			Effect.provide(withOutside(layer)),
			Effect.ensuring(
				Effect.sync(() => {
					vi.unstubAllGlobals()
				}),
			),
			Effect.runPromise,
		)
		assert.deepStrictEqual(pressed, [[`/api/files/${MINE}`, ""]])
	})

	// KIR-1099: a file an agent attached to a doc showed nowhere on its page
	it.each([
		["notes.txt", "notes.txt"],
		["__init__.py", String.raw`\_\_init\_\_.py`],
		["_final_ report.pdf", String.raw`\_final\_ report.pdf`],
		["A **very** good report.pdf", String.raw`A \*\*very\*\* good report.pdf`],
		["[Draft] 2026.pdf", String.raw`\[Draft\] 2026.pdf`],
	])("draws %s attached through the door as the same card as a drop", async (name, label) => {
		const BOT = `agent_${"c".repeat(32)}`
		const { board, layer } = world((made) => {
			made.docs.create({ id: "d", title: "Plan", text: "Before.\n" }, person(BEA, 2), "k")
			made.bots.connect(BOT, "Claude", person(BEA, 3), { trusted: true })
			const call: DoorCall = {
				actor: { by: BOT, kind: "agent", for: BEA, door: "mcp", at: 10 },
				link: (path) => `https://kira.test${path}`,
				newId: (type) => `${type}_1`,
			}
			made.files.begin(
				{
					id: MINE,
					name,
					kind: name.endsWith(".pdf") ? "application/pdf" : "text/plain",
					size: 2048,
					digest: "a".repeat(64),
				},
				`blob-${MINE}`,
				call.actor,
			)
			const door = makeDoor(made, false)
			door.act({ command: "AttachFile", input: { doc: "d", file: MINE }, key: "attach" }, call)
			const read = door.get({ doc: "d" }, call).doc
			assert.strictEqual(
				read?.blocks?.at(-1)?.markdown,
				`[${label}](https://kira.test/api/files/${MINE})`,
			)
			assert.strictEqual(read?.files?.[0]?.name, name)
		})

		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), -1, ""))
			yield* TestHost.settle
			yield* page.expect(Locator.text("2 KB")).toExist()
			yield* page.expect(Locator.text(name)).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		const line = `[${label}](/api/files/${MINE})`
		assert.strictEqual(toMarkdown(fileLine([card], card.id, { id: MINE, name })), line)
		assert.strictEqual(board.docs.get("d")?.text, `Before.\n\n${line}\n`)
	})
})
