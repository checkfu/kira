import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on the stage: someone named first in a comment on an issue, then assigned it to them. The
// Assigned tab said "Nothing needs you": a tab went by the notice's strongest reason (the
// mention), so an issue assigned to you was in Mentions only.

const ADA = "ada@example.com"

const inboxShowing = (shows: "mentions" | "assigned") =>
	Html.component({
		name: "TheInbox",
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
								view: () => InboxNotices(h, { key: "inbox", props: { shows, open: null } }),
							}),
					}),
			}),
	})

/** Ada names Bea in a comment on her issue, then assigns it to her: one notice, two reasons. */
const seeded = () =>
	world((board) => {
		board.people.invite(ADA, person(BEA, 2))
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.issues.file({ id: "t", title: "Fix the sign-in page" }, person(ADA, 3), "t")
		board.messages.post(
			{ id: "m1", homeType: "issue", home: "t", body: `@${BEA} can you look` },
			person(ADA, 4),
			"m1",
		)
		board.issues.edit("t", "assignee", null, BEA, person(ADA, 5), "t-assignee")
	})

const row = HtmlLocator.role("link", { name: /Fix the sign-in page/u })

describe("the inbox's tabs", () => {
	for (const shows of ["mentions", "assigned"] as const) {
		it(`list a notice in ${shows} whenever it has that reason, not only when it is the strongest`, async () => {
			const { layer } = seeded()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(inboxShowing(shows), {})
				yield* page.expect(row).toHaveCount(1)
			}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		})
	}
})
