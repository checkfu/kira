import { Schema } from "effect"
import { AgentId } from "./Agents.ts"
import type { Board } from "./Board.ts"
import type { Doc } from "./Docs.ts"
import type { ProjectListed } from "./Projects.ts"
import { refusal } from "./Refused.ts"
import type { IssueListed } from "./Issues.ts"
import type { DoorCall } from "./DoorSchemas.ts"

/** How the door finds what an agent names: an issue by its key, a project, a channel or a machine by its name, a person by "me", an email or a name. */
export const makeDoorFinders = (board: Board) => {
	const keyOf = (number: number) => `${board.settings.prefix()}-${number}`
	/** An issue's key from its id: how agents name issues. */
	const keyOfIssue = (id: string | null) => {
		const number = id === null ? undefined : board.issues.get(id)?.number
		return number === undefined ? null : keyOf(number)
	}

	const findIssue = (key: string): IssueListed => {
		const number = /^(?:[A-Za-z]+-)?(\d+)$/u.exec(key.trim())?.[1]
		const [issue] =
			number === undefined
				? []
				: board.issues.list({ text: number, archived: true }, { take: 1 }).entries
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
		if (found.length > 1 && live.length !== 1) {
			throw refusal("Ambiguous", `More than one project is named ${name}. Rename one first.`)
		}
		return only
	}
	/** The live channel an agent names, with or without its "#", any case. */
	const findChannel = (name: string) => {
		const found = board.channels.named(name)
		if (found === undefined) {
			throw refusal("NotFound", "There is no channel with that name. A person makes one in Chat.")
		}
		return found
	}
	/** The standing machine of this person that a start names: by id, by name, or their only one. */
	const machineFor = (owner: string, named: string | undefined) => {
		const theirs = board.machines.of(owner)
		const names = theirs.map((machine) => machine.name).join(", ")
		if (theirs.length === 0) {
			throw refusal(
				"NotFound",
				"The person you act for has no machine connected to Kira. They connect one in Code, under Machines.",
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
	/** The person an agent names: "me", or a member's email or name, any case. */
	const personNamed = (value: string, call: DoorCall): string => {
		if (value === "me") {
			return call.actor.for ?? call.actor.by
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
	const agentNamed = (value: string, call: DoorCall): string => {
		const said = value.trim()
		if (said.toLowerCase() === "me") {
			if (call.actor.kind !== "agent") {
				throw refusal("BadInput", '"me" names an agent only when an agent calls.')
			}
			return call.actor.by
		}
		if (Schema.is(AgentId)(said)) {
			if (board.agents.get(said) === undefined) {
				throw refusal("NotFound", "No agent has that id.")
			}
			return said
		}
		const named = board.agents.connectedNamed(said)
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
	const agentOrNone = (value: string | null, call: DoorCall) =>
		value === null ? null : agentNamed(value, call)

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
		machineFor,
		personNamed,
		agentNamed,
		agentOrNone,
		personOrNone,
		projectOrNone,
		findDoc,
		homeOfDoc,
	}
}
export type DoorFinders = ReturnType<typeof makeDoorFinders>
