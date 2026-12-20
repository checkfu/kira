import { Schema } from "effect"
import { BotId } from "./Bots.ts"
import type { Board } from "./Board.ts"
import { HOSTED_HARNESS, NO_HOST } from "./CodeSessions.ts"
import type { CodeHarness, MachineHarness } from "./CodeSessions.ts"
import type { Doc } from "./Docs.ts"
import type { ProjectListed } from "./Projects.ts"
import { refusal } from "./Refused.ts"
import type { IssueListed } from "./Issues.ts"
import type { DoorCall, RunsAsLine } from "./DoorSchemas.ts"
import { runsAutomations } from "./HostedBots.ts"
import { ON_TRIAGE } from "./TriageOrder.ts"
import { personFor } from "./Values.ts"

/** How many channels a refusal for a name it can't find names. */
const CHANNELS_NAMED = 10

/** How the door finds what an agent names: an issue by its key, a project, a channel or a machine by its name, a person by "me", an email or a name. */

/**
 * An app connected from outside, by the name it gave: the first of a person's connections of it as
 * it is, each later one numbered in the order they were made, so a list tells them apart.
 */
const connectionName = (
	bots: ReadonlyArray<{
		readonly id: string
		readonly client: string
		readonly connectedAt: number
	}>,
	bot: { readonly id: string; readonly client: string },
) => {
	const same = bots
		.filter((each) => each.client.toLowerCase() === bot.client.toLowerCase())
		.toSorted((a, b) => a.connectedAt - b.connectedAt || a.id.localeCompare(b.id))
	const at = same.findIndex((each) => each.id === bot.id)
	return at <= 0 ? bot.client : `${bot.client} ${at + 1}`
}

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
	 * Where a start runs: on the agents' host (null), or on a machine, with the coding tool
	 * to start there. Left to itself a start is for the host, as it has been: only one that
	 * names a machine, or a machine's tool, runs on one. What does not go together is refused
	 * in words, never guessed: a machine with the host's harness or with no tool, a model or
	 * an issue with a machine's tool, the host where there is none.
	 */
	const onHost = (given: {
		readonly harness?: CodeHarness | undefined
		readonly machine?: string | undefined
		readonly model?: string | undefined
		readonly issue?: string | undefined
	}): MachineHarness | null => {
		const harness = given.harness
		if (harness !== undefined && harness !== HOSTED_HARNESS) {
			if (given.issue !== undefined) {
				throw refusal(
					"BadInput",
					`An issue is for a session on kira's host (leave harness out). On a machine, say what to do in the prompt.`,
				)
			}
			if (given.model !== undefined) {
				throw refusal(
					"BadInput",
					`A model is for a session on kira's host (leave harness out). On a machine its coding tool picks its own: leave model out.`,
				)
			}
			return harness
		}
		if (given.machine !== undefined) {
			throw refusal(
				"BadInput",
				harness === undefined
					? "A session on a machine starts one of its coding tools: name it as the harness. Or leave machine out, for a session on kira's host."
					: `Harness ${HOSTED_HARNESS} runs on kira's host, not on a machine. Leave machine out, or name the machine's coding tool as the harness.`,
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
		if (said.toLowerCase() === "me") {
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
		const named = board.bots.connectedNamed(said)
		const [only, ...others] = named
		if (only === undefined) {
			throw refusal("NotFound", "No connected agent by that name.")
		}
		if (others.length > 0) {
			throw refusal(
				"Ambiguous",
				`More than one connected agent is called that: ${named
					.map((agent) => `${agent.client} (${agent.id}, for ${agent.owner})`)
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
		personOrNone,
		projectOrNone,
		findDoc,
		homeOfDoc,
	}
}
export type DoorFinders = ReturnType<typeof makeDoorFinders>
