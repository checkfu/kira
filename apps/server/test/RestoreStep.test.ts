import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createHash } from "node:crypto"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { RECEIPT_KEY, RESTORED_KEY } from "../src/FileCopies.ts"
import { SEED_LINES_KEY } from "../src/SeedRoute.ts"
import { newestBackup, restore } from "../tools/RestoreStep.ts"
import { seedFile } from "../tools/SeedFile.ts"
import type { RestoreWorld } from "../tools/RestoreStep.ts"

const ADA = "ada@example.com"
const digestOf = (text: string) => createHash("sha256").update(text).digest("hex")

/** A workspace's backup, naming two files. */
const workspace = (title: string) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.issues.file({ id: "i1", title }, person(ADA, 2), "k1")
	for (const id of ["plan", "notes"]) {
		board.files.begin(
			{ id, name: `${id}.txt`, kind: "text/plain", size: id.length, digest: digestOf(id) },
			`files/${id}`,
			person(ADA, 3),
		)
		board.files.attach(id, "issue", "i1", person(ADA, 3), `a-${id}`)
	}
	return board
}

const backupLines = (board = workspace("One")) => {
	const lines: Array<string> = []
	const reading = board.backupLines(4)
	for (let line = reading.next(4); line !== undefined; line = reading.next(4)) {
		lines.push(...line.split("\n").filter((each) => each !== ""))
	}
	return lines
}

/** A deployment that answers as it is told, and writes its report a while after it is restored. */
const deployment = (given: {
	readonly lines: ReadonlyArray<string>
	readonly source?: Map<string, string>
	readonly answers: ReadonlyArray<{ readonly status: number; readonly text: string }>
	readonly report?: (backup: string) => string
}) => {
	const files = new Map<string, string>()
	const copies = new Map<string, string>()
	const uploads: Array<string> = []
	const said: Array<string> = []
	let asked = 0
	let waited = 0
	const { source } = given
	const world: RestoreWorld = {
		async *backup() {
			yield* given.lines
		},
		leave: (key) => Promise.resolve(void files.set(key, "the backup")),
		from:
			source === undefined
				? undefined
				: {
						current: (key) => {
							const text = copies.get(key)
							return text === undefined ? undefined : [new TextEncoder().encode(text)]
						},
						fetch: (key) => {
							const text = source.get(key)
							if (text === undefined) {
								return undefined
							}
							const bytes = new TextEncoder().encode(text)
							return {
								body: [bytes.subarray(0, 1), bytes.subarray(1)],
								put: () => {
									uploads.push(key)
									copies.set(key, text)
								},
							}
						},
					},
		check: () => Promise.resolve(given.answers[asked]?.status === 409 ? 409 : 204),
		ask: () => {
			const answer = given.answers[asked] ?? { status: 0, text: "" }
			asked += 1
			return Promise.resolve(answer)
		},
		read: (key) => Promise.resolve(files.get(key)),
		pause: () => {
			waited += 1
			if (waited === 3 && given.report !== undefined) {
				const text = given.report(digestOf(given.lines.join("\n") + "\n"))
				files.set(RECEIPT_KEY, digestOf(text))
				files.set(RESTORED_KEY, text)
			}
			return Promise.resolve()
		},
		say: (line) => void said.push(line),
	}
	return { world, files, copies, uploads, said, asks: () => asked }
}
const RESTORED = { status: 200, text: "Restored" }
const HOLDS = { status: 409, text: "This workspace already holds something." }
const complete = (backup: string) => JSON.stringify({ at: 5, kept: 2, missing: [], backup })

