import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { TestClock } from "effect/testing"
import { createHash } from "node:crypto"
import { memory, memoryStorage } from "../../../packages/board/test/sqlite.ts"
import { readBackupRecord } from "../src/BackupRecord.ts"
import { makeBackupKeeping } from "../src/DumpRoute.ts"
import { makeFileCopies, RECEIPT_KEY, RESTORED_KEY } from "../src/FileCopies.ts"
import type { CopyBucket, Restoring } from "../src/FileCopies.ts"
import { makeFileGate } from "../src/FileGate.ts"
import { makeSeedRoute, seedStatus, SEED_LINES_KEY } from "../src/SeedRoute.ts"
import { restore } from "../tools/RestoreStep.ts"
import type { RestoreWorld } from "../tools/RestoreStep.ts"
import { NO_SECOND, recordStore, seedBucket, writing } from "./Backups.ts"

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
	const there = {
		up: true,
		puts: 0,
		gets: 0,
		checksums: true,
		interrupted: false,
		duringPut: Effect.void,
	}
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
							checksums: there.checksums
								? { sha256: Uint8Array.from(Buffer.from(digestOf(text), "hex")).buffer }
								: {},
						}
			}),
		get: (key) =>
			whenUp(() => {
				there.gets += 1
				const text = held.get(key)
				if (text === undefined) {
					return null
				}
				const bytes = new TextEncoder().encode(text)
				return {
					body: Stream.concat(
						Stream.make(bytes.subarray(0, 1)),
						there.interrupted ? Stream.fail("the read stopped") : Stream.make(bytes.subarray(1)),
					),
				}
			}),
		put: (key, bytes, { sha256 }) =>
			Effect.gen(function* () {
				const text = new TextDecoder().decode(yield* Stream.mkUint8Array(bytes))
				if (digestOf(text) !== sha256) {
					return yield* Effect.fail("the checksum did not match")
				}
				yield* there.duringPut
				there.puts += 1
				held.set(key, text)
			}),
	}
	const listed = (prefix: string) =>
		whenUp(() => [...held.keys()].filter((key) => key.startsWith(prefix)))
	const drop = (keys: ReadonlyArray<string>) =>
		Effect.sync(() => {
			for (const key of keys) {
				held.delete(key)
			}
		})
	return { held, there, bucket, listed, drop }
}

/** A workspace over these buckets; `ring` runs the copying as the alarm would, until it has no more to do. */
const workspace = (
	first = bucketOf(),
	second = bucketOf(),
	storage = memoryStorage(),
	pending?: Restoring,
) => {
	const board = makeBoard(storage.sql)
	const bucket = seedBucket(first.held, storage.transaction)
	const { sweep } = makeFileGate(board, first.drop)
	let restoring = pending
	const reports: Array<string> = []
	const { clock } = makeFileCopies(board, first.bucket, second.bucket, {
		going: Effect.sync(() => restoring),
		together: bucket.together,
		write: (key, text) =>
			Effect.sync(() => {
				first.held.set(key, text)
				if (key === RESTORED_KEY) {
					reports.push(text)
				}
			}),
		next: (pending) =>
			Effect.sync(() => {
				restoring = pending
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
						const text = first.held.get(key)
						if (text === undefined) {
							return false
						}
						second.held.set(key, text)
						return true
					}),
			},
		},
		Effect.runSync(readBackupRecord(recordStore())),
	)
	const seed = makeSeedRoute(
		board,
		{
			...bucket,
			restoring: (state) =>
				Effect.sync(() => {
					restoring = state
				}),
		},
		Effect.void,
	)
	const attach = (id: string, text: string, issue = "i1", at = 2) => {
		const digest = digestOf(text)
		board.files.begin(
			{ id, name: `${id}.txt`, kind: "text/plain", size: text.length, digest },
			`blob-${id}`,
			ada(at),
		)
		first.held.set(`blob-${id}`, text)
		board.files.attach(id, "issue", issue, ada(at), `attach-${id}`)
	}
	return {
		board,
		first,
		second,
		storage,
		ring,
		keep,
		seed,
		attach,
		reports,
		sweep,
		restoring: () => restoring,
		nextDue: clock.nextDue,
	}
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

