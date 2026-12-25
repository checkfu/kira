import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeBotTending, NO_SKILLS } from "../src/BotTending.ts"
import { makeCheckfu } from "../src/Checkfu.ts"
import { Board as BoardService, Pulse } from "../src/Services.ts"

// A bot's skills reach the agent service: each kept there as an artifact with a SKILL.md, a new
// version when its words change, and the bot's agent told which it has, at which version.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const REPORT = {
	name: "weekly-report",
	when: 'When asked: "the weekly report"',
	text: "# Weekly report\n1. Read what closed.",
}
const FILE = `---\nname: "weekly-report"\ndescription: "When asked: \\"the weekly report\\""\n---\n${REPORT.text}\n`

const Files = Schema.Array(Schema.Struct({ path: Schema.String, content: Schema.String }))
const readMade = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Struct({ files: Files })))
const readVersion = Schema.decodeUnknownSync(
	Schema.fromJsonString(Schema.Struct({ version: Schema.Int, files: Files })),
)
const Told = Schema.Struct({
	skills: Schema.optional(
		Schema.Array(
			Schema.Struct({
				type: Schema.Literal("skill"),
				artifact_id: Schema.String,
				version: Schema.Int,
			}),
		),
	),
})
const readTold = Schema.decodeUnknownSync(Schema.fromJsonString(Told))

/** An agent service that keeps artifacts as the true one does, and hears what its agent is told. */
const host = (options: { readonly skills: boolean } = { skills: true }) => {
	const artifacts = new Map<string, Array<string>>()
	const told: Array<typeof Told.Type> = []
	let made = 0
	const gone = (what: string) =>
		Response.json(
			{ type: "error", error: { type: "not_found_error", message: `${what} not found.` } },
			{ status: 404 },
		)
	const answer = (method: string, path: string, body: string): Response => {
		const id = /^\/v1\/artifacts\/([^/]+)/u.exec(path)?.[1]
		const kept = id === undefined ? undefined : artifacts.get(id)
		if (path === "/v1/artifacts" && method === "POST") {
			made += 1
			artifacts.set(`artifact_${made}`, [readMade(body).files[0]?.content ?? ""])
			return Response.json({ id: `artifact_${made}`, version: 1 })
		}
		if (id !== undefined && kept === undefined) {
			return gone(`Artifact ${id}`)
		}
		if (kept !== undefined && path.endsWith("/versions")) {
			const asked = readVersion(body)
			if (asked.version !== kept.length) {
				return Response.json(
					{
						type: "error",
						error: { type: "conflict_error", message: `It is at version ${kept.length}.` },
					},
					{ status: 409 },
				)
			}
			kept.push(asked.files[0]?.content ?? "")
			return Response.json({ artifact_id: id, version: kept.length })
		}
		if (kept !== undefined) {
			return Response.json({ id, version: kept.length })
		}
		// what the agent holds now, which a change is made over (its version moves with each change)
		if (path === "/v1/agents/agent_1" && method === "GET") {
			return Response.json({
				id: "agent_1",
				version: told.length + 1,
				model: { id: "model-a" },
				tools: [],
			})
		}
		if (path === "/v1/agents/agent_1" && method === "POST") {
			const heard = readTold(body)
			const unknown = heard.skills?.find((skill) => !artifacts.has(skill.artifact_id))
			if (unknown !== undefined) {
				return gone(`Artifact ${unknown.artifact_id}`)
			}
			told.push(heard)
			return Response.json({ id: "agent_1" })
		}
		if (path === "/v1/agents" && method === "POST") {
			return Response.json({ id: "agent_1" })
		}
		if (path === "/v1/models") {
			return Response.json({ data: [{ id: "model-a" }], next_page: null })
		}
		if (path.endsWith("openapi.json")) {
			return Response.json({
				paths: options.skills ? { "/v1/artifacts/{artifact_id}/skill": { get: {} } } : {},
			})
		}
		return method === "POST"
			? Response.json({ id: "made_1" })
			: Response.json({ data: [], next_page: null })
	}
	const layer = Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request) =>
			Effect.sync(() =>
				HttpClientResponse.fromWeb(
					request,
					answer(
						request.method,
						new URL(request.url).pathname,
						request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "",
					),
				),
			),
		),
	)
	return { artifacts, told, layer }
}

