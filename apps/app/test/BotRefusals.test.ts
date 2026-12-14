import { HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { describe, it } from "vitest"
import { Refused } from "../src/bots/Refused.ts"

// The Refused screen of the Bots app: what it says for what the board answers.

const start = () =>
	Effect.map(HtmlScene.make(Refused, {}), (s) => s.loaded("people", []).loaded("bots", []))
const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))

describe("bots: refused", () => {
	it("says so when nothing was refused", () => {
		scene((s) => {
			s.loaded("refusals", []).expect(Locator.text("Nothing has been refused.")).toExist()
		})
	})

	it("lists a refused command with why and what it was", () => {
		scene((s) => {
			s.loaded("refusals", [
				{
					seq: 1,
					at: 1,
					by: "ada@example.com",
					kind: "person",
					for: null,
					door: null,
					command: "IssueEdit",
					refused: "NotFound",
				},
			])
				.expect(Locator.text("That isn't here. It may have been removed."))
				.toExist()
				// the command in words, not as the board names it
				.expect(Locator.text("Changing an issue"))
				.toExist()
		})
	})

	it("says which command each refusal stopped, before why", () => {
		scene((s) => {
			const line = {
				at: 1,
				by: "ada@example.com",
				kind: "person" as const,
				for: null,
				door: null,
				refused: "BadInput" as const,
			}
			s.loaded("refusals", [
				{ ...line, seq: 2, command: "IssueSetStatus" },
				{ ...line, seq: 1, command: "BotWatchPause" },
			])
				// the door's command in the words a chat says it with, naming the field it changes
				.expect(Locator.text("Changing an issue's status"))
				.toExist()
				// any other command's name made into words
				.expect(Locator.text("Bot watch pause"))
				.toExist()
				.expect(Locator.text("That value can't be used here.", { exact: false }))
				.toHaveCount(2)
		})
	})
})
