import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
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

	it("says how large the last daily backup was", () => {
		seen(12 * MB, "None yet", "4 MB")
		seen(12 * MB, "4 MB", "None yet", { at: 1, bytes: 4 * MB })
	})
})
