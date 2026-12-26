import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { it } from "vitest"
import { Activity } from "../src/ui/uicontext/components/Activity.ts"
import { RecordList } from "../src/ui/uicontext/components/RecordList.ts"

it("names the loading status for each list before its rows arrive", async () => {
	await Effect.gen(function* () {
		const list = yield* HtmlPlay.make(RecordList, {
			label: "Views",
			loading: true,
			records: [],
			fields: [],
			ownKeys: undefined,
		})
		yield* list.expect(HtmlLocator.role("status", { name: "Views" })).toExist()
		const feed = yield* HtmlPlay.make(Activity, {
			label: "Activity",
			loading: true,
			entries: [],
		})
		yield* feed.expect(HtmlLocator.role("status", { name: "Activity" })).toExist()
	}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
})
