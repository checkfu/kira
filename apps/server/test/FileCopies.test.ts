import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { TestClock } from "effect/testing"
import { createHash } from "node:crypto"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { readBackupRecord } from "../src/BackupRecord.ts"
import { makeBackupKeeping } from "../src/DumpRoute.ts"
import { makeFileCopies } from "../src/FileCopies.ts"
import type { CopyBucket } from "../src/FileCopies.ts"
import { makeSeedRoute, SEED_LINES_KEY } from "../src/SeedRoute.ts"
import { recordStore, seedBucket, writing } from "./Backups.ts"

// Every file in two buckets, and what a restore brings back: two workspaces and four buckets in
// memory. The buckets refuse bytes that don't hash to what is said, as the real one does.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)
const DAY = 86_400_000
const digestOf = (text: string) => createHash("sha256").update(text).digest("hex")
const Report = Schema.fromJsonString(
	Schema.Struct({
		kept: Schema.Int,
		missing: Schema.Array(Schema.Struct({ name: Schema.String, blob: Schema.String })),
	}),
)

const bucketOf = () => {
	const held = new Map<string, string>()
	const there = { up: true, puts: 0 }
	const whenUp = <A>(work: () => A) =>
		Effect.suspend(() => (there.up ? Effect.sync(work) : Effect.fail("the bucket did not answer")))
	const bucket: CopyBucket<string> = {
		head: (key) =>
			whenUp(() => {
				const text = held.get(key)
				return text === undefined
					? null
					: {
							size: text.length,
							checksums: { sha256: Uint8Array.from(Buffer.from(digestOf(text), "hex")).buffer },
						}
			}),
		get: (key) =>
			whenUp(() => {
				const text = held.get(key)
				return text === undefined ? null : { body: Stream.make(new TextEncoder().encode(text)) }
			}),
		put: (key, bytes, { sha256 }) =>
			Effect.gen(function* () {
				const text = new TextDecoder().decode(yield* Stream.mkUint8Array(bytes))
				if (digestOf(text) !== sha256) {
					return yield* Effect.fail("the checksum did not match")
				}
				there.puts += 1
				held.set(key, text)
			}),
	}
	const listed = (prefix: string) =>
		Effect.sync(() => [...held.keys()].filter((key) => key.startsWith(prefix)))
	const drop = (keys: ReadonlyArray<string>) =>
		Effect.sync(() => {
			for (const key of keys) {
				held.delete(key)
			}
		})
	return { held, there, bucket, listed, drop }
}

/** A workspace over these buckets; `ring` runs the copying as the alarm would, until it has no more to do. */
const workspace = (first = bucketOf(), second = bucketOf()) => {
	const board = makeBoard(memory())
	let restoring = false
	const reports: Array<string> = []
	const { clock } = makeFileCopies(board, first.bucket, second.bucket, {
		going: Effect.sync(() => restoring),
		over: (report) =>
			Effect.sync(() => {
				restoring = false
				reports.push(report)
			}),
	})
	const ring = Effect.gen(function* () {
		const now = yield* Clock.currentTimeMillis
		for (
			let due = yield* clock.nextDue(now);
			due !== null && due <= now;
			due = yield* clock.nextDue(now)
		) {
			yield* clock.tend(now)
		}
	})
	const keep = makeBackupKeeping(
		board,
		{
			write: writing((key, text) =>
				Effect.sync(() => {
					first.held.set(key, text)
					return text.length
				}),
			),
			list: first.listed,
			delete: first.drop,
			second: {
				list: second.listed,
				delete: second.drop,
				copy: (key) =>
					Effect.sync(() => {
						second.held.set(key, first.held.get(key) ?? "")
					}),
			},
		},
		Effect.runSync(readBackupRecord(recordStore())),
	)
	const seed = makeSeedRoute(
		board,
		seedBucket(first.held),
		Effect.sync(() => {
			restoring = true
		}),
	)
	const attach = (id: string, text: string, issue = "i1") => {
		const digest = digestOf(text)
		board.files.begin(
			{ id, name: `${id}.txt`, kind: "text/plain", size: text.length, digest },
			`blob-${id}`,
			ada(2),
		)
		first.held.set(`blob-${id}`, text)
		board.files.attach(id, "issue", issue, ada(2), `attach-${id}`)
	}
	return { board, first, second, ring, keep, seed, attach, reports }
}

/** One with two files, a day in, with both copied and a backup kept. */
const withTwoFiles = Effect.gen(function* () {
	const kira = workspace()
	kira.board.people.join(ADA, "Ada", ada(1))
	kira.board.issues.file({ id: "i1", title: "One" }, ada(1), "i1")
	kira.board.issues.file({ id: "i2", title: "Two" }, ada(1), "i2")
	kira.attach("plan", "the plan", "i2")
	kira.attach("notes", "the notes")
	yield* TestClock.adjust("1 day")
	yield* kira.ring
	assert.strictEqual(yield* kira.keep, "Kept")
	const [backup = ""] = yield* kira.second.listed("dump/backup-")
	return { ...kira, backup: kira.second.held.get(backup) ?? "" }
})

