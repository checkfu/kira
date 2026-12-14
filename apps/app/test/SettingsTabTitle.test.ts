import { Head } from "effect/ui"
import { Story } from "effect/ui/testing"
import { describe, expect, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { settingsTitle } from "../src/Settings.ts"

// Settings is a dialog over the home list, with an address of its own. The tab says Settings and
// the section open, not the list behind it.

describe("settings: the tab's title", () => {
	it("names the section the address names, then Settings", () => {
		expect(settingsTitle("members")).toBe("Members · Settings")
		expect(settingsTitle("workspace")).toBe("General · Settings")
		expect(settingsTitle("mcp")).toBe("Connect an AI app · Settings")
	})

	it("names the first section for /settings and for a section it does not know", () => {
		expect(settingsTitle(null)).toBe("Appearance · Settings")
		expect(settingsTitle("no-such-section")).toBe("Appearance · Settings")
	})

	it("is what the list behind Settings says, in place of its own", () => {
		const list = { project: null, list: "all", layout: "list" } as const
		expect(Story.head(Story.start(IssuesPage, list).current)).toEqual([Head.title("Issues")])
		expect(
			Story.head(Story.start(IssuesPage, { ...list, over: settingsTitle("members") }).current),
		).toEqual([Head.title("Members · Settings")])
	})
})
