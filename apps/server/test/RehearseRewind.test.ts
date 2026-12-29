import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { REWIND_KEY } from "../src/RewindRoute.ts"
import { keysIn } from "../tools/CfWorld.ts"
import { refusalFor, rehearse, slugOf, upgradeNoted } from "../tools/RehearseRewind.ts"
import type { Answer, RehearsalWorld } from "../tools/RehearseRewind.ts"

// KIR-539. The rehearsal, run against a stand-in stage that keeps its history and goes back in it.

const Strings = Schema.Record(Schema.String, Schema.String)

interface State {
	readonly issues: ReadonlyArray<{
		readonly key: string
		readonly title: string
		readonly archived: boolean
	}>
	readonly docs: ReadonlyArray<{ readonly id: string; readonly title: string }>
}

/** A stage with a clock, bookmarks of its states, and a bucket; `forgets` is one that rewinds nothing. */
const stage = (
	options: {
		readonly forgets?: boolean
		readonly noted?: ReadonlyArray<string>
		readonly missing?: Partial<Record<"issue" | "doc", Answer>>
	} = {},
) => {
	let clock = 1_000_000
	let state: State = { issues: [], docs: [] }

	const bookmarks = new Map<string, State>()
	const bucket = new Map<string, string>((options.noted ?? []).map((key) => [key, "x"]))
	const said: Array<string> = []
	const changed = (next: State) => {
		clock += 10
		state = next
	}
	const at = () => new Date(clock).toISOString()
	const ask = () => {
		const left = bucket.get(REWIND_KEY)
		if (left === undefined) {
			return { status: 404, text: "Nothing to rewind" }
		}
		bucket.delete(REWIND_KEY)
		if (left === JSON.stringify("checkpoint")) {
			const path = `bookmarks/${clock}-checkpoint.txt`
			bookmarks.set("before", state)
			bucket.set(path, "before")
			return { status: 200, text: path }
		}
		const request: { bookmark?: string } = JSON.parse(left)
		if (request.bookmark === undefined) {
			return { status: 502, text: "This database has no history." }
		}
		const target = bookmarks.get(request.bookmark)
		const note = `bookmarks/${clock}-before-rewind.txt`
		const undo = `mark-${bookmarks.size + 1}`
		bookmarks.set(undo, state)
		bucket.set(note, undo)
		if (!(options.forgets ?? false)) {
			state = target ?? { issues: [], docs: [] }
		}
		return {
			status: 200,
			text: `Rewinding. The bookmark that undoes it is in the bucket at ${note}.`,
		}
	}
	const world: RehearsalWorld = {
		put: (key, text) => {
			bucket.set(key, text)
			return Promise.resolve()
		},
		ask: () => Promise.resolve(ask()),
		pause: (ms) => {
			clock += ms
			return Promise.resolve()
		},
		say: (line) => void said.push(line),
		read: (key) => Promise.resolve(bucket.get(key) ?? ""),
		keys: (prefix) => Promise.resolve([...bucket.keys()].filter((key) => key.startsWith(prefix))),
		call: (tool, args) => {
			const answer = (value: unknown) => Promise.resolve({ ok: true, text: JSON.stringify(value) })
			if (tool === "get") {
				const issue = state.issues.find((each) => each.key === args["issue"])
				const doc = state.docs.find((each) => each.id === args["doc"])
				const found = issue ?? doc
				if (found !== undefined) {
					return answer(found)
				}
				const missing = options.missing?.[args["issue"] === undefined ? "doc" : "issue"]
				return missing === undefined
					? answer({ refused: "NotFound", reason: "there is none" })
					: Promise.resolve(missing)
			}
			const input: Readonly<Record<string, string>> = Schema.is(Strings)(args["input"])
				? args["input"]
				: {}
			switch (args["command"]) {
				case "IssueFile": {
					const key = `KIR-${state.issues.length + 1}`
					changed({
						...state,
						issues: [...state.issues, { key, title: input["title"] ?? "", archived: false }],
					})
					return answer({ issue: { key, title: input["title"], updatedAt: at() } })
				}
				case "IssueRename": {
					changed({
						...state,
						issues: state.issues.map((each) =>
							each.key === input["issue"] ? { ...each, title: input["title"] ?? "" } : each,
						),
					})
					return answer({ issue: { key: input["issue"], updatedAt: at() } })
				}
				case "IssueArchive": {
					changed({
						...state,
						issues: state.issues.map((each) =>
							each.key === input["issue"] ? { ...each, archived: true } : each,
						),
					})
					return answer({ issue: { key: input["issue"], updatedAt: at() } })
				}
				case "DocCreate": {
					const id = `doc-${state.docs.length + 1}`
					changed({ ...state, docs: [...state.docs, { id, title: input["title"] ?? "" }] })
					return answer({ doc: { id, updatedAt: at() } })
				}
				case "DocRename": {
					changed({
						...state,
						docs: state.docs.map((each) =>
							each.id === input["doc"] ? { ...each, title: input["title"] ?? "" } : each,
						),
					})
					return answer({ doc: { id: input["doc"], updatedAt: at() } })
				}
				default: {
					return answer({ refused: "Unknown", reason: "no such command" })
				}
			}
		},
	}
	return { world, said }
}

