import { assert, describe, it } from "vitest"
import { canary, exitOf } from "../tools/AgentsCanary.ts"
import type { CanaryStage, Reply } from "../tools/AgentsCanary.ts"
import type { Answer, Fields } from "../tools/RehearseRewind.ts"

const NOW = 1234
const WORD = `canary${NOW}`
const FILE = "canary-1234-second.txt"
const SESSION = "code_abc"
const FORK = "code_canary_1234"
const BOT = "agent_" + "a".repeat(32)
const WHERE = { channel: "general", bot: BOT }
interface Service {
	silent?: boolean
	started?: boolean
	stuck?: boolean
	keeps?: boolean
	cannotFork?: boolean
	noCookie?: boolean
	pending?: boolean
	approved?: boolean
	noBack?: boolean
	wrongReply?: boolean
	leaked?: boolean
	wrongFirst?: boolean
}

const world = (service: Service = {}) => {
	const said: Array<string> = []
	let prompt = ""
	let second = false
	let forked = false
	let starts = 0
	const ok = (value: Fields): Answer => ({ ok: true, text: JSON.stringify(value) })
	const door: CanaryStage["door"] = (_, args) => {
		const input = args["input"]
		if (args["command"] === "MessagePost") {
			prompt = typeof input === "object" && input && "body" in input ? String(input.body) : ""
			return Promise.resolve(ok({ message: "m1" }))
		}
		starts++
		return Promise.resolve(
			service.pending
				? { ok: false, text: JSON.stringify({ refused: "NeedsApproval" }) }
				: ok({ done: "Started /code/" + SESSION }),
		)
	}
	const api: CanaryStage["api"] = (method, path, body) => {
		const reply = (status: number, json?: Fields): Promise<Reply> =>
			Promise.resolve({ status, body: json })
		const url = new URL(path, "https://fixture.invalid")
		if (path.endsWith("/messages")) {
			second = true
			return reply(204)
		}
		if (url.pathname.endsWith("/files/content")) {
			const name = url.searchParams.get("path")
			const text =
				name === "/workspace/canary-1234-first.txt"
					? service.wrongFirst
						? "wrong"
						: WORD
					: name === "/workspace/" + FILE && second
						? WORD + "b"
						: name === "/workspace/canary-1234-fork.txt" &&
							  forked &&
							  (path.includes(FORK) || service.leaked)
							? WORD
							: null
			return reply(
				200,
				text === null ? { _tag: "Gone", path: name } : { _tag: "Text", text, path: name },
			)
		}
		if (path.endsWith("/files-back?turn=19")) {
			return reply(
				200,
				service.noBack
					? { _tag: "Cannot" }
					: {
							_tag: "Offered",
							work: { files: [{ path: "/workspace/" + FILE, kind: "removed" }], more: 0 },
						},
			)
		}
		if (method === "POST" && path.endsWith("/files-back")) {
			said.push("back " + JSON.stringify(body))
			second = service.keeps === true
			return reply(200, { told: true })
		}
		if (method === "GET" && path.endsWith("/fork")) {
			return reply(200, { offered: service.cannotFork !== true })
		}
		if (method === "POST" && path.endsWith("/fork")) {
			said.push("fork " + JSON.stringify(body))
			forked = true
			return reply(200, { id: FORK })
		}
		return reply(404)
	}
	const stage: CanaryStage = {
		door,
		api: service.noCookie ? null : api,
		owner: {
			channel: () => Promise.resolve("c1"),
			thread: () => {
				const original = {
					id: "m1",
					body: prompt,
					by: "person",
					home: "c1",
					parent: null,
					createdAt: NOW,
					archived: false,
				}
				const answer = { ...original, id: "m2", parent: "m1", body: WORD, by: BOT }
				return Promise.resolve([
					original,
					{ ...answer, id: "m3", by: "other" },
					{ ...answer, id: "m4", home: "other" },
					{ ...answer, id: "m5", body: prompt },
					...(service.silent ? [] : [answer]),
				])
			},
			started: () => Promise.resolve(service.started === true),
			approved: () => Promise.resolve(service.approved ? SESSION : undefined),
		},
		events: (id, _, after, asked) => {
			const seq = id === FORK ? 24 : after === 7 ? 19 : 7
			return Promise.resolve(
				service.stuck
					? []
					: [
							{ seq: 1, type: "session.status_idle", text: "end_turn" },
							{ seq: seq - 3, type: "user.message", text: asked },
							{ seq: seq - 2, type: "session.status_idle", text: "requires_action" },
							{ seq: seq - 1, type: "agent.message", text: service.wrongReply ? "wrong" : WORD },
							{ seq, type: "session.status_idle", text: "end_turn" },
						],
			)
		},
		sleep: () => Promise.resolve(),
		now: () => NOW,
		say: (line) => said.push(line),
	}
	return { stage, said, starts: () => starts }
}
const statuses = (outcomes: Awaited<ReturnType<typeof canary>>) =>
	Object.fromEntries(outcomes.map((each) => [each.flow, each.status]))

