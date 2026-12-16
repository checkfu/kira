import { readFileSync } from "node:fs"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import type { HtmlHead } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { describe, expect, it } from "vitest"
import { PlaySessionSound } from "../src/Kira.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { SessionsMark, tabIcon } from "../src/SessionsMark.ts"
import { Notifications } from "../src/settings/Notifications.ts"
import { BEA, StageMessage, world } from "./world.ts"
import type { Seeded } from "./world.ts"

// The browser's tab says how the reader's own sessions stand, on every page: one mark while any
// needs them, another while any works. The sound is off until a person turns it on.

const ADA = "ada@example.com"

const ThePage = Html.component({
	name: "ThePage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	head: () => [Head.title("Board")],
	view: (h) => h.p.children("The board"),
})

/** The page inside the mark, read again as the workspace's pulse says. */
const Frame = Html.component({
	name: "Frame",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.div.children(
			LiveIssues(h, { key: "live" }),
			SessionsMark(h, { key: "mark", view: () => ThePage(h, { key: "page" }) }),
		),
})

/** A session of `owner`'s on the agents' host, its run started. */
const started = (board: Seeded, id: string, owner = BEA) => {
	const by = person(owner, 2)
	board.code.host({ id, title: id, project: null, prompt: id }, by, `k${id}`, null)
	board.code.attach(id, `run_${id}`, by, `a${id}`)
}

/** The sound, counted in place of played. */
const counted = () => {
	const plays = { count: 0 }
	return {
		plays,
		layer: PlaySessionSound.toLayer(
			Effect.succeed(() =>
				Effect.sync(() => {
					plays.count += 1
				}),
			),
		),
	}
}

const playing = (seed: (board: Seeded) => void) => {
	const { layer, board, pulse } = world(seed, ["sonnet"])
	const sound = counted()
	return {
		board,
		pulse,
		plays: sound.plays,
		layer: Layer.mergeAll(layer, TestClock.layer(), sound.layer),
	}
}

describe("the tab's mark", () => {
	const tabOf = (seed: (board: Seeded) => void) => {
		const { layer } = playing(seed)
		return Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Frame, {})
			const head = page.root.head<HtmlHead.HtmlHead>()
			return {
				title: head.title,
				icon: head.links.find((link) => link.attributes.rel === "icon")?.attributes.href,
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}

	it("says a session needs them, over one that works", async () => {
		const tab = await tabOf((board) => {
			started(board, "h1")
			started(board, "h2")
			board.code.stood("h1", "working", 3)
			board.code.stood("h2", "waiting", 3)
		})
		expect(tab).toEqual({ title: "● Board", icon: tabIcon("needs_you") })
	})

	it("says one works, by another mark", async () => {
		const tab = await tabOf((board) => {
			started(board, "h1")
			board.code.stood("h1", "working", 3)
		})
		expect(tab).toEqual({ title: "○ Board", icon: tabIcon("working") })
		expect(tabIcon("working")).not.toBe(tabIcon("needs_you"))
	})

	it("says nothing while theirs rest, nor for someone else's", async () => {
		const tab = await tabOf((board) => {
			board.people.invite(ADA, person(BEA, 1))
			board.people.join(ADA, "Ada", person(ADA, 1))
			started(board, "h1")
			board.code.stood("h1", "idle", 3)
			started(board, "h2", ADA)
			board.code.stood("h2", "waiting", 3)
		})
		expect(tab).toEqual({ title: "Board", icon: tabIcon("none") })
	})

	it("uses the same notebook favicon as the site, on cold load and after mount", () => {
		const compact = (svg: string) =>
			svg
				.replaceAll(/\s+/gu, " ")
				.replaceAll(/>\s+</gu, "><")
				.replaceAll(/\s+\/>/gu, "/>")
				.trim()
		const appIcon = readFileSync(new URL("../public/favicon.svg", import.meta.url), "utf8")
		const siteIcon = readFileSync(new URL("../../www/public/favicon.svg", import.meta.url), "utf8")
		expect(appIcon).toBe(siteIcon)
		const decoded = decodeURIComponent(tabIcon("none").replace(/^data:image\/svg\+xml,/u, ""))
		expect(compact(decoded)).toBe(compact(appIcon))

		const indexHtml = readFileSync(new URL("../index.html", import.meta.url), "utf8")
		expect(indexHtml).toContain(
			'<link rel="icon" type="image/svg+xml" href="/favicon.svg" data-eui />',
		)
	})
})

describe("the session sound", () => {
	const rereadBy = (pulse: ReturnType<typeof playing>["pulse"]) =>
		Effect.gen(function* () {
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
		})

	it("plays when a session asks and when it comes to rest, once each, not for what was there", async () => {
		const { board, layer, plays, pulse } = playing((made) => {
			made.notices.setSettings({ browser: true, sound: true }, person(BEA, 1))
			started(made, "h1")
			started(made, "h2")
			made.code.stood("h1", "working", 3)
			made.code.stood("h2", "waiting", 3)
		})
		await Effect.gen(function* () {
			yield* HtmlPlay.make(Frame, {})
			yield* TestHost.settle
			expect(plays.count).toBe(0)
			board.code.stood("h1", "waiting", 4)
			yield* rereadBy(pulse)
			expect(plays.count).toBe(1)
			board.code.stood("h1", "idle", 5)
			yield* rereadBy(pulse)
			expect(plays.count).toBe(2)
			// it rested already: ending says nothing new
			board.code.finished("h1", 6, "finished")
			yield* rereadBy(pulse)
			expect(plays.count).toBe(2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is off until they turn it on in their settings, and plays once as they do", async () => {
		const { board, layer, plays, pulse } = playing((made) => {
			started(made, "h1")
			made.code.stood("h1", "working", 3)
		})
		await Effect.gen(function* () {
			yield* HtmlPlay.make(Frame, {})
			yield* TestHost.settle
			board.code.stood("h1", "waiting", 4)
			yield* rereadBy(pulse)
			expect(plays.count).toBe(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Notifications, {})
			const sound = HtmlLocator.role("switch", { name: "Session sound" })
			yield* page.click(sound)
			expect(plays.count).toBe(1)
			expect(board.notices.settings(BEA)).toEqual({ browser: true, sound: true })
			yield* page.click(sound)
			expect(plays.count).toBe(1)
			expect(board.notices.settings(BEA)).toEqual({ browser: true, sound: false })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
