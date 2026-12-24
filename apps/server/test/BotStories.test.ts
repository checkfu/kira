import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { readdirSync, readFileSync } from "node:fs"
import { ADA, BotScript, MAX, MONDAY_8, OWL, played } from "./BotScript.ts"
import { scriptOf } from "../tools/ScriptOf.ts"

// Whole conversations with a bot whose model is a script: what is asked for in words ends as
// records, cards and asks for a yes, through the door, the board, the tending and the clocks the
// workspace runs.

const act = (command: string, input: BotScript["turns"][number]["calls"][number]["input"]) => ({
	tool: "act",
	input: { command, input },
	went: "done",
})
const whoami = { tool: "whoami", input: {}, went: "done" }

const SAVED = new URL("./stories/", import.meta.url)

/** The calls that did not go as the script says, with what the door answered them. */
const amiss = ({ calls }: { readonly calls: Effect.Success<ReturnType<typeof played>>["calls"] }) =>
	calls.filter((call) => call.went !== call.expected)

describe("a conversation with a bot", () => {
	it.effect("asked for something every morning, it makes an automation, on at once", () =>
		Effect.gen(function* () {
			const story = yield* played({
				says: ["Every weekday at nine, tell me what is due."],
				issues: 0,
				turns: [
					{
						calls: [
							whoami,
							act("TaskAdd", {
								prompt: "Say what is due today.",
								cron: "0 9 * * 1-5",
								timezone: "UTC",
							}),
						],
						text: "Done: every weekday at nine.",
					},
				],
			})
			assert.deepStrictEqual(amiss(story), [])
			assert.deepStrictEqual([story.left, story.unscripted], [0, []])
			assert.deepStrictEqual(story.approvals, [])
			const [card, ...others] = story.cards
			assert(card?._tag === "Automation")
			assert.deepStrictEqual(others, [])
			assert.strictEqual(
				story.board.automations.nextScheduled(MONDAY_8 + 10 * 60_000),
				MONDAY_8 + 60 * 60_000,
			)
			// it was told how: the words that send it to this command are in its text
			assert.include(story.systems.get(MAX) ?? "", "make an automation with TaskAdd")
		}),
	)

	it.effect("that worked out a job writes it down as a draft, on a card its person reads", () =>
		Effect.gen(function* () {
			const words = {
				name: "release-notes",
				when: "When someone asks for release notes",
				text: "Read what closed since the last tag.",
			}
			const story = yield* played({
				says: ["Write the release notes, and remember how."],
				issues: 0,
				turns: [{ calls: [act("SkillPropose", words)], text: "Done. The steps are in a draft." }],
			})
			assert.deepStrictEqual(amiss(story), [])
			assert.deepStrictEqual(story.approvals, [])
			const [card, ...others] = story.cards
			assert(card?._tag === "Skill")
			assert.deepStrictEqual(others, [])
			assert.isFalse(card.saved)
			assert.deepStrictEqual(story.board.hosted.get(MAX)?.skills, [])
			// it was told how: the words that send it to this command are in its text
			assert.include(story.systems.get(MAX) ?? "", "SkillPropose")
		}),
	)

	it.effect("in need of a key, it asks on a card that says where the key would go", () =>
		Effect.gen(function* () {
			const story = yield* played({
				says: ["Read my open pull requests."],
				issues: 0,
				turns: [
					{
						calls: [
							act("SecretAsk", {
								name: "GITHUB_KEY",
								site: "https://api.github.com",
								header: "Authorization",
								before: "Bearer ",
								why: "To read your pull requests",
							}),
						],
						text: "I need a key first: it is on the card.",
					},
				],
			})
			assert.deepStrictEqual(amiss(story), [])
			const asks = story.board.secretAsks.of(MAX, person(ADA, MONDAY_8))
			assert.deepStrictEqual(
				asks.map(({ name, site }) => [name, site]),
				[["GITHUB_KEY", "https://api.github.com"]],
			)
			// the card is the ask: no yes is asked for beside it, and nothing was made
			assert.deepStrictEqual(story.approvals, [])
			assert.deepStrictEqual(story.cards, [])
		}),
	)

	it.effect("hands work to another bot, and tells its person what came of it", () =>
		Effect.gen(function* () {
			const story = yield* played(
				{
					says: ["Have Owl file the login bug."],
					issues: 0,
					turns: [
						{
							calls: [act("Handoff", { bot: "Owl", what: "File an issue for the login bug." })],
							text: "Owl has it.",
						},
						{ calls: [], text: "Owl filed KIR-1." },
					],
				},
				{
					turns: [
						{ calls: [act("IssueFile", { title: "Login fails" })], text: "Filed it as KIR-1." },
					],
				},
			)
			assert.deepStrictEqual(amiss(story), [])
			assert.deepStrictEqual([story.left, story.unscripted], [0, []])
			assert.deepStrictEqual(story.approvals, [])
			assert.include(story.heard(OWL)[0] ?? "", "File an issue for the login bug.")
			assert.deepStrictEqual(
				story.board.issues.list({}, { take: 5 }).entries.map(({ title }) => title),
				["Login fails"],
			)
			// Max hears that Owl is done, with its last words
			assert.include(story.heard(MAX)[1] ?? "", "Owl")
			assert.include(story.heard(MAX)[1] ?? "", "Filed it as KIR-1.")
		}),
	)
})

