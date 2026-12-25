import { Schema } from "effect"
import { anotherOf } from "./BotHandoffs.ts"
import { BotId, connectionName } from "./Bots.ts"
import type { Board } from "./Board.ts"
import { HOSTED_HARNESS, NO_HOST } from "./CodeSessions.ts"
import type { StartedOn } from "./CodeSessions.ts"
import type { Doc } from "./Docs.ts"
import type { ProjectListed } from "./Projects.ts"
import { refusal } from "./Refused.ts"
import type { IssueListed } from "./Issues.ts"
import type { DoorCall, RunsAsLine } from "./DoorSchemas.ts"
import { runsAutomations } from "./HostedBots.ts"
import type { HostedBot } from "./HostedBots.ts"
import { emailOf } from "./People.ts"
import { ON_TRIAGE } from "./TriageOrder.ts"
import { personFor } from "./Values.ts"

/** How many channels a refusal for a name it can't find names. */
const CHANNELS_NAMED = 10

/** How the door finds what an agent names: an issue by its key, a project, a channel or a machine by its name, a person by "me", an email or a name. */

export const makeDoorFinders = (board: Board, hosted = false) => {
	const keyOf = (number: number) => `${board.settings.prefix()}-${number}`
	/** An issue's key from its id: how agents name issues. */
	const keyOfIssue = (id: string | null) => {
		const number = id === null ? undefined : board.issues.get(id)?.number
		return number === undefined ? null : keyOf(number)
	}

	/**
	 * The issue a key names, by its number alone: never by a search of the words, which also
	 * finds every issue whose title or description holds that number. A key's letters are a
	 * prefix the workspace has or had; any other is no issue here.
	 */
	const findIssue = (key: string): IssueListed => {
		const [, letters, digits] = /^(?:([A-Za-z]+)-)?(\d{1,9})$/u.exec(key.trim()) ?? []
		const [issue] =
			digits === undefined || (letters !== undefined && !board.prefixes.has(letters))
				? []
				: board.issues.list({ numbers: [Number(digits)], archived: true }, { take: 1 }).entries
		if (issue === undefined) {
			throw refusal(
				"NotFound",
				`That isn't here. Issue keys look like ${keyOf(12)}: search lists them.`,
			)
		}
		return issue
	}
	/** A project by its name (any case) or its id. Two projects with the name is a question back. */
	const findProject = (name: string): ProjectListed => {
		const found = board.projects.list({ name, archived: true }, { take: 50 }).entries
		const live = found.filter((project) => !project.archived)
		const [only] = live.length === 1 ? live : found
		if (only === undefined) {
			throw refusal("NotFound", "That isn't here. Search lists the projects.")
		}
		// none live: an archived project can't be renamed, so the way out is its id (KIR-1412)
		if (found.length > 1 && live.length !== 1) {
			throw refusal(
				"Ambiguous",
				`${found.length} projects are named ${name}, all archived: ${found.map((project) => project.id).join(", ")}. Name one by its id.`,
			)
		}
		return only
	}
	/**
	 * The channels a caller can name: those its reader reads, as their sidebar lists them, live, and
	 * never a direct conversation, which has no name to be found by (`named` finds none either).
	 */
	const channelsFor = (call: DoorCall) =>
		board.channels.list(board.readerOf(call.actor)).filter((channel) => !channel.direct)
	/**
	 * The live channel an agent names, with or without its "#", any case, if its reader reads it:
	 * every named channel is open to everyone. A name that finds none is answered with the
	 * channels the caller can name, ten at most, so it need not guess again.
	 */
	const findChannel = (name: string, call: DoorCall, reading = false) => {
		const titled = board.channels.named(name)
		const found =
			titled !== undefined && board.channels.mayRead(titled.id, board.readerOf(call.actor))
				? titled
				: undefined
		if (found === undefined) {
			const archived = board.channels.archivedNamed(name)
			// read, an archived channel is read as it is: its page does, and a doc is read archived too
			if (archived !== undefined && reading) {
				return archived
			}
			if (archived !== undefined) {
				throw refusal(
					"Archived",
					`# ${archived.title} is archived. A person restores it in Chat (More, then Restore), and then it takes messages again.`,
				)
			}
			const there = channelsFor(call).map((channel) => `# ${channel.title}`)
			const named =
				there.length === 0
					? ""
					: ` There are: ${there.slice(0, CHANNELS_NAMED).join(", ")}${there.length > CHANNELS_NAMED ? `, and ${there.length - CHANNELS_NAMED} more` : ""}.`
			throw refusal(
				"NotFound",
				`There is no channel with that name.${named} A person makes one in Chat.`,
			)
		}
		return found
	}
	/**
	 * Where a start runs: on the agents' host (null), or on a machine, by the coding tool there
	 * that it names. Left to itself a start is for the host, as it has been: only one with a
	 * machine's harness runs on one. What does not go together is refused in words, never guessed:
	 * a machine with the host's harness or with none, a machine's without its tool, a model with a
	 * machine's tool, the host where there is none.
	 */
	const onHost = (given: {
		readonly harness?: StartedOn | undefined
		readonly agent?: string | undefined
		readonly machine?: string | undefined
		readonly model?: string | undefined
		readonly leeway?: string | undefined
	}): string | null => {
		const harness = given.harness
		if (harness === "acp") {
			if (given.agent === undefined) {
				throw refusal(
					"BadInput",
					"Name the coding tool to start on the machine as agent, by its id there: claude, codex, or another its person set up.",
				)
			}
			if (given.model !== undefined) {
				throw refusal(
					"BadInput",
					`A model is for a session on kira's host (leave harness out). On a machine its coding tool picks its own: leave model out.`,
				)
			}
			if (given.leeway !== undefined) {
				throw refusal(
					"BadInput",
					`How much a session may do by itself is for one on kira's host (leave harness out). On a machine its coding tool has its own settings: leave leeway out.`,
				)
			}
			return given.agent
		}
		if (given.machine !== undefined || given.agent !== undefined) {
			throw refusal(
				"BadInput",
				harness === undefined
					? "A session on a machine has harness acp, and names one of the machine's coding tools as agent. Or leave machine and agent out, for a session on kira's host."
					: `Harness ${HOSTED_HARNESS} runs on kira's host, not on a machine. Leave machine and agent out, or use harness acp.`,
			)
		}
		if (!hosted) {
			throw refusal("NotAllowedHere", NO_HOST)
		}
		return null
	}
	/** The standing machine of this person that a start names: by id, by name, or their only one. */
	const machineFor = (owner: string, named: string | undefined) => {
		const theirs = board.machines.of(owner)
		const names = theirs.map((machine) => machine.name).join(", ")
		if (theirs.length === 0) {
			throw refusal(
				"NotFound",
				"The person you act for has no machine connected to kira. They connect one in Code, under Machines.",
			)
		}
		if (named === undefined) {
			const [only] = theirs
			if (only === undefined || theirs.length > 1) {
				throw refusal("Ambiguous", `Name the machine. They have: ${names}.`)
			}
			return only
		}
		const wanted = named.trim().toLowerCase()
		const found = theirs.filter(
			(machine) => machine.id === named || machine.name.toLowerCase() === wanted,
		)
		const [only] = found
		if (only === undefined) {
			throw refusal(
				"NotFound",
				`That is not one of their machines; a session starts only on a machine of the person you act for. They have: ${names}.`,
			)
		}
		if (found.length > 1) {
			throw refusal("Ambiguous", `More than one of their machines is named ${named}.`)
		}
		return only
	}
	/** The person an agent names: "me", "on triage" (whoever is, this week), or a member's email or name, any case. */
	const personNamed = (value: string, call: DoorCall): string => {
		if (value === "me") {
			return personFor(call.actor)
		}
		if (value.trim().toLowerCase() === ON_TRIAGE) {
			const person = board.triage.onTriage(call.actor.at)
			if (person === null) {
				throw refusal(
					"NotFound",
					"Nobody is on triage this week. A person says who takes turns in Triage, under Rules.",
				)
			}
			return person
		}
		const people = board.people.list()
		const wanted = value.trim().toLowerCase()
		const named = people.filter(
			(person) =>
				person.email.toLowerCase() === wanted || person.name.trim().toLowerCase() === wanted,
		)
		const [only, ...others] = named
		if (only !== undefined && others.length === 0) {
			return only.email
		}
		const everyone = people.map((person) => `${person.name} <${person.email}>`).join(", ")
		throw only === undefined
			? refusal("NotAMember", `No one in the workspace is ${value}. The people here: ${everyone}.`)
			: refusal("Ambiguous", `More than one person is ${value}. Give an email: ${everyone}.`)
	}
	/**
	 * An agent named as an agent would: "me" (the agent calling), an agent's
	 * id, or the name its app goes by among connected agents. Every sign-in
	 * is its own agent, so a name that fits more than one asks which.
	 */
	const botNamed = (value: string, call: DoorCall): string => {
		const said = value.trim()
		const wanted = said.toLowerCase()
		if (wanted === "me") {
			if (call.actor.kind !== "agent") {
				throw refusal("BadInput", '"me" names an agent only when an agent calls.')
			}
			return call.actor.by
		}
		if (Schema.is(BotId)(said)) {
			if (board.bots.get(said) === undefined) {
				throw refusal("NotFound", "No agent has that id.")
			}
			return said
		}
		// by its one name, as whoami and Runs as give it; else by its app's name, if only one has it
		const names = board.bots.names()
		const called = names.filter((bot) => bot.name.toLowerCase() === wanted)
		const named =
			called.length > 0 ? called : names.filter((bot) => bot.client.toLowerCase() === wanted)
		const [only, ...others] = named
		if (only === undefined) {
			throw refusal("NotFound", "No connected agent by that name.")
		}
		if (others.length > 0) {
			throw refusal(
				"Ambiguous",
				`More than one connected agent is called that: ${named
					.map((agent) => `${agent.name} (${agent.id}, for ${agent.owner})`)
					.join(", ")}. Name one by its id.`,
			)
		}
		return only.id
	}
	/**
	 * The bots an automation may run as for a person: their own that are still connected, bots
	 * that live in kira first, as Runs as on an automation's page lists them. The first that runs
	 * is the one a new draft starts as.
	 */
	const runsAsOf = (person: string): ReadonlyArray<RunsAsLine> => {
		const all = board.bots.of(person)
		const lines = all
			.filter((bot) => bot.connected)
			.map((bot): RunsAsLine => {
				const made = board.hosted.get(bot.id)
				return {
					id: bot.id,
					name: made?.name ?? connectionName(all, bot),
					inKira: made !== undefined,
					runs: runsAutomations(bot, made),
				}
			})
		return [...lines.filter((line) => line.inKira), ...lines.filter((line) => !line.inKira)]
	}
	/**
	 * Another of the bots of the person a bot that lives in kira acts for: its own person, never a
	 * teammate. None in an automation's run, whose steps every member reads.
	 */
	const anotherBot = (named: string, { actor }: DoorCall): HostedBot => {
		const me = board.hosted.get(actor.by)
		if (me === undefined || actor.run !== undefined) {
			throw refusal(
				"NotAllowedHere",
				"Only a bot that lives in kira does this, in a conversation with its person.",
			)
		}
		if (actor.for === null || emailOf(actor.for) !== me.owner) {
			throw refusal("NotYours", "Only in a conversation with your own person.")
		}
		return anotherOf(board.hosted.of(me.owner), me.id, named)
	}
	const botOrNone = (value: string | null, call: DoorCall) =>
		value === null ? null : botNamed(value, call)

	const personOrNone = (value: string | null | undefined, call: DoorCall) =>
		value === null || value === undefined ? null : personNamed(value, call)
	const projectOrNone = (name: string | null | undefined) =>
		name === null || name === undefined ? null : findProject(name).id

	const findDoc = (id: string): Doc => {
		const doc = board.docs.get(id.trim())
		if (doc === undefined) {
			throw refusal(
				"NotFound",
				"That isn't here. A doc is named by its id: search finds docs by their words.",
			)
		}
		return doc
	}
	/** Where a command puts a doc: on an issue, under a doc, or at the top. */
	const homeOfDoc = (given: {
		readonly issue?: string | undefined
		readonly under?: string | undefined
	}) =>
		given.issue !== undefined
			? `issue:${findIssue(given.issue).id}`
			: given.under === undefined
				? null
				: `doc:${findDoc(given.under).id}`
	return {
		keyOf,
		keyOfIssue,
		findIssue,
		findProject,
		findChannel,
		channelsFor,
		machineFor,
		onHost,
		personNamed,
		botNamed,
		runsAsOf,
		botOrNone,
		anotherBot,
		personOrNone,
		projectOrNone,
		findDoc,
		homeOfDoc,
	}
}
export type DoorFinders = ReturnType<typeof makeDoorFinders>
