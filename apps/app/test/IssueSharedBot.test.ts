import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sampleFilePicker } from "../src/ui/uicontext/components/FilePicker.core.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// An issue a shared bot filed reads as the teammate it acted for, via the bot: never as the
// bot's own person, who neither asked for it nor hears of it.

const TheIssue = Html.component({
	name: "TheIssue",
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
						ToastProvider(h, {
							props: {},
							view: () => IssuePage(h, { key: "page", props: { number: 1 } }),
						}),
				}),
		}),
})

const ADA = "ada@example.com"
const MAX = `agent_${"d".repeat(32)}`

describe("an issue a shared bot filed", () => {
	it("names the teammate it acted for, via the bot", async () => {
		const { layer } = world((board) => {
			board.people.invite(ADA, person(BEA, 2))
			board.people.join(ADA, "Ada", person(ADA, 2))
			board.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(ADA, 3),
				null,
			)
			board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
			board.hosted.edit(MAX, { shared: true }, person(ADA, 5))
			board.issues.file(
				{ id: "issue_a", title: "Shared bot check", status: "todo" },
				{ by: MAX, kind: "agent", for: BEA, door: "mcp", at: 6 },
				"k1",
			)
		})
		return Effect.gen(function* () {
			const router = yield* Router.Router
			yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "shared-bot-check" } }))
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Shared bot check")).toExist()
			yield* page.expect(Locator.text("created the issue")).toExist()
			yield* page.expect(Locator.text(" via Max")).toExist()
			yield* page.expect(Locator.text("Bea")).toExist()
			yield* page.expect(Locator.text("Ada")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
	})
})
