import { refusal } from "@kira/board/Refused"
import { CodeHostFailed, CodeNotAllowed, CodeNotFound } from "@kira/wire/CodeApi"
import { Cause, Effect, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { assert, describe, it } from "vitest"
import { readFrom, unreadWords } from "../src/CodeRun.ts"
import { stillOpen } from "../src/StillOpen.ts"

// What an open page shows of a read that worked once and then failed.

const failedWith = (error: unknown) =>
	AsyncResult.failureWithPrevious(Cause.fail(error), {
		previous: Option.some(AsyncResult.success("what was read")),
	})

describe("what was read before a read failed", () => {
	it("is shown no more once the server says it is not there for this reader", () => {
		for (const error of [
			refusal("NotFound"),
			refusal("NotYours"),
			refusal("NotAMember"),
			new CodeNotFound({ error: "There is no such session." }),
			new CodeNotAllowed({ error: "Only its person may." }),
		]) {
			assert.isTrue(Option.isNone(stillOpen(failedWith(error))), error._tag)
		}
	})

	it("stays while kira can't be reached or can't answer, and while a person signs in again", () => {
		for (const error of [
			refusal("Unavailable"),
			refusal("SignedOut"),
			new CodeHostFailed({ error: "The agent service did not answer." }),
			"Couldn't reach the server.",
		]) {
			assert.deepStrictEqual(stillOpen(failedWith(error)), Option.some("what was read"))
		}
	})

	it("is the answer itself while a read works, and nothing before the first", () => {
		assert.deepStrictEqual(stillOpen(AsyncResult.success(1)), Option.some(1))
		assert.isTrue(Option.isNone(stillOpen(AsyncResult.initial())))
	})
})

/** Why a query's read of this answer fails. */
const unread = (status: number, body: string) =>
	readFrom(
		HttpClient.make((request) =>
			Effect.succeed(HttpClientResponse.fromWeb(request, new Response(body, { status }))),
		),
		HttpClientRequest.get("http://kira/api/code/sessions/code_one/shells"),
		Schema.Struct({ shells: Schema.Array(Schema.String) }),
	).pipe(Effect.flip, Effect.runPromise)

describe("a read the server refuses", () => {
	it("takes what was read off the page where it is not there for its reader, in the server's words", async () => {
		for (const status of [403, 404]) {
			const why = await unread(status, JSON.stringify({ error: "Not yours to read." }))
			assert.strictEqual(unreadWords(why), "Not yours to read.")
			assert.isTrue(Option.isNone(stillOpen(failedWith(why))), String(status))
		}
	})

	it("keeps it where the machine is only away, or the server does not know the address yet", async () => {
		for (const why of [
			await unread(409, JSON.stringify({ error: "Its machine is not connected right now." })),
			await unread(404, "Not Found"),
			await unread(403, "Forbidden"),
		]) {
			assert.deepStrictEqual(stillOpen(failedWith(why)), Option.some("what was read"))
		}
	})

	it("is how every query reads: none goes through `call`, which has the words alone", () => {
		const source = join(import.meta.dirname, "../src")
		const queries = readdirSync(source, { recursive: true, encoding: "utf8" })
			.filter((file) => file.endsWith(".ts"))
			.flatMap((file) => [
				...readFileSync(join(source, file), "utf8").matchAll(
					/class (\w+) extends Query\.Service<.*?\n\}\n/gsu,
				),
			])
		assert.isAbove(queries.length, 20)
		assert.deepStrictEqual(
			queries.flatMap(([body, name]) => (/\bcall\(/u.test(body) ? [name] : [])),
			[],
		)
	})
})
