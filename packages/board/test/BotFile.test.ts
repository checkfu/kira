import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { makeBoard } from "../src/Board.ts"
import { BotFile, readBotFile } from "../src/BotFile.ts"
import type { NewBotWatch } from "../src/BotWatches.ts"
import { actorOf } from "../src/Bots.ts"
import { makeDoor } from "../src/Door.ts"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A bot, or a group with its bots, as one file: what each was told and does on its own, and nothing
// it holds of anyone's.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const IVY = `agent_${"b".repeat(32)}`
const GROUP = "group_01launchcrew"
const NOW = Date.UTC(2026, 11, 14, 8)
const as = (who: string) => ({ headers: { [ACTOR_HEADER]: who } })

const adas = () => {
	const b = makeBoard(memory())
	b.people.join(ADA, "Ada", person(ADA, 1))
	b.people.invite(BOB, person(ADA, 1))
	b.people.join(BOB, "Bob", person(BOB, 1))
	b.hosted.make(
		{
			id: MAX,
			name: "Max",
			emoji: "blob-orange",
			model: "anthropic/model-1",
			instructions:
				"Tell bob@example.com what is late. The board's token=abc123secret, password: hunter22.\nClone git@code.example:team/app-2026-launch.",
		},
		person(ADA, 2),
		null,
	)
	b.hosted.edit(MAX, { purpose: "Keeps the week tidy", limit: 5_000_000 }, person(ADA, 3))
	b.hosted.make(
		{ id: IVY, name: "Ivy", emoji: "drop-blue", instructions: "Review what Max wrote." },
		person(ADA, 3),
		null,
	)
	const skill = b.skills.make(
		{ id: "skill_report", name: "weekly-report", when: "Writing the week up", text: "Be short." },
		person(ADA, 4),
		"skill",
	)
	b.skills.give(MAX, [], [skill.id], person(ADA, 5), "give")
	let n = 0
	const door = makeDoor(b)
	const asMax = (command: "TaskAdd" | "TaskRemove" | "Remember", input: Schema.Json) =>
		door.act(
			{ command, input },
			{
				actor: actorOf(ADA, MAX, "mcp", NOW),
				link: (path) => path,
				newId: (type) => `${type}_01test${(n += 1)}`,
			},
		)
	asMax("TaskAdd", {
		prompt: "What is due this week?",
		cron: "0 9 * * 1",
		timezone: "Europe/Paris",
		catchUp: true,
	})
	asMax("Remember", { path: "private.md", text: "Ada's mother is called Ruth." })
	const watch = (id: string, about: Omit<NewBotWatch, "id" | "bot" | "prompt">) =>
		b.watches.add(
			{ id: `watch_${id}`, bot: MAX, prompt: "Look into it.", ...about },
			person(ADA, 6),
		)
	watch("phrase01", { phrase: "outage" })
	watch("event001", { kind: "event", event: "issue.status", filters: ["priority = urgent"] })
	watch("webhook1", { kind: "hook" })
	watch("page0001", { kind: "page", page: { url: "https://status.example.com/", every: 60 } })
	// what starts these is somebody's, or a key: they stay
	watch("phrase02", { phrase: "bob@example.com" })
	watch("page0002", {
		kind: "page",
		page: { url: "https://status.example.com/?token=abc123secret", every: 60 },
	})
	b.connections.start(
		{ id: "c1", owner: MAX, server: "https://tools.example.com/mcp/abc123secret" },
		person(ADA, 7),
		"connect",
	)
	b.botGroups.create(
		{ id: GROUP, title: "Launch crew", bots: [IVY, MAX], lead: MAX },
		person(ADA, 7),
		"group",
	)
	return b
}

const called = (b: ReturnType<typeof adas>) =>
	Effect.provide(served(Effect.sync(() => handlers(b, PLAIN_HEADERS, { hosted: true }))))

