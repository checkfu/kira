import { Option, Schema } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { KEYS_MOST, PreferencesChange } from "../src/Preferences.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const ada = person(ADA, 1000)

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	return made
}

describe("the keys a person changed", () => {
	it("refreshes other screens once per change without sharing personal choices", () => {
		const made = board()
		made.moved()
		const sound = () => made.notices.setSettings({ sound: true }, ada)
		const key = () => made.preferences.set({ keys: { "issue.status": "q" } }, ada)
		const theme = () =>
			made.preferences.set(
				{ theme: { on: true, background: "#101418", text: "#e6edf3", accent: "#8fb0ff" } },
				ada,
			)
		for (const save of [sound, key, theme]) {
			save()
			assert.isNotNull(made.moved())
			save()
			assert.isNull(made.moved())
		}
		assert.deepStrictEqual(made.notices.settings(BEN), { browser: true, sound: false })
		assert.deepStrictEqual(made.preferences.of(BEN), { keys: {} })
	})
	it("are theirs alone, kept as what differs, one at a time", () => {
		const { notices, preferences } = board()
		assert.deepStrictEqual(preferences.of(ADA), { keys: {} })
		preferences.set({ keys: { "issue.status": "q" } }, ada)
		preferences.set({ keys: { "move.next": "n" } }, ada)
		// another choice of theirs leaves them
		notices.setSettings({ browser: false }, ada)
		assert.deepStrictEqual(preferences.of(ADA), {
			keys: { "issue.status": "q", "move.next": "n" },
		})
		assert.deepStrictEqual(preferences.of(BEN), { keys: {} })
		// null is the app's own key again, so nothing is kept for it
		assert.deepStrictEqual(preferences.set({ keys: { "issue.status": null } }, ada), {
			keys: { "move.next": "n" },
		})
	})

	it("keep beside them a theme of the person's own, each left as it is when the other changes", () => {
		const { preferences } = board()
		const theme = { on: true, background: "#101418", text: "#e6edf3", accent: "#8fb0ff" }
		preferences.set({ keys: { "issue.status": "q" } }, ada)
		assert.deepStrictEqual(preferences.set({ theme }, ada), {
			keys: { "issue.status": "q" },
			theme,
		})
		assert.deepStrictEqual(preferences.set({ keys: { "issue.status": null } }, ada), {
			keys: {},
			theme,
		})
		assert.deepStrictEqual(preferences.of(BEN), { keys: {} })
	})

	it("take a theme's colors as hex alone, since they are written into the page's styles", () => {
		const change = Schema.decodeUnknownOption(PreferencesChange)
		const theme = { on: true, background: "#101418", text: "#e6edf3", accent: "#8fb0ff" }
		assert.isTrue(Option.isSome(change({ theme })))
		for (const accent of ["red", "#fff", "#8fb0ff;}", "url(https://example.com)", "#8FB0FF\n"]) {
			assert.isTrue(Option.isNone(change({ theme: { ...theme, accent } })), accent)
		}
	})

	it("are a bounded number", () => {
		const { preferences } = board()
		const many = Object.fromEntries(
			Array.from({ length: KEYS_MOST + 1 }, (_, index) => [`id-${index}`, "x"]),
		)
		let tag = "ran"
		try {
			preferences.set({ keys: many }, ada)
		} catch (error) {
			tag = isRefused(error) ? error.tag : String(error)
		}
		assert.strictEqual(tag, "TooMany")
		assert.deepStrictEqual(preferences.of(ADA), { keys: {} })
	})
})