describe("the rewind rehearsal", () => {
	it("seeds, changes, rewinds, finds the data back, goes forward, finds the changes again", async () => {
		const { world, said } = stage()
		assert.isTrue(await rehearse(world))
		const steps = said.filter((line) => /^(PASS|FAIL|NOTE)/u.test(line))
		assert.deepStrictEqual(
			steps.map((line) => line.slice(0, 6)),
			["PASS  ", "PASS  ", "PASS  ", "PASS  ", "PASS  ", "PASS  ", "PASS  ", "NOTE  ", "PASS  "],
		)
	})

	it("stops before changing the seeded data if the checkpoint is missing", async () => {
		const { world, said } = stage()
		const commands: Array<unknown> = []
		assert.isFalse(
			await rehearse({
				...world,
				read: () => Promise.resolve(""),
				call: (tool, args) => {
					commands.push(args["command"])
					return world.call(tool, args)
				},
			}),
		)
		assert.deepStrictEqual(commands, ["IssueFile", "IssueFile", "IssueFile", "DocCreate"])
		assert.isTrue(said.some((line) => line.startsWith("FAIL  2 ")))
	})

	it("accepts a missing issue or doc reported as an MCP tool error", async () => {
		const absent = {
			ok: false,
			text: JSON.stringify({ refused: "NotFound", reason: "there is none" }),
		}
		const { world } = stage({ missing: { issue: absent, doc: absent } })
		assert.isTrue(await rehearse(world))
	})

	for (const tool of ["issue", "doc"] as const) {
		for (const [why, answer] of [
			["HTTP 503", { ok: false, text: "503" }],
			["an empty reply", { ok: true, text: "" }],
			["another refusal", { ok: true, text: JSON.stringify({ refused: "NotAllowedHere" }) }],
			["a nested refusal", { ok: true, text: JSON.stringify({ [tool]: { refused: "NotFound" } }) }],
		] as const) {
			it(`stops before going forward when the missing ${tool} check gets ${why}`, async () => {
				const { world, said } = stage({ missing: { [tool]: answer } })
				let readBookmark = false
				const passed = await rehearse({
					...world,
					read: (key) => {
						readBookmark ||= key.endsWith("-before-rewind.txt")
						return world.read(key)
					},
				})
				assert.isFalse(passed)
				assert.isTrue(said.some((line) => line.startsWith("FAIL  5 back")))
				assert.isFalse(readBookmark)
			})
		}
	}

	it("fails at the step where the data is not back, and goes no further", async () => {
		const { world, said } = stage({ forgets: true })
		assert.isFalse(await rehearse(world))
		assert.isTrue(said.some((line) => line.startsWith("FAIL  5 back")))
		assert.isFalse(said.some((line) => line.startsWith("PASS  6")))
	})

	it("tells of a bookmark noted before a table step, and fails when there is none", async () => {
		const noted = stage({ noted: ["bookmarks/5-before-step-3.txt"] })
		assert.isTrue(await upgradeNoted(noted.world))
		const none = stage()
		assert.isFalse(await upgradeNoted(none.world))
	})

	it("is made only for a stage of its own, and only its own door and bucket", () => {
		const door = "https://kira-door-rehearsal-rewind539-abc.checkfu-staging.workers.dev"
		const bucket = "kira-files-rehearsal-rewind539-abc"
		assert.isUndefined(refusalFor({ stage: "rehearsal_rewind539", door, bucket }))
		assert.isUndefined(
			refusalFor({
				stage: "rewind539",
				door: door.replace("rehearsal-", ""),
				bucket: "k-rewind539-x",
			}),
		)
		for (const stage of ["live_andrewlee", "rehearsal_try1", "rewind_539", "Rewind539"]) {
			assert.isString(refusalFor({ stage, door, bucket }), stage)
		}
		assert.isString(
			refusalFor({ stage: "rewind539", door: "https://kira-door-live-abc.workers.dev", bucket }),
		)
		assert.isString(refusalFor({ stage: "rewind539", door: "not a url", bucket }))
		assert.isString(
			refusalFor({ stage: "rewind539", door: "https://x-rewind539.example", bucket: "kira-live" }),
		)
		assert.strictEqual(slugOf("rehearsal_rewind539"), "rehearsal-rewind539")
	})

	it("rejects a partial stage, the other deployment mode and a stage in the domain", () => {
		const target = {
			stage: "rewind5",
			door: "https://kira-door-rewind5-abc.example",
			bucket: "kira-files-rewind5-def",
		}
		assert.isUndefined(refusalFor(target))
		for (const other of ["rewind539", "rehearsal-rewind5", "live-rewind5", "rewind5-copy"]) {
			assert.isString(refusalFor({ ...target, door: target.door.replace("rewind5", other) }), other)
			assert.isString(
				refusalFor({ ...target, bucket: target.bucket.replace("rewind5", other) }),
				other,
			)
		}
		assert.isString(refusalFor({ ...target, door: "https://kira-door-live-abc.rewind5.example" }))
	})

	it("reads the keys out of the bucket's listing, whatever it looks like", () => {
		const listing = JSON.stringify({
			result: [{ key: "bookmarks/1-before-step-2.txt" }, { key: "bookmarks/9-before-rewind.txt" }],
		})
		assert.deepStrictEqual(keysIn(listing, "bookmarks/"), [
			"bookmarks/1-before-step-2.txt",
			"bookmarks/9-before-rewind.txt",
		])
		assert.deepStrictEqual(keysIn("", "bookmarks/"), [])
	})
})