/** A board with Ada's bot Max, which has one skill, and the agent service it lives on. */
const setUp = (options?: { readonly skills: boolean }) =>
	Effect.gen(function* () {
		const service = host(options)
		const checkfu = yield* makeCheckfu(
			{ url: "http://host.test", key: Redacted.make("k") },
			service.layer,
		)
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.hosted.make(
			{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
			person(ADA, 2),
			"https://door.example",
		)
		board.skills.make({ id: "s1", ...REPORT }, person(ADA, 3), "k1")
		board.skills.give(MAX, [], ["s1"], person(ADA, 4), "g1")
		const tend = yield* makeBotTending(checkfu, (work) => work).pipe(
			Effect.provide([
				Layer.succeed(BoardService, board),
				Layer.succeed(Pulse, { tell: Effect.void }),
			]),
		)
		return { ...service, board, tend, checkfu }
	})

describe("a bot's skills on the agent service", () => {
	it.effect("are kept there, each a SKILL.md, and its agent is told it has them", () =>
		Effect.gen(function* () {
			const { board, tend, artifacts, told } = yield* setUp()
			// made first, then told its skills, before its first chat
			yield* tend
			assert.deepStrictEqual([...artifacts], [["artifact_1", [FILE]]])
			assert.deepStrictEqual(told.at(-1)?.skills, [
				{ type: "skill", artifact_id: "artifact_1", version: 1 },
			])
			assert.isFalse(board.hosted.get(MAX)?.behind)
		}),
	)

	it.effect("get a new version when their words change, and none when they don't", () =>
		Effect.gen(function* () {
			const { board, tend, artifacts, told } = yield* setUp()
			yield* tend
			board.hosted.edit(MAX, { name: "Maxine" }, person(ADA, 5))
			yield* tend
			assert.strictEqual(artifacts.get("artifact_1")?.length, 1)
			board.skills.save(
				{ id: "s1", was: REPORT, to: { ...REPORT, text: "Ask first." } },
				person(ADA, 6),
				"k2",
			)
			yield* tend
			assert.strictEqual(artifacts.get("artifact_1")?.length, 2)
			assert.strictEqual(told.at(-1)?.skills?.[0]?.version, 2)
			// put away, the bot is told it has none
			board.skills.archive("s1", true, person(ADA, 7), "k3")
			yield* tend
			assert.deepStrictEqual(told.at(-1)?.skills, [])
		}),
	)

	it.effect("follow a version whose answer was lost", () =>
		Effect.gen(function* () {
			const { board, tend, artifacts, told } = yield* setUp()
			yield* tend
			artifacts.get("artifact_1")?.push("made, and never heard of")
			board.skills.save(
				{ id: "s1", was: REPORT, to: { ...REPORT, text: "Ask first." } },
				person(ADA, 6),
				"k2",
			)
			yield* tend
			assert.strictEqual(told.at(-1)?.skills?.[0]?.version, 3)
		}),
	)

	it.effect("are kept there again when it no longer has them", () =>
		Effect.gen(function* () {
			const { board, tend, artifacts, told } = yield* setUp()
			yield* tend
			artifacts.clear()
			board.hosted.edit(MAX, { name: "Maxine" }, person(ADA, 5))
			yield* tend
			assert.deepStrictEqual([...artifacts], [["artifact_2", [FILE]]])
			assert.strictEqual(told.at(-1)?.skills?.[0]?.artifact_id, "artifact_2")
			assert.strictEqual(board.hosted.get(MAX)?.state, "ready")
		}),
	)

	it.effect("are left as the host holds them when only its connections are told", () =>
		Effect.gen(function* () {
			const { tend, checkfu, told } = yield* setUp()
			yield* tend
			const before = told.length
			yield* checkfu.updateBot(
				"agent_1",
				{ kiraId: MAX, name: "Max", instructions: "", model: null, person: "Ada", again: null },
				{ door: "https://door.example", connections: [], signIns: [] },
			)
			// told what it holds of connections, and no skills entry: the host keeps the ones it has
			assert.strictEqual(told.length, before + 1)
			assert.isUndefined(told.at(-1)?.skills)
		}),
	)

	it.effect("fail the bot, in words, on an agent service that has none to give", () =>
		Effect.gen(function* () {
			const { board, tend, artifacts } = yield* setUp({ skills: false })
			yield* tend
			assert.strictEqual(board.hosted.get(MAX)?.failure, NO_SKILLS)
			assert.strictEqual(artifacts.size, 0)
		}),
	)
})