describe("the agents' canary", () => {
	it("passes every flow on a service that does what kira asks, and exits 0", async () => {
		const { stage, said } = world()
		const outcomes = await canary(stage, WHERE)
		assert.deepStrictEqual(statuses(outcomes), {
			bot: "PASS",
			session: "PASS",
			files: "PASS",
			putBack: "PASS",
			fork: "PASS",
		})
		assert.strictEqual(exitOf(outcomes), 0)
		// The first turn made a save. Only the second can be put back.
		assert.isTrue(said.some((line) => line.startsWith("back") && line.includes('"turn":19')))
		assert.isTrue(said.some((line) => line.startsWith("fork") && line.includes('"at":7')))
		// each flow is said as it is done
		assert.strictEqual(said.filter((line) => /^(PASS|FAIL|SKIP)/u.test(line)).length, 5)
	})

	it("fails the bot that does not answer, and still runs what does not need it", async () => {
		const outcomes = await canary(world({ silent: true }).stage, WHERE)
		assert.strictEqual(statuses(outcomes)["bot"], "FAIL")
		assert.strictEqual(statuses(outcomes)["fork"], "PASS")
		assert.strictEqual(exitOf(outcomes), 1)
	})

	it("fails a session that does not finish its turn, and skips what needs it", async () => {
		const outcomes = await canary(world({ stuck: true }).stage, WHERE)
		assert.deepStrictEqual(statuses(outcomes), {
			bot: "PASS",
			session: "FAIL",
			files: "SKIP",
			putBack: "SKIP",
			fork: "SKIP",
		})
		assert.strictEqual(exitOf(outcomes), 1)
	})

	it("fails a put back that leaves the file in Files", async () => {
		const outcomes = await canary(world({ keeps: true }).stage, WHERE)
		assert.strictEqual(statuses(outcomes)["putBack"], "FAIL")
		assert.include(outcomes.find((each) => each.flow === "putBack")?.note ?? "", FILE)
	})

	it("fails a fork the host does not offer", async () => {
		const outcomes = await canary(world({ cannotFork: true }).stage, WHERE)
		assert.strictEqual(statuses(outcomes)["fork"], "FAIL")
	})

	it("avoids side effects without an owner cookie", async () => {
		const { stage, starts } = world({ noCookie: true })
		const outcomes = await canary(stage, WHERE)
		assert.isTrue(outcomes.every((row) => row.status === "SKIP"))
		assert.strictEqual(starts(), 0)
		assert.strictEqual(exitOf(outcomes), 3)
	})
	it("waits for approval and uses the approved session without another start", async () => {
		for (const approved of [false, true]) {
			const { stage, starts } = world({ pending: true, approved })
			const outcomes = await canary(stage, WHERE)
			assert.strictEqual(starts(), 1)
			assert.strictEqual(exitOf(outcomes), approved ? 0 : 3)
			assert.isTrue(outcomes.slice(1).every((row) => row.status === (approved ? "PASS" : "SKIP")))
		}
	})
	it("distinguishes a started bot from a missing start and ignores echoes and unrelated replies", async () => {
		const outcomes = await canary(world({ silent: true, started: true }).stage, WHERE)
		assert.strictEqual(statuses(outcomes)["bot"], "FAIL")
		assert.include(outcomes[0]?.note ?? "", "started but never replied")
	})
	it("does not restore without an offer or after a content mismatch", async () => {
		for (const service of [{ noBack: true }, { wrongFirst: true }]) {
			const { stage, said } = world(service)
			assert.strictEqual(exitOf(await canary(stage, WHERE)), 1)
			assert.isFalse(said.some((line) => line.startsWith("back")))
		}
	})
	it("rejects a wrong answer or a fork that changed its parent", async () => {
		for (const service of [{ wrongReply: true }, { leaked: true }]) {
			assert.strictEqual(statuses(await canary(world(service).stage, WHERE))["fork"], "FAIL")
		}
	})
})
