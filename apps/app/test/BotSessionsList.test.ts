import type { Actor } from "@kira/board/Values"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Sessions } from "../src/bots/Sessions.ts"
import { EMPTY_BOTS, README_PART, readmeAt } from "../src/EmptyNext.ts"
import { NowProvider } from "../src/Now.ts"
import { botSessionHref } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN by the owner: Bots › Sessions was a centred column of two-line rows under a lede, unlike
// every other list. It is the list the others are: a row per bot's day, led by its face and who
// it worked for, its day, changes, what still stands, whether it was looked at, and what it read
// from outside, each in its own column; each row opens that day's changes.

const MAX = `agent_${"d".repeat(32)}`

const TheSessions = Html.component({
	name: "TheSessions",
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
					view: () => ToastProvider(h, { props: {}, view: () => Sessions(h, { key: "page" }) }),
				}),
		}),
})

/** Max, a bot of Bea's made in Kira, acting for her at `at`. */
const max = (at: number): Actor => ({ by: MAX, kind: "agent", for: BEA, door: "mcp", at })

const list = HtmlLocator.role("treegrid", { name: "Bots' sessions" })

describe("Bots › Sessions", () => {
	it("lists each bot's day in the list's own columns, each row opening that day's changes", async () => {
		const { board, layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
			made.issues.file({ id: "i1", title: "Fix the login" }, max(5), "k1")
			made.issues.file({ id: "i2", title: "Fix the logout" }, max(6), "k2")
		})
		const [day] = board.sessions.list(10)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheSessions, {})
			yield* page.expect(list).toExist()
			// the columns, named over the rows as the other lists name theirs
			for (const head of ["Session", "Day", "Changes", "Standing", "Reviewed", "Read outside"]) {
				yield* page.expect(Locator.text(head)).toExist()
			}
			// its face leads the row, before who it worked for
			yield* page.expect(Locator.inside(list, Locator.attr("data-state", "idle"))).toExist()
			const row = HtmlLocator.role("link", { name: /for Bea/u })
			yield* page.expect(row).toHaveAttribute("href", botSessionHref(MAX, day?.day ?? ""))
			yield* page.expect(Locator.inside(list, Locator.text("2 changes"))).toExist()
			yield* page.expect(Locator.inside(list, Locator.text("all kept"))).toExist()
			// not looked at yet: the dot, named
			yield* page.expect(Locator.inside(list, Locator.text("Reviewed: Not reviewed"))).toExist()
			// no lede over the list
			yield* page
				.expect(Locator.text("What each bot changed, a day at a time.", { exact: false }))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says so when no bot has changed anything, as the other lists say they are empty", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheSessions, {})
			yield* page.expect(Locator.text("No bot has changed anything yet")).toExist()
			yield* page
				.expect(Locator.text("What each bot changes shows here", { exact: false }))
				.toExist()
			// SEEN by a newcomer: nothing on the page to press, and the README says how bots are set up
			yield* page
				.expect(HtmlLocator.role("link", { name: EMPTY_BOTS.next }))
				.toHaveAttribute("href", readmeAt(README_PART.agentService))
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})
})