describe("a bot as a file", () => {
	it("holds what the bot was told and does on its own, and survives being written and read", () => {
		const { file } = adas().botFiles.of({ _tag: "Bot", id: MAX }, person(ADA, NOW))
		assert.deepStrictEqual(
			Schema.decodeSync(Schema.fromJsonString(BotFile))(JSON.stringify(file, null, "\t")),
			file,
		)
		assert.isUndefined(file.group)
		const [max] = file.bots
		assert.deepInclude(max, {
			name: "Max",
			look: "blob-orange",
			purpose: "Keeps the week tidy",
			skills: ["weekly-report"],
			apps: ["tools.example.com"],
			tasks: [{ prompt: "What is due this week?", cron: "0 9 * * 1", catchUp: true }],
		})
		assert.sameDeepMembers(
			[...(max?.watches ?? [])],
			[
				{ kind: "phrase", prompt: "Look into it.", phrase: "outage" },
				{
					kind: "event",
					prompt: "Look into it.",
					event: "issue.status",
					filters: ["priority = urgent"],
				},
				{ kind: "hook", prompt: "Look into it." },
				{
					kind: "page",
					prompt: "Look into it.",
					page: { url: "https://status.example.com/", every: 60 },
				},
			],
		)
		assert.deepStrictEqual(file.skills, [
			{ name: "weekly-report", when: "Writing the week up", text: "Be short." },
		])
	})

	it("holds no key, address, note, model or limit, and says what was taken out", () => {
		const { file, left } = adas().botFiles.of({ _tag: "Bot", id: MAX }, person(ADA, NOW))
		const text = JSON.stringify(file)
		for (const kept of [
			"@example.com",
			"abc123secret",
			"hunter22",
			"Ruth",
			"model-1",
			"5000000",
			MAX,
			"Paris",
		]) {
			assert.notInclude(text, kept)
		}
		assert.include(file.bots[0]?.instructions, "Clone git@code.example:team/app-2026-launch.")
		assert.deepStrictEqual(left, [
			"2 of Max's watches: what starts it holds an email address or what looks like a key",
			"An email address and what looks like a key in Max's instructions: it says … there",
		])
	})

	it("holds a group whole, with its lead", () => {
		const { file } = adas().botFiles.of({ _tag: "Group", id: GROUP }, person(ADA, NOW))
		assert.deepStrictEqual(
			file.bots.map(({ name }) => name),
			["Ivy", "Max"],
		)
		assert.deepStrictEqual(file.group, {
			title: "Launch crew",
			lead: 1,
			answers: "lead",
			instructions: "",
		})
	})

	it("holds the bots of a group that are still here, and says which are not", () => {
		const b = adas()
		b.disconnectBot(MAX, person(ADA, 8))
		const alone = b.botFiles.of({ _tag: "Group", id: GROUP }, person(ADA, NOW))
		assert.deepStrictEqual(
			alone.file.bots.map(({ name }) => name),
			["Ivy"],
		)
		assert.isUndefined(alone.file.group)
		assert.deepStrictEqual(alone.left, ["Max: retired or deleted"])
		b.deleteBot(MAX, person(ADA, 9))
		assert.deepStrictEqual(b.botFiles.of({ _tag: "Group", id: GROUP }, person(ADA, NOW)), alone)
		b.disconnectBot(IVY, person(ADA, 10))
		assert.throws(
			() => b.botFiles.of({ _tag: "Group", id: GROUP }, person(ADA, NOW)),
			/Every bot in this group is retired or deleted/u,
		)
	})

	it("gives a group whose lead is gone another one", () => {
		const b = adas()
		const zoe = `agent_${"c".repeat(32)}`
		b.hosted.make(
			{ id: zoe, name: "Zoe", emoji: "drop-blue", instructions: "" },
			person(ADA, 7),
			null,
		)
		b.botGroups.create(
			{ id: "group_01threebots", title: "Three", bots: [IVY, MAX, zoe], lead: MAX },
			person(ADA, 7),
			"three",
		)
		b.disconnectBot(MAX, person(ADA, 8))
		const { file, left } = b.botFiles.of(
			{ _tag: "Group", id: "group_01threebots" },
			person(ADA, NOW),
		)
		assert.deepStrictEqual(
			file.bots.map(({ name }) => name),
			["Ivy", "Zoe"],
		)
		assert.strictEqual(file.group?.lead, 0)
		assert.deepStrictEqual(left, ["Max: retired or deleted, so Ivy leads the group in the file"])
	})

	it("leaves out a task that is off and a watch that is paused, and says so", () => {
		const b = adas()
		const [task] = b.automations.ofBot(MAX, NOW)
		b.automations.turnOff(task?.id ?? "", person(ADA, 8), "off")
		b.watches.pause("watch_phrase01", true, person(ADA, 8))
		const { file, left } = b.botFiles.of({ _tag: "Bot", id: MAX }, person(ADA, NOW))
		assert.deepStrictEqual(file.bots[0]?.tasks, [])
		assert.notInclude(JSON.stringify(file), "outage")
		assert.includeMembers([...left], ["1 of Max's tasks: off", "1 of Max's watches: paused"])
	})

	it.effect("is its person's alone to make, shared or not", () => {
		const b = adas()
		b.hosted.edit(MAX, { shared: true }, person(ADA, 8))
		return Effect.gen(function* () {
			const client = yield* RpcTest.makeClient(Api)
			const ofMax = { of: { _tag: "Bot" as const, id: MAX } }
			assert.lengthOf((yield* client.BotFileGet(ofMax, as(ADA))).file.bots, 1)
			assert.strictEqual((yield* Effect.flip(client.BotFileGet(ofMax, as(BOB)))).tag, "NotYours")
			const ofGroup = { of: { _tag: "Group" as const, id: GROUP } }
			assert.strictEqual((yield* Effect.flip(client.BotFileGet(ofGroup, as(BOB)))).tag, "NotFound")
		}).pipe(Effect.scoped, called(b))
	})
})

