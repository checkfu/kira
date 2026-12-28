import { Effect, Option, Schema } from "effect"
import {
	GROUP_MEMBERS_MOST,
	GroupAnswers,
	GroupId,
	GroupInstructions,
	GroupTitle,
} from "./BotGroups.ts"
import type { BotGroup, BotGroups } from "./BotGroups.ts"
import type { Automations } from "./Automations.ts"
import { TASKS_MOST } from "./BotTasks.ts"
import { WATCHES_MOST, WatchFilters, WatchPhrase, WatchPrompt } from "./BotWatches.ts"
import type { BotWatch, WatchAsked } from "./BotWatches.ts"
import { BotTool } from "./BotTools.ts"
import { BotId, ClientName } from "./Bots.ts"
import type { Bots } from "./Bots.ts"
import type { Connection } from "./Connections.ts"
import { scheduleEnded } from "./AutomationSchedule.ts"
import { RUNS_IN_NEW, RunsIn } from "./ConversationRuns.ts"
import { isZone } from "./Cron.ts"
import { webAddress } from "./FromWeb.ts"
import { Instructions, Mark, PURPOSE_MOST } from "./HostedBotTypes.ts"
import type { HostedBots } from "./HostedBots.ts"
import { refusal } from "./Refused.ts"
import { withoutKeys } from "./Scrubbed.ts"
import { A_BOT_MOST, SkillWords } from "./Skills.ts"
import type { Skills } from "./Skills.ts"
import type { Sql } from "./Sql.ts"
import { digestOf } from "./TextDigest.ts"
import { DayText, personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { PageAsked } from "./WatchedPages.ts"

// Bots as a file: one bot, or a group of them with its lead, to bring into another workspace. It is
// what each was told and does on its own, and nothing a bot holds of its person's: no key, no
// connection, no conversation, no memory, and nobody's address (`withoutKeys`). A file brought in is
// words from outside, whoever hands it over: this schema is all that is read of it.

/** The most a file holds, in characters of its JSON. */
const BOT_FILE_MOST = 512 * 1024
/** One full group must be able to arrive as drafts in an empty workspace. */
export const GROUP_SKILLS_MOST = GROUP_MEMBERS_MOST * A_BOT_MOST

const Hosts = Schema.Array(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(253)))

const FileTask = Schema.Struct({
	prompt: WatchPrompt,
	cron: Schema.String.check(Schema.isMaxLength(100)),
	/** the last day it runs on, if it has one */
	through: Schema.optionalKey(DayText),
	catchUp: Schema.optionalKey(Schema.Boolean),
})

const watchFields = { prompt: WatchPrompt, runsIn: Schema.optionalKey(RunsIn) }
const FileWatch = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("phrase"), ...watchFields, phrase: WatchPhrase }),
	Schema.Struct({
		kind: Schema.Literal("event"),
		...watchFields,
		event: Schema.String.check(Schema.isMaxLength(60)),
		filters: WatchFilters.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	}),
	/** its address is made where it is brought in, by its person */
	Schema.Struct({ kind: Schema.Literal("hook"), ...watchFields }),
	Schema.Struct({ kind: Schema.Literal("page"), ...watchFields, page: PageAsked }),
])
export type FileWatch = typeof FileWatch.Type

const FileBot = Schema.Struct({
	name: ClientName,
	look: Mark,
	purpose: Schema.String.check(Schema.isMaxLength(PURPOSE_MOST)).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed("")),
	),
	instructions: Instructions,
	/** the skills it has, by name: each is among the file's */
	skills: Schema.Array(Schema.String)
		.check(Schema.isMaxLength(A_BOT_MOST))
		.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	tasks: Schema.Array(FileTask)
		.check(Schema.isMaxLength(TASKS_MOST))
		.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	watches: Schema.Array(FileWatch)
		.check(Schema.isMaxLength(WATCHES_MOST))
		.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** where the apps it was connected to are, to connect again */
	apps: Hosts.check(Schema.isMaxLength(200)).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed([])),
	),
})
export type FileBot = typeof FileBot.Type

const FileGroup = Schema.Struct({
	title: GroupTitle,
	/** which of the file's bots leads it: 0 is the first */
	lead: Schema.Int,
	answers: GroupAnswers,
	instructions: GroupInstructions,
})

