import type { NewIssue } from "@kira/board/Issues"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, TestFiles } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { nothingChosen } from "../src/FilterBar.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

const TheList = Html.component({
	name: "TheList",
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
								IssuesPage(h, {
									key: "page",
									props: {
										project: "p1",
										list: "all",
										layout: "list",
										chosen: { ...nothingChosen, status: ["todo"] },
									},
								}),
							],
						}),
				}),
		}),
})

const bea = (at: number) => person(BEA, at)

describe("a list of issues downloaded as a sheet", () => {
	it("has every issue the list holds, past the page's own, by name, without the hidden properties", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Apollo" }, bea(2), "k-p")
			board.labels.create({ id: "label_1", name: "bug", color: "red" }, bea(2), "k-l")
			const file = (id: string, title: string, fields: Partial<NewIssue>) =>
				board.issues.file({ id, title, project: "p1", ...fields }, bea(3), `k-${id}`)
			file("first", "Ship it, now", {
				status: "todo",
				priority: "urgent",
				assignee: BEA,
				labels: ["label_1"],
				due: 20_261_230,
			})
			file("other", "Already done", { status: "done" })
			for (let n = 0; n < 220; n += 1) {
				file(`more_${n}`, `More ${n}`, { status: "todo", priority: "low" })
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page.click(HtmlLocator.role("button", { name: "Created" }))
			yield* page.click(HtmlLocator.role("button", { name: "Download as CSV" }))
			const [file] = yield* TestFiles.downloads
			assert.strictEqual(file?.name, "Apollo.csv")
			const text = file === undefined ? "" : yield* Effect.promise(() => file.text())
			const lines = text.trim().split("\r\n")
			assert.strictEqual(
				lines[0],
				"Key,Title,Status,Priority,Assignee,Bot,Project,Milestone,Cycle,Labels,Due date,Estimate,Parent",
			)
			assert.strictEqual(
				lines[1],
				'KIR-1,"Ship it, now",Todo,Urgent,Bea,,Apollo,,,bug,2026-12-30,,',
			)
			assert.lengthOf(lines, 222)
			assert.notInclude(text, "Already done")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestFiles.layer)), Effect.runPromise)
	})
})
