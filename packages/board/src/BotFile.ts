import { Effect, Schema } from "effect"
import { GROUP_MEMBERS_MOST, GroupAnswers, GroupInstructions, GroupTitle } from "./BotGroups.ts"
import type { BotGroup } from "./BotGroups.ts"
import type { Automations } from "./Automations.ts"
import { TASKS_MOST } from "./BotTasks.ts"
import { WATCHES_MOST, WatchFilters, WatchPhrase, WatchPrompt } from "./BotWatches.ts"
import type { BotWatch } from "./BotWatches.ts"
import { ClientName } from "./Bots.ts"
import type { Connection } from "./Connections.ts"
import { webAddress } from "./FromWeb.ts"
import { Instructions, Mark, PURPOSE_MOST } from "./HostedBotTypes.ts"
import type { HostedBot } from "./HostedBotTypes.ts"
import { refusal } from "./Refused.ts"
import { withoutKeys } from "./Scrubbed.ts"
import { A_BOT_MOST, SkillWords } from "./Skills.ts"
import type { SkillIds, SkillOnHost } from "./Skills.ts"
import { DayText, personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { PageAsked } from "./WatchedPages.ts"

// Bots as a file: one bot, or a group of them with its lead, to bring into another workspace. It is
// what each was told and does on its own, and nothing a bot holds of its person's: no key, no
// connection, no conversation, no memory, and nobody's address (`withoutKeys`). A file brought in is
// words from outside, whoever hands it over: this schema is all that is read of it.

/** The most a file holds, in characters of its JSON. */
const BOT_FILE_MOST = 512 * 1024

const Hosts = Schema.Array(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(253)))

const FileTask = Schema.Struct({
	prompt: WatchPrompt,
	cron: Schema.String.check(Schema.isMaxLength(100)),
	/** the last day it runs on, if it has one */
	through: Schema.optionalKey(DayText),
	catchUp: Schema.optionalKey(Schema.Boolean),
})

const FileWatch = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("phrase"), prompt: WatchPrompt, phrase: WatchPhrase }),
	Schema.Struct({
		kind: Schema.Literal("event"),
		prompt: WatchPrompt,
		event: Schema.String.check(Schema.isMaxLength(60)),
		filters: WatchFilters.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	}),
	/** its address is made where it is brought in, by its person */
	Schema.Struct({ kind: Schema.Literal("hook"), prompt: WatchPrompt }),
	Schema.Struct({ kind: Schema.Literal("page"), prompt: WatchPrompt, page: PageAsked }),
])
type FileWatch = typeof FileWatch.Type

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
type FileBot = typeof FileBot.Type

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
		.check(Schema.isMaxLength(GROUP_MEMBERS_MOST * A_BOT_MOST))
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

/** What to put in a file: one bot, or a group with all of its bots. */
export const BotFileOf = Schema.Union([
	Schema.TaggedStruct("Bot", { id: Schema.String }),
	Schema.TaggedStruct("Group", { id: Schema.String }),
])
export type BotFileOf = typeof BotFileOf.Type

/** A file, and what of these bots is not in it that a person may expect, each said in a line. */
export const BotFileMade = Schema.Struct({ file: BotFile, left: Schema.Array(Schema.String) })
export type BotFileMade = typeof BotFileMade.Type

/** What no file holds, said beside every one. */
export const NEVER_IN_A_FILE =
	"Never in the file: keys and sign-ins, conversations, memory and shared notes, its model and spending limit, what it asks before and which of its tools are off, who it is shared with, and automations made on the Automations page. Its connected apps are only named, to connect again."

interface Parts {
	readonly hosted: {
		readonly own: (id: string, actor: Actor) => void
		readonly get: (id: string) => HostedBot | undefined
		readonly nameOf: (id: string) => string | undefined
	}
	readonly automations: Pick<Automations, "ofBot">
	readonly watches: {
		readonly of: (bot: string, person: string) => ReadonlyArray<BotWatch>
	}
	readonly skills: { readonly given: (ids: SkillIds) => ReadonlyArray<SkillOnHost> }
	readonly connections: { readonly listForBot: (bot: string) => ReadonlyArray<Connection> }
	readonly groups: { readonly get: (id: string) => BotGroup | undefined }
}

const isBotFile = Schema.is(BotFile)
const fits = (file: BotFile): boolean => isBotFile(file)

/** A watch as a file has it, its prompt already read for keys: none when what starts it is somebody's. */
const fileWatch = (watch: BotWatch, prompt: string): ReadonlyArray<FileWatch> => {
	switch (watch.kind) {
		case "phrase":
			return isWhole(watch.phrase) ? [{ kind: "phrase", prompt, phrase: watch.phrase }] : []
		case "event":
			return watch.event !== null && watch.filters.every(isWhole)
				? [{ kind: "event", prompt, event: watch.event, filters: watch.filters }]
				: []
		case "hook":
			return [{ kind: "hook", prompt }]
		case "page":
			return watch.page !== null && isWhole(watch.page.url) && isWhole(watch.page.pick ?? "")
				? [
						{
							kind: "page",
							prompt,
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

/** Puts bots of a person's in a file. Only their own: a teammate's shared bot is not theirs to take away. */
export const makeBotFiles = ({
	hosted,
	automations,
	watches,
	skills,
	connections,
	groups,
}: Parts) => {
	const fileOf = (
		ids: ReadonlyArray<string>,
		group: BotGroup | undefined,
		actor: Actor,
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
			// one its person turned off would run where the file is brought in
			const offTasks = schedules.filter((each) => !each.over && !each.on).length
			if (offTasks > 0) {
				left.push(`${offTasks} of ${bot.name}'s tasks: off`)
			}
			const allWatches = watches.of(bot.id, bot.owner)
			const theirs = allWatches.filter(({ paused }) => !paused)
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
					.filter((each) => each.on && !each.over)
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
	return {
		of: (of: BotFileOf, actor: Actor): BotFileMade => {
			if (of._tag === "Bot") {
				return fileOf([of.id], undefined, actor)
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
