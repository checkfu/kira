import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { refusal } from "@kira/board/Refused"
import { describe, it } from "vitest"
import { PauseAutomations } from "../src/Kira.ts"
import { Workspace } from "../src/settings/Workspace.ts"

// The Workspace section of Settings: its pause switch for every automation.

const asked = Command.match({ onSuccess: () => null, onFailure: () => null })
const scene = (
	work: (s: Effect.Success<ReturnType<typeof HtmlScene.make<typeof Workspace>>>) => void,
) => Effect.runSync(Effect.scoped(Effect.map(HtmlScene.make(Workspace, {}), work)))

describe("settings: workspace", () => {
	it("pauses every automation from its switch, and says why when the board refuses", () => {
		scene((s) => {
			s.loaded("me", { email: "ada@example.com", name: "Ada", prefix: "KIR" })
				.loaded("directory", [])
				.loaded("paused", { paused: false, by: null, at: null, stopped: 0 })
				.expect(
					Locator.text(
						"Nothing starts, runs going stop, and queued runs wait. No automation is turned off.",
					),
				)
				.toExist()
				.click(HtmlLocator.label("Pause automations"))
				.expectExact(PauseAutomations.make({ paused: true }).pipe(asked))
				.fail(PauseAutomations, refusal("PeopleOnly"))
				.expect(Locator.text("Only a person can do this, not an agent."))
				.toExist()
		})
	})
	it("names no workspace name nobody was asked for: only the prefix, which the first person picked", () => {
		scene((s) => {
			s.loaded("me", { email: "ada@example.com", name: "Ada", prefix: "KIR" })
				.loaded("directory", [])
				.loaded("paused", { paused: false, by: null, at: null, stopped: 0 })
				.expect(Locator.text("Issue prefix"))
				.toExist()
				.expect(Locator.text("Name"))
				.toBeAbsent()
		})
	})
	it("says who paused them and how many runs it stopped", () => {
		scene((s) => {
			s.loaded("me", { email: "ada@example.com", name: "Ada", prefix: "KIR" })
				.loaded("directory", [])
				.loaded("paused", { paused: true, by: "ada@example.com", at: 1, stopped: 2 })
				.expect(
					Locator.text(
						"Paused by you. Queued runs wait until it is turned off. It stopped 2 runs.",
					),
				)
				.toExist()
		})
	})
})
