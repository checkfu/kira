import { assert, describe, it } from "@effect/vitest"
import { chatExportOf, emojiOf, markdownOf, messageIdOf } from "../src/ChatExport.ts"
import type { ZipEntry } from "../src/Zip.ts"

// A chat workspace's export, read: people, conversations and their messages.

const json = (path: string, value: unknown): ZipEntry => ({
	path,
	bytes: new TextEncoder().encode(JSON.stringify(value)),
})

const EXPORT: ReadonlyArray<ZipEntry> = [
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
	it("reads its people and conversations, private ones marked, direct messages named after their people", () => {
		const read = chatExportOf(EXPORT)
		assert.deepStrictEqual(read?.people, [
			{ id: "U1", name: "Ada Lovelace", email: "ada@example.com" },
			{ id: "U2", name: "Ben", email: null },
		])
		assert.deepStrictEqual(
			read?.conversations.map((each) => [each.id, each.name, each.private, each.members]),
			[
				["C1", "general", false, ["Ada Lovelace", "Ben"]],
				["G1", "secret", true, ["Ada Lovelace"]],
				["D1", "Ada Lovelace, Ben", true, ["Ada Lovelace", "Ben"]],
			],
		)
		assert.deepStrictEqual(
			[read?.conversations[0]?.description, read?.conversations[0]?.createdAt],
			["Everything", 1_700_000_000_000],
		)
	})

	it("reads each conversation's messages in order, replies under their first, joins left behind", () => {
		const read = chatExportOf(EXPORT)
		const first = messageIdOf("C1", "1704200000.000100")
		assert.deepStrictEqual(
			read?.messages.map((each) => [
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
				["C1-1704200000000200", "C1", first, "Later, @Ada Lovelace", "U2"],
				["C1-1704200001000000", "C1", null, "Shipped", null],
				["D1-1704300000000000", "D1", null, "psst", "U1"],
			],
		)
		const [said, , bot] = read?.messages ?? []
		// emoji known by name come with who put them; others stay behind
		assert.deepStrictEqual(said?.reactions, [{ emoji: "👍", personIds: ["U2"] }])
		assert.strictEqual(said?.createdAt, 1_704_200_000_000)
		assert.strictEqual(bot?.authorName, "Deploy bot")
	})

	it("is no export without its people's list", () => {
		assert.isUndefined(chatExportOf([json("channels.json", [])]))
	})

	it("writes the export's markup as Markdown", () => {
		const people = new Map([["U1", "Ada"]])
		const channels = new Map([["C9", "random"]])
		assert.strictEqual(
			markdownOf(
				"<@U1> <@U7|kim> <#C9> <!here> <mailto:a@b.c|a@b.c> <https://x.test>",
				people,
				channels,
			),
			"@Ada @kim #random @here a@b.c https://x.test",
		)
		assert.strictEqual(
			markdownOf("<https://x.test|a [b]>", people, channels),
			"[a b](https://x.test)",
		)
		assert.strictEqual(emojiOf("tada"), "🎉")
		assert.isUndefined(emojiOf("party_parrot"))
	})
})
