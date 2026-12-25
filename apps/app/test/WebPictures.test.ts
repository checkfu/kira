import { person } from "@kira/board/Values"
import { Effect, Layer, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { TestClock } from "effect/testing"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { withStored } from "../src/DescriptionBlocks.ts"
import { DescriptionOn } from "../src/DescriptionOn.ts"
import { DocBodyMessage } from "../src/doc/Body.ts"
import { IssueGet } from "../src/Kira.ts"
import { BringPictures, Brought } from "../src/kira/DesignPictures.ts"
import { fromMarkdown } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { filePickerLayer } from "../src/ui/uicontext/components/FilePicker.core.ts"
import { webPicturesPut, webPicturesTyped } from "../src/WebPictures.ts"
import { heldOf, typing } from "./docCase.ts"
import { withOutside } from "./outside.ts"
import { BEA, world } from "./world.ts"

// A picture a person puts into a doc or a description by its web address is brought in as a file of
// the record's, so it shows with nothing to press. One that was there before them is left alone.

const FILE = `file_${"a".repeat(32)}`
const CHART = "https://charts.example/a.png"
const GONE = "https://charts.example/gone.png"

/** Keeps each picture as the server would, but for one at an address with "gone". */
const keeps = (asked: Array<readonly [home: string, address: string]>) =>
	BringPictures.toLayer(
		Effect.succeed(({ id, homeType, pictures }) =>
			Effect.sync(() =>
				pictures.map((picture) => {
					const uri = "uri" in picture ? picture.uri : ""
					asked.push([`${homeType}:${id}`, uri])
					return uri.includes("gone")
						? Brought.Missed({ uri, reason: "It couldn't be read." })
						: Brought.Stored({ uri, name: picture.name, file: FILE, size: null })
				}),
			),
		),
	)

const picture = (id: string, src: string): Block => ({
	id,
	type: "image",
	content: [],
	image: { src },
})

describe("the pictures an edit put in", () => {
	it("are other sites' that weren't there before, each once", () => {
		const was = fromMarkdown(`![old](${CHART})`)
		const now = fromMarkdown(
			`![old](${CHART})\n\n![new](${GONE})\n\n![again](${GONE})\n\n![ours](/api/files/${FILE})`,
		)
		assert.deepStrictEqual(webPicturesPut(was, now), [GONE])
		assert.deepStrictEqual(webPicturesPut(now, now), [])
		assert.deepStrictEqual(webPicturesTyped("Words", `Words\n\n![new](${CHART})`), [CHART])
		assert.deepStrictEqual(webPicturesTyped("Words", `Words [a link](${CHART})`), [])
	})

	it("take their files' addresses in a text, and a link to the same address stays", () => {
		const text = `![a](${CHART}) [the page](${CHART}) ![b](${GONE})`
		assert.strictEqual(
			withStored(text, new Map([[CHART, FILE]])),
			`![a](/api/files/${FILE}) [the page](${CHART}) ![b](${GONE})`,
		)
	})
})

describe("a web picture put into a doc", () => {
	it("is kept as the doc's file, and one that can't be read stays its address", async () => {
		const asked: Array<readonly [string, string]> = []
		const { board, layer } = world((made) => {
			made.docs.create({ id: "d", title: "Plan", text: "Before.\n" }, person(BEA, 2), "k")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), -1, ""))
			page.root.send(
				DocBodyMessage.ChangedBlocks({
					blocks: [
						...(page.root.model()?.blocks ?? []),
						picture("one", CHART),
						picture("two", GONE),
					],
				}),
			)
			yield* TestHost.settle
			assert.deepStrictEqual(asked, [
				["doc:d", CHART],
				["doc:d", GONE],
			])
			assert.deepStrictEqual(
				page.root.model()?.blocks.flatMap((block) => block.image?.src ?? []),
				[`/api/files/${FILE}`, GONE],
			)
			// and the next edit asks for neither again
			page.root.send(
				DocBodyMessage.ChangedBlocks({ blocks: page.root.model()?.blocks.slice(1) ?? [] }),
			)
			yield* TestHost.settle
			assert.lengthOf(asked, 2)
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), keeps(asked)]),
			Effect.runPromise,
		)
	})
})

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ Noop: {} }),
	queries: { detail: { query: IssueGet, args: () => ({ number: 1 }) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		Option.match(AsyncResult.value(h.queries.detail), {
			onNone: () => h.div.children("Loading"),
			onSome: ({ issue }) =>
				h.div.children(
					DescriptionOn(h, {
						key: "description",
						props: { home: { _tag: "Issue", id: "i1", number: 1 }, text: issue.description },
					}),
				),
		}),
})

describe("a web picture put into a description", () => {
	it("is kept as the issue's file, and the text names that", async () => {
		const asked: Array<readonly [string, string]> = []
		const { board, layer } = world((made) => {
			made.issues.file({ id: "i1", title: "Fix login", description: "" }, person(BEA, 2), "i1")
		})
		const field = Locator.tag("textarea").pipe(
			Locator.and(Locator.attr("aria-label", "Description")),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.focus(field)
			yield* page.type(field, `![A chart](${CHART})`)
			yield* TestHost.settle
			yield* page.expect(field).toHaveValue(`![A chart](/api/files/${FILE})`)
			// whoever types on is still in the field
			yield* page.expect(field).toBeFocused()
			yield* page.blur(field)
			yield* TestClock.adjust("2 seconds")
			assert.deepStrictEqual(asked, [["issue:i1", CHART]])
			assert.strictEqual(board.issues.get("i1")?.description, `![A chart](/api/files/${FILE})`)
		}).pipe(
			Effect.scoped,
			Effect.provide([Layer.mergeAll(layer, filePickerLayer({}), TestClock.layer()), keeps(asked)]),
			Effect.runPromise,
		)
	})
})
