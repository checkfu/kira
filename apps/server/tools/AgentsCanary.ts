// The agents' service, driven the way kira uses it, against a stage that runs on the release kira
// is moved to: `bun apps/server/tools/agents-canary.ts --help`. It deploys and destroys nothing,
// and prints each flow as PASS, FAIL or SKIP.
//
//   bot      a bot is asked in a channel to say a word, and says it
//   session  a hosted session is asked to write a file and its first turn ends
//   files    Files lists that file for the session
//   putBack  the files are put back to before that turn: the file is gone from Files
//   fork     a session is made from that turn and its agent answers
//
// Flows that need kira's own pages (files, put back, fork) need a sign-in's cookie; without it
// they are SKIP, and a run that skipped is not a run that passed.
import { Data, Predicate, Schema } from "effect"
import type { Answer, Fields } from "./RehearseRewind.ts"

/** What kira's pages answered. */
export interface Reply {
	readonly status: number
	readonly body: Schema.Json | undefined
}

/** What the canary needs of the world, so a test can stand in for it. */
export interface CanaryStage {
	/** One call of the stage's MCP door as its signed-in caller. */
	readonly door: (tool: "act" | "get", args: Fields) => Promise<Answer>
	/** One call of kira's own routes as a signed-in person; null where no sign-in was given. */
	readonly api: ((method: "GET" | "POST", path: string, body?: Fields) => Promise<Reply>) | null
	/** The session's events as its feed gives them, until a turn has ended or the time is up. */
	readonly events: ((session: string, within: number) => Promise<ReadonlyArray<Fields>>) | null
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

/** Where the canary says its things, and whom it asks. */
export interface CanaryWhere {
	/** the channel a bot is asked in */
	readonly channel: string
	/** the bot's name, as it is mentioned */
	readonly bot: string
}

/** How long an agent is given: a bot's answer, and a session's turn. */
const TRIES = 40
const EVERY = 3000
const TURN_WITHIN = TRIES * EVERY

class Stop extends Data.TaggedError("Stop")<{ readonly message: string }> {}
const stop = (why: string): never => {
	throw new Stop({ message: why })
}
const whyOf = (error: unknown) =>
	Predicate.isTagged(error, "Stop") &&
	Predicate.hasProperty(error, "message") &&
	typeof error.message === "string"
		? error.message
		: "it threw"

const JsonObject = Schema.Record(Schema.String, Schema.Json)
const readJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json))
const isObject = Schema.is(JsonObject)

/** The first value under this name, in whatever the door answered: it names things at various depths. */
const fieldIn = (value: Schema.Json | undefined, name: string): Schema.Json | undefined => {
	if (Array.isArray(value)) {
		for (const each of value) {
			const found = fieldIn(each, name)
			if (found !== undefined) {
				return found
			}
		}
		return undefined
	}
	if (isObject(value)) {
		const own = value[name]
		if (own !== undefined) {
			return own
		}
		for (const each of Object.values(value)) {
			const found = fieldIn(each, name)
			if (found !== undefined) {
				return found
			}
		}
	}
	return undefined
}

const jsonOf = (text: string): Schema.Json | undefined => {
	const read = readJson(text)
	return read._tag === "Some" ? read.value : undefined
}

/** A refusal answers `{ refused, reason }`; anything else that came back whole is done. */
const doneWith = (answer: Answer) =>
	answer.ok && fieldIn(jsonOf(answer.text), "refused") === undefined

const count = (text: string, word: string) => text.split(word).length - 1

const SESSION_ID = /code_[0-9a-z_]{1,190}/u

/** The id of a session the door told of: in a field, or in its address. */
const sessionIn = (text: string): string | undefined => {
	const json = jsonOf(text)
	for (const name of ["code", "id", "session"]) {
		const found = fieldIn(json, name)
		if (typeof found === "string" && SESSION_ID.test(found)) {
			return found
		}
	}
	return text.match(SESSION_ID)?.[0]
}

/** What the canary made, and what the flows after it need of what came before. */
interface Made {
	session?: string
	file?: string
	endSeq?: number
	asked?: string
}