export const BotFile = Schema.Struct({
	/** says what the file is, and which form of it */
	"kira-bots": Schema.Literal(1),
	bots: Schema.Array(FileBot).check(Schema.isMinLength(1), Schema.isMaxLength(GROUP_MEMBERS_MOST)),
	skills: Schema.Array(SkillWords)
		.check(Schema.isMaxLength(GROUP_SKILLS_MOST))
		.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** the group they are in, all of them; absent for one bot */
	group: Schema.optionalKey(FileGroup),
}).check(
	Schema.makeFilter(({ bots, skills, group }) => {
		const names = new Set(skills.map(({ name }) => name))
		if (names.size !== skills.length) {
			return "Two of its skills have one name"
		}
		if (bots.some((bot) => bot.skills.some((name) => !names.has(name)))) {
			return "A bot in it has a skill that isn't in it"
		}
		return group === undefined
			? bots.length === 1 || "It holds several bots and no group"
			: (bots.length > 1 && bots[group.lead] !== undefined) || "Its group has no lead"
	}),
	Schema.makeFilter(
		(file) => JSON.stringify(file).length <= BOT_FILE_MOST || "It holds more than 512 KB",
	),
)
export type BotFile = typeof BotFile.Type

const exportFields = { id: Schema.String, includePaused: Schema.optionalKey(Schema.Boolean) }

/** What to put in a file: one bot, or a group with all of its bots. */
export const BotFileOf = Schema.Union([
	Schema.TaggedStruct("Bot", exportFields),
	Schema.TaggedStruct("Group", exportFields),
])
export type BotFileOf = typeof BotFileOf.Type

/** A file, and what of these bots is not in it that a person may expect, each said in a line. */
export const BotFileMade = Schema.Struct({ file: BotFile, left: Schema.Array(Schema.String) })
export type BotFileMade = typeof BotFileMade.Type

/** How a skill of a file stands here: the same is saved, it comes as a draft, or a draft has its name. */
const SkillStands = Schema.Literals(["here", "draft", "waiting"])

/** What bringing a file in would do, before anything is made. */
export const BotFileLooked = Schema.Struct({
	/** how many times the reader brought the same file in already */
	times: Schema.Int,
	skills: Schema.Array(Schema.Struct({ name: Schema.String, stands: SkillStands })),
	/** what of the file would not come, each said in a line */
	left: Schema.Array(Schema.String),
})
export type BotFileLooked = typeof BotFileLooked.Type
const sameReview = Schema.toEquivalence(BotFileLooked)

/** What a file became: its bots, in its order, and the group they are in. */
export const BotsBrought = Schema.Struct({
	bots: Schema.Array(BotId).check(Schema.isMinLength(1)),
	group: Schema.NullOr(GroupId),
})
export type BotsBrought = typeof BotsBrought.Type

/** What a bot does on its own, as it is given to one just made. */
export interface StartsWith {
	readonly tasks: ReadonlyArray<{
		/** what it is made from: the same one given to the same bot is one task */
		readonly source: "task" | "automation"
		readonly id: string
		readonly prompt: string
		readonly cron: string
		readonly timezone: string
		readonly through?: string | undefined
		readonly catchUp?: boolean | undefined
	}>
	readonly watches: ReadonlyArray<WatchAsked>
}

/** What no file holds, said beside every one. */
export const NEVER_IN_A_FILE =
	"Never in the file: keys and sign-ins, conversations, memory and shared notes, its model and spending limit, what it asks before and which of its tools are off, who it is shared with, and automations made on the Automations page. Its connected apps are only named, to connect again."

interface Parts {
	readonly sql: Pick<Sql, "atomically">
	readonly bots: Pick<Bots, "set">
	readonly hosted: Pick<HostedBots, "own" | "get" | "nameOf" | "make" | "edit">
	readonly automations: Pick<Automations, "ofBot">
	readonly watches: {
		readonly of: (bot: string, person: string) => ReadonlyArray<BotWatch>
		readonly cannotWatch: (asked: WatchAsked) => string | undefined
	}
	readonly skills: Pick<Skills, "given" | "list" | "get" | "bring" | "give" | "checkDrafts">
	readonly connections: { readonly listForBot: (bot: string) => ReadonlyArray<Connection> }
	readonly groups: Pick<BotGroups, "get" | "create" | "edit">
	readonly startsWith: (bot: string, what: StartsWith, off: boolean, actor: Actor) => void
}

