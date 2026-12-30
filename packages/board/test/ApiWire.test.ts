import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { UndoGroup } from "../src/Sessions.ts"
import { HostedBotEdit } from "../src/ApiPeople.ts"
import { GoBack, GroupUndo, ProjectEdit, PullsOpen, WorkspaceSizeGet } from "../src/ApiWork.ts"
import { FileCopies } from "../src/BlobCopies.ts"
import { Value } from "../src/Sql.ts"
import { Api } from "../src/Api.ts"

// The wire: every call a page or a bot may make, with what it sends and what it gets back. An old
// page meets a new server after a deploy and the other way round, so this is the one thing a
// reorganisation of Api.ts must not move. Each call's four parts are kept as a digest of their JSON
// Schema in ApiWire.snapshot.json; `UPDATE_API_WIRE=1 bunx vitest run test/ApiWire.test.ts` writes it
// again. A change to a line of it is a change to the wire, and is made on purpose.

const SNAPSHOT = new URL("./ApiWire.snapshot.json", import.meta.url)

/** A schema as the wire sees it: its JSON Schema, or its representation where JSON Schema cannot say it. */
const wireOf = (schema: Schema.Top) => {
	try {
		return Schema.toJsonSchemaDocument(schema)
	} catch {
		return { representation: Schema.toRepresentation(schema) }
	}
}

const digest = (value: ReturnType<typeof wireOf>) =>
	createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16)

const wire = () =>
	Object.fromEntries(
		[...Api.requests.entries()]
			.toSorted(([one], [other]) => (one < other ? -1 : one > other ? 1 : 0))
			.map(([tag, rpc]) => [
				tag,
				{
					payload: digest(wireOf(rpc.payloadSchema)),
					success: digest(wireOf(rpc.successSchema)),
					error: digest(wireOf(rpc.errorSchema)),
					middlewares: [...rpc.middlewares].map((each) => String(each.key ?? each)),
				},
			]),
	)

describe("the wire", () => {
	it("keeps workspace size answers readable across the addition of the secondary backup time", () => {
		const old = Schema.Struct({
			bytes: Schema.NullOr(Schema.Int),
			backup: Schema.NullOr(Schema.Struct({ at: Schema.Int, bytes: Schema.Int })).pipe(
				Schema.withDecodingDefaultKey(Effect.succeed(null)),
			),
			files: Schema.NullOr(FileCopies).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		})
		const current = WorkspaceSizeGet.successSchema
		const legacy = {
			bytes: 500,
			backup: { at: 20, bytes: 300 },
			files: { kept: 3, waiting: 1, missing: 0 },
		}
		const decode = Schema.decodeUnknownSync(current)
		assert.deepStrictEqual(decode(Schema.encodeSync(old)(legacy)), legacy)
		assert.deepStrictEqual(decode({ bytes: null }), { bytes: null, backup: null, files: null })
		for (const secondAt of [null, 10, 20]) {
			const answer = { ...legacy, backup: { ...legacy.backup, secondAt } }
			const encoded = Schema.encodeSync(current)(answer)
			assert.deepStrictEqual(Schema.decodeUnknownSync(old)(encoded), legacy)
			assert.deepStrictEqual(decode(encoded), answer)
		}
	})

	it("reads older pull request calls without treating a malformed page as the first one", () => {
		const decode = Schema.decodeUnknownResult(PullsOpen.payloadSchema)
		assert.strictEqual(decode(undefined)._tag, "Success")
		assert.strictEqual(decode(null)._tag, "Success")
		assert.deepStrictEqual(Schema.decodeSync(PullsOpen.payloadSchema)({ after: "cursor" }), {
			after: "cursor",
		})
		assert.strictEqual(decode({ after: 2 })._tag, "Failure")
	})

	it("keeps a project date pair out of servers that check only the edited date", () => {
		const was = { start: 20_270_101, target: null }
		const request = { id: "p", field: "start", was, to: 20_270_205, key: "move" }
		assert.strictEqual(
			Schema.decodeUnknownResult(ProjectEdit.payloadSchema)(request)._tag,
			"Success",
		)
		assert.strictEqual(
			Schema.decodeUnknownResult(Schema.Struct({ was: Value }))(request)._tag,
			"Failure",
		)
	})

	it("rejects incompatible shared bot draft actions in both directions", () => {
		const old = Schema.Struct({
			id: Schema.String,
			edit: Schema.Struct({
				publish: Schema.optional(Schema.Boolean),
				discard: Schema.optional(Schema.Boolean),
			}),
		})
		const id = `agent_${"a".repeat(32)}`
		const decode = Schema.decodeUnknownResult(HostedBotEdit.payloadSchema)
		for (const action of ["publish", "discard"]) {
			const legacy = { id, edit: { [action]: true } }
			assert.strictEqual(Schema.decodeResult(old)(legacy)._tag, "Success")
			assert.strictEqual(decode(legacy)._tag, "Failure")
			for (const draft of ["Be brief.", ""]) {
				const reviewed = { id, edit: { [action]: draft } }
				assert.strictEqual(decode(reviewed)._tag, "Success")
				assert.strictEqual(Schema.decodeResult(old)(reviewed)._tag, "Failure")
			}
		}
	})

	it("rejects unchecked group confirmations across versions in both directions", () => {
		const old = Schema.Struct({ group: UndoGroup, key: Schema.String })
		const group = { from: 1, until: 9 }
		const decode = Schema.decodeUnknownResult(GroupUndo.payloadSchema)
		assert.strictEqual(decode({ group, key: "k" })._tag, "Failure")
		for (const action of [
			{ reviewed: { group, revision: "version" } },
			{ undo: "k" },
			{ rows: "imp" },
		]) {
			const request = { action, key: "next" }
			assert.strictEqual(decode(request)._tag, "Success")
			assert.strictEqual(Schema.decodeUnknownResult(old)(request)._tag, "Failure")
		}
	})
	it("rejects a restore that only names the historical version", () => {
		const old = Schema.Struct({
			type: Schema.String,
			id: Schema.String,
			seq: Schema.Int,
			key: Schema.String,
		})
		const legacy = { type: "issue", id: "a", seq: 1, key: "k" }
		const reviewed = { type: "issue", id: "a", reviewed: { seq: 1, revision: "version" }, key: "k" }
		assert.strictEqual(Schema.decodeUnknownResult(GoBack.payloadSchema)(legacy)._tag, "Failure")
		assert.strictEqual(Schema.decodeUnknownResult(GoBack.payloadSchema)(reviewed)._tag, "Success")
		assert.isFalse(Schema.is(old)(reviewed))
	})
	it("is what it was: every call's tag, payload, answer and error", () => {
		const now = wire()
		if (process.env["UPDATE_API_WIRE"] === "1") {
			writeFileSync(SNAPSHOT, `${JSON.stringify(now, null, "\t")}\n`)
		}
		const kept = JSON.parse(readFileSync(SNAPSHOT, "utf8"))
		assert.deepStrictEqual(Object.keys(now), Object.keys(kept))
		for (const tag of Object.keys(kept)) {
			assert.deepStrictEqual(now[tag], kept[tag], `${tag} changed on the wire`)
		}
	})
})
