import { assert, describe, it } from "vitest"
import { AGENTS_SERVICE, pinCheck, pinWords, revisionAt } from "../src/AgentsPin.ts"
import evidence from "./fixtures/agents-contract.json" with { type: "json" }

const header = (value: string | null) => ({ headers: { get: () => value } })

describe("the agents' service kira is tested against", () => {
	it("identifies the release covered by the offline contract", ({ skip }) => {
		if (pinCheck(evidence.revision)._tag !== "Pinned") {
			skip(
				`No offline evidence for ${AGENTS_SERVICE.revision}. Tested ${evidence.release} at ${evidence.revision}.`,
			)
		}
		assert.strictEqual(evidence.release, AGENTS_SERVICE.release)
	})
	it("is the pinned release when it says that commit, as long or as short as it likes", () => {
		assert.deepStrictEqual(pinCheck(AGENTS_SERVICE.revision), { _tag: "Pinned" })
		assert.deepStrictEqual(pinCheck(`${AGENTS_SERVICE.revision}0123456789abcdef0123456789ab`), {
			_tag: "Pinned",
		})
		assert.deepStrictEqual(pinCheck(AGENTS_SERVICE.revision.slice(0, 7).toUpperCase()), {
			_tag: "Pinned",
		})
		assert.isUndefined(pinWords(pinCheck(AGENTS_SERVICE.revision)))
	})

	it("is another release when it says another commit, and the words name both", () => {
		const check = pinCheck("0123456789")
		assert.deepStrictEqual(check, { _tag: "Differs", reported: "0123456789" })
		const words = pinWords(check) ?? ""
		assert.include(words, "0123456789")
		assert.include(words, AGENTS_SERVICE.revision)
		assert.include(words, AGENTS_SERVICE.release)
	})

	it("is not taken for the pinned one by a few letters of it", () => {
		assert.strictEqual(pinCheck(AGENTS_SERVICE.revision.slice(0, 3))._tag, "Differs")
	})

	it("says it does not know when the service says no release, and names the pin", () => {
		for (const said of [null, undefined, "", "  "]) {
			assert.deepStrictEqual(pinCheck(said), { _tag: "Unsaid" })
		}
		assert.include(pinWords({ _tag: "Unsaid" }) ?? "", AGENTS_SERVICE.revision)
	})

	it("reads the revision from /health, and none from a service that cannot be reached", async () => {
		const asked: Array<string> = []
		const said = await revisionAt("https://agents.example/", (url) => {
			asked.push(url)
			return Promise.resolve(header("abc1234"))
		})
		assert.strictEqual(said, "abc1234")
		assert.deepStrictEqual(asked, ["https://agents.example/health"])
		assert.isNull(await revisionAt("https://agents.example", () => Promise.resolve(header(null))))
		assert.isNull(
			await revisionAt("https://agents.example", () => Promise.reject(new Error("down"))),
		)
	})
})
