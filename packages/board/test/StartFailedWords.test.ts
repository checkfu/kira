import { assert, describe, it } from "vitest"
import { startFailedWords } from "../src/CodeSessionTypes.ts"

// KIR-754: what a person is told when a session did not start, word for word: each says what
// failed and the one thing to do

const on = { tool: "Claude Code", machine: "Studio" }
const THERE =
	"The kira connector's output on that machine says more. Fix it there, then start a new session."

describe("a session that did not start says why, and what to do", () => {
	it("on a machine that is too old, how to update its connector", () => {
		assert.strictEqual(
			startFailedWords("machine_too_old", on),
			"The connector on Studio is too old to run this. In its kira folder, run git pull and bun install, then start it again.",
		)
	})

	it("on a machine without the tool, or without the folder, to fix it there", () => {
		assert.strictEqual(
			startFailedWords("tool_missing", on),
			`Claude Code is not installed on Studio, or the connector there cannot find it. ${THERE}`,
		)
		assert.strictEqual(
			startFailedWords("folder_missing", on),
			`The folder this session was to start in is not there on Studio. ${THERE}`,
		)
		assert.strictEqual(
			startFailedWords("other", on),
			`Claude Code could not start on Studio. ${THERE}`,
		)
	})

	it("on the agent service, whether it refused, could not be reached or lost its settings", () => {
		assert.strictEqual(
			startFailedWords("refused", on),
			"The agent service wouldn't start this run. The model may not be available to your keys.",
		)
		assert.strictEqual(
			startFailedWords("refused", on, "No key."),
			"The agent service wouldn't start this run: No key.",
		)
		assert.strictEqual(
			startFailedWords("unreachable", on),
			"The agent service could not be reached. Try again in a moment.",
		)
		assert.strictEqual(
			startFailedWords("settings", on),
			"The project's environment or secrets aren't on the agent service any more, or its cloud environment can't be read. Check the project's settings, then try again.",
		)
		assert.strictEqual(
			startFailedWords("asks", on),
			"The agent service can't stop to ask before commands or file changes. Start a new session that doesn't ask, or have the agent service updated.",
		)
		assert.strictEqual(
			startFailedWords("unknown", on),
			"The run didn't start. Try again, or start a new session.",
		)
	})
})