describe("the deployer's restore step", () => {
	it("does not certify a new report with an absent or different seed digest", async () => {
		for (const backup of [undefined, digestOf("other")]) {
			const one = deployment({
				lines: backupLines(),
				answers: [RESTORED],
				report: () => JSON.stringify({ at: 5, kept: 2, missing: [], backup }),
			})
			assert.isFalse(await restore(memory(), one.world))
		}
	})

	it("rejects a signed complete report with a different number of distinct attachments", async () => {
		for (const kept of [1, 3]) {
			const one = deployment({
				lines: backupLines(),
				answers: [RESTORED, HOLDS],
				report: (backup) => JSON.stringify({ at: 5, kept, missing: [], backup }),
			})
			assert.isFalse(await restore(memory(), one.world))
			assert.isFalse(await restore(memory(), one.world))
		}
	})

	it("counts shared bytes once and leaves unattached uploads out of a complete report", async () => {
		const board = workspace("One")
		const who = person(ADA, 4)
		board.issues.edit("i1", "description", "", "[plan](/api/files/plan)", who, "mention")
		board.issues.copy("i1", "i2", who, "copy")
		board.files.begin(
			{ id: "upload", name: "upload.txt", kind: "text/plain", size: 4, digest: digestOf("test") },
			"files/upload",
			who,
		)
		const one = deployment({
			lines: backupLines(board),
			answers: [RESTORED],
			report: complete,
		})
		assert.isTrue(await restore(memory(), one.world))
		assert.include(one.said.join("\n"), "It names 3 files")
	})

	it("confirms a legacy retry only with its original backup and report", async () => {
		const lines = backupLines()
		const one = deployment({ lines, answers: [HOLDS, HOLDS, HOLDS] })
		const report = JSON.stringify({ at: 5, kept: 2, missing: [] })
		one.files.set(RESTORED_KEY, report)
		assert.isFalse(await restore(memory(), one.world))
		one.files.set(RECEIPT_KEY, digestOf([...lines, report].join("\n")))
		assert.isTrue(await restore(memory(), one.world))
		lines.splice(0, lines.length, ...backupLines(workspace("Changed")))
		assert.isFalse(await restore(memory(), one.world))
	})

	it("prepares an older JSON backup as the same seed format, including its attachments", async () => {
		const folder = mkdtempSync(join(tmpdir(), "seed-test-"))
		try {
			const path = join(folder, "backup.json")
			const original = JSON.stringify(workspace("Résumé").backup(), null, 2)
			writeFileSync(path, original)
			const seed = seedFile(path, folder)
			assert.strictEqual(readFileSync(path, "utf8"), original)
			assert.strictEqual(seedFile(seed, folder), seed)
			const one = deployment({
				lines: readFileSync(seed, "utf8").trimEnd().split("\n"),
				answers: [RESTORED, HOLDS],
				report: complete,
			})
			const sql = memory()
			assert.isTrue(await restore(sql, one.world))
			assert.isTrue(one.files.has(SEED_LINES_KEY))
			assert.include(one.said.join("\n"), "It names 2 files")
			assert.strictEqual(makeBoard(sql).issues.get("i1")?.title, "Résumé")
			assert.isTrue(await restore(memory(), one.world))
		} finally {
			rmSync(folder, { recursive: true, force: true })
		}
	})

	it("repairs a stale copy from the matching source and skips both on retry", async () => {
		const one = deployment({
			lines: backupLines(),
			source: new Map([
				["files/plan", "plan"],
				["files/notes", "wrong"],
			]),
			answers: [RESTORED, HOLDS],
			report: complete,
		})
		one.copies.set("files/plan", "PLAN")
		one.copies.set("files/notes", "notes")
		assert.isTrue(await restore(memory(), one.world))
		assert.strictEqual(one.copies.get("files/plan"), "plan")
		assert.strictEqual(one.copies.get("files/notes"), "notes")
		assert.deepStrictEqual(one.uploads, ["files/plan"])
		assert.include(one.said.join("\n"), "Copied 1 file, and 1 was there already.")
		assert.isTrue(await restore(memory(), one.world))
		assert.deepStrictEqual(one.uploads, ["files/plan"])
		assert.include(one.said.join("\n"), "Copied 0 files, and 2 were there already.")
	})

	it("copies the files, restores, and names the one that is missing", async () => {
		const one = deployment({
			lines: backupLines(),
			// one is there, one is not the bytes it was
			source: new Map([
				["files/plan", "plan"],
				["files/notes", "other"],
			]),
			answers: [RESTORED],
			report: (backup) =>
				JSON.stringify({
					backup,
					at: 5,
					kept: 1,
					missing: [{ id: "notes", name: "notes.txt", blob: "files/notes" }],
				}),
		})
		assert.isFalse(await restore(memory(), one.world))
		assert.deepStrictEqual([...one.copies], [["files/plan", "plan"]])
		assert.isTrue(one.files.has(SEED_LINES_KEY))
		assert.include(one.said.join("\n"), "missing: notes.txt (files/notes)")
	})

	it("never reaches the deployment with a backup that was cut short", async () => {
		const one = deployment({ lines: backupLines().slice(0, -1), answers: [RESTORED] })
		assert.isFalse(await restore(memory(), one.world))
		assert.include(one.said.at(-1), "The backup was cut short.")
		assert.strictEqual(one.asks(), 0)
		assert.strictEqual(one.files.size, 0)
	})

	it("run again, goes on after a failure, and tells what was missing once it was restored", async () => {
		const one = deployment({
			lines: backupLines(),
			source: new Map([
				["files/plan", "plan"],
				["files/notes", "notes"],
			]),
			answers: [{ status: 502, text: "The backup couldn't be read" }, RESTORED, HOLDS],
			report: complete,
		})
		assert.isFalse(await restore(memory(), one.world))
		assert.isTrue(await restore(memory(), one.world))
		one.copies.set("files/unrelated", "not in the backup")
		assert.isTrue(await restore(memory(), one.world))
		assert.include(one.said.join("\n"), "Copied 0 files, and 2 were there already.")
		assert.strictEqual(one.said.at(-1), "2 files are there, and 0 are missing.")
	})

	it("does not count a previous restore of different rows and the same files as success", async () => {
		const lines = backupLines()
		const one = deployment({
			lines,
			answers: [RESTORED, HOLDS],
			report: complete,
		})
		assert.isTrue(await restore(memory(), one.world))
		lines.splice(0, lines.length, ...backupLines(workspace("Changed after that backup")))
		assert.isFalse(await restore(memory(), one.world))
	})

	it("requires the original report as well as the original backup on retry", async () => {
		const one = deployment({
			lines: backupLines(),
			answers: [RESTORED, HOLDS, HOLDS],
			report: complete,
		})
		assert.isTrue(await restore(memory(), one.world))
		const report = one.files.get(RESTORED_KEY) ?? ""
		one.files.delete(RECEIPT_KEY)
		assert.isFalse(await restore(memory(), one.world))
		one.files.set(RECEIPT_KEY, digestOf(report))
		one.files.set(RESTORED_KEY, report.replace('"at":5', '"at":9'))
		assert.isFalse(await restore(memory(), one.world))
		assert.include(one.said.at(-1), "does not confirm")
	})

	it("says that nothing was restored into a workspace that holds something of its own", async () => {
		const one = deployment({ lines: backupLines(), answers: [HOLDS] })
		assert.isFalse(await restore(memory(), one.world))
		assert.include(one.said.at(-1), "Nothing in it was changed.")
	})

	it("leaves both buckets alone when a different backup reuses an attachment key", async () => {
		const one = deployment({
			lines: backupLines(),
			source: new Map([["files/notes", "notes"]]),
			answers: [HOLDS],
		})
		one.copies.set("files/notes", "other")
		one.files.set(RESTORED_KEY, complete(digestOf("other")))
		assert.isFalse(await restore(memory(), one.world))
		assert.strictEqual(one.copies.get("files/notes"), "other")
		assert.isFalse(one.files.has(SEED_LINES_KEY))
		assert.strictEqual(one.asks(), 0)
	})

	it("writes nothing when the workspace cannot confirm it is empty", async () => {
		const one = deployment({ lines: backupLines(), answers: [RESTORED], report: complete })
		for (const status of [200, 404, 502]) {
			assert.isFalse(
				await restore(memory(), { ...one.world, check: () => Promise.resolve(status) }),
			)
		}
		assert.strictEqual(one.files.size, 0)
		assert.strictEqual(one.asks(), 0)
	})

	it("picks the newest backup, whatever else is under its prefix", () => {
		assert.strictEqual(
			newestBackup(["dump/backup-9.ndjson", "dump/backup-10.ndjson", "dump/backup-notes.txt"]),
			"dump/backup-10.ndjson",
		)
		assert.isUndefined(newestBackup(["dump/backup-notes.txt"]))
	})
})
