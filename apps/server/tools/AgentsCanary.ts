import { Data, Schema } from "effect"
import type { Answer, Fields } from "./RehearseRewind.ts"

export interface Reply {
	readonly status: number
	readonly body: Schema.Json | undefined
}
export interface Owner {
	readonly channel: (name: string) => Promise<string | undefined>
	readonly thread: (
		id: string,
		message: string,
	) => Promise<
		ReadonlyArray<{
			readonly id: string
			readonly by: string
			readonly home: string
			readonly archived: boolean
			readonly parent: string | null
			readonly body: string
			readonly createdAt: number
		}>
	>
	readonly started: (bot: string, at: number) => Promise<boolean>
	readonly approved: (title: string, prompt: string) => Promise<string | undefined>
}
export interface CanaryStage {
	readonly door: (tool: "act" | "get", args: Fields) => Promise<Answer>
	readonly owner: Owner | null
	readonly api: ((method: "GET" | "POST", path: string, body?: Fields) => Promise<Reply>) | null
	readonly events:
		| ((
				session: string,
				within: number,
				after: number,
				prompt: string,
		  ) => Promise<ReadonlyArray<Fields>>)
		| null
	readonly sleep: (ms: number) => Promise<void>
	readonly now: () => number
	readonly say: (line: string) => void
}
export type Flow = "bot" | "session" | "files" | "putBack" | "fork"
export interface Outcome {
	readonly flow: Flow
	readonly status: "PASS" | "FAIL" | "SKIP"
	readonly note: string
}
export interface CanaryWhere {
	readonly channel: string
	readonly bot: string
}
const TRIES = 40
const EVERY = 3000
const WITHIN = TRIES * EVERY
class Stop extends Data.TaggedError("Stop")<{
	readonly message: string
	readonly skip?: boolean
}> {}
const stop = (message: string): never => {
	throw new Stop({ message })
}
const isObject = Schema.is(Schema.Record(Schema.String, Schema.Json))
const parse = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)),
)
const response = (answer: Answer): Fields => {
	const found = parse(answer.text)
	if (found._tag === "None" || (!answer.ok && !found.value["refused"])) {
		return stop("The door returned no usable answer.")
	}
	return found.value
}
const sessionPath = (id: string) => "/api/code/sessions/" + id

/** A fork can replay its parent's history. Only a completed turn following this prompt counts. */
export const completed = (events: ReadonlyArray<Fields>, after: number, prompt: string) => {
	let seen = false
	let reply = ""
	for (const event of events) {
		const seq = event["seq"]
		if (typeof seq !== "number" || seq <= after) {
			continue
		}
		const text = event["text"]
		if (event["type"] === "user.message") {
			seen = typeof text === "string" && text.includes(prompt)
			reply = ""
		}
		if (!seen) {
			continue
		}
		if (event["type"] === "agent.message" && typeof text === "string") {
			reply = text.trim()
		}
		if (event["type"] === "session.status_idle" && text === "end_turn") {
			return { seq, reply }
		}
	}
	return undefined
}

const write = (file: string, text: string) =>
	"In the workspace root create only " +
	file +
	" with exactly " +
	text +
	" and no trailing newline. Stop."

