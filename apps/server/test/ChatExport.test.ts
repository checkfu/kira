import { assert, describe, it } from "@effect/vitest"
import { TrackerChatMessage } from "@kira/board/TrackerImport"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { chatSource, emojiOf } from "../src/ChatExport.ts"
import type { SourcePage } from "../src/ImportJob.ts"
import { everyPage, uploadOf, zipOf } from "./zipOf.ts"

// A chat workspace's export, read: people, conversations and their messages.

const json = (path: string, value: unknown) => ({
	path,
	bytes: new TextEncoder().encode(JSON.stringify(value)),
})
type Files = Parameters<typeof zipOf>[0]

/** The source an import reads a zip of these files from, everyone a member, and what it read of it. */
const sourceOf = (files: Files) =>
	Effect.gen(function* () {
		const { held, read } = uploadOf(yield* Effect.promise(() => zipOf(files)))
		const source = chatSource({ ...held, isMember: () => true })("f1")
		return { source: source ?? (yield* Effect.die("no source")), read }
	})
const readMessages = Schema.decodeUnknownEffect(Schema.Array(TrackerChatMessage))

const EXPORT: Files = [
	json("Team export/users.json", [
		{ id: "U1", name: "ada", profile: { real_name: "Ada Lovelace", email: "ada@example.com" } },
		{ id: "U2", name: "ben", real_name: "Ben" },
	]),
	json("Team export/channels.json", [
		{
			id: "C1",
			name: "general",
			created: 1_700_000_000,
			creator: "U1",
			purpose: { value: "Everything" },
			members: ["U1", "U2"],
		},
	]),
	json("Team export/groups.json", [{ id: "G1", name: "secret", created: 1, members: ["U1"] }]),
	json("Team export/dms.json", [{ id: "D1", created: 2, members: ["U1", "U2"] }]),
	json("Team export/general/2024-01-02.json", [
		{
			type: "message",
			user: "U2",
			text: "Later, <@U1>",
			ts: "1704200000.000200",
			thread_ts: "1704200000.000100",
		},
	]),
	json("Team export/general/2024-01-01.json", [
		{
			type: "message",
			subtype: "channel_join",
			user: "U2",
			text: "joined",
			ts: "1704100000.000001",
		},
		{
			type: "message",
			user: "U1",
			text: "See <https://example.com|the plan> in <#C1|general> &amp; say hi",
			ts: "1704200000.000100",
			thread_ts: "1704200000.000100",
			reactions: [
				{ name: "+1::skin-tone-2", users: ["U2"] },
				{ name: "custom_party_parrot", users: ["U2"] },
			],
			files: [{ name: "plan.pdf" }],
		},
		{
			type: "message",
			subtype: "bot_message",
			username: "Deploy bot",
			text: "Shipped",
			ts: "1704200001.000000",
		},
	]),
	json("Team export/D1/2024-01-03.json", [
		{ type: "message", user: "U1", text: "psst", ts: "1704300000.000000" },
	]),
]

