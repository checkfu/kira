import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { ChannelFiles } from "../src/ChannelFiles.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A channel's files, in one list from its header: what was sent there, who sent it.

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
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () => ChannelFiles(h, { key: "files", props: { channel: "c1" } }),
				}),
		}),
})

describe("a channel's files", () => {
	it("lists the files sent in that channel's messages, and not another's, each with its link", async () => {
		const { layer } = world((made) => {
			const bea = person(BEA, 2)
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			made.channels.create({ id: "c2", title: "random" }, bea, "c2")
			made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "The plan" }, bea, "m1")
			made.messages.post({ id: "m2", homeType: "channel", home: "c2", body: "Other" }, bea, "m2")
			for (const [id, name, message] of [
				["f1", "plan.pdf", "m1"],
				["f2", "elsewhere.png", "m2"],
			] as const) {
				made.files.begin(
					{
						id,
						name,
						kind: name.endsWith("pdf") ? "application/pdf" : "image/png",
						size: 2048,
						digest: id.repeat(32).slice(0, 64),
					},
					`blob-${id}`,
					bea,
				)
				made.files.attach(id, "message", message, bea, `attach-${id}`)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Files in this conversation" }))
			const list = HtmlLocator.role("list", { name: "Files sent here" })
			yield* page.expect(Locator.inside(list, Locator.text("plan.pdf"))).toExist()
			yield* page.expect(Locator.text("elsewhere.png")).toBeAbsent()
			yield* page
				.expect(Locator.inside(list, HtmlLocator.role("link")))
				.toHaveAttribute("href", "/api/files/f1")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN (KIR-1231): a file an agent sent was named by the agent's raw id; it is named as every
	// screen names what an agent does: its person, via the agent
	it("names who sent each file: a person by name, an agent as its person via it", async () => {
		const BOT = `agent_${"b".repeat(32)}`
		const { layer } = world((made) => {
			const bea = person(BEA, 2)
			made.bots.connect(BOT, "Claude", bea, { trusted: true })
			const bot = { by: BOT, kind: "agent", for: BEA, door: "mcp", at: 3 } as const
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			for (const [id, name, by] of [
				["f1", "mine.txt", bea],
				["f2", "theirs.txt", bot],
			] as const) {
				made.messages.post(
					{ id: `m-${id}`, homeType: "channel", home: "c1", body: name },
					by,
					`m-${id}`,
				)
				made.files.begin(
					{ id, name, kind: "text/plain", size: 16, digest: id.repeat(32).slice(0, 64) },
					`blob-${id}`,
					by,
				)
				made.files.attach(id, "message", `m-${id}`, by, `attach-${id}`)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Files in this conversation" }))
			const list = HtmlLocator.role("list", { name: "Files sent here" })
			yield* page.expect(Locator.inside(list, Locator.text("theirs.txt"))).toExist()
			yield* page
				.expect(Locator.inside(list, Locator.text("Bea via Claude", { exact: false })))
				.toExist()
			yield* page.expect(Locator.text("agent_", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
