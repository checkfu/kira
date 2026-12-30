import { refusal } from "@kira/board/Refused"
import { Effect, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Backup } from "../src/settings/Backup.ts"
import { WorkspaceSizeOf } from "../src/Kira.ts"
import { Settings } from "../src/Settings.ts"
import { world } from "./world.ts"

// The Backup section says how full the workspace's database is, and what happens at its limit.

const MB = 1024 ** 2
const GB = 1024 ** 3
const seen = (
	bytes: number | null,
	there: string,
	absent: string,
	backup: { readonly at: number; readonly bytes: number } | null = null,
) =>
	Effect.runSync(
		Effect.scoped(
			Effect.map(HtmlScene.make(Backup, {}), (s) => {
				s.loaded("size", { bytes, backup, files: null })
					.expect(Locator.text("direct conversations you’re not part of", { exact: false }))
					.toExist()
					.expect(Locator.text("Uploaded files are not in it", { exact: false }))
					.toExist()
					.expect(Locator.text("Everything the workspace holds", { exact: false }))
					.toBeAbsent()
					// marked as a download, or the app's router takes the click for one of its own pages
					.expect(HtmlLocator.role("link", { name: "Download" }))
					.toHaveAttribute("download", "")
					.expect(HtmlLocator.role("link", { name: "Download all docs" }))
					.toHaveAttribute("download", "")
					.expect(Locator.text(there, { exact: false }))
					.toExist()
					.expect(Locator.text(absent, { exact: false }))
					.toBeAbsent()
			}),
		),
	)

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		ToastProvider(h, {
			props: {},
			view: () => Settings(h, { key: "settings", props: { at: null } }),
		}),
})

describe("settings: backup", () => {
	it("says how much the database holds, and warns only once it is half full", () => {
		seen(12 * 1024 ** 2, "12 MB of 10.0 GB", "nothing more can be saved")
		seen(6 * GB, "6.0 GB of 10.0 GB. When it is full, nothing more can be saved", "12 MB")
		seen(null, "Download a backup", "Database")
	})

	it("says how large the last daily backup was", () => {
		seen(12 * MB, "None yet", "4 MB")
		seen(12 * MB, "4 MB", "None yet", { at: 1, bytes: 4 * MB })
	})

	it("refreshes pending file checks only while Backup is open, stopping when they finish", async ({
		expect,
	}) => {
		const { layer } = world()
		let reads = 0
		let waiting = 2
		const size = WorkspaceSizeOf.toLayer(
			Effect.succeed(() =>
				Effect.suspend(() => {
					reads += 1
					return reads === 2
						? Effect.fail(refusal("Unavailable"))
						: Effect.succeed({
								bytes: null,
								backup: null,
								files: { kept: 0, waiting, missing: 2 - waiting },
							})
				}),
			),
		)
		const next = TestClock.adjust("15 seconds").pipe(Effect.andThen(TestHost.settle))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Settings" }))
			yield* page.click(HtmlLocator.role("button", { name: "Backup" }))
			yield* page.expect(Locator.text("Last daily backup")).toExist()
			expect(reads).toBe(1)
			yield* next
			yield* TestHost.setVisible(false)
			waiting = 1
			yield* next
			expect(reads).toBe(2)
			yield* TestHost.setVisible(true)
			yield* TestHost.settle
			yield* page.expect(Locator.text("1 of the uploaded files", { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Close settings" }))
			yield* next
			expect(reads).toBe(3)
			waiting = 0
			yield* page.click(HtmlLocator.role("button", { name: "Settings" }))
			yield* next
			yield* page.expect(Locator.text("2 of the uploaded files", { exact: false })).toExist()
			const done = reads
			yield* next
			yield* next
			expect(reads).toBe(done)
		}).pipe(Effect.scoped, Effect.provide([layer, size, TestClock.layer()]), Effect.runPromise)
	})
})
