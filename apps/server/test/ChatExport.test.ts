import { assert, describe, it } from "@effect/vitest"
import { TrackerChatMessage } from "@kira/board/TrackerImport"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { chatSource, emojiOf } from "../src/ChatExport.ts"
import type { SourcePage } from "../src/ImportJob.ts"
import { MOST_ENTRY } from "../src/Zip.ts"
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
		const { held, read, carried } = uploadOf(yield* Effect.promise(() => zipOf(files)))
		const bytes = new Map<string, Uint8Array>()
		const source = chatSource({
			...held,
			isMember: () => true,
			carry: (key, file) =>
				Effect.flatMap(file.file.bytes, (data) => {
					bytes.set(file.id, data)
					return held.carry(key, file)
				}),
		})("f1")
		return { source: source ?? (yield* Effect.die("no source")), read, carried, bytes }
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
	for (const first of [true, false]) {
		it.effect(
			`carries a users.json attachment listed ${first ? "before" : "after"} the real people`,
			() =>
				Effect.gen(function* () {
					const root = first ? "" : "outer/Team export/"
					const roster = [
						json(`${root}users.json`, [{ id: "U1", name: "Ada" }]),
						json(`${root}channels.json`, [{ id: "C1", name: "general" }]),
						json(`${root}general/2024-01-01.json`, [
							{ ts: "1", text: "People", files: [{ id: "F12345678", name: "users.json" }] },
							{ ts: "2", text: "Notes", files: [{ id: "F87654321", name: "notes.json" }] },
						]),
					]
					const users = {
						path: `${root}files/F12345678/users.json`,
						bytes: new TextEncoder().encode('  { "note": "Café" }\n'),
					}
					const notes = json(`${root}files/F87654321-notes.json`, ["notes"])
					const { source, bytes } = yield* sourceOf(
						first ? [users, notes, ...roster] : [...roster, users, notes],
					)
					assert.deepStrictEqual(yield* source.people, [{ id: "U1", name: "Ada", email: null }])
					const channels = yield* source.page("channels", null)
					assert.deepInclude(channels.items[0], { id: "C1", name: "general" })
					assert.deepStrictEqual(channels.left, [])
					const page = yield* source.page("messages", null)
					const messages = yield* readMessages(page.items)
					assert.deepStrictEqual(
						messages.map(({ body, files }) => [
							body,
							files?.[0]?.name,
							bytes.get(files?.[0]?.id ?? ""),
						]),
						[
							["People", "users.json", users.bytes],
							["Notes", "notes.json", notes.bytes],
						],
					)
					assert.deepStrictEqual(page.left, [])
				}),
		)
	}

	it.effect("never uses the roster or a direct message day as a missing attachment", () =>
		Effect.gen(function* () {
			const { source, carried } = yield* sourceOf([
				json("TEAMNAME/users.json", [{ id: "U1", name: "Ada" }]),
				json("TEAMNAME/channels.json", [{ id: "C1", name: "general" }]),
				json("TEAMNAME/dms.json", [{ id: "D12345678", members: ["U1"] }]),
				json("TEAMNAME/general/2024-01-01.json", [
					{
						ts: "1",
						text: "Missing",
						files: [
							{ id: "D12345678", name: "missing.json" },
							{ id: "TEAMNAME", name: "other.json" },
							{ id: "20240102", name: "date.json" },
						],
					},
				]),
				json("TEAMNAME/D12345678/2024-01-01.json", [{ ts: "2", text: "Private" }]),
				json("TEAMNAME/D12345678/20240102.json", [{ ts: "3", text: "Compact" }]),
				json("TEAMNAME/D12345678/transcript.json", [{ ts: "4", text: "Named" }]),
			])
			const selected = yield* source.page("messages", null, [])
			assert.deepStrictEqual(
				(yield* readMessages(selected.items)).map(({ body }) => body),
				["Missing\n\n[missing.json]\n\n[other.json]\n\n[date.json]"],
			)
			assert.deepStrictEqual(
				selected.left?.map(({ what }) => what),
				["missing.json", "other.json", "date.json"],
			)
			const all = yield* source.page("messages", null, ["D12345678"])
			assert.deepStrictEqual(
				(yield* readMessages(all.items)).slice(1).map(({ channelId, body }) => [channelId, body]),
				[
					["D12345678", "Private"],
					["D12345678", "Compact"],
					["D12345678", "Named"],
				],
			)
			assert.deepStrictEqual(carried, [])
		}),
	)

	it.effect("finds files under an id folder with either path separator", () =>
		Effect.gen(function* () {
			const { source, bytes } = yield* sourceOf([
				json(String.raw`files\F11111111\inner\users.json`, ["kept"]),
				{ path: "F22222222/inner/picture.png", bytes: new Uint8Array([2]) },
				json("users.json", []),
				json("channels.json", [{ id: "C1", name: "general" }]),
				json("general/1.json", [
					{
						ts: "1",
						files: [
							{ id: "F11111111", name: "users.json" },
							{ id: "F22222222", name: "picture.png" },
						],
					},
				]),
			])
			const page = yield* source.page("messages", null)
			assert.deepStrictEqual(page.left, [])
			assert.deepStrictEqual([...bytes.values()], [json("", ["kept"]).bytes, new Uint8Array([2])])
		}),
	)

	it.effect("leaves unreadable conversation lists out without offering their days as files", () =>
		Effect.gen(function* () {
			const { source, carried } = yield* sourceOf([
				json("users.json", []),
				json("channels.json", [{ id: "C1", name: "general" }]),
				json("dms.json", "unreadable"),
				json("D12345678/transcript.json", [{ ts: "1", text: "Private" }]),
				json("general/1.json", [{ ts: "2", files: [{ id: "D12345678", name: "missing.json" }] }]),
			])
			assert.deepStrictEqual((yield* source.page("channels", null)).left, [
				{ what: "Conversation details", why: "Some conversations could not be read." },
			])
			const page = yield* source.page("messages", null)
			assert.deepStrictEqual(page.left, [
				{ what: "missing.json", why: "The export holds only its name." },
			])
			assert.deepStrictEqual(carried, [])
		}),
	)

	it.effect("applies the larger attachment allowance only to file bytes", () =>
		Effect.gen(function* () {
			const large = new Uint8Array(MOST_ENTRY + 1)
			const { source, bytes } = yield* sourceOf([
				json("users.json", []),
				json("channels.json", [{ id: "C1", name: "general" }]),
				json("general/1.json", [{ ts: "1", files: [{ id: "F12345678", name: "users.json" }] }]),
				{ path: "files/F12345678/users.json", bytes: large },
			])
			assert.deepStrictEqual((yield* source.page("messages", null)).left, [])
			assert.deepStrictEqual(
				[...bytes.values()].map((entry) => entry.byteLength),
				[large.byteLength],
			)
			const oversized = yield* sourceOf([{ path: "users.json", bytes: large }])
			assert.strictEqual(
				(yield* Effect.flip(oversized.source.people)).why,
				"A file in the zip is too big.",
			)
		}),
	)

	it.effect("keeps readable conversations and reports bad metadata without naming it", () =>
		Effect.gen(function* () {
			const { source } = yield* sourceOf([
				json("users.json", [{ id: "U1", name: "Ada" }, { name: "no id" }]),
				json("channels.json", [
					{ id: "C1", name: "general" },
					{ id: "C2", name: "news", creator: null },
					{ name: "not a channel" },
				]),
				json("groups.json", { private: "hidden" }),
			])
			assert.deepStrictEqual(
				(yield* source.people).map((person) => person.id),
				["U1"],
			)
			assert.deepStrictEqual(
				(yield* source.teams).map((team) => team.id),
				["C1", "C2"],
			)
			const page = yield* source.page("channels", null)
			assert.lengthOf(page.items, 2)
			assert.deepInclude(page.items[1], { creatorId: null })
			assert.deepStrictEqual(page.left, [
				{ what: "People", why: "Some people could not be read." },
				{ what: "Conversation details", why: "Some conversations could not be read." },
			])
		}),
	)

	it.effect("reports malformed days and messages once across a restart, ignoring join events", () =>
		Effect.gen(function* () {
			const files = [
				...EXPORT.slice(0, 2),
				json("Team export/general/1.json", "not a list"),
				json("Team export/general/2.json", [
					{ subtype: "channel_join" },
					{ text: "missing time" },
					{ ts: "bad", text: "bad time" },
					{ ts: "201" },
					...Array.from({ length: 201 }, (_, i) => ({ ts: String(i), text: String(i) })),
				]),
			]
			const first = yield* (yield* sourceOf(files)).source.page("messages", null)
			assert.deepStrictEqual(first.left, [
				{ what: "Message file 1", why: "The file could not be read." },
				{ what: "Message file 2", why: "3 messages could not be read." },
			])
			const last = yield* (yield* sourceOf(files)).source.page("messages", first.next)
			assert.deepStrictEqual([last.left, last.next], [[], null])
			assert.deepStrictEqual(
				(yield* readMessages([...first.items, ...last.items])).map(({ body }) => body),
				Array.from({ length: 201 }, (_, i) => String(i)),
			)
		}),
	)

	it.effect("checks only selected conversations when looking past the message limit", () =>
		Effect.gen(function* () {
			const { source } = yield* sourceOf([
				...EXPORT.slice(0, 3),
				json("Team export/general/1.json", [{ ts: "10", text: "last" }]),
				json("Team export/secret/1.json", [{ ts: "11", text: "private" }]),
			])
			const exact = yield* source.page("messages", "0:0:199999", [])
			assert.deepStrictEqual([exact.items.length, exact.next, exact.left], [1, null, []])
			const over = yield* source.page("messages", "0:0:199999", ["G1"])
			assert.deepStrictEqual(
				[over.items.length, over.next, over.left?.[0]?.what],
				[1, null, "Remaining messages"],
			)
		}),
	)

	it.effect(
		"reports the first message past the cap without carrying its file or warning at the limit",
		() =>
			Effect.gen(function* () {
				for (const over of [false, true]) {
					const { source, carried } = yield* sourceOf([
						...EXPORT.slice(0, 2),
						json("Team export/general/1.json", [
							{ ts: "10", text: "last" },
							...(over ? [{ ts: "11", files: [{ id: "F12345678", name: "extra.png" }] }] : []),
						]),
						json("Team export/general/2.json", [{ ts: "12", subtype: "channel_join" }]),
						{ path: "Team export/F12345678/extra.png", bytes: new Uint8Array([1]) },
					])
					const page = yield* source.page("messages", "0:0:199999")
					assert.deepStrictEqual([page.items.length, page.next, carried], [1, null, []])
					assert.deepStrictEqual(
						page.left,
						over
							? [
									{
										what: "Remaining messages",
										why: "A chat export brings in at most 200,000 messages.",
									},
								]
							: [],
					)
				}
			}),
	)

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
