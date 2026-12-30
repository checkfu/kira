import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { randomUUID } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"
import { setTimeout as wait } from "node:timers/promises"
import { promisify } from "node:util"
import { Schema } from "effect"
import { PEOPLE } from "../apps/app/scenes/people.ts"
import { ROOT } from "./Stage.ts"
import { allowed, called, sent, signedIn, wordsOf } from "./StageCalls.ts"

// `node --test tools/stagesTogether.ts`: `bun run stage` as an agent uses it, two at once in one
// checkout. It starts two whole stages, so it is run beside the walks (paths.yml) and not in `check`.

const Said = Schema.fromJsonString(
	Schema.Struct({
		name: Schema.String,
		app: Schema.String,
		door: Schema.String,
		standin: Schema.String,
		people: Schema.Record(
			Schema.String,
			Schema.Struct({ email: Schema.String, app: Schema.String }),
		),
		log: Schema.String,
	}),
)
type Said = typeof Said.Type
const saidOf = Schema.decodeUnknownSync(Said)
const holderOf = Schema.decodeUnknownSync(
	Schema.fromJsonString(Schema.Struct({ holder: Schema.Struct({ pid: Schema.Int }) })),
)

const run = promisify(execFile)
const stages = async (...args: ReadonlyArray<string>) =>
	(await run(process.execPath, [`${ROOT}tools/stages.ts`, ...args], { cwd: ROOT })).stdout
const started = async (scene: string): Promise<Said> => saidOf(await stages(scene))

/** What the API answers at an address. */
const asked = async (origin: string, tag: string, payload: Schema.Json = null) =>
	(
		await sent(
			`${origin}/api/rpc`,
			{ origin, "content-type": "application/ndjson" },
			`${JSON.stringify({ _tag: "Request", id: "1", tag, payload, headers: [] })}\n`,
		)
	).body

const namesEveryone = async (stage: Said) => {
	for (const [who, { email }] of Object.entries(PEOPLE)) {
		const at = stage.people[who]
		assert.ok(at, `${stage.name} has no address for ${who}`)
		assert.match(await asked(at.app, "Me"), new RegExp(`"email":"${email}"`, "u"))
	}
}

/**
 * An agent signs in at the door as the person whose address it is allowed at, and is them: what it
 * does is in the issue's history by their name. A viewer has none: they may connect no agent, and
 * those of a member who is made a viewer are signed out.
 */
const agentsAreTheirPeople = async ({ door, people }: Said) => {
	const at = (who: string) => people[who]?.app ?? ""
	const act = (agent: string, command: string, input: Schema.JsonObject) =>
		called(door, agent, "act", { command, input, key: randomUUID() })
	const refused = (await allowed(door, at("viewer"), "Vera's agent")).back
	assert.equal(refused.status, 403, refused.body)
	assert.match(refused.body, /A member of the workspace can connect one/u)

	const milos = await signedIn(door, at("member"), "Milo's agent")
	const almas = await signedIn(door, at("admin"), "Alma's agent")
	const made = wordsOf(await act(milos, "IssueFile", { title: "Filed by an agent" }))
	const issue = /\bKIR-\d+\b/u.exec(made)?.[0]
	assert.ok(issue, made)
	wordsOf(await act(almas, "IssueRename", { issue, title: "Renamed by another" }))

	const data =
		"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC"
	assert.match(
		wordsOf(await act(almas, "AttachFile", { issue, name: "sample.png", data })),
		/Attached sample\.png/u,
	)
	const read = await called(door, almas, "get", { issue })
	assert.match(wordsOf(read), /sample\.png/u)
	assert.match(read.body, /"type":"image"/u)

	const demoted = { email: PEOPLE.member.email, role: "viewer" }
	assert.match(await asked(at("owner"), "PersonSetRole", demoted), /"_tag":"Success"/u)
	const ended = await act(milos, "IssueRename", { issue, title: "Renamed by a viewer" })
	assert.equal(ended.status, 401, ended.body)

	const history = wordsOf(await called(door, almas, "activity", { issue }))
	assert.match(history, /"by":"Milo via Milo's agent","did":"filed the issue"/u)
	assert.match(history, /"by":"Alma via Alma's agent","did":"renamed it"/u)
	assert.doesNotMatch(history, /Renamed by a viewer/u)
}

