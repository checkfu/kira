import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocPage } from "../src/DocPage.ts"
import { AttachFiles } from "../src/Kira.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A doc's icon and cover, set from its page on a real board in memory.

const TheDoc = Html.component({
	name: "TheDoc",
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
						Toaster(h, {
							children: [
								DocPage(h, { key: "page", props: { id: "doc_a", site: "https://kira.test" } }),
							],
						}),
				}),
		}),
})

const PICTURE = "pic_1"
const seeded = () =>
	world((made) => {
		made.docs.create({ id: "doc_a", title: "Plan", text: "First." }, person(BEA, 2), "k")
		made.files.begin(
			{ id: PICTURE, name: "sea.png", kind: "image/png", size: 10, digest: "a".repeat(64) },
			"blob",
			person(BEA, 3),
		)
		made.files.attach(PICTURE, "doc", "doc_a", person(BEA, 4), "f")
	})

const button = (name: string) => HtmlLocator.role("button", { name })
const heading = (name: string) => HtmlLocator.role("heading", { name })

describe("a doc's icon and cover", () => {
	it("an icon is picked over the title, named with the doc, and taken off again", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(heading("Plan")).toExist()
			yield* page.click(button("Add icon"))
			yield* page.click(button("rocket"))
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("doc_a")?.icon, "🚀")
			yield* page.expect(heading("🚀 Plan")).toExist()
			assert.strictEqual(page.root.head().title, "🚀 Plan")
			yield* page.expect(button("Add icon")).toBeAbsent()
			yield* page.click(button("Change icon"))
			yield* page.click(button("Remove icon"))
			yield* TestHost.settle
			assert.isNull(board.docs.get("doc_a")?.icon)
			yield* page.expect(button("Add icon")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("a cover is the doc's own stored picture, and can be taken off", async () => {
		const { board, layer } = seeded()
		const stores = AttachFiles.toLayer(
			Effect.succeed(({ files }) =>
				Effect.succeed(files.map(({ name, type }) => ({ id: PICTURE, name, type }))),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			const file = new File(["x"], "sea.png", { type: "image/png" })
			yield* page.change(HtmlLocator.label("Add cover"), { files: [file] })
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("doc_a")?.cover, PICTURE)
			yield* page.expect(HtmlLocator.label("Add cover")).toBeAbsent()
			yield* page.click(button("Remove cover"))
			yield* TestHost.settle
			assert.isNull(board.docs.get("doc_a")?.cover)
		}).pipe(Effect.scoped, Effect.provide([layer, stores]), Effect.runPromise)
	})

	it("an archived doc shows them and changes neither", async () => {
		const { board, layer } = seeded()
		board.docs.edit("doc_a", "icon", null, "🚀", person(BEA, 5), "i")
		board.docs.edit("doc_a", "cover", null, PICTURE, person(BEA, 6), "c")
		board.docs.edit("doc_a", "archived", false, true, person(BEA, 7), "a")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(heading("🚀 Plan")).toExist()
			yield* page.expect(button("Change icon")).toBeAbsent()
			yield* page.expect(button("Remove cover")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
