import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { fullMoment } from "../src/Dates.ts"
import { Backup } from "../src/settings/Backup.ts"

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

describe("settings: backup", () => {
	it("says how much the database holds, and warns only once it is half full", () => {
		seen(12 * 1024 ** 2, "12 MB of 10.0 GB", "nothing more can be saved")
		seen(6 * GB, "6.0 GB of 10.0 GB. When it is full, nothing more can be saved", "12 MB")
		seen(null, "Download a backup", "Database")
	})

	it("distinguishes older records, unconfirmed copies and the last successful copy", () => {
		const backup = { at: 86_400_000, bytes: 4 * MB }
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Backup, {}), (s) => {
					const size = { bytes: null, files: null }
					s.loaded("size", { ...size, backup })
						.expect(Locator.text("Copy status is unknown for this backup."))
						.toExist()
						.loaded("size", { ...size, backup: { ...backup, secondAt: null } })
						.expect(Locator.text("No second copy has been confirmed."))
						.toExist()
						.loaded("size", { ...size, backup: { ...backup, secondAt: 1000 } })
						.expect(
							Locator.text("The latest backup’s second copy is unconfirmed.", { exact: false }),
						)
						.toExist()
						.expect(Locator.text(fullMoment(1000), { exact: false }))
						.toExist()
						.loaded("size", { ...size, backup: { ...backup, secondAt: backup.at } })
						.expect(Locator.text("The latest backup was copied to the second bucket."))
						.toExist()
						.expect(Locator.text("unconfirmed", { exact: false }))
						.toBeAbsent()
				}),
			),
		)
	})

	it("shows pending file checks separately from missing files", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Backup, {}), (s) => {
					const size = { bytes: null, backup: null }
					s.loaded("size", { ...size, files: { kept: 9, waiting: 3, missing: 2 } })
						.expect(Locator.text("3 pending", { exact: false }))
						.toExist()
						.expect(Locator.text("2 of the uploaded files", { exact: false }))
						.toExist()
						.loaded("size", { ...size, files: { kept: 14, waiting: 0, missing: 0 } })
						.expect(Locator.text("Pending file checks"))
						.toBeAbsent()
						.expect(Locator.text("Missing files"))
						.toBeAbsent()
				}),
			),
		)
	})

	it("says how large the last daily backup was", () => {
		seen(12 * MB, "None yet", "4 MB")
		seen(12 * MB, "4 MB", "None yet", { at: 1, bytes: 4 * MB })
	})
})