describe("a conversation saved from a real one", () => {
	const said = (seq: number, type: string, text: string, more = {}) => ({
		id: `evt_${seq}`,
		seq,
		type,
		content: [{ type: "text", text }],
		...more,
	})
	const called = (
		seq: number,
		command: string,
		input: Schema.JsonObject,
		answer: Schema.JsonObject,
	) => [
		{ id: `evt_${seq}`, seq, type: "agent.mcp_tool_use", name: "act", input: { command, input } },
		said(seq + 1, "agent.mcp_tool_result", JSON.stringify(answer), {
			mcp_tool_use_id: `evt_${seq}`,
		}),
	]

	it.effect("is played with issues and ids of its own, its words scrubbed", () =>
		Effect.gen(function* () {
			const { script, leftOut } = scriptOf([
				said(1, "user.message", "Close OPS-41, tell cal@example.com, and file the UTF-8 bug."),
				...called(
					2,
					"IssueSetStatus",
					{ issue: "OPS-41", status: "done" },
					{ done: "OPS-41 is done" },
				),
				...called(4, "IssueFile", { title: "UTF-8 is broken" }, { done: "Filed OPS-97: UTF-8" }),
				...called(6, "IssueSetPriority", { issue: "OPS-97", priority: "high" }, { done: "Set" }),
				...called(
					8,
					"DocRename",
					{ doc: "doc_01hzx3c9v8k2m4n6p8", title: "Plan" },
					{ done: "Renamed" },
				),
				{ id: "evt_10", seq: 10, type: "agent.tool_use", name: "bash", input: { command: "ls" } },
				said(11, "agent.message", "Closed OPS-41 and filed OPS-97."),
			])
			// the doc is from before, and bash is not kira's
			assert.strictEqual(leftOut, 2)
			assert.deepStrictEqual(script.says, ["Close KIR-1, tell …, and file the UTF-8 bug."])
			assert.strictEqual(script.issues, 1)
			assert.strictEqual(script.turns[0]?.text, "Closed KIR-1 and filed {{2}}.")
			const story = yield* played(script)
			assert.deepStrictEqual(amiss(story), [])
			assert.deepStrictEqual(
				story.board.issues
					.list({}, { take: 5 })
					.entries.map(({ title, status, priority }) => [title, status, priority])
					.toSorted(([one = ""], [other = ""]) => one.localeCompare(other)),
				[
					["Issue 1", "done", "none"],
					["UTF-8 is broken", "backlog", "high"],
				],
			)
		}),
	)

	for (const file of readdirSync(SAVED)) {
		it.effect(`goes as it was saved: ${file}`, () =>
			Effect.gen(function* () {
				const script = yield* Schema.decodeEffect(Schema.fromJsonString(BotScript))(
					readFileSync(new URL(file, SAVED), "utf8"),
				)
				assert.deepStrictEqual(amiss(yield* played(script)), [])
			}),
		)
	}
})