describe("a chat export", () => {
	it.effect(
		"reads its people and conversations, private ones marked, direct messages named after their people",
		() =>
			Effect.gen(function* () {
				const { source } = yield* sourceOf(EXPORT)
				assert.deepStrictEqual(yield* source.people, [
					{ id: "U1", name: "Ada Lovelace", email: "ada@example.com" },
					{ id: "U2", name: "Ben", email: null },
				])
				assert.deepStrictEqual(
					(yield* source.teams).map((each) => [each.id, each.name, each.private, each.members]),
					[
						["C1", "general", false, ["Ada Lovelace", "Ben"]],
						["G1", "secret", true, ["Ada Lovelace"]],
						["D1", "Ada Lovelace, Ben", true, ["Ada Lovelace", "Ben"]],
					],
				)
				const [channels] = yield* everyPage(source, "channels")
				assert.deepInclude(channels?.[0], {
					description: "Everything",
					createdAt: 1_700_000_000_000,
				})
			}),
	)

	it.effect(
		"reads each conversation's messages in order, replies under their first, joins left behind",
		() =>
			Effect.gen(function* () {
				const { source } = yield* sourceOf(EXPORT)
				const messages = yield* readMessages((yield* everyPage(source, "messages")).flat())
				// a message is named by its conversation and its time, the dot taken out
				const first = "C1-1704200000000100"
				assert.deepStrictEqual(
					messages.map((each) => [
						each.id,
						each.channelId,
						each.parentId,
						each.body,
						each.authorId,
					]),
					[
						[
							first,
							"C1",
							null,
							"See [the plan](https://example.com) in #general & say hi\n\n[plan.pdf]",
							"U1",
						],
						["C1-1704200001000000", "C1", null, "Shipped", null],
						["C1-1704200000000200", "C1", first, "Later, @Ada Lovelace", "U2"],
						["D1-1704300000000000", "D1", null, "psst", "U1"],
					],
				)
				const [said, bot] = messages
				// emoji known by name come with who put them; others stay behind
				assert.deepStrictEqual(said?.reactions, [{ emoji: "👍", personIds: ["U2"] }])
				assert.strictEqual(said?.createdAt, 1_704_200_000_000)
				assert.strictEqual(bot?.authorName, "Deploy bot")
			}),
	)

	it.effect("goes on from the day and the message it was at, and reads no day twice over", () =>
		Effect.gen(function* () {
			const day = (name: string, count: number) =>
				json(
					`general/${name}.json`,
					Array.from({ length: count }, (_, at) => ({
						user: "U1",
						text: `${name} ${at}`,
						ts: `${Date.parse(name) / 1000 + at}.000000`,
					})),
				)
			const { source, read } = yield* sourceOf([
				json("users.json", [{ id: "U1", name: "ada" }]),
				json("channels.json", [{ id: "C1", name: "general", created: 1 }]),
				day("2024-01-01", 150),
				day("2024-01-02", 250),
				day("2024-01-03", 1),
			])
			const pages = yield* everyPage(source, "messages")
			assert.deepStrictEqual(
				pages.map((page) => page.length),
				[200, 200, 1],
			)
			const bodies = (yield* readMessages(pages.flat())).map((each) => each.body)
			assert.deepStrictEqual(
				[bodies.length, new Set(bodies).size, bodies[149], bodies[150], bodies.at(-1)],
				[401, 401, "2024-01-01 149", "2024-01-02 0", "2024-01-03 0"],
			)
			// the last step reads the directory, the two lists and one day
			read.length = 0
			const last = yield* source.page("messages", "2:0:400")
			assert.deepStrictEqual([last.items.length, last.next, read.length], [1, null, 5])
			// a place from before days were counted starts again: what came in is known by its id
			assert.strictEqual((yield* source.page("messages", "200")).next, "1:50:200")
		}),
	)

	it.effect("is no export without its people's list, and says so", () =>
		Effect.gen(function* () {
			const { source } = yield* sourceOf([json("channels.json", [])])
			const refused = yield* Effect.flip(source.people)
			assert.deepStrictEqual(
				[refused.why, refused.unusable],
				["That zip isn't a chat export: it has no list of its people.", true],
			)
		}),
	)

	it.effect("writes the export's markup as Markdown", () =>
		Effect.gen(function* () {
			const { source } = yield* sourceOf([
				json("Team export/users.json", [{ id: "U1", name: "ada", real_name: "Ada" }]),
				json("Team export/channels.json", [
					{ id: "C1", name: "general", created: 1, members: ["U1"] },
					{ id: "C9", name: "random", created: 1, members: ["U1"] },
				]),
				json("Team export/general/2024-01-01.json", [
					{
						type: "message",
						user: "U1",
						text: "<@U1> <@U7|kim> <#C9> <!here> <mailto:a@b.c|a@b.c> <https://x.test>",
						ts: "1704200000.000100",
					},
					{
						type: "message",
						user: "U1",
						text: "<https://x.test|a [b]>",
						ts: "1704200001.000100",
					},
					// KIR-1119: one asterisk is bold there, emphasis in Markdown; a known :name: is its character
					{
						type: "message",
						user: "U1",
						text: "*bold* ~gone~ _it_ :tada: :not_one_known: <https://x.test/*a*> 2*3*4",
						ts: "1704200002.000100",
					},
				]),
			])
			const messages = yield* readMessages((yield* everyPage(source, "messages")).flat())
			assert.deepStrictEqual(
				messages.map((each) => each.body),
				[
					"@Ada @kim #random @here a@b.c https://x.test",
					"[a b](https://x.test)",
					"**bold** ~gone~ _it_ 🎉 :not_one_known: https://x.test/*a* 2*3*4",
				],
			)
		}),
	)

	it("names a reaction's emoji, and none that isn't one", () => {
		assert.strictEqual(emojiOf("tada"), "🎉")
		assert.isUndefined(emojiOf("party_parrot"))
	})

	it.effect("reads a busy day's file once, however many steps it takes to bring in", () =>
		Effect.gen(function* () {
			const day = Array.from({ length: 450 }, (_, at) => ({
				user: "U1",
				text: `Message ${at}`,
				ts: `${1_704_100_000 + at}.000100`,
			}))
			const { source, read } = yield* sourceOf([
				...EXPORT.slice(0, 2),
				json("Team export/general/2024-01-01.json", day),
			])
			const steps: Array<number> = []
			const said: Array<unknown> = []
			let after: string | null = null
			do {
				const before = read.length
				const page: SourcePage = yield* source.page("messages", after)
				steps.push(read.length - before)
				said.push(...page.items)
				after = page.next
			} while (after !== null)
			assert.deepStrictEqual(
				(yield* readMessages(said)).map((each) => each.body),
				day.map((each) => each.text),
			)
			// the first step reads the lists and the day; the others the lists alone
			assert.strictEqual(steps.length, 3)
			assert.deepStrictEqual(steps.slice(1), [(steps[0] ?? 0) - 1, (steps[0] ?? 0) - 1])
		}),
	)
})