describe("a file of bots, brought in", () => {
	/** Another workspace, whose Bob brings in what Ada saved in hers. */
	const crew = () => adas().botFiles.of({ _tag: "Group", id: GROUP }, person(ADA, NOW)).file
	const bobs = () => {
		const b = makeBoard(memory())
		b.people.join(BOB, "Bob", person(BOB, 1))
		return b
	}
	const first = { time: 1, zone: "Asia/Tokyo" }

	const skill = (index: number) => ({
		id: `skill_${index}`,
		name: `report-${index}`,
		when: "Writing a report",
		text: "Be brief.",
	})
	const crewWith = (count: number) => {
		const source = bobs()
		const actor = person(BOB, NOW)
		const bots: Array<string> = []
		for (let start = 0; start < count; start += 16) {
			const id = `agent_${start.toString(16).padStart(32, "0")}`
			source.hosted.make(
				{ id, name: `Bot ${start}`, emoji: "drop-blue", instructions: "" },
				actor,
				null,
			)
			const skills = Array.from({ length: Math.min(16, count - start) }, (_, offset) => {
				const words = skill(start + offset)
				return source.skills.make(words, actor, words.id).id
			})
			source.skills.give(id, [], skills, actor, `give:${id}`)
			bots.push(id)
		}
		source.botGroups.create({ id: GROUP, title: "Crew", bots, lead: bots[0] }, actor, "group")
		const made = source.botFiles.of({ _tag: "Group", id: GROUP }, actor)
		assert.deepStrictEqual(made.left, [])
		const read = readBotFile(JSON.stringify(made.file))
		if ("why" in read) {
			throw new Error(read.why)
		}
		return read.file
	}
	const draft = (b: ReturnType<typeof bobs>, index: number) =>
		b.skills.bring(
			skill(index),
			{ source: "A ZIP", origin: null, files: [] },
			person(BOB, NOW),
			`zip:${index}`,
		)

	it.each([50, 51, 96])("imports a group with %i skills as private, undoable drafts", (count) => {
		const file = crewWith(count)
		const b = bobs()
		const actor = person(BOB, NOW)
		const review = b.botFiles.look(file, first.zone, actor)
		assert.lengthOf(
			review.skills.filter(({ stands }) => stands === "draft"),
			count,
		)
		assert.lengthOf(b.skills.list(false, BOB), 0)
		const made = b.botFiles.bring(file, first, actor, null)
		assert.lengthOf(b.botGroups.get(made.group ?? "")?.members ?? [], file.bots.length)
		assert.isTrue(made.bots.every((bot) => b.hosted.get(bot)?.skills.length === 0))
		const drafts = b.skills.list(false, BOB)
		assert.lengthOf(drafts, count)
		assert.isTrue(drafts.every(({ saved }) => saved === null))
		assert.lengthOf(b.skills.list(false, ADA), 0)
		assert.deepStrictEqual(b.botFiles.bring(file, first, actor, null), made)
		assert.throws(() => draft(b, 100), /draft/i)
		const created = b.history("skill", drafts[0]?.id ?? "").find(({ field }) => field === "created")
		b.undo(created?.seq ?? 0, actor, "undo")
		assert.lengthOf(b.skills.list(false, BOB), count - 1)
	})

	it("counts only new drafts at review and refuses the whole group if there is no room", () => {
		const file = crewWith(96)
		const b = bobs()
		const actor = person(BOB, NOW)
		draft(b, 100)
		assert.throws(() => b.botFiles.look(file, first.zone, actor), /Save or put away 1 skill draft/u)
		assert.throws(
			() => b.botFiles.bring(file, first, actor, null),
			/Save or put away 1 skill draft/u,
		)
		assert.lengthOf(b.hosted.of(BOB), 0)
		assert.lengthOf(b.skills.list(false, BOB), 1)
		b.skills.make(skill(0), actor, "local")
		const review = b.botFiles.look(file, first.zone, actor)
		assert.lengthOf(
			review.skills.filter(({ stands }) => stands === "draft"),
			95,
		)
		const { bots } = b.botFiles.bring(file, first, actor, null)
		assert.deepStrictEqual(b.hosted.get(bots[0] ?? "")?.skills, [skill(0).id])
		assert.lengthOf(b.skills.list(false, BOB), 97)
	})

	it("checks the workspace skill limit before confirming a group import", () => {
		const b = bobs()
		const actor = person(BOB, NOW)
		for (let index = 100; index < 550; index++) {
			b.skills.make(skill(index), actor, `add:${index}`)
		}
		const file = crewWith(51)
		assert.throws(() => b.botFiles.look(file, first.zone, actor), /Put away 1 skill/u)
		assert.throws(() => b.botFiles.bring(file, first, actor, null), /Put away 1 skill/u)
		assert.lengthOf(b.skills.list(false, BOB), 450)
		assert.lengthOf(b.hosted.of(BOB), 0)
	})

	it("can carry paused work through a second move without turning anything on", () => {
		const original = crew()
		const b = bobs()
		const { group } = b.botFiles.bring(original, first, person(BOB, NOW), null)
		const { file } = b.botFiles.of(
			{ _tag: "Group", id: group ?? "", includePaused: true },
			person(BOB, NOW),
		)
		for (const [index, bot] of original.bots.entries()) {
			assert.deepStrictEqual(file.bots[index]?.tasks, bot.tasks)
			assert.sameDeepMembers([...(file.bots[index]?.watches ?? [])], [...bot.watches])
		}
		const next = bobs()
		const { bots } = next.botFiles.bring(file, first, person(BOB, NOW), null)
		for (const id of bots) {
			assert.isTrue(next.automations.ofBot(id, NOW).every(({ on }) => !on))
			assert.isTrue(next.watches.of(id, BOB).every(({ paused }) => paused))
		}
	})

	it("keeps watches in their own chats when a bot moves to another workspace", () => {
		const source = adas()
		for (const id of ["watch_phrase01", "watch_page0001", "watch_webhook1"]) {
			source.watches.runsIn(id, "chat", person(ADA, NOW))
		}
		const { file } = source.botFiles.of({ _tag: "Bot", id: MAX }, person(ADA, NOW))
		const read = readBotFile(JSON.stringify(file))
		if ("why" in read) {
			throw new Error(read.why)
		}
		const target = bobs()
		const { bots } = target.botFiles.bring(read.file, first, person(BOB, NOW), null)
		assert.sameDeepMembers(
			target.watches
				.of(bots[0] ?? "", BOB)
				.map(({ kind, runsIn, paused }) => [kind, runsIn, paused]),
			[
				["phrase", "chat", true],
				["page", "chat", true],
				["hook", "chat", true],
				["event", "conversation", true],
			],
		)
	})

	it("makes the group and its bots again, the bringer's own", () => {
		const b = bobs()
		const file = crew()
		const { bots, group } = b.botFiles.bring(file, first, person(BOB, NOW), "https://door.example")
		assert.deepStrictEqual(
			bots.map((id) => {
				const bot = b.hosted.get(id)
				return [bot?.owner, bot?.name, bot?.emoji, bot?.purpose, bot?.instructions]
			}),
			file.bots.map((bot) => [BOB, bot.name, bot.look, bot.purpose, bot.instructions]),
		)
		const made = b.botGroups.get(group ?? "")
		assert.deepInclude(made, {
			title: "Launch crew",
			person: BOB,
			lead: bots[1] ?? "",
			answers: "lead",
		})
		// saved again from there, it says the same but for what is not carried
		const again = b.botFiles.of({ _tag: "Group", id: group ?? "" }, person(BOB, NOW + 1)).file
		const bare = ({
			skills: _,
			apps: __,
			tasks: ___,
			watches: ____,
			...bot
		}: BotFile["bots"][number]) => bot
		assert.deepStrictEqual(again.bots.map(bare), file.bots.map(bare))
		assert.deepStrictEqual(again.group, file.group)
		// what starts them comes switched off, which a saved file leaves out: it is read where it is held
		const max = bots[1] ?? ""
		const saved = file.bots[1]
		assert.deepStrictEqual(
			b.watches
				.of(max, BOB)
				.map(({ kind, prompt }) => `${kind}: ${prompt}`)
				.toSorted(),
			saved?.watches.map(({ kind, prompt }) => `${kind}: ${prompt}`).toSorted(),
		)
		assert.deepStrictEqual(
			b.automations.ofBot(max, NOW).map(({ prompt }) => prompt),
			saved?.tasks.map(({ prompt }) => prompt),
		)
	})

	it("starts careful, connected to nothing, with nothing running", () => {
		const b = bobs()
		const { bots } = b.botFiles.bring(crew(), first, person(BOB, NOW), null)
		for (const id of bots) {
			assert.deepInclude(b.hosted.get(id), {
				mode: "careful",
				mayWrite: false,
				toolsOff: ["web", "browser", "computer"],
				shared: false,
				offered: false,
				skills: [],
			})
			assert.isFalse(b.bots.get(id)?.trusted)
			assert.deepStrictEqual(b.connections.listForBot(id), [])
			assert.isTrue(b.watches.of(id, BOB).every(({ paused, hook }) => paused && !hook))
		}
		const schedules = bots.flatMap((id) => b.automations.ofBot(id, NOW))
		assert.deepStrictEqual(
			schedules.map(({ on, trigger }) => [on, trigger?.kind === "schedule" && trigger.timezone]),
			[[false, "Asia/Tokyo"]],
		)
		const week = NOW + 8 * 86_400_000
		assert.deepStrictEqual(b.automations.tendSchedules(week), [])
	})

	it("brings a skill in as a draft, and gives a bot only one that is saved here already", () => {
		const b = bobs()
		const file = crew()
		const looked = b.botFiles.look(file, "UTC", person(BOB, NOW))
		assert.deepStrictEqual(looked.skills, [{ name: "weekly-report", stands: "draft" }])
		b.botFiles.bring(file, first, person(BOB, NOW), null)
		const [draft] = b.skills.list(false, BOB)
		assert.deepInclude(draft, { name: "weekly-report", saved: null, source: "a file of bots" })
		assert.deepStrictEqual(b.botFiles.look(file, "UTC", person(BOB, NOW)).skills, [
			{ name: "weekly-report", stands: "waiting" },
		])
		const words = file.skills[0]
		assert.isDefined(words)
		b.skills.save({ id: draft?.id ?? "", was: words, to: words }, person(BOB, NOW + 1), "save")
		const { bots } = b.botFiles.bring(file, { ...first, time: 2 }, person(BOB, NOW + 2), null)
		assert.deepStrictEqual(b.hosted.get(bots[1] ?? "")?.skills, [draft?.id ?? ""])
	})

	it("does not give a bot unlisted files when the skill's words match", () => {
		const b = bobs()
		const file = crew()
		const words = file.skills[0]
		assert.isDefined(words)
		const id = "local"
		const files = [
			{ path: "guide.md", content: "Local", size: 5, encoding: "utf8" as const, digest: "d1" },
		]
		b.skills.bring(
			{ ...words, id },
			{ source: "Local guide", origin: null, files },
			person(BOB, 2),
			"guide",
		)
		b.skills.save({ id, was: words, to: words }, person(BOB, 3), "saved")
		assert.deepStrictEqual(b.botFiles.look(file, "UTC", person(BOB, NOW)).skills, [
			{ name: words.name, stands: "draft" },
		])
		const { bots } = b.botFiles.bring(file, first, person(BOB, NOW), null)
		assert.deepStrictEqual(b.hosted.get(bots[1] ?? "")?.skills, [])
		assert.lengthOf(b.skills.get(id)?.files ?? [], 1)
		const draft = b.skills.list(false, BOB).find((skill) => skill.saved === null)
		assert.deepStrictEqual(b.skills.get(draft?.id ?? "")?.files, [])
	})

	it.effect("refuses changed skill assignments before import but honors a completed retry", () => {
		const b = bobs()
		const file = crew()
		const words = file.skills[0]
		assert.isDefined(words)
		b.people.invite(ADA, person(BOB, 2))
		b.people.join(ADA, "Ada", person(ADA, 3))
		return Effect.gen(function* () {
			const client = yield* RpcTest.makeClient(Api)
			const look = () => client.BotFileLook({ file, zone: first.zone }, as(BOB))
			const review = yield* look()
			const asked = { file, ...first, review }
			assert.strictEqual(review.skills[0]?.stands, "draft")
			b.skills.make({ id: "local", ...words }, person(ADA, NOW), "save")
			assert.strictEqual((yield* Effect.flip(client.BotFileBring(asked, as(BOB)))).tag, "Changed")
			const saved = yield* look()
			assert.strictEqual(saved.skills[0]?.stands, "here")
			b.skills.archive("local", true, person(ADA, NOW + 1), "archive")
			const newReview = { ...asked, review: saved }
			assert.strictEqual(
				(yield* Effect.flip(client.BotFileBring(newReview, as(BOB)))).tag,
				"Changed",
			)
			assert.lengthOf(b.hosted.of(BOB), 0)
			assert.lengthOf(b.skills.list(false, BOB), 0)

			b.skills.make(skill(100), person(ADA, NOW + 2), "unrelated")
			const made = yield* client.BotFileBring(asked, as(BOB))
			assert.strictEqual((yield* look()).skills[0]?.stands, "waiting")
			assert.deepStrictEqual(yield* client.BotFileBring(asked, as(BOB)), made)
			assert.lengthOf(b.hosted.of(BOB), 2)
			// A page from before reviews were sent can still import another copy.
			yield* client.BotFileBring({ file, zone: first.zone, time: 2 }, as(BOB))
			assert.lengthOf(b.hosted.of(BOB), 4)
		}).pipe(Effect.scoped, called(b))
	})

	it("makes nothing twice when it is sent again, and says how often it was brought in", () => {
		const b = bobs()
		const file = crew()
		const one = b.botFiles.bring(file, first, person(BOB, NOW), null)
		assert.deepStrictEqual(b.botFiles.bring(file, first, person(BOB, NOW + 5), null), one)
		assert.lengthOf(b.hosted.of(BOB), 2)
		assert.strictEqual(b.botFiles.look(file, "UTC", person(BOB, NOW)).times, 1)
		// a second time is a person's own choice, and other bots
		const two = b.botFiles.bring(file, { ...first, time: 2 }, person(BOB, NOW + 6), null)
		assert.notStrictEqual(two.bots[0], one.bots[0])
		assert.lengthOf(b.hosted.of(BOB), 4)
		assert.throws(
			() => b.botFiles.bring(file, { ...first, time: 9 }, person(BOB, NOW + 7), null),
			"Look at the file again",
		)
	})

	it("leaves out what can't be set here and says it, and makes all of the rest or nothing", () => {
		const b = bobs()
		const read = readBotFile(
			JSON.stringify({
				"kira-bots": 1,
				bots: [
					{
						name: "Max",
						look: "blob-orange",
						instructions: "",
						tasks: [{ prompt: "Old", cron: "0 9 * * *", through: "2026-01-01" }],
						watches: [
							{ kind: "event", prompt: "Look", event: "moon.full" },
							{ kind: "page", prompt: "Look", page: { url: "http://10.0.0.1/", every: 60 } },
							{ kind: "phrase", prompt: "Look", phrase: "outage" },
						],
					},
				],
			}),
		)
		assert.isTrue("file" in read)
		if (!("file" in read)) {
			return
		}
		assert.lengthOf(b.botFiles.look(read.file, "UTC", person(BOB, NOW)).left, 3)
		const { bots } = b.botFiles.bring(read.file, first, person(BOB, NOW), null)
		assert.lengthOf(b.watches.of(bots[0] ?? "", BOB), 1)
		const [max] = read.file.bots
		assert.isDefined(max)
		const never = { ...read.file, bots: [{ ...max, tasks: [{ prompt: "x", cron: "never" }] }] }
		assert.throws(() => b.botFiles.bring(never, first, person(BOB, NOW), null), "isn't a cron line")
		assert.lengthOf(b.hosted.of(BOB), 1)
	})

	it("is read by its schema and no further", () => {
		const bot = { name: "Max", look: "blob-orange", instructions: "" }
		const why = (file: unknown) => "why" in readBotFile(JSON.stringify(file))
		assert.isFalse(why({ "kira-bots": 1, bots: [{ ...bot, owner: ADA, mode: "free" }] }))
		assert.isTrue("why" in readBotFile("not json"))
		assert.isTrue(why({ "kira-bots": 2, bots: [bot] }))
		assert.isTrue(why({ "kira-bots": 1, bots: [] }))
		assert.isTrue(why({ "kira-bots": 1, bots: [bot, bot] }))
		assert.isTrue(why({ "kira-bots": 1, bots: [{ ...bot, skills: ["nowhere"] }] }))
		const text = "x".repeat(50_000)
		const skills = Array.from({ length: 12 }, (_, at) => ({ name: `s${at}`, when: "w", text }))
		assert.isTrue(why({ "kira-bots": 1, bots: [bot], skills }))
	})

	it("is refused with a key in it, on the page and by the board, and says where", () => {
		const bot = { name: "Max", look: "blob-orange", instructions: "Use password: hunter22 there." }
		const read = readBotFile(JSON.stringify({ "kira-bots": 1, bots: [bot] }))
		assert.include("why" in read ? read.why : "", "in what Max is told")
		const file = Schema.decodeSync(BotFile)({ "kira-bots": 1, bots: [bot] })
		const b = bobs()
		assert.throws(() => b.botFiles.look(file, "UTC", person(BOB, NOW)), /looks like a key/u)
		assert.throws(() => b.botFiles.bring(file, first, person(BOB, NOW), null), /looks like a key/u)
		assert.lengthOf(b.hosted.of(BOB), 0)
		// what kira saved is never refused for what it took out itself
		assert.isTrue("file" in readBotFile(JSON.stringify(crew())))
	})

	it.effect("is refused where there is no agent service, and to a viewer", () => {
		const b = adas()
		const file = crew()
		b.setRole(BOB, "viewer", person(ADA, 9))
		return Effect.gen(function* () {
			const client = yield* RpcTest.makeClient(Api)
			const asked = { file, ...first }
			assert.strictEqual(
				(yield* Effect.flip(client.BotFileBring(asked, as(ADA)))).tag,
				"NotAllowedHere",
			)
			assert.strictEqual((yield* Effect.flip(client.BotFileBring(asked, as(BOB)))).tag, "NotYours")
			assert.strictEqual(
				(yield* Effect.flip(client.BotFileLook({ file, zone: "UTC" }, as(BOB)))).tag,
				"NotYours",
			)
			assert.lengthOf(b.hosted.of(BOB), 0)
		}).pipe(
			Effect.scoped,
			Effect.provide(served(Effect.sync(() => handlers(b, PLAIN_HEADERS, { hosted: false })))),
		)
	})
})