const isStop = Schema.is(
	Schema.TaggedStruct("Stop", { message: Schema.String, skip: Schema.optionalKey(Schema.Boolean) }),
)
export const canary = async (
	stage: CanaryStage,
	where: CanaryWhere,
): Promise<ReadonlyArray<Outcome>> => {
	const outcomes: Array<Outcome> = []
	const record = (flow: Flow, status: Outcome["status"], note: string) => {
		outcomes.push({ flow, status, note })
		stage.say(status.padEnd(4) + " " + flow.padEnd(8) + " " + note)
	}
	const attempt = async (flow: Flow, go: () => Promise<string>) => {
		try {
			record(flow, "PASS", await go())
			return true
		} catch (error) {
			record(
				flow,
				isStop(error) && error.skip ? "SKIP" : "FAIL",
				isStop(error) ? error.message : "Request failed or timed out.",
			)
			return false
		}
	}
	const { api, events, owner } = stage
	if (!owner || !api || !events) {
		for (const flow of ["bot", "session", "files", "putBack", "fork"] as const) {
			record(flow, "SKIP", "Set KIRA_CANARY_COOKIE for owner verification before starting.")
		}
		return outcomes
	}
	const stamp = stage.now()
	const word = "canary" + stamp
	const title = "Canary " + stamp
	const bot = where.bot.replace(/^@/u, "")
	await attempt("bot", async () => {
		if (!/^agent_[0-9a-f]{32}$/u.test(bot)) {
			return stop("Use the bot ID from kira, agent_ followed by 32 hex digits.")
		}
		const channel = await owner.channel(where.channel)
		if (!channel) {
			return stop("No matching test channel.")
		}
		const body = "@" + bot + " reply in this thread with only " + word
		const posted = response(
			await stage.door("act", {
				command: "MessagePost",
				input: { channel: where.channel, body },
				key: word + "-ask",
			}),
		)
		const message = posted["message"]
		if (typeof message !== "string") {
			return stop("MessagePost did not return a message ID.")
		}
		let started = false
		for (let n = 0; n < TRIES; n++) {
			await stage.sleep(EVERY)
			const thread = await owner.thread(channel, message)
			const original = thread.find(
				(row) => row.id === message && row.home === channel && row.body === body,
			)
			if (!original) {
				return stop("The posted prompt is missing from the expected channel.")
			}
			if (
				thread.some(
					(row) =>
						row.id !== message &&
						row.parent === message &&
						row.home === channel &&
						!row.archived &&
						row.by === bot &&
						row.body.trim() === word,
				)
			) {
				return "Matched a new reply by the requested bot in the posted thread."
			}
			if (!started) {
				started = await owner.started(bot, original.createdAt)
			}
		}
		return stop(
			started
				? "Bot started but never replied in this thread."
				: "No matching reply or bot start within 120 s.",
		)
	})
	const first = "canary-" + stamp + "-first.txt"
	const second = "canary-" + stamp + "-second.txt"
	const witness = "canary-" + stamp + "-fork.txt"
	const start = write(first, word)
	const follow = write(second, word + "b")
	const turn = async (id: string, prompt: string, after = 0) => {
		const until = stage.now() + WITHIN
		for (let n = 0; n < TRIES && stage.now() < until; n++) {
			const seen = await events(id, until - stage.now(), after, prompt)
			const result = completed(seen, after, prompt)
			if (result) {
				return result
			}
			await stage.sleep(EVERY)
		}
		return stop(id + " did not finish the requested turn within 120 s.")
	}
	const saved = async (id: string, name: string, text: string | null) => {
		const path = "/" + name
		const file = await api(
			"GET",
			sessionPath(id) + "/files/content?path=" + encodeURIComponent(path),
		)
		if (
			file.status !== 200 ||
			!isObject(file.body) ||
			file.body["path"] !== path ||
			(text === null
				? file.body["_tag"] !== "Gone"
				: file.body["_tag"] !== "Text" || file.body["text"] !== text)
		) {
			stop("Unexpected saved contents for " + name + " in " + id)
		}
	}
	let id = ""
	let at = 0
	let end = 0
	const ready = await attempt("session", async () => {
		const started = response(
			await stage.door("act", {
				command: "CodeStart",
				input: { title, prompt: start },
				key: word + "-start",
			}),
		)
		if (started["refused"] === "NeedsApproval") {
			stage.say(
				"WAIT     Approve " +
					title +
					" in kira Approvals. Waiting up to 120 s without resubmitting.",
			)
			for (let n = 0; n < TRIES; n++) {
				await stage.sleep(EVERY)
				const match = await owner.approved(title, start)
				if (match) {
					id = match
					break
				}
			}
			if (!id) {
				throw new Stop({
					message:
						"Pending approval for " + title + ". Check kira Approvals. Do not submit it again.",
					skip: true,
				})
			}
		} else {
			const done = started["done"]
			id =
				typeof done === "string" ? (/\/code\/(code_[0-9a-z_]{1,190})\b/u.exec(done)?.[1] ?? "") : ""
		}
		if (!/^code_[0-9a-z_]{1,190}$/u.test(id)) {
			return stop("CodeStart did not return a hosted session.")
		}
		stage.say("SESSION  " + id)
		at = (await turn(id, start)).seq
		await saved(id, first, word)
		const sent = await api("POST", sessionPath(id) + "/messages", { text: follow })
		if (sent.status < 200 || sent.status >= 300) {
			return stop("Second prompt refused (" + sent.status + ").")
		}
		end = (await turn(id, follow, at)).seq
		return id + " completed turns " + at + " and " + end
	})
	if (!ready) {
		for (const flow of ["files", "putBack", "fork"] as const) {
			record(flow, "SKIP", "Requires two completed turns.")
		}
		return outcomes
	}
	const files = await attempt("files", async () => {
		await saved(id, first, word)
		await saved(id, second, word + "b")
		return "Verified both files byte for byte."
	})
	if (!files) {
		record("putBack", "SKIP", "Original files were not verified.")
		record("fork", "SKIP", "Original files were not verified.")
		return outcomes
	}
	const back = await attempt("putBack", async () => {
		const path = sessionPath(id) + "/files-back"
		const offer = await api("GET", path + "?turn=" + end)
		const work =
			isObject(offer.body) && offer.body["_tag"] === "Offered" ? offer.body["work"] : undefined
		const list = isObject(work) && work["more"] === 0 ? work["files"] : undefined
		const file = Array.isArray(list) && list.length === 1 ? list[0] : undefined
		if (
			offer.status !== 200 ||
			!isObject(file) ||
			file["kind"] !== "removed" ||
			(file["path"] !== second && file["path"] !== "/" + second)
		) {
			return stop("The offer did not remove just the second file.")
		}
		const done = await api("POST", path, { turn: end, asked: follow, key: word + "-back" })
		if (done.status !== 200 || !isObject(done.body) || done.body["told"] !== true) {
			return stop("Put back was refused or the agent could not be told.")
		}
		await saved(id, first, word)
		await saved(id, second, null)
		return "Turn " + end + " removed only " + second
	})
	if (!back) {
		record("fork", "SKIP", "Original state after put back was not verified.")
		return outcomes
	}
	await attempt("fork", async () => {
		const path = sessionPath(id) + "/fork"
		const offer = await api("GET", path)
		if (offer.status !== 200 || !isObject(offer.body) || offer.body["offered"] !== true) {
			return stop("Fork was not offered.")
		}
		const child = "code_canary_" + stamp
		const prompt =
			"Read " +
			first +
			" from the workspace root. Copy it unchanged to " +
			witness +
			". Reply with only the file contents."
		const created = await api("POST", path, {
			id: child,
			title: title + ", forked",
			prompt,
			at,
			key: word + "-fork",
		})
		if (created.status !== 200 || !isObject(created.body) || created.body["id"] !== child) {
			return stop("Fork was refused.")
		}
		stage.say("FORK     " + child)
		const result = await turn(child, prompt)
		if (result.reply !== word) {
			return stop("Fork returned an unexpected answer.")
		}
		await saved(child, first, word)
		await saved(child, second, null)
		await saved(child, witness, word)
		await saved(id, witness, null)
		await saved(id, first, word)
		await saved(id, second, null)
		return child + " answered from turn " + at + " and wrote independently."
	})
	return outcomes
}

export const exitOf = (outcomes: ReadonlyArray<Outcome>): 0 | 1 | 3 =>
	outcomes.some((each) => each.status === "FAIL")
		? 1
		: outcomes.some((each) => each.status === "SKIP")
			? 3
			: 0