const botCanFile = async ({ app, door }: Said) => {
	const bot = {
		id: `agent_${randomUUID().replaceAll("-", "")}`,
		name: "Local rehearsal",
		emoji: "🛠️",
		instructions: "File an issue.",
	}
	assert.match(await asked(app, "HostedBotMake", { bot }), /"_tag":"Success"/u)
	const botsOf = Schema.decodeUnknownSync(
		Schema.fromJsonString(
			Schema.Struct({
				exit: Schema.Struct({
					value: Schema.Array(Schema.Struct({ id: Schema.String, state: Schema.String })),
				}),
			}),
		),
	)
	const state = async () =>
		botsOf((await asked(app, "HostedBots")).trim()).exit.value.find((each) => each.id === bot.id)
			?.state
	for (let tries = 0; tries < 100 && (await state()) === "making"; tries += 1) {
		await wait(200)
	}
	assert.equal(await state(), "ready")
	const title = "Filed by the stage bot"
	const chat = {
		id: `chat_${randomUUID().replaceAll("-", "")}`,
		bot: bot.id,
		text: `door: act ${JSON.stringify({ command: "IssueFile", input: { title } })}`,
	}
	assert.match(await asked(app, "BotChatStart", { chat }), /"_tag":"Success"/u)
	const agent = await signedIn(door, app, "Bot observer")
	const results = Schema.decodeUnknownSync(
		Schema.fromJsonString(
			Schema.Struct({ issues: Schema.Array(Schema.Struct({ title: Schema.String })) }),
		),
	)
	for (let tries = 0; tries < 100; tries += 1) {
		const found = results(wordsOf(await called(door, agent, "search", { text: title })))
		if (found.issues.some((issue) => issue.title === title)) {
			return
		}
		await wait(200)
	}
	assert.fail(await asked(app, "BotChatGet", { id: chat.id }))
}

const isDown = async (stage: Said) => {
	for (const origin of [stage.app, stage.door, stage.standin, stage.people["owner"]?.app ?? ""]) {
		await assert.rejects(asked(origin, "Me"), { code: "ECONNREFUSED" }, `${origin} still answers`)
	}
	const store = stage.name.replaceAll("_", "-")
	assert.deepEqual(
		readdirSync(`${ROOT}.alchemy/local`).filter((each) => each.includes(store)),
		[],
	)
}

const failures = (stage: Said) =>
	readFileSync(stage.log, "utf8")
		.split("\n")
		.filter((line) => line.startsWith("FAILED "))

/** Takes the messages from under a running stage: a real failure of the server's own. */
const breakMessages = (stage: Said) => {
	const local = `${ROOT}.alchemy/local`
	const folder = readdirSync(local).find(
		(each) => each.includes(stage.name.replaceAll("_", "-")) && each.endsWith("-Workspace"),
	)
	const file = readdirSync(`${local}/${folder}`).find((each) =>
		/^[0-9a-f]{64}\.sqlite$/u.test(each),
	)
	const database = new DatabaseSync(`${local}/${folder}/${file}`)
	database.exec("ALTER TABLE messages RENAME TO messages_gone")
	database.close()
}

await test("two stages of one checkout are up together, and each ends alone", async () => {
	const up = await Promise.allSettled([started("chat"), started("issues")])
	const names = up.flatMap((each) => (each.status === "fulfilled" ? [each.value.name] : []))
	try {
		const [one, two] = up.map((each) => {
			if (each.status === "rejected") {
				throw each.reason
			}
			return each.value
		})
		assert.ok(one && two)
		await namesEveryone(one)
		await namesEveryone(two)
		await agentsAreTheirPeople(two)
		await botCanFile(two)

		assert.deepEqual(failures(one), [])
		breakMessages(one)
		assert.match(
			await asked(one.people["member"]?.app ?? "", "MessageGet", { id: "message_none" }),
			/"tag":"Unavailable"/u,
		)
		for (let tries = 0; tries < 50 && failures(one).length === 0; tries += 1) {
			await wait(100)
		}
		assert.match(failures(one).join("\n"), /no such table: messages/u)
		assert.deepEqual(failures(two), [])

		await stages("stop", one.name)
		names.splice(names.indexOf(one.name), 1)
		await isDown(one)
		await namesEveryone(two)

		// what a stage started is ended even when the process that held it is gone
		const { holder } = holderOf(
			readFileSync(`${ROOT}.alchemy/stages/${two.name}/stage.json`, "utf8"),
		)
		process.kill(holder.pid, "SIGKILL")
		await stages("stop", two.name)
		names.splice(names.indexOf(two.name), 1)
		await isDown(two)
	} finally {
		for (const name of names) {
			await stages("stop", name)
		}
	}
})