const turnEnd = (events: ReadonlyArray<Fields>) =>
	events.find(
		(event) => event["type"] === "session.status_idle" && event["text"] !== "requires_action",
	)

const flows = (stage: CanaryStage, where: CanaryWhere, made: Made) => {
	const stamp = stage.now()
	const word = `canary${stamp}`
	const file = `canary-${stamp}.txt`
	const asked = `Write a file named ${file} that holds the word ${word}, then stop.`

	const readsChannel = async () => {
		const read = await stage.door("get", { channel: where.channel })
		return doneWith(read) ? read.text : stop(`the channel could not be read: ${read.text}`)
	}

	const bot = async () => {
		const said = `@${where.bot} reply with the word ${word} and nothing else`
		const posted = await stage.door("act", {
			command: "MessagePost",
			input: { channel: where.channel, body: said },
			key: `${word}-ask`,
		})
		if (!doneWith(posted)) {
			return stop(`the message was not posted: ${posted.text}`)
		}
		// the word is in the message already, and may be shown more than once: the bot's own is one more
		const before = count(await readsChannel(), word)
		for (let tried = 0; tried < TRIES; tried += 1) {
			await stage.sleep(EVERY)
			if (count(await readsChannel(), word) > before) {
				return `${where.bot} answered in ${where.channel}`
			}
		}
		return stop(`${where.bot} did not answer in ${(TRIES * EVERY) / 1000} s`)
	}

	const session = async () => {
		const started = await stage.door("act", {
			command: "CodeStart",
			input: { prompt: asked, title: `Canary ${stamp}` },
			key: `${word}-start`,
		})
		if (!doneWith(started)) {
			return stop(`the session did not start: ${started.text}`)
		}
		const id = sessionIn(started.text)
		if (id === undefined) {
			return stop(`the answer to starting it names no session: ${started.text.slice(0, 200)}`)
		}
		for (let tried = 0; tried < TRIES; tried += 1) {
			await stage.sleep(EVERY)
			const read = await stage.door("get", { code: id })
			const turn = doneWith(read) ? fieldIn(jsonOf(read.text), "turn") : undefined
			if (turn === "ended") {
				return stop("its run ended before its turn did")
			}
			if (turn === "ready") {
				made.session = id
				made.file = file
				made.asked = asked
				return `${id} rested after its first turn`
			}
		}
		return stop(`${id}'s first turn did not end in ${TURN_WITHIN / 1000} s`)
	}

	const listed = async (api: NonNullable<CanaryStage["api"]>, id: string) => {
		const work = await api("GET", `/api/code/sessions/${id}/work`)
		const files = work.status === 200 ? fieldIn(work.body, "files") : undefined
		if (!Array.isArray(files)) {
			return stop(`Files could not be read: ${work.status}`)
		}
		return files.flatMap((each) =>
			isObject(each) && typeof each["path"] === "string"
				? [{ path: each["path"], kind: each["kind"] }]
				: [],
		)
	}

	const files = async (api: NonNullable<CanaryStage["api"]>, id: string, name: string) => {
		const held = await listed(api, id)
		return held.some((each) => each.path.endsWith(name) && each.kind !== "removed")
			? `Files lists ${name}`
			: stop(
					`Files does not list ${name}: it has ${held.map((each) => each.path).join(", ") || "nothing"}`,
				)
	}

	/** Where the first turn ended, as its feed says: what putting back and forking are asked by. */
	const endOfFirstTurn = async (events: NonNullable<CanaryStage["events"]>, id: string) => {
		if (made.endSeq !== undefined) {
			return made.endSeq
		}
		const seen = await events(id, TURN_WITHIN)
		const end = turnEnd(seen)
		const seq = end?.["seq"]
		return typeof seq === "number" ? (made.endSeq = seq) : stop("its feed has no turn that ended")
	}

	const putBack = async (
		api: NonNullable<CanaryStage["api"]>,
		events: NonNullable<CanaryStage["events"]>,
		id: string,
		name: string,
	) => {
		const turn = await endOfFirstTurn(events, id)
		const offer = await api("GET", `/api/code/sessions/${id}/files-back?turn=${turn}`)
		if (offer.status !== 200 || fieldIn(offer.body, "_tag") !== "Offered") {
			return stop(
				`putting back was not offered: ${offer.status} ${JSON.stringify(offer.body ?? null).slice(0, 200)}`,
			)
		}
		const done = await api("POST", `/api/code/sessions/${id}/files-back`, {
			turn,
			asked: made.asked ?? "",
			key: `${word}-back`,
		})
		if (done.status !== 200) {
			return stop(
				`putting back was refused: ${done.status} ${JSON.stringify(done.body ?? null).slice(0, 200)}`,
			)
		}
		const held = await listed(api, id)
		return held.some((each) => each.path.endsWith(name) && each.kind !== "removed")
			? stop(`${name} is still in Files after putting back`)
			: `${name} is gone from Files after putting back`
	}

	const fork = async (
		api: NonNullable<CanaryStage["api"]>,
		events: NonNullable<CanaryStage["events"]>,
		id: string,
	) => {
		const at = await endOfFirstTurn(events, id)
		const forkId = `code_canary_${stamp}`
		const offered = await api("GET", `/api/code/sessions/${id}/fork`)
		if (offered.status !== 200 || fieldIn(offered.body, "offered") !== true) {
			return stop(`forking was not offered: ${offered.status}`)
		}
		const forked = await api("POST", `/api/code/sessions/${id}/fork`, {
			id: forkId,
			title: `Canary ${stamp}, forked`,
			prompt: `Say the word ${word} and stop.`,
			at,
			key: `${word}-fork`,
		})
		if (forked.status !== 200 || fieldIn(forked.body, "id") !== forkId) {
			return stop(
				`forking was refused: ${forked.status} ${JSON.stringify(forked.body ?? null).slice(0, 200)}`,
			)
		}
		for (let tried = 0; tried < TRIES; tried += 1) {
			await stage.sleep(EVERY)
			const read = await stage.door("get", { code: forkId })
			const turn = doneWith(read) ? fieldIn(jsonOf(read.text), "turn") : undefined
			if (turn === "ready") {
				return `${forkId} was made from turn ${at} and answered`
			}
		}
		return stop(`${forkId} did not answer in ${TURN_WITHIN / 1000} s`)
	}

	return { bot, session, files, putBack, fork }
}

