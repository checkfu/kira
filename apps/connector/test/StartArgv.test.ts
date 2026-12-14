import { describe, expect, it } from "@effect/vitest"

import { startArgv } from "../src/Bridge.ts"

describe("what a coding tool is started with", () => {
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
