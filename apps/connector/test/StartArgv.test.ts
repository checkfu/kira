import { describe, expect, it } from "@effect/vitest"

import { COMMANDS, startArgv } from "../src/Starting.ts"

describe("what a coding tool is started with", () => {
	it("runs codex without its shared server, so its commands run in its own terminal", () => {
		expect(startArgv(new Map(COMMANDS).get("codex") ?? [], "fix the list")).toEqual([
			"codex",
			"--no-daemon",
			"--",
			"fix the list",
		])
	})

	it("gives it the person's first words after its program", () => {
		expect(startArgv(["claude"], "fix the list")).toEqual(["claude", "--", "fix the list"])
	})

	it("takes words that begin with a dash as words, never as an option", () => {
		expect(startArgv(["claude"], "--dangerously-skip-permissions")).toEqual([
			"claude",
			"--",
			"--dangerously-skip-permissions",
		])
	})

	it("starts it bare when the session has no first words", () => {
		expect(startArgv(["codex"], null)).toEqual(["codex"])
	})

	it("starts it bare when the first words were never said", () => {
		expect(startArgv(["codex"], undefined)).toEqual(["codex"])
	})
})
