import { assert, describe, it } from "vitest"
import { canary, exitOf } from "../tools/AgentsCanary.ts"
import type { CanaryStage, Reply } from "../tools/AgentsCanary.ts"
import type { Answer, Fields } from "../tools/RehearseRewind.ts"

const NOW = 1234
const WORD = `canary${NOW}`
const FILE = `canary-${NOW}.txt`
const SESSION = "code_abc"
const FORK = `code_canary_${NOW}`

interface Service {
	/** the bot never answers */
	silent?: boolean
	/** its session never gets to the end of its first turn */
	stuck?: boolean
	/** putting back leaves the file there */
	keeps?: boolean
	/** the host cannot fork */
	cannotFork?: boolean
	/** no sign-in cookie was given */
	noCookie?: boolean
}

/** The agents' service and kira over it, as far as the canary asks of them. */
const world = (service: Service = {}) => {
	const said: Array<string> = []
	const channel: Array<string> = []
	let reads = 0
	let filed = true
	const ok = (value: Fields): Answer => ({ ok: true, text: JSON.stringify(value) })
	const door: CanaryStage["door"] = (tool, args) => {
		if (tool === "act" && args["command"] === "MessagePost") {
			const input = args["input"]
			channel.push(
				typeof input === "object" && input !== null && "body" in input ? String(input.body) : "",
			)
			return Promise.resolve(ok({ done: "posted" }))
		}
		if (tool === "act" && args["command"] === "CodeStart") {
			return Promise.resolve(ok({ done: "started", code: SESSION }))
		}
		if (tool === "get" && args["channel"] !== undefined) {
			reads += 1
			if (reads === 3 && !service.silent) {
				channel.push(`the bot: ${WORD}`)
			}
			return Promise.resolve({ ok: true, text: channel.join("\n") })
		}
		if (tool === "get" && (args["code"] === SESSION || args["code"] === FORK)) {
			return Promise.resolve(
				ok({
					code: {
						id: args["code"],
						turn: service.stuck && args["code"] === SESSION ? "working" : "ready",
					},
				}),
			)
		}
		return Promise.resolve({ ok: false, text: "not asked" })
	}
	const api: CanaryStage["api"] = (method, path, body) => {
		const reply = (status: number, json?: Fields): Promise<Reply> =>
			Promise.resolve({ status, body: json })
		if (path === `/api/code/sessions/${SESSION}/work`) {
			return reply(200, {
				files: filed ? [{ path: `repo/${FILE}`, kind: "added", lines: null }] : [],
				more: 0,
			})
		}
		if (path.startsWith(`/api/code/sessions/${SESSION}/files-back?turn=7`)) {
			return reply(200, { _tag: "Offered", work: { files: [], more: 0 } })
		}
		if (method === "POST" && path === `/api/code/sessions/${SESSION}/files-back`) {
			said.push(`back ${JSON.stringify(body)}`)
			filed = service.keeps === true
			return reply(200, { told: true })
		}
		if (method === "GET" && path === `/api/code/sessions/${SESSION}/fork`) {
			return reply(200, { offered: service.cannotFork !== true })
		}
		if (method === "POST" && path === `/api/code/sessions/${SESSION}/fork`) {
			said.push(`fork ${JSON.stringify(body)}`)
			return reply(200, { id: FORK })
		}
		return reply(404)
	}
	const stage: CanaryStage = {
		door,
		api: service.noCookie ? null : api,
		events: service.noCookie
			? null
			: () =>
					Promise.resolve([
						{ seq: 3, type: "agent.message", text: "writing" },
						{ seq: 7, type: "session.status_idle", text: "end_turn" },
					]),
		sleep: () => Promise.resolve(),
		now: () => NOW,
		say: (line) => said.push(line),
	}
	return { stage, said }
}

const WHERE = { channel: "general", bot: "helper" }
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
		// put back to before the turn that ended at 7, forked from the same
		assert.isTrue(said.some((line) => line.startsWith("back") && line.includes('"turn":7')))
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

	it("skips the flows that need a sign-in without one, and is not a pass", async () => {
		const outcomes = await canary(world({ noCookie: true }).stage, WHERE)
		assert.deepStrictEqual(statuses(outcomes), {
			bot: "PASS",
			session: "PASS",
			files: "SKIP",
			putBack: "SKIP",
			fork: "SKIP",
		})
		assert.strictEqual(exitOf(outcomes), 3)
	})
})
