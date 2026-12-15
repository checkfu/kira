import { Effect } from "effect"
import { HtmlScene } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { ChatPage, ChatPageMessage } from "../src/ChatPage.ts"

// An open channel says it has been seen every few seconds while something in it is new. A tab
// behind another is not being read: with the watch still running there, its person never got an
// unread count, a mark in the sidebar or a notice for anything said in a channel they had open.
// So the watch runs only while the page is showing.

const WATCH = 'seen:"channel"'

// what the page reads is left on its way: these scenes are about when the watch runs, not what
// it finds (ChannelProject and DirectScreens hold what a watch marks)
const READS = ["channels", "projects", "threads", "messages", "bots", "people", "me"] as const

const scene = Effect.map(HtmlScene.make(ChatPage, { id: "c1" }), (s) =>
	READS.reduce((kept, read) => kept.keepPending(read), s),
)

describe("a channel's page, marking what is new as seen", () => {
	it("watches while the page is showing", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(scene, (s) => {
					s.subscription(WATCH, ChatPageMessage.Watched())
				}),
			),
		)
	})

	it("stops watching while the tab is behind another, and starts again when it comes back", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(scene, (s) => {
					s.visibility(false)
					// nothing marks the channel seen from behind another tab
					assert.throws(() => s.subscription(WATCH, ChatPageMessage.Watched()), /inactive/u)
					s.visibility(true).subscription(WATCH, ChatPageMessage.Watched())
				}),
			),
		)
	})
})