describe("a workspace restored into an empty one", () => {
	it.effect("has its files back from the second bucket, and names the one that is in neither", () =>
		Effect.gen(function* () {
			const lost = yield* withTwoFiles
			// the first bucket is lost, and one file with it
			lost.second.held.delete("blob-notes")
			const fresh = workspace(bucketOf(), lost.second)
			fresh.first.held.set(SEED_LINES_KEY, lost.backup)
			assert.strictEqual((yield* fresh.seed).status, 200)
			yield* fresh.ring
			assert.strictEqual(fresh.first.held.get("blob-plan"), "the plan")
			assert.lengthOf(fresh.reports, 1)
			assert.deepStrictEqual(yield* Schema.decodeEffect(Report)(fresh.reports[0] ?? ""), {
				kept: 1,
				missing: [{ name: "notes.txt", blob: "blob-notes" }],
			})
			assert.deepStrictEqual(fresh.board.size().files, { kept: 1, waiting: 0, missing: 1 })
			// put back by hand, it is found a day later
			fresh.first.held.set("blob-notes", "the notes")
			yield* TestClock.adjust("1 day")
			yield* fresh.ring
			assert.deepStrictEqual(fresh.board.size().files, { kept: 2, waiting: 0, missing: 0 })
			assert.strictEqual(lost.second.held.get("blob-notes"), "the notes")
		}),
	)

	it.effect(
		"takes no other bytes for a file's, and goes on after a bucket that did not answer",
		() =>
			Effect.gen(function* () {
				const lost = yield* withTwoFiles
				lost.second.held.set("blob-plan", "the PLAN")
				const fresh = workspace(bucketOf(), lost.second)
				fresh.first.held.set(SEED_LINES_KEY, lost.backup)
				yield* fresh.seed
				lost.second.there.up = false
				yield* fresh.ring
				assert.deepStrictEqual(fresh.board.size().files, { kept: 0, waiting: 2, missing: 0 })
				assert.lengthOf(fresh.reports, 0)
				lost.second.there.up = true
				yield* TestClock.adjust("1 hour")
				yield* fresh.ring
				assert.lengthOf(fresh.reports, 1)
				assert.isFalse(fresh.first.held.has("blob-plan"))
				assert.strictEqual(fresh.first.held.get("blob-notes"), "the notes")
			}),
	)
})

describe("the second bucket", () => {
	it.effect(
		"is given each file once, a minute after it is attached, and never an unattached one",
		() =>
			Effect.gen(function* () {
				const kira = yield* withTwoFiles
				assert.strictEqual(kira.second.there.puts, 2)
				kira.board.files.begin(
					{ id: "loose", name: "loose.txt", kind: "text/plain", size: 1, digest: digestOf("x") },
					"blob-loose",
					ada(3),
				)
				yield* TestClock.adjust("1 day")
				yield* kira.keep
				yield* kira.ring
				assert.strictEqual(kira.second.there.puts, 2)
				assert.isFalse(kira.second.held.has("blob-loose"))
			}),
	)

	it.effect(
		"fills a new first bucket after the old one was lost, once a backup finds it empty",
		() =>
			Effect.gen(function* () {
				const kira = yield* withTwoFiles
				kira.first.held.clear()
				yield* TestClock.adjust("1 day")
				assert.strictEqual(yield* kira.keep, "Kept")
				yield* kira.ring
				assert.strictEqual(kira.first.held.get("blob-plan"), "the plan")
				assert.strictEqual(kira.first.held.get("blob-notes"), "the notes")
				// the backups the second had are still there
				assert.lengthOf(yield* kira.second.listed("dump/backup-"), 2)
			}),
	)

	it.effect("keeps a file while the first bucket still holds a backup the second drops", () =>
		Effect.gen(function* () {
			const kira = yield* withTwoFiles
			const [oldest = ""] = yield* kira.first.listed("dump/backup-")
			kira.board.issues.edit("i2", "archived", false, true, ada(DAY), "archived")
			kira.board.issues.purge("i2", ada(DAY), "purged")
			yield* TestClock.adjust("1 day")
			yield* kira.keep
			// The first bucket lost the intervening backups. Its oldest is still among its newest ten.
			for (let day = 0; day < 10; day += 1) {
				yield* TestClock.adjust("1 day")
				yield* kira.keep
				yield* kira.first.drop(
					(yield* kira.first.listed("dump/backup-")).filter((key) => key !== oldest),
				)
			}
			yield* TestClock.adjust("31 days")
			yield* kira.keep
			assert.isTrue(kira.first.held.has(oldest))
			assert.isFalse(kira.second.held.has(oldest))
			assert.strictEqual(kira.second.held.get("blob-plan"), "the plan")
		}),
	)

	it.effect("keeps a deleted file for as long as a kept backup may name it", () =>
		Effect.gen(function* () {
			const kira = yield* withTwoFiles
			kira.board.issues.edit("i2", "archived", false, true, ada(DAY), "archived")
			kira.board.issues.purge("i2", ada(DAY), "purged")
			const days = (count: number) =>
				Effect.repeat(Effect.andThen(TestClock.adjust("1 day"), kira.keep), { times: count - 1 })
			yield* days(29)
			assert.isTrue(kira.second.held.has("blob-plan"))
			yield* days(4)
			assert.isFalse(kira.second.held.has("blob-plan"))
			assert.isTrue(kira.second.held.has("blob-notes"))
		}),
	)
})