const isBotFile = Schema.is(BotFile)
const fits = (file: BotFile): boolean => isBotFile(file)

/** The ids a file's bots and their group are made under: the same file, brought in the same time by the same person, is the same bots. */
const madeAs = (file: BotFile, person: string, time: number) => {
	const from = `${person}:${time}:${digestOf(JSON.stringify(file))}`
	const id = (what: string) =>
		[`1:${from}:${what}`, `2:${from}:${what}`].map((text) => digestOf(text).slice(0, 16)).join("")
	return {
		bots: file.bots.map((_, at) => `agent_${id(`bot:${at}`)}`),
		group: file.group === undefined ? null : `group_${id("group")}`,
		skill: (name: string) => `skill_${id(`skill:${name}`)}`,
	}
}

/** A watch as a file has it, its prompt already read for keys: none when what starts it is somebody's. */
const fileWatch = (watch: BotWatch, prompt: string): ReadonlyArray<FileWatch> => {
	const asked = watch.runsIn === RUNS_IN_NEW ? { prompt } : { prompt, runsIn: watch.runsIn }
	switch (watch.kind) {
		case "phrase":
			return isWhole(watch.phrase) ? [{ kind: "phrase", ...asked, phrase: watch.phrase }] : []
		case "event":
			return watch.event !== null && watch.filters.every(isWhole)
				? [{ kind: "event", ...asked, event: watch.event, filters: watch.filters }]
				: []
		case "hook":
			return [{ kind: "hook", ...asked }]
		case "page":
			return watch.page !== null && isWhole(watch.page.url) && isWhole(watch.page.pick ?? "")
				? [
						{
							kind: "page",
							...asked,
							page: {
								url: watch.page.url,
								every: watch.page.every,
								...(watch.page.pick === null ? {} : { pick: watch.page.pick }),
							},
						},
					]
				: []
		// it asks a connection of its person's, which no file holds
		case "app":
			return []
	}
}

/** Where in a file a key seems to be: kira writes none in one, and brings none in. */
const keysIn = ({ bots, skills, group }: BotFile): ReadonlyArray<string> => {
	const told = [
		...bots.flatMap((bot) => [
			{ where: `what ${bot.name} is told`, words: [bot.name, bot.purpose, bot.instructions] },
			{ where: `a task of ${bot.name}'s`, words: bot.tasks.map(({ prompt }) => prompt) },
			{
				where: `a watch of ${bot.name}'s`,
				words: bot.watches.flatMap((watch) => [watch.prompt, ...startOf(watch)]),
			},
		]),
		...skills.map(({ name, when, text }) => ({ where: `the skill ${name}`, words: [when, text] })),
		{
			where: "what the group is told",
			words: group === undefined ? [] : [group.title, group.instructions],
		},
	]
	return told.flatMap(({ where, words }) =>
		words.some((each) => withoutKeys(each).keys) ? [where] : [],
	)
}
/** The words of a watch that say what starts it. */
const startOf = (watch: FileWatch): ReadonlyArray<string> => {
	switch (watch.kind) {
		case "phrase":
			return [watch.phrase]
		case "event":
			return watch.filters
		case "hook":
			return []
		case "page":
			return [watch.page.url, watch.page.pick ?? ""]
	}
}
/** Why a file can't be brought in for the keys in it, in words for its person; undefined when it has none. */
const keysWrong = (file: BotFile): string | undefined => {
	const places = keysIn(file)
	return places.length === 0
		? undefined
		: `It holds what looks like a key, in ${places.join(" and in ")}. Take it out of the file, then bring it in.`
}

/**
 * Bots in files. A person takes only their own out: a teammate's shared bot is not theirs to take away.
 * Those they bring in are theirs, and start careful: until their person says otherwise they only read
 * and post messages, are not trusted, and have no web, browser or computer. They hold no connection
 * and do nothing on their own.
 */
