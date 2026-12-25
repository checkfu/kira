import { skillWrong } from "./Skills.ts"
import { pageOf } from "./WatchedPages.ts"
import { nextOf, onceCronOf, ONCE_WITHIN, shortOf, TASKS_MOST } from "./BotTasks.ts"
import { siblingIdOf } from "./BotSiblings.ts"
import { suggestionId } from "./BotSuggestions.ts"
import { isZone } from "./Cron.ts"
import { Acts, decode } from "./DoorSchemas.ts"
import type { Command, Done, DoorCall } from "./DoorSchemas.ts"
import { isRefused, refusal } from "./Refused.ts"
import { personFor } from "./Values.ts"
import { emailOf } from "./People.ts"
import { titleOf } from "./HostedBotTypes.ts"
import type { Step } from "./AutomationDefinition.ts"
import type { Definition, EventCondition } from "./Automations.ts"
import { priceAsked } from "./DoorModels.ts"
import type { DoorCore } from "./DoorRunCore.ts"
import { onceAt, runsAsOffered, runsAsSaid } from "./DoorRunCore.ts"

type AgentsCommand = Extract<
	Command,
	| "Remember"
	| "Forget"
	| "Recall"
	| "SkillPropose"
	| "ProposeShared"
	| "TaskSuggest"
	| "WorkOffer"
	| "TaskAdd"
	| "TaskChange"
	| "TaskRemove"
	| "WatchAdd"
	| "InstructionsSet"
	| "SelfSet"
	| "BotMake"
	| "BotChange"
	| "BotRetire"
	| "WatchRemove"
	| "AutomationCreate"
	| "AutomationSaveDraft"
	| "AutomationTurnOff"
	| "AutomationArchive"
	| "AutomationRun"
>

/** The door's agents commands. */
/** How an issue is named at the door: its workspace's prefix, a dash and its number. */
const ISSUE_KEY = /^[a-z]{1,5}-\d{1,9}$/iu

/** A chat step with other words, or on another model (null is its bot's own), and all else as it was. */
const rewritten = (
	step: Step,
	prompt: string | undefined,
	to: { readonly model: string | null } | undefined,
): Step => {
	if (step.kind !== "chat") {
		return step
	}
	const { model: before, ...rest } = step
	const model = to === undefined ? before : to.model
	return {
		...rest,
		prompt: prompt ?? step.prompt,
		...(model === undefined || model === null ? {} : { model }),
	}
}

/** A watch's kind, by what the door calls what starts it. */
const WATCH_KINDS = { message: "phrase", event: "event", webhook: "hook", page: "page" } as const

