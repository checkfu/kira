import { Effect } from "effect"
import { HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Backup } from "../src/settings/Backup.ts"

// The Backup section says how full the workspace's database is, and what happens at its limit.

const GB = 1024 ** 3
const seen = (bytes: number | null, there: string, absent: string) =>
	Effect.runSync(
		Effect.scoped(
			Effect.map(HtmlScene.make(Backup, {}), (s) => {
				s.loaded("size", { bytes })
					.expect(Locator.text("direct conversations you’re not part of", { exact: false }))
					.toExist()
					.expect(Locator.text("Uploaded files stay in R2", { exact: false }))
					.toExist()
					.expect(Locator.text("Everything the workspace holds", { exact: false }))
					.toBeAbsent()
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
})