export const makeBotFiles = ({
	sql,
	bots: choices,
	hosted,
	automations,
	watches,
	skills,
	connections,
	groups,
	startsWith,
}: Parts) => {
	const fileOf = (
		ids: ReadonlyArray<string>,
		group: BotGroup | undefined,
		actor: Actor,
		includePaused: boolean,
		without: ReadonlyArray<string> = [],
	): BotFileMade => {
		const left: Array<string> = [...without]
		/** A person's words as the file has them: what was taken out is said, by where it was. */
		const said = (where: string, words: string): string => {
			const { text, keys, addresses } = withoutKeys(words)
			if (keys || addresses) {
				const what = [
					...(addresses ? ["an email address"] : []),
					...(keys ? ["what looks like a key"] : []),
				]
				left.push(`${what.join(" and ")} in ${where}: it says … there`)
			}
			return text
		}
		const bots = ids.map((id) => {
			hosted.own(id, actor)
			const bot = hosted.get(id)
			if (bot === undefined) {
				throw refusal("NotFound")
			}
			return bot
		})
		const held = new Map(bots.map((bot) => [bot.id, skills.given(bot.skills)]))
		const allSkills = new Map([...held.values()].flat().map((skill) => [skill.id, skill]))
		const fileBots = bots.map((bot): FileBot => {
			const schedules = automations
				.ofBot(bot.id, actor.at)
				.flatMap(({ prompt, trigger, on, ended }) =>
					trigger?.kind === "schedule" && prompt !== ""
						? [{ prompt, trigger, on, over: ended === true || (trigger.once ?? null) !== null }]
						: [],
				)
			const over = schedules.filter((each) => each.over).length
			if (over > 0) {
				left.push(`${over} of ${bot.name}'s tasks: set for one time, or past the last day`)
			}
			const offTasks = schedules.filter((each) => !each.over && !each.on).length
			if (!includePaused && offTasks > 0) {
				left.push(`${offTasks} of ${bot.name}'s tasks: off`)
			}
			const allWatches = watches.of(bot.id, bot.owner)
			const theirs = includePaused ? allWatches : allWatches.filter(({ paused }) => !paused)
			if (theirs.length < allWatches.length) {
				left.push(`${allWatches.length - theirs.length} of ${bot.name}'s watches: paused`)
			}
			const fileWatches = theirs.flatMap((watch) =>
				fileWatch(watch, said(`a watch of ${bot.name}'s`, watch.prompt)),
			)
			const onApps = theirs.filter(({ kind }) => kind === "app").length
			if (onApps > 0) {
				left.push(
					`${onApps} of ${bot.name}'s watches: they ask a connected app, which is only named here`,
				)
			}
			if (fileWatches.length + onApps < theirs.length) {
				left.push(
					`${theirs.length - onApps - fileWatches.length} of ${bot.name}'s watches: what starts it holds an email address or what looks like a key`,
				)
			}
			return {
				name: said("a bot's name", bot.name),
				look: bot.emoji,
				purpose: said(`what ${bot.name} is for`, bot.purpose),
				instructions: said(`${bot.name}'s instructions`, bot.instructions),
				skills: (held.get(bot.id) ?? []).map(({ name }) => name),
				tasks: schedules
					.filter((each) => (includePaused || each.on) && !each.over)
					.map(({ prompt, trigger: { cron, through, catchUp } }) => ({
						prompt: said(`a task of ${bot.name}'s`, prompt),
						cron,
						...(through === undefined ? {} : { through }),
						...(catchUp === undefined ? {} : { catchUp }),
					})),
				watches: fileWatches,
				apps: [
					...new Set(
						connections
							.listForBot(bot.id)
							.filter(({ state }) => state !== "disconnected")
							.flatMap(({ server }) => webAddress(server, { anyPort: true })?.hostname ?? []),
					),
				],
			}
		})
		const fileSkills = [...allSkills.values()].map((skill) => {
			if (skill.files.length > 0) {
				left.push(`the files beside the skill ${skill.name}: only its words are in it`)
			}
			return {
				name: skill.name,
				when: said(`the skill ${skill.name}`, skill.when),
				text: said(`the skill ${skill.name}`, skill.text),
			}
		})
		const file: BotFile = {
			"kira-bots": 1,
			bots: fileBots,
			skills: fileSkills,
			...(group === undefined
				? {}
				: {
						group: {
							title: said("the group's name", group.title),
							lead: group.members.findIndex(({ bot }) => bot === group.lead),
							answers: group.answers,
							instructions: said("the group's instructions", group.instructions),
						},
					}),
		}
		const lines = () =>
			[...new Set(left)].map((line) => line.charAt(0).toUpperCase() + line.slice(1))
		if (fits(file)) {
			return { file, left: lines() }
		}
		const bare = {
			...file,
			skills: [],
			bots: file.bots.map((bot) => ({ ...bot, skills: [] })),
		}
		if (!fits(bare)) {
			throw refusal("TooMany", "That is more than a file holds: 512 KB.")
		}
		left.push("their skills: with them the file would be more than 512 KB")
		return { file: bare, left: lines() }
	}
	/** What of a file comes, as things stand here for the one who brings it. */
	const planOf = (file: BotFile, zone: string, actor: Actor) => {
		if (!isZone(zone)) {
			throw refusal("BadInput", "kira doesn't know that time zone.")
		}
		const keys = keysWrong(file)
		if (keys !== undefined) {
			throw refusal("BadInput", keys)
		}
		const left: Array<string> = []
		const reader = personFor(actor)
		const listed = skills.list(false, reader)
		const plan = file.skills.map((words) => {
			const saved = listed.find(({ name, saved }) => name === words.name && saved !== null)
			const held = saved === undefined ? undefined : skills.get(saved.id)
			if (
				held !== undefined &&
				held.files.length === 0 &&
				held.when === words.when &&
				held.text === words.text
			) {
				return { words, stands: "here" as const, id: held.id }
			}
			const drafted = listed.some(({ name, saved }) => name === words.name && saved === null)
			return { words, stands: drafted ? ("waiting" as const) : ("draft" as const), id: null }
		})
		skills.checkDrafts(
			plan.filter(({ stands }) => stands === "draft").length,
			file.group !== undefined,
		)
		const bots = file.bots.map((bot) => {
			const tasks = bot.tasks.filter(
				({ through }) => through === undefined || !scheduleEnded(through, zone, actor.at),
			)
			if (tasks.length < bot.tasks.length) {
				left.push(`${bot.tasks.length - tasks.length} of ${bot.name}'s tasks: past the last day`)
			}
			const heard = bot.watches.filter((watch) => {
				const why = watches.cannotWatch(watch)
				if (why !== undefined) {
					left.push(`A watch of ${bot.name}'s that kira can't set here: ${why}`)
				}
				return why === undefined
			})
			return { ...bot, tasks, watches: heard }
		})
		return { skills: plan, bots, left: [...new Set(left)] }
	}
	/** How many times a person brought a file in: each time its first bot has an id of its own. */
	const timesOf = (file: BotFile, person: string): number => {
		let times = 0
		while (hosted.nameOf(madeAs(file, person, times + 1).bots[0] ?? "") !== undefined) {
			times += 1
		}
		return times
	}
	const reviewOf = (plan: ReturnType<typeof planOf>, times: number): BotFileLooked => ({
		times,
		skills: plan.skills.map(({ words: { name }, stands }) => ({ name, stands })),
		left: plan.left,
	})
	return {
		/** What bringing a file in would do: read before a person says yes to it. */
		look: (file: BotFile, zone: string, actor: Actor): BotFileLooked =>
			reviewOf(planOf(file, zone, actor), timesOf(file, personFor(actor))),

		/**
		 * Makes a file's bots the caller's own, and their group, all of it or none. `time` says which time
		 * of the same file it is: asked again with the same one, as after a lost answer, it answers with
		 * the bots it made. A skill nobody here saved yet comes as a draft, given to no bot.
		 */
		bring: (
			file: BotFile,
			{
				time,
				zone,
				review,
			}: { readonly time: number; readonly zone: string; readonly review?: BotFileLooked },
			actor: Actor,
			door: string | null,
		): BotsBrought =>
			sql.atomically(() => {
				const person = personFor(actor)
				const ids = madeAs(file, person, time)
				const made = { bots: ids.bots, group: ids.group }
				if (hosted.nameOf(ids.bots[0] ?? "") !== undefined) {
					return made
				}
				const times = timesOf(file, person)
				if (time !== times + 1) {
					throw refusal("Changed", "Look at the file again before bringing it in.")
				}
				const plan = planOf(file, zone, actor)
				if (review !== undefined && !sameReview(review, reviewOf(plan, times))) {
					throw refusal(
						"Changed",
						"What the file would bring in has changed. Close this review and choose the file again.",
					)
				}
				for (const { words, stands } of plan.skills) {
					if (stands === "draft") {
						const id = ids.skill(words.name)
						skills.bring(
							{ id, ...words },
							{
								source: "a file of bots",
								origin: null,
								files: [],
								botGroup: file.group !== undefined,
							},
							actor,
							id,
						)
					}
				}
				for (const [at, bot] of plan.bots.entries()) {
					const id = ids.bots[at] ?? ""
					hosted.make(
						{ id, name: bot.name, emoji: bot.look, instructions: bot.instructions },
						actor,
						door,
					)
					// what it reads here can't leave by a web address its instructions name
					const tools = BotTool.literals.map((tool) => ({ tool, on: false }))
					hosted.edit(id, { mode: "careful", tools, purpose: bot.purpose }, actor)
					const has = plan.skills.flatMap(({ words, id: held }) =>
						held !== null && bot.skills.includes(words.name) ? [held] : [],
					)
					if (has.length > 0) {
						skills.give(id, [], has, actor, `${id}:brought:skills`)
					}
					startsWith(
						id,
						{
							tasks: bot.tasks.map((task, index) => ({
								...task,
								source: "automation",
								id: String(index),
								timezone: zone,
							})),
							watches: bot.watches,
						},
						true,
						actor,
					)
					// last: what may only read can't be given a schedule, even one that is off
					choices.set(id, "mayWrite", false, actor)
				}
				if (file.group !== undefined && ids.group !== null) {
					const { title, lead, answers, instructions } = file.group
					const group = groups.create(
						{ id: ids.group, title, bots: ids.bots, lead: ids.bots[lead] },
						actor,
						ids.group,
					)
					if (answers !== group.answers) {
						groups.edit(group.id, "answers", group.answers, answers, actor, `${group.id}:answers`)
					}
					if (instructions !== group.instructions) {
						groups.edit(
							group.id,
							"instructions",
							group.instructions,
							instructions,
							actor,
							`${group.id}:instructions`,
						)
					}
				}
				return made
			}),

		of: (of: BotFileOf, actor: Actor): BotFileMade => {
			if (of._tag === "Bot") {
				return fileOf([of.id], undefined, actor, of.includePaused === true)
			}
			const group = groups.get(of.id)
			if (group === undefined || group.person !== personFor(actor)) {
				throw refusal("NotFound", "There's no conversation like that.")
			}
			// a bot that is retired or deleted keeps its place in the group, and has nothing to bring
			const here = group.members.filter(({ bot }) => hosted.get(bot) !== undefined)
			const [first] = here
			if (first === undefined) {
				throw refusal("NotFound", "Every bot in this group is retired or deleted.")
			}
			const lead = here.some(({ bot }) => bot === group.lead) ? group.lead : first.bot
			return fileOf(
				here.map(({ bot }) => bot),
				// one bot left in it is no group, but the bot it is
				here.length > 1 ? { ...group, members: here, lead } : undefined,
				actor,
				of.includePaused === true,
				group.members
					.filter((member) => !here.includes(member))
					.map(({ bot }) => {
						const led = bot === group.lead && here.length > 1
						return `${hosted.nameOf(bot) ?? "A bot"}: retired or deleted${led ? `, so ${hosted.nameOf(first.bot) ?? "another bot"} leads the group in the file` : ""}`
					}),
			)
		},
	}
}

/** Whether a text would leave as it is: what starts a watch is kept whole or not at all. */
const isWhole = (text: string): boolean => withoutKeys(text).text === text

const Json = Schema.fromJsonString(Schema.Json)

/** A file's text as the bots it holds, or why it can't be brought in, in words for its person. */
export const readBotFile = (
	text: string,
): { readonly file: BotFile } | { readonly why: string } => {
	const json = Schema.decodeOption(Json)(text)
	if (Option.isNone(json)) {
		return { why: "That isn't a file of bots: it isn't JSON." }
	}
	const read = Schema.decodeUnknownOption(BotFile)(json.value)
	if (Option.isNone(read)) {
		return { why: "That isn't a file of bots kira can read, or it holds more than kira brings in." }
	}
	const keys = keysWrong(read.value)
	return keys === undefined ? { file: read.value } : { why: keys }
}
