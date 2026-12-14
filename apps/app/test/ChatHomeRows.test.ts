import { readFileSync } from "node:fs"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in a look across the apps: Chat's own page was a narrow centred column of rows shorter than
// every other list's, where the issues and the projects are full width at the list's row height.
// It is a list as theirs are: full width, each row one line at the theme's list row (the height
// the other lists are drawn at), the channel's mark and name, its words dimmed, its time at the end.

const source = readFileSync(new URL("../src/ChatPage.ts", import.meta.url), "utf8")
/** The style `name` in the file's `stylex.create`, as written over lines of its own. */
const style = (name: string) =>
	new RegExp(`^\\t${name}: \\{\\n([\\s\\S]*?)^\\t\\},?$`, "mu").exec(source)?.[1] ?? ""

const Home = Html.component({
	name: "Home",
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
							view: () => ChatPage(h, { key: "page", props: { id: null } }),
						}),
				}),
		}),
})

describe("Chat's own page", () => {
	it("draws each row at the list row height the other lists use, one line", () => {
		const row = style("row")
		assert.notEqual(row, "")
		assert.match(row, /minBlockSize: density\.listRow,/u)
		assert.match(row, /whiteSpace: "nowrap",/u)
	})

	it("is as wide as the page, not a narrow column", () => {
		assert.match(style("home"), /maxWidth: "none",/u)
		assert.match(source, /style: \[styles\.column, styles\.home\]/u)
	})

	it("lists a channel as one row: its mark and name, its words, then its time", async () => {
		const { layer } = world((board) => {
			board.channels.create(
				{ id: "c1", title: "general", description: "Anything at all" },
				person(BEA, 2),
				"c1",
			)
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Hi" },
				person(BEA, 3),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			// the wide page's own lists: a phone's page draws the sidebar's instead
			const lists = Locator.make("the page's lists", (root) =>
				Locator.elements(root).filter((node) => node.attrs?.["data-testid"] === "chat-lists"),
			)
			const channels = Locator.inside(lists, HtmlLocator.role("navigation", { name: "Channels" }))
			yield* page
				.expect(Locator.inside(channels, HtmlLocator.role("link")))
				.toHaveText(/^# ?general\s*Anything at all.* ago$/u)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
