import { suggestionId } from "./BotSuggestions.ts"
import { Acts, decode } from "./DoorSchemas.ts"
import type { Command, Done, DoorCall } from "./DoorSchemas.ts"
import { refusal } from "./Refused.ts"
import { personFor } from "./Values.ts"
import { onceAt, runsAsOffered, runsAsSaid } from "./DoorRunCore.ts"
import type { DoorCore } from "./DoorRunCore.ts"

type AgentsCommand = Extract<
	Command,
	| "Remember"
	| "SkillSave"
	| "Forget"
	| "Recall"
	| "TaskSuggest"
	| "WorkOffer"
	| "TaskAdd"
	| "TaskChange"
	| "TaskRemove"
	| "WatchAdd"
	| "InstructionsSet"
	| "WatchRemove"
	| "AutomationCreate"
	| "AutomationSaveDraft"
	| "AutomationTurnOff"
	| "AutomationArchive"
	| "AutomationRun"
>

/** The door's agents commands. */
export const makeAgentsActs = (core: DoorCore) => {
	const { board, findIssue, findProject, issue, runsAsOf } = core
	return (command: AgentsCommand, input: unknown, call: DoorCall, key: string): Done => {
		switch (command) {
			case "Remember": {
				const given = decode(Acts.Remember.input, input)
				board.botNotes.remember(given.path, given.text, call.actor)
				return { done: `Kept the note ${given.path}` }
			}
			case "SkillSave": {
				const { source, ...words } = decode(Acts.SkillSave.input, input)
				const skill = board.skills.propose(
					{ id: call.newId("skill"), ...words },
					source,
					call.actor,
					key,
				)
				return {
					done: `Drafted the skill ${skill.name}. No bot is given it until a person saves it under Bots, Skills: ${call.link("/bots/skills")}`,
				}
			}
			case "Forget": {
				const given = decode(Acts.Forget.input, input)
				board.botNotes.forget(given.path, call.actor)
				return { done: `Dropped the note ${given.path}` }
			}
			case "Recall": {
				const given = decode(Acts.Recall.input, input)
				const note = board.botNotes.recall(given.path, call.actor)
				if (note === undefined) {
					throw refusal("NotFound", "You have no note at that path: whoami lists them.")
				}
				return { done: note.text }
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
				const task = board.tasks.add(
					{
						id: call.newId("task"),
						bot: call.actor.by,
						prompt: given.prompt,
						cron: given.cron,
						timezone: given.timezone,
						...(given.once === undefined ? {} : { once: onceAt(given.once) }),
						...(given.catchUp === undefined ? {} : { catchUp: given.catchUp }),
					},
					call.actor,
				)
				return {
					done: `Set the task ${task.id}: next ${task.nextAt === null ? "never" : new Date(task.nextAt).toISOString()}`,
				}
			}
			case "TaskChange": {
				const given = decode(Acts.TaskChange.input, input)
				const task = board.tasks.edit(
					given.task,
					{
						...(given.prompt === undefined ? {} : { prompt: given.prompt }),
						...(given.cron === undefined ? {} : { cron: given.cron }),
						...(given.timezone === undefined ? {} : { timezone: given.timezone }),
						...(given.paused === undefined ? {} : { paused: given.paused }),
						...(given.catchUp === undefined ? {} : { catchUp: given.catchUp }),
					},
					call.actor,
				)
				return {
					done: task.paused
						? `Paused the task ${task.id}`
						: `Changed the task ${task.id}: next ${task.nextAt === null ? "never" : new Date(task.nextAt).toISOString()}`,
				}
			}
			case "TaskRemove": {
				const given = decode(Acts.TaskRemove.input, input)
				board.tasks.remove(given.task, call.actor)
				return { done: `Stopped the task ${given.task}` }
			}
			case "WatchAdd": {
				const given = decode(Acts.WatchAdd.input, input)
				const watch = board.watches.add(
					{
						id: call.newId("watch"),
						bot: call.actor.by,
						prompt: given.prompt,
						kind: given.when === "event" ? "event" : given.when === "webhook" ? "hook" : "phrase",
						...(given.phrase === undefined ? {} : { phrase: given.phrase }),
						...(given.event === undefined ? {} : { event: given.event }),
						...(given.filters === undefined ? {} : { filters: given.filters }),
					},
					call.actor,
				)
				return {
					done:
						watch.kind === "hook"
							? `Set the watch ${watch.id} for a webhook. Ask your person to make its address on your page: it is never given to you.`
							: watch.kind === "event"
								? `Set the watch ${watch.id}: when ${watch.phrase.toLowerCase()}`
								: `Set the watch ${watch.id}: when a message says "${watch.phrase}"`,
				}
			}
			case "InstructionsSet": {
				const given = decode(Acts.InstructionsSet.input, input)
				board.hosted.setInstructions(call.actor.by, given.text, call.actor, key)
				return { done: "Updated what you should do. The next chat starts from the new words." }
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
					{ ...given.definition, bot },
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
				// an act step starts it one deeper in its own chain, never as a fresh manual run
				const ran =
					call.inRun === undefined
						? board.automations.runNow(
								given.automation,
								call.actor,
								key,
								given.record === undefined ? {} : { record: given.record },
							)
						: board.automations.chainedByAct(
								call.inRun,
								given.automation,
								key,
								call.actor.at,
								given.record,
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