export const makeAgentsActs = (core: DoorCore) => {
	const { board, findIssue, findProject, issue, runsAsOf } = core
	/** A message's home as the door names it, kept as the board's id: an issue by its key, a channel by its name. */
	const homeKept = <V>(value: V): V | string => {
		if (typeof value !== "string") {
			return value
		}
		const said = value.trim()
		return (ISSUE_KEY.test(said) ? issueOf(said) : board.channels.named(said)?.id) ?? value
	}
	/** An issue's id by its key; none for a key nothing here has, which saving says as a problem. */
	const issueOf = (key: string): string | undefined => {
		try {
			return findIssue(key).id
		} catch (error) {
			if (isRefused(error)) {
				return undefined
			}
			throw error
		}
	}
	const referencesKept = (definition: Definition): Definition => {
		const given = definition.trigger
		const trigger =
			(given.kind === "event" || given.kind === "date") && given.project !== undefined
				? { ...given, project: findProject(given.project).id }
				: given
		if (trigger.kind !== "event" || trigger.on !== "message") {
			return { ...definition, trigger }
		}
		const kept = (condition: EventCondition): EventCondition =>
			condition.field === "home" && "is" in condition
				? { ...condition, is: homeKept(condition.is) }
				: condition
		return {
			...definition,
			trigger: {
				...trigger,
				...(trigger.fields?.["home"] === undefined
					? {}
					: { fields: { ...trigger.fields, home: homeKept(trigger.fields["home"]) } }),
				...(trigger.conditions === undefined ? {} : { conditions: trigger.conditions.map(kept) }),
				...(trigger.any === undefined ? {} : { any: trigger.any.map(kept) }),
			},
		}
	}
	/**
	 * A model a bot names for an automation of its own: one that costs no more than its own. A dearer
	 * one, or one with no known price, is its person's to pick, as nobody is asked about it here.
	 */
	const taskModel = (model: string, { actor, models }: DoorCall): string => {
		const own = board.hosted.get(actor.by)?.model ?? null
		if (model !== own && priceAsked([model], own, models) !== null) {
			throw refusal(
				"NotAllowedHere",
				`${model} costs more than your own model, or its price isn't known: your person can pick it, on the automation's page.`,
			)
		}
		return model
	}
	return (command: AgentsCommand, input: unknown, call: DoorCall, key: string): Done => {
		switch (command) {
			case "Remember": {
				const given = decode(Acts.Remember.input, input)
				board.botNotes.remember(given.path, given.text, call.actor, given.until ?? null)
				return { done: `Kept the note ${given.path}` }
			}
			case "Forget": {
				const given = decode(Acts.Forget.input, input)
				board.botNotes.forget(given.path, call.actor)
				return { done: `Dropped the note ${given.path}` }
			}
			case "Recall": {
				const given = decode(Acts.Recall.input, input)
				if (given.scope === "shared") {
					const text = given.path === undefined ? undefined : board.sharedNotes.recall(given.path)
					if (text === undefined) {
						throw refusal(
							"NotFound",
							"There is no shared note at that path: whoami lists them under shared.",
						)
					}
					return { done: text }
				}
				if (given.query !== undefined && given.path === undefined) {
					return { done: JSON.stringify(board.botNotes.searchForBot(given.query, call.actor)) }
				}
				if (given.path === undefined || given.query !== undefined) {
					throw refusal("BadInput", "Give one note path or one search query.")
				}
				const note = board.botNotes.recall(given.path, call.actor)
				if (note === undefined) {
					throw refusal("NotFound", "You have no note at that path: whoami lists them.")
				}
				return { done: note.text }
			}
			case "ProposeShared": {
				const given = decode(Acts.ProposeShared.input, input)
				const { sent } = board.sharedNotes.propose(
					{ id: `shared_${shortOf(key)}`, path: given.path, text: given.text },
					call.actor,
				)
				return {
					done: `Proposed ${given.path}. It is not shared yet: ${sent ? "your person" : "your person sends it on, and then whoever started the workspace"} adds it under Bots, Shared notes.`,
				}
			}
			case "SkillPropose": {
				const { source, ...words } = decode(Acts.SkillPropose.input, input)
				const wrong = skillWrong(words)
				if (wrong !== undefined) {
					throw refusal("BadInput", `${wrong}.`)
				}
				const skill = board.skills.propose(
					{ id: `skill_${shortOf(key)}`, ...words },
					source,
					call.actor,
					key,
				)
				return {
					done: `Drafted the skill ${skill.name}${board.skills.over(skill) === undefined ? "" : ", a change to the saved one of that name"}. No bot is given it until your person reads and saves it.`,
				}
			}
			case "TaskSuggest": {
				const given = decode(Acts.TaskSuggest.input, input)
				board.botSuggestions.suggestTask(
					{ id: suggestionId(call.actor.by, key), ...given },
					call.actor,
				)
				return {
					done: "Suggested it: a card in your conversation. Nothing is set until they add it.",
				}
			}
			case "WorkOffer": {
				const given = decode(Acts.WorkOffer.input, input)
				const { id, number } = findIssue(given.issue)
				board.botSuggestions.offerWork(
					{ id: suggestionId(call.actor.by, key), issue: id, plan: given.plan },
					call.actor,
				)
				return issue(number, "Offered to take")
			}
			case "TaskAdd": {
				const given = decode(Acts.TaskAdd.input, input)
				const person = emailOf(personFor(call.actor))
				// the checks its page keeps, at the door too: only a bot that lives in kira sets one,
				// and only for the person it acts for. A bot outside the workspace, or one acting for
				// somebody else, is refused — not quietly made an automation that is turned on.
				const itself = call.actor.kind === "agent" ? board.hosted.get(call.actor.by) : undefined
				if (itself === undefined || itself.owner !== person) {
					throw refusal(
						itself === undefined ? "NotAllowedHere" : "NotYours",
						"Only a bot that lives in kira sets one of these, for the person it acts for.",
					)
				}
				const moment = given.once === undefined ? null : onceAt(given.once)
				if (moment !== null) {
					if (given.through !== undefined) {
						throw refusal("BadInput", "A one-time reminder cannot have a final day.")
					}
					if (moment <= call.actor.at || moment > call.actor.at + ONCE_WITHIN) {
						throw refusal("BadInput", "A task set for one time needs a time that is still to come.")
					}
					if (!isZone(given.timezone)) {
						throw refusal("BadInput", `"${given.timezone}" isn't a time zone.`)
					}
				}
				// For a reminder the cron line is only for display.
				const cron = moment === null ? given.cron.trim() : onceCronOf(moment, given.timezone)
				if (moment === null) {
					nextOf(cron, given.timezone, call.actor.at)
				}
				if (board.automations.countOfBot(call.actor.by) >= TASKS_MOST) {
					throw refusal("BadInput", `A bot keeps at most ${TASKS_MOST} automations.`)
				}
				const model = given.model === undefined ? undefined : taskModel(given.model, call)
				const id = call.newId("automation")
				const title = titleOf(given.prompt)
				// one write: a turn-on that is refused leaves nothing behind, and a retry starts over
				// rather than making another
				board.automations.atomically(() => {
					board.automations.create(
						{ id, title, description: "", madeByBot: call.actor.by },
						// the automation is theirs: the history names the person, the record the bot
						{ ...call.actor, by: person },
						`${key}:create`,
					)
					board.automations.saveDraft(
						id,
						0,
						{
							trigger: {
								kind: "schedule",
								cron,
								timezone: given.timezone,
								...(moment === null ? {} : { once: moment }),
								...(given.through === undefined ? {} : { through: given.through }),
								...(given.catchUp === undefined ? {} : { catchUp: given.catchUp }),
							},
							start: "chat",
							steps: {
								chat: {
									kind: "chat",
									prompt: given.prompt,
									bot: call.actor.by,
									...(model === undefined ? {} : { model }),
									next: null,
								},
							},
							bot: "",
							// its chat runs spend from the bot's monthly budget, not a run budget of its own
							budget: 0,
						},
						call.actor,
						`${key}:draft`,
					)
					board.automations.turnOnMadeByBot(id, person, call.actor, `${key}:on`)
				})
				const until = given.through === undefined ? "" : ` through ${given.through}`
				const when =
					moment === null ? `on ${given.cron} in ${given.timezone}${until}` : `at ${given.once}`
				return {
					done: `Made the automation ${title} (${id}), on, ${when}. ${model === undefined ? "Each time it comes round you are asked in your conversation, as a card that names it, and your answer waits there, unread." : `Each time it comes round you are asked in a chat of its own, on ${model}, and your answer waits there, unread.`}`,
				}
			}
			case "TaskChange": {
				const given = decode(Acts.TaskChange.input, input)
				const made = board.automations.get(given.task)
				if (made === undefined) {
					throw refusal("NotFound", "There is no automation with that id.")
				}
				if (made.madeByBot !== call.actor.by) {
					throw refusal("NotYours", "Only one you made from your chat can you change.")
				}
				const editing =
					given.prompt !== undefined ||
					given.cron !== undefined ||
					given.timezone !== undefined ||
					given.through !== undefined ||
					given.catchUp !== undefined ||
					given.model !== undefined
				if (!editing && given.paused === undefined) {
					throw refusal(
						"BadInput",
						"Say what to change: the words, the schedule, the model, or paused.",
					)
				}
				const on = given.paused === undefined ? made.on : !given.paused
				// A pause alone is safe even when the latest draft belongs to a person.
				if (editing || on) {
					const latest = board.automations.version(made.id, made.latest)
					if (latest === undefined) {
						throw refusal("NotFound")
					}
					const { definition } = latest
					const trigger = definition.trigger
					if (
						latest.by !== call.actor.by ||
						trigger.kind !== "schedule" ||
						Object.values(definition.steps).some((step) => step.kind !== "chat")
					) {
						throw refusal(
							"NotAllowedHere",
							"Only the bot's own scheduled chat draft can be edited or resumed here.",
						)
					}
					const cron = given.cron ?? trigger.cron
					const timezone = given.timezone ?? trigger.timezone
					if (typeof trigger.once !== "number") {
						nextOf(cron, timezone, call.actor.at)
					} else if (given.through !== undefined) {
						throw refusal("BadInput", "A one-time reminder cannot have a final day.")
					} else if (given.cron !== undefined || given.timezone !== undefined) {
						throw refusal("BadInput", "Set a new reminder to change its one-time schedule.")
					} else if (on && trigger.once <= call.actor.at) {
						throw refusal("BadInput", "This reminder's time has passed.")
					}
					if (editing) {
						const model = typeof given.model === "string" ? taskModel(given.model, call) : null
						const { through: previous, ...base } = trigger
						const through = given.through === undefined ? previous : given.through
						board.automations.saveDraft(
							made.id,
							made.latest,
							{
								...definition,
								trigger: {
									...base,
									cron,
									timezone,
									...(typeof through === "string" ? { through } : {}),
									catchUp: given.catchUp ?? trigger.catchUp,
								},
								steps: Object.fromEntries(
									Object.entries(definition.steps).map(([name, step]) => [
										name,
										rewritten(
											step,
											given.prompt,
											given.model === undefined ? undefined : { model },
										),
									]),
								),
							},
							call.actor,
							`${key}:draft`,
						)
					}
				}
				const result = on
					? board.automations.turnOnMadeByBot(
							made.id,
							emailOf(personFor(call.actor)),
							call.actor,
							`${key}:on`,
						)
					: board.automations.turnOff(made.id, call.actor, `${key}:off`)
				return {
					done: `Changed the automation ${result.title} (${result.id}), version ${result.latest}, ${result.on ? "on" : "off"}.`,
				}
			}
			case "TaskRemove": {
				const given = decode(Acts.TaskRemove.input, input)
				const made = board.automations.get(given.task)
				if (made === undefined) {
					throw refusal("NotFound", "There is no automation with that id.")
				}
				if (made.madeByBot !== call.actor.by) {
					throw refusal("NotYours", "Only one you made from your chat can you stop.")
				}
				if (!made.archived) {
					board.automations.edit(given.task, "archived", false, true, call.actor, key)
				}
				return { done: `Stopped the automation ${made.title} (${made.id})` }
			}
			case "WatchAdd": {
				const given = decode(Acts.WatchAdd.input, input)
				const watch = board.watches.add(
					{
						id: call.newId("watch"),
						bot: call.actor.by,
						prompt: given.prompt,
						kind: given.when === undefined ? "phrase" : WATCH_KINDS[given.when],
						...(given.phrase === undefined ? {} : { phrase: given.phrase }),
						...(given.event === undefined ? {} : { event: given.event }),
						...(given.filters === undefined ? {} : { filters: given.filters }),
						...(given.when === "page" ? { page: pageOf(given) } : {}),
					},
					call.actor,
				)
				return {
					done:
						watch.kind === "hook"
							? `Set the watch ${watch.id} for a webhook. Ask your person to make its address on your page: it is never given to you.`
							: watch.kind === "event" || watch.kind === "page"
								? `Set the watch ${watch.id}: when ${watch.kind === "page" ? watch.phrase : watch.phrase.toLowerCase()}`
								: `Set the watch ${watch.id}: when a message says "${watch.phrase}"`,
				}
			}
			case "InstructionsSet": {
				const given = decode(Acts.InstructionsSet.input, input)
				board.hosted.setInstructions(call.actor.by, given.text, call.actor, key)
				return { done: "Updated what you should do. The next chat starts from the new words." }
			}
			case "SelfSet": {
				const { look, ...given } = decode(Acts.SelfSet.input, input)
				const bot = board.hosted.setSelf(
					call.actor.by,
					{ ...given, ...(look === undefined ? {} : { emoji: look }) },
					call.actor,
					key,
				)
				return {
					done: `Changed. You are ${bot.name} now${given.model === undefined && given.effort === undefined ? "" : ", and conversations begun from now on use the new model and effort"}.${given.backups === undefined ? "" : ` Your backup models: ${bot.backups.length === 0 ? "none" : bot.backups.join(", ")}.`}`,
				}
			}
			case "BotMake": {
				const { look, ...given } = decode(Acts.BotMake.input, input)
				const made = board.siblings.make(
					{ ...given, id: siblingIdOf(key), emoji: look },
					call.actor,
				)
				return {
					done: `Made ${made.name} (${made.id}), another of your person's bots. It has no apps, changes nothing in kira and asks before each step until they raise that on its page. Once it is ready, Handoff gives it work.`,
				}
			}
			case "BotChange": {
				const { bot, look, ...given } = decode(Acts.BotChange.input, input)
				const { name, shared } = board.siblings.change(
					bot,
					{ ...given, emoji: look },
					call.actor,
					key,
				)
				return {
					done: `Changed ${name}. Conversations begun from now on have it.${shared && given.instructions !== undefined ? " It is shared, so what it should do waits as a draft until your person publishes it." : ""}`,
				}
			}
			case "BotRetire": {
				const { name } = board.siblings.retire(
					decode(Acts.BotRetire.input, input).bot,
					call.actor,
					key,
				)
				return { done: `Retired ${name}. Your person can bring it back from their bots.` }
			}
			case "WatchRemove": {
				const given = decode(Acts.WatchRemove.input, input)
				board.watches.remove(given.watch, call.actor)
				return { done: `Stopped the watch ${given.watch}` }
			}
			case "AutomationCreate": {
				const given = decode(Acts.AutomationCreate.input, input)
				const made = board.automations.create(
					{
						id: call.newId("automation"),
						title: given.title,
						description: given.description ?? "",
						project: given.project === undefined ? null : findProject(given.project).id,
					},
					call.actor,
					key,
				)
				return {
					done: `Made the automation ${made.title} (${made.id}), off and with no draft: save one with AutomationSaveDraft, was 0`,
				}
			}
			case "AutomationSaveDraft": {
				const given = decode(Acts.AutomationSaveDraft.input, input)
				const person = personFor(call.actor)
				const choices = runsAsOf(person)
				// left out: the bot its newest version runs as, or the one a new draft starts as on its page
				const automation = board.automations.get(given.automation)
				const kept =
					automation === undefined || automation.latest === 0
						? undefined
						: board.automations.version(automation.id, automation.latest)?.definition.bot
				const bot = given.definition.bot ?? kept ?? choices.find((each) => each.runs)?.id
				if (bot === undefined) {
					throw refusal(
						"BadInput",
						`Its bot was left out, and there is none to take. ${runsAsOffered(person, choices)}`,
					)
				}
				const saved = board.automations.saveDraft(
					given.automation,
					given.was,
					referencesKept({ ...given.definition, bot }),
					call.actor,
					key,
				)
				const problems =
					saved.problems.length === 0
						? "It has no problems: a person can turn it on from its page."
						: `It can't be turned on until these are fixed: ${saved.problems
								.map((problem) =>
									problem.step === null ? problem.why : `${problem.step}: ${problem.why}`,
								)
								.join(" ")}`
				const picked =
					given.definition.bot === undefined
						? ` Its bot was left out: it runs as ${choices.find((each) => each.id === bot)?.name ?? bot} (${bot}).`
						: ""
				const said = runsAsSaid(
					bot,
					person,
					choices,
					Object.values(given.definition.steps).some((step) => step.kind === "agent"),
					board.bots.get(bot) !== undefined,
				)
				// its name from the draft, while its title is still the one the bot was given
				const namedWords = (): string => {
					const name = given.name
					const title = board.automations.get(given.automation)?.title
					if (name === undefined || title === undefined) {
						return ""
					}
					// sent again with the same key: named already
					if (title === name.to) {
						return ` Named it ${title}.`
					}
					if (title !== name.was) {
						return ` It keeps its name, ${title}: it was renamed since.`
					}
					board.automations.edit(
						given.automation,
						"title",
						title,
						name.to,
						call.actor,
						`${key}:name`,
					)
					return ` Named it ${name.to}.`
				}
				const named = namedWords()
				return {
					done: `Saved version ${saved.to} of ${given.automation}.${named}${picked} ${problems}${said}`,
				}
			}
			case "AutomationTurnOff": {
				const given = decode(Acts.AutomationTurnOff.input, input)
				const off = board.automations.turnOff(given.automation, call.actor, key)
				return { done: `Turned off ${off.title}` }
			}
			case "AutomationArchive": {
				const given = decode(Acts.AutomationArchive.input, input)
				const automation = board.automations.get(given.automation)
				if (automation === undefined) {
					throw refusal("NotFound", "There is no automation with that id.")
				}
				if (automation.archived) {
					return { done: `${automation.title} was archived already` }
				}
				const archived = board.automations.edit(
					given.automation,
					"archived",
					false,
					true,
					call.actor,
					key,
				)
				return { done: `Archived ${archived.title}, and it is off` }
			}
			case "AutomationRun": {
				const given = decode(Acts.AutomationRun.input, input)
				// an issue is named by its key, as the door names it everywhere: its id is the board's own
				const record =
					given.record !== undefined && ISSUE_KEY.test(given.record)
						? findIssue(given.record).id
						: given.record
				// an act step starts it one deeper in its own chain, never as a fresh manual run
				const ran =
					call.inRun === undefined
						? board.automations.runNow(
								given.automation,
								call.actor,
								key,
								record === undefined ? {} : { record },
							)
						: board.automations.chainedByAct(
								call.inRun,
								given.automation,
								key,
								call.actor.at,
								record,
							)
				switch (ran.outcome) {
					case "admitted":
						return { done: `Queued the run ${ran.run}` }
					case "dropped":
						return { done: `No run started: ${ran.why}` }
					case "off":
						return { done: "No run started: it is off. Only a person turns it on." }
					default:
						return { done: "No run started: that key ran before." }
				}
			}
		}
	}
}