const command = (fresh: ReturnType<typeof workspace>, text: string): RestoreWorld => ({
	async *backup() {
		yield* text.trimEnd().split("\n")
	},
	leave: (key) => Promise.resolve(void fresh.first.held.set(key, text)),
	from: undefined,
	read: (key) => Promise.resolve(fresh.first.held.get(key)),
	check: async () => (await Effect.runPromise(seedStatus(fresh.board))).status,
	ask: async () => ({ status: (await Effect.runPromise(fresh.seed)).status, text: "" }),
	pause: () => Effect.runPromise(fresh.ring),
	say: () => {},
})

const withTitle = (title: string) => {
	const donor = makeBoard(memory())
	donor.people.join(ADA, "Ada", ada(1))
	donor.issues.file({ id: "i1", title }, ada(2), "k1")
	return donor.backupLines(3).next(3) ?? ""
}

describe("a workspace restored into an empty one", () => {
	it("repairs stale bytes before the workspace fills its first bucket from the second", async () => {
		const original = makeBoard(memory())
		original.people.join(ADA, "Ada", ada(1))
		original.issues.file({ id: "i1", title: "One" }, ada(1), "i1")
		const key = "files/plan"
		original.files.begin(
			{ id: "plan", name: "plan.txt", kind: "text/plain", size: 4, digest: digestOf("plan") },
			key,
			ada(2),
		)
		original.files.attach("plan", "issue", "i1", ada(2), "attach")
		const fresh = workspace()
		fresh.second.held.set(key, "PLAN")
		const restored = await restore(memory(), {
			...command(fresh, original.backupLines(3).next(3) ?? ""),
			from: {
				current: (blob) => [new TextEncoder().encode(fresh.second.held.get(blob))],
				fetch: (blob) => ({
					body: [new TextEncoder().encode("plan")],
					put: () => void fresh.second.held.set(blob, "plan"),
				}),
			},
		})
		assert.isTrue(restored)
		assert.strictEqual(fresh.second.held.get(key), "plan")
		assert.strictEqual(fresh.first.held.get(key), "plan")
		assert.deepStrictEqual(fresh.board.copies.count(), { kept: 1, waiting: 0, missing: 0 })
	})

	it("confirms a retry even if the command stopped before it saw the report", async () => {
		const fresh = workspace()
		const attempt = command(fresh, withTitle("One"))
		await attempt.leave(SEED_LINES_KEY)
		assert.strictEqual((await attempt.ask()).status, 200)
		await Effect.runPromise(fresh.ring)
		assert.isTrue(await restore(memory(), attempt))
	})

	it("confirms only the backup the workspace took when two restores overlap", async () => {
		const fresh = workspace()
		const alpha = command(fresh, withTitle("Alpha"))
		const beta = command(fresh, withTitle("Beta"))
		const staged = Promise.withResolvers<void>()
		const replaced = Promise.withResolvers<void>()
		const first = restore(memory(), {
			...alpha,
			ask: async () => {
				staged.resolve()
				await replaced.promise
				return alpha.ask()
			},
		})
		await staged.promise
		const second = restore(memory(), {
			...beta,
			ask: async () => {
				replaced.resolve()
				await first
				return beta.ask()
			},
		})
		const answers = await Promise.all([first, second])
		assert.strictEqual(fresh.board.issues.get("i1")?.title, "Beta")
		assert.deepStrictEqual(answers, [false, true])
		assert.isFalse(await restore(memory(), alpha))
		assert.isTrue(await restore(memory(), beta))
	})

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
			assert.isFalse(fresh.first.held.has(RECEIPT_KEY))
			// put back by hand, it is found a day later
			fresh.first.held.set("blob-notes", "the notes")
			yield* TestClock.adjust("1 day")
			yield* fresh.ring
			assert.deepStrictEqual(fresh.board.size().files, { kept: 2, waiting: 0, missing: 0 })
			assert.strictEqual(lost.second.held.get("blob-notes"), "the notes")
			assert.lengthOf(fresh.reports, 2)
			assert.strictEqual(fresh.first.held.get(RECEIPT_KEY), digestOf(fresh.reports[1] ?? ""))
			assert.deepStrictEqual(yield* Schema.decodeEffect(Report)(fresh.reports[1] ?? ""), {
				kept: 2,
				missing: [],
			})
			assert.isTrue(yield* Effect.promise(() => restore(memory(), command(fresh, lost.backup))))
		}),
	)

	for (const replacement of [false, true]) {
		it.effect(
			`refuses a receipt when a seeded file is purged before the first check${replacement ? " and replaced" : ""}`,
			() =>
				Effect.gen(function* () {
					const lost = yield* withTwoFiles
					lost.second.held.delete("blob-plan")
					const fresh = workspace(bucketOf(), lost.second)
					fresh.first.held.set(SEED_LINES_KEY, lost.backup)
					assert.strictEqual((yield* fresh.seed).status, 200)
					fresh.board.issues.edit("i2", "archived", false, true, ada(DAY), "archived")
					fresh.board.issues.purge("i2", ada(DAY), "purged")
					if (replacement) {
						fresh.attach("replacement", "other")
					}
					const resumed = workspace(fresh.first, fresh.second, fresh.storage, fresh.restoring())
					yield* resumed.ring
					assert.isFalse(resumed.first.held.has(RECEIPT_KEY))
					assert.deepStrictEqual(yield* Schema.decodeEffect(Report)(resumed.reports[0] ?? ""), {
						kept: 1,
						missing: [{ name: "plan.txt", blob: "blob-plan" }],
					})
					assert.isUndefined(resumed.restoring())
					assert.deepStrictEqual(resumed.board.copies.lost("seed"), [])
					assert.isNull(yield* resumed.nextDue(DAY))
					assert.isFalse(
						yield* Effect.promise(() => restore(memory(), command(resumed, lost.backup))),
					)
				}),
		)
	}

	it.effect("reports only seeded files while unrelated uploads wait or go missing", () =>
		Effect.gen(function* () {
			const lost = yield* withTwoFiles
			lost.second.held.delete("blob-plan")
			const fresh = workspace(bucketOf(), lost.second)
			fresh.first.held.set(SEED_LINES_KEY, lost.backup)
			yield* fresh.seed
			fresh.attach("later", "other", "i1", DAY)
			fresh.first.held.delete("blob-later")
			fresh.attach("other", "kept")
			yield* fresh.ring
			assert.lengthOf(fresh.reports, 1)
			assert.deepStrictEqual(yield* Schema.decodeEffect(Report)(fresh.reports[0] ?? ""), {
				kept: 1,
				missing: [{ name: "plan.txt", blob: "blob-plan" }],
			})
			const resumed = workspace(fresh.first, fresh.second, fresh.storage, fresh.restoring())
			resumed.first.held.set("blob-plan", "the plan")
			yield* TestClock.adjust("1 day")
			yield* resumed.ring
			assert.deepStrictEqual(resumed.board.copies.count(), { kept: 3, waiting: 0, missing: 1 })
			assert.deepStrictEqual(yield* Schema.decodeEffect(Report)(resumed.reports[0] ?? ""), {
				kept: 2,
				missing: [],
			})
			assert.isTrue(yield* Effect.promise(() => restore(memory(), command(resumed, lost.backup))))
		}),
	)

	it.effect("reports every seeded name for shared missing bytes and one blob when repaired", () =>
		Effect.gen(function* () {
			const donor = workspace()
			donor.board.people.join(ADA, "Ada", ada(1))
			donor.board.issues.file(
				{ id: "i1", title: "One", description: "[plan](/api/files/plan)" },
				ada(1),
				"i1",
			)
			donor.attach("plan", "the plan")
			donor.board.issues.copy("i1", "i2", ada(3), "copy")
			const text = donor.board.backupLines(4).next(4) ?? ""
			const fresh = workspace()
			fresh.first.held.set(SEED_LINES_KEY, text)
			yield* fresh.seed
			fresh.board.issues.edit("i2", "archived", false, true, ada(5), "archived")
			fresh.board.issues.purge("i2", ada(6), "purged")
			yield* fresh.ring
			const file = { name: "plan.txt", blob: "blob-plan" }
			assert.deepStrictEqual(yield* Schema.decodeEffect(Report)(fresh.reports[0] ?? ""), {
				kept: 0,
				missing: [file, file],
			})
			fresh.second.held.set("blob-plan", "the plan")
			yield* TestClock.adjust("1 day")
			yield* fresh.ring
			assert.deepStrictEqual(yield* Schema.decodeEffect(Report)(fresh.reports[1] ?? ""), {
				kept: 1,
				missing: [],
			})
			assert.isTrue(yield* Effect.promise(() => restore(memory(), command(fresh, text))))
		}),
	)

	it.effect("finishes checks begun before the seed snapshot was introduced", () =>
		Effect.gen(function* () {
			for (const state of [true, { backup: "legacy" }] as const) {
				const fresh = workspace(bucketOf(), bucketOf(), memoryStorage(), state)
				fresh.board.people.join(ADA, "Ada", ada(1))
				fresh.board.issues.file({ id: "i1", title: "One" }, ada(1), "i1")
				fresh.attach("plan", "the plan")
				yield* TestClock.adjust("2 minutes")
				yield* fresh.ring
				assert.deepStrictEqual(yield* Schema.decodeEffect(Report)(fresh.reports[0] ?? ""), {
					kept: 1,
					missing: [],
				})
				assert.strictEqual(fresh.first.held.has(RECEIPT_KEY), state !== true)
				assert.isUndefined(fresh.restoring())
			}
		}),
	)

	it.effect("does not count a new file in place of a missing one that was purged", () =>
		Effect.gen(function* () {
			const lost = yield* withTwoFiles
			lost.second.held.delete("blob-plan")
			const fresh = workspace(bucketOf(), lost.second)
			fresh.first.held.set(SEED_LINES_KEY, lost.backup)
			yield* fresh.seed
			yield* fresh.ring
			fresh.board.issues.edit("i2", "archived", false, true, ada(DAY), "archived")
			fresh.board.issues.purge("i2", ada(DAY), "purged")
			fresh.attach("replacement", "other")
			yield* TestClock.adjust("1 day")
			yield* fresh.ring
			assert.deepStrictEqual(fresh.board.size().files, { kept: 2, waiting: 0, missing: 0 })
			assert.lengthOf(fresh.reports, 1)
			assert.isFalse(fresh.first.held.has(RECEIPT_KEY))
			assert.isUndefined(fresh.restoring())
			assert.deepStrictEqual(fresh.board.copies.lost("seed"), [])
			assert.isNull(yield* fresh.nextDue(2 * DAY))
			assert.isFalse(yield* Effect.promise(() => restore(memory(), command(fresh, lost.backup))))
		}),
	)

	it.effect("never certifies changed evidence of a missing file", () =>
		Effect.gen(function* () {
			const lost = yield* withTwoFiles
			lost.second.held.delete("blob-notes")
			const fresh = workspace(bucketOf(), lost.second)
			fresh.first.held.set(SEED_LINES_KEY, lost.backup)
			yield* fresh.seed
			yield* fresh.ring
			const original = fresh.first.held.get(RESTORED_KEY) ?? ""
			fresh.first.held.set(RESTORED_KEY, original.replace("blob-notes", "blob-plan"))
			fresh.first.held.set("blob-notes", "the notes")
			yield* TestClock.adjust("1 day")
			yield* fresh.ring
			assert.isFalse(fresh.first.held.has(RECEIPT_KEY))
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
	const pending = Effect.gen(function* () {
		const kira = workspace()
		const { issues, people } = kira.board
		people.join(ADA, "Ada", ada(1))
		issues.file({ id: "i1", title: "One", description: "[plan](/api/files/plan)" }, ada(1), "i1")
		kira.attach("plan", "the plan")
		issues.copy("i1", "i2", ada(3), "copy")
		yield* TestClock.adjust("1 second")
		assert.strictEqual(yield* kira.keep, "Kept")
		const [key = ""] = yield* kira.second.listed("dump/backup-")
		for (const id of ["i1", "i2"]) {
			assert.strictEqual(kira.board.copies.count().waiting, 1)
			issues.edit(id, "archived", false, true, ada(2000), `archive-${id}`)
			issues.purge(id, ada(2001), `purge-${id}`)
			yield* kira.sweep
			assert.strictEqual(kira.first.held.get("blob-plan"), "the plan")
		}
		assert.deepStrictEqual(kira.board.copies.count(), { kept: 0, waiting: 0, missing: 0 })
		assert.isFalse(kira.second.held.has("blob-plan"))
		return { ...kira, key }
	})

	it.effect(
		"restores shared bytes purged before their first copy, after an outage and restart",
		() =>
			Effect.gen(function* () {
				const kira = yield* pending
				kira.second.there.up = false
				yield* TestClock.adjust("1 minute")
				yield* kira.ring
				yield* kira.sweep
				assert.strictEqual(kira.first.held.get("blob-plan"), "the plan")
				const resumed = workspace(kira.first, kira.second, kira.storage)
				kira.second.there.up = true
				yield* TestClock.adjust("1 hour")
				yield* resumed.ring
				yield* resumed.sweep
				assert.isFalse(kira.first.held.has("blob-plan"))
				assert.strictEqual(kira.second.held.get("blob-plan"), "the plan")
				assert.deepStrictEqual(resumed.board.copies.count(), { kept: 0, waiting: 0, missing: 0 })
				const fresh = workspace(bucketOf(), kira.second)
				fresh.first.held.set(SEED_LINES_KEY, kira.second.held.get(kira.key) ?? "")
				assert.strictEqual((yield* fresh.seed).status, 200)
				yield* fresh.ring
				assert.strictEqual(fresh.first.held.get("blob-plan"), "the plan")
				assert.strictEqual(fresh.board.copies.count().kept, 1)
			}),
	)

	const expiring = Effect.gen(function* () {
		const kira = yield* pending
		for (let day = 0; day < 12; day += 1) {
			yield* TestClock.adjust("1 day")
			yield* kira.keep
		}
		assert.isTrue(kira.first.held.has(kira.key))
		assert.strictEqual(kira.first.held.get("blob-plan"), "the plan")
		yield* TestClock.adjust("31 days")
		yield* kira.keep
		assert.isFalse(kira.first.held.has(kira.key))
		assert.isFalse(kira.second.held.has(kira.key))
		yield* TestClock.adjust("1 day")
		return kira
	})

	it.effect("stops retrying and releases uncopied bytes once both buckets drop the backup", () =>
		Effect.gen(function* () {
			const kira = yield* expiring
			yield* kira.keep
			assert.isFalse(kira.first.held.has("blob-plan"))
			assert.isFalse(kira.second.held.has("blob-plan"))
			assert.isNull(kira.board.copies.nextDue())
		}),
	)

	it.effect("still cleans up a copy that finishes while an older backup expires", () =>
		Effect.gen(function* () {
			const kira = yield* expiring
			kira.second.there.duringPut = Effect.asVoid(kira.keep)
			yield* kira.ring
			assert.isTrue(kira.second.held.has("blob-plan"))
			yield* TestClock.adjust("1 day")
			yield* kira.keep
			assert.isFalse(kira.second.held.has("blob-plan"))
			assert.isFalse(kira.first.held.has("blob-plan"))
		}),
	)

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
				assert.deepStrictEqual(kira.board.size().files, { kept: 2, waiting: 0, missing: 0 })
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

	for (const unavailable of ["first", "second"] as const) {
		it.effect(
			`restores files after the first bucket is replaced while the ${unavailable} listing fails`,
			() =>
				Effect.gen(function* () {
					const kira = yield* withTwoFiles
					kira.first.held.clear()
					kira[unavailable].there.up = false
					yield* TestClock.adjust("1 day")
					assert.strictEqual(yield* kira.keep, "Kept")
					kira[unavailable].there.up = true
					yield* TestClock.adjust("1 day")
					assert.strictEqual(yield* kira.keep, "Kept")
					yield* kira.ring
					for (const bucket of [kira.first, kira.second]) {
						assert.strictEqual(bucket.held.get("blob-plan"), "the plan")
						assert.strictEqual(bucket.held.get("blob-notes"), "the notes")
					}
					assert.deepStrictEqual(kira.board.size().files, { kept: 2, waiting: 0, missing: 0 })
				}),
		)
	}

	it.effect(
		"queues recovery before a replacement bucket accepts a backup but loses its reply",
		() =>
			Effect.gen(function* () {
				const kira = yield* withTwoFiles
				kira.first.held.clear()
				yield* TestClock.adjust("1 day")
				const record = yield* readBackupRecord(recordStore())
				yield* record.kept({ at: DAY, bytes: kira.backup.length }, true)
				const interrupted = makeBackupKeeping(
					kira.board,
					{
						write: writing((key, text) => {
							kira.first.held.set(key, text)
							return Effect.fail("lost reply")
						}),
						list: kira.first.listed,
						delete: kira.first.drop,
						second: NO_SECOND,
					},
					record,
				)
				assert.strictEqual(yield* interrupted, "Failed")
				assert.lengthOf(yield* kira.first.listed("dump/backup-"), 1)
				assert.deepStrictEqual(kira.board.size().files, { kept: 0, waiting: 2, missing: 0 })
				yield* kira.ring
				assert.strictEqual(kira.first.held.get("blob-plan"), "the plan")
				assert.strictEqual(kira.first.held.get("blob-notes"), "the notes")
			}),
	)

	it.effect("checks files again when only the second bucket was replaced", () =>
		Effect.gen(function* () {
			const kira = yield* withTwoFiles
			kira.second.held.clear()
			yield* TestClock.adjust("1 day")
			assert.strictEqual(yield* kira.keep, "Kept")
			yield* kira.ring
			assert.strictEqual(kira.second.held.get("blob-plan"), "the plan")
			assert.strictEqual(kira.second.held.get("blob-notes"), "the notes")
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

describe("verifying an attachment in the two buckets", () => {
	const blob = "blob-plan"
	const good = "the plan"
	const wrong = "bad plan"
	const attached = Effect.gen(function* () {
		const kira = workspace()
		kira.board.people.join(ADA, "Ada", ada(1))
		kira.board.issues.file({ id: "i1", title: "One" }, ada(1), "i1")
		kira.attach("plan", good)
		yield* TestClock.adjust("2 minutes")
		return kira
	})

	for (const bad of ["first", "second"] as const) {
		it.effect(`repairs the ${bad} copy even when both lack checksums and sizes match`, () =>
			Effect.gen(function* () {
				const kira = yield* attached
				kira.first.there.checksums = false
				kira.second.there.checksums = false
				kira.second.held.set(blob, good)
				kira[bad].held.set(blob, wrong)
				yield* kira.ring
				assert.strictEqual(kira.first.held.get(blob), good)
				assert.strictEqual(kira.second.held.get(blob), good)
				assert.strictEqual(kira[bad].there.puts, 1)
				assert.strictEqual(kira.board.copies.count().kept, 1)
			}),
		)
	}

	for (const primary of [true, false]) {
		const left = primary ? "two wrong copies" : "a lone wrong backup"
		it.effect(`marks the file missing with ${left}`, () =>
			Effect.gen(function* () {
				const kira = yield* attached
				kira.first.there.checksums = false
				kira.second.there.checksums = false
				if (primary) {
					kira.first.held.set(blob, wrong)
				} else {
					kira.first.held.delete(blob)
				}
				kira.second.held.set(blob, wrong)
				yield* kira.ring
				assert.deepStrictEqual(kira.board.copies.count(), { kept: 0, waiting: 0, missing: 1 })
				assert.strictEqual(kira.first.there.puts + kira.second.there.puts, 0)
			}),
		)
	}

	it.effect("reads only the body without a checksum and leaves both good copies in place", () =>
		Effect.gen(function* () {
			const kira = yield* attached
			kira.second.there.checksums = false
			kira.second.held.set(blob, good)
			yield* kira.ring
			assert.strictEqual(kira.first.there.gets, 0)
			assert.strictEqual(kira.second.there.gets, 1)
			assert.strictEqual(kira.first.there.puts + kira.second.there.puts, 0)
			assert.strictEqual(kira.board.copies.count().kept, 1)
		}),
	)

	it.effect("retries an interrupted read before restoring a missing primary", () =>
		Effect.gen(function* () {
			const kira = yield* attached
			kira.first.held.delete(blob)
			kira.second.held.set(blob, good)
			kira.second.there.checksums = false
			kira.second.there.interrupted = true
			yield* kira.ring
			assert.deepStrictEqual(kira.board.copies.count(), { kept: 0, waiting: 1, missing: 0 })
			assert.isFalse(kira.first.held.has(blob))
			kira.second.there.interrupted = false
			yield* TestClock.adjust("1 hour")
			yield* kira.ring
			assert.strictEqual(kira.first.held.get(blob), good)
			assert.strictEqual(kira.board.copies.count().kept, 1)
		}),
	)
})