/** Runs the flows, saying each as it is done; answers how each stood. */
export const canary = async (
	stage: CanaryStage,
	where: CanaryWhere,
): Promise<ReadonlyArray<Outcome>> => {
	const made: Made = {}
	const run = flows(stage, where, made)
	const outcomes: Array<Outcome> = []
	const record = (flow: Flow, status: Outcome["status"], note: string) => {
		outcomes.push({ flow, status, note })
		stage.say(`${status.padEnd(4)} ${flow.padEnd(8)} ${note}`)
	}
	const attempt = async (flow: Flow, go: () => Promise<string>) => {
		try {
			record(flow, "PASS", await go())
		} catch (error) {
			record(flow, "FAIL", whyOf(error))
		}
	}
	await attempt("bot", run.bot)
	await attempt("session", run.session)
	const { api, events } = stage
	const needs = (flow: Flow, go: (session: string, file: string) => Promise<string>) => {
		if (made.session === undefined || made.file === undefined) {
			record(flow, "SKIP", "it needs the session, which did not get its first turn")
			return undefined
		}
		const { session, file } = made
		return attempt(flow, () => go(session, file))
	}
	if (api === null || events === null) {
		for (const flow of ["files", "putBack", "fork"] as const) {
			record(flow, "SKIP", "it needs a sign-in's cookie (KIRA_CANARY_COOKIE)")
		}
		return outcomes
	}
	await needs("files", (session, file) => run.files(api, session, file))
	await needs("putBack", (session, file) => run.putBack(api, events, session, file))
	await needs("fork", (session) => run.fork(api, events, session))
	return outcomes
}

/** The exit status of a run: 0 when every flow passed, 1 when one failed, 3 when none failed but one was skipped. */
export const exitOf = (outcomes: ReadonlyArray<Outcome>): 0 | 1 | 3 =>
	outcomes.some((each) => each.status === "FAIL")
		? 1
		: outcomes.some((each) => each.status === "SKIP")
			? 3
			: 0
