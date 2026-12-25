import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { refusal } from "@kira/board/Refused"
import { describe, it } from "vitest"
import { PauseAutomations, SetPrefix } from "../src/Kira.ts"
import { Workspace } from "../src/settings/Workspace.ts"

// The Workspace section of Settings: its pause switch for every automation.

const ada = (role: "owner" | "member") => ({
	email: "ada@example.com",
	name: "Ada",
	role,
	owner: role === "owner",
	joinedAt: 1,
	state: "active" as const,
	invitedBy: null,
	invitedAt: null,
})
const asked = Command.match({ onSuccess: () => null, onFailure: () => null })
const scene = (
	work: (s: Effect.Success<ReturnType<typeof HtmlScene.make<typeof Workspace>>>) => void,
) => Effect.runSync(Effect.scoped(Effect.map(HtmlScene.make(Workspace, {}), work)))

describe("settings: workspace", () => {
	it("pauses every automation from its switch, and says why when the board refuses", () => {
		scene((s) => {
			s.loaded("me", { email: "ada@example.com", name: "Ada", prefix: "KIR" })
				.loaded("directory", [])
				.loaded("paused", { _tag: "Running" })
				.loaded("prefix", { prefix: "KIR", next: 13, former: [] })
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
	it("names no workspace name nobody was asked for: only the prefix", () => {
		scene((s) => {
			s.loaded("me", { email: "ada@example.com", name: "Ada", prefix: "KIR" })
				.loaded("directory", [])
				.loaded("paused", { _tag: "Running" })
				.loaded("prefix", { prefix: "KIR", next: 13, former: [] })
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
				.loaded("paused", { _tag: "Paused", by: "ada@example.com", at: 1, stopped: 2 })
				.loaded("prefix", { prefix: "KIR", next: 13, former: [] })
				.expect(
					Locator.text(
						"Paused by you. Queued runs wait until it is turned off. It stopped 2 runs.",
					),
				)
				.toExist()
		})
	})

	describe("the issue prefix", () => {
		const field = HtmlLocator.label("Issue prefix")
		const loaded = (s: Parameters<Parameters<typeof scene>[0]>[0]) =>
			s
				.loaded("me", { email: "ada@example.com", name: "Ada", prefix: "KIR" })
				.loaded("directory", [ada("owner")])
				.loaded("paused", { _tag: "Running" })
				.loaded("prefix", { prefix: "KIR", next: 13, former: [] })

		it("is read and not changed by a member who isn't an admin", () => {
			scene((s) => {
				loaded(s)
					.loaded("directory", [ada("member")])
					.expect(field)
					.toBeAbsent()
					.expect(Locator.text("KIR"))
					.toExist()
			})
		})

		it("is a field that says what the next issue will be called and that old links keep working", () => {
			scene((s) => {
				loaded(s)
					.expect(field)
					.toHaveValue("KIR")
					.expect(
						Locator.text(
							"Before each issue's number, as in KIR-12. The next issue will be called KIR-13. Changing it renames every issue, and links with an old prefix keep working.",
						),
					)
					.toExist()
					// what is typed shows in the name of the next issue, before it is saved
					.type(field, "acme")
					.expect(Locator.text("The next issue will be called ACME-13.", { exact: false }))
					.toExist()
			})
		})

		it("sends capitals on Enter, and the answer shows them as saved", () => {
			scene((s) => {
				loaded(s)
					.type(field, "acme1")
					.submit(field)
					.expectExact(SetPrefix.make({ to: "ACME", was: "KIR" }).pipe(asked))
					.resolve(SetPrefix, { prefix: "ACME", next: 13, former: ["KIR"] })
					.loaded("me", { email: "ada@example.com", name: "Ada", prefix: "ACME" })
					.loaded("prefix", { prefix: "ACME", next: 13, former: ["KIR"] })
					.expect(field)
					.toHaveValue("ACME")
					.expect(Locator.text("links with KIR keep working", { exact: false }))
					.toExist()
			})
		})

		it("sends nothing for an empty field or the same prefix, and says the board's refusal under it", () => {
			scene((s) => {
				loaded(s)
					.type(field, "")
					.submit(field)
					.expectNone()
					.expect(field)
					.toHaveValue("KIR")
					.type(field, "KIR")
					.blur(field)
					.expectNone()
					.type(field, "ENG")
					.submit(field)
					.expectExact(SetPrefix.make({ to: "ENG", was: "KIR" }).pipe(asked))
					.fail(SetPrefix, refusal("Changed"))
					.expect(field)
					.toHaveValue("ENG")
			})
		})
	})
})
