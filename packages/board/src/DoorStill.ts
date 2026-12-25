import { linesOf } from "./ApprovalWords.ts"
import { cardOf } from "./Approvals.ts"
import type { Approval } from "./Approvals.ts"
import type { Board } from "./Board.ts"
import { pushesTo, secretsFrom, SENT_TO_HOST } from "./CodeSessions.ts"
import { botRests, instructionsCard, isBotCommand } from "./DoorBots.ts"
import type { DoorFinders } from "./DoorFinders.ts"
import { isMachineCommand, machineRests } from "./DoorMachine.ts"
import { Acts, decode } from "./DoorSchemas.ts"
import type { Command, DoorCall } from "./DoorSchemas.ts"
import type { AgentOptions } from "./MachineWords.ts"
import { reposGiven } from "./ProjectRepos.ts"
import type { SessionRepo } from "./ProjectRepos.ts"
import { repoName, vaultsOf } from "./Projects.ts"
import { refusal } from "./Refused.ts"
import { trustOf } from "./SessionBase.ts"
import type { SessionBase } from "./SessionBase.ts"
import { plainly } from "./SetupWords.ts"
import { dayOf } from "./Values.ts"
import type { Change } from "./Values.ts"

// A person says yes to a card, and up to a day may pass between. What the card says and the held
// command does not hold itself is read again as it runs: it is as the card has it, or nothing runs.

/** What a yes is told when what its card said no longer holds. */
export const CARD_CHANGED =
	"Nothing ran: what this said has changed since it was asked. Ask for it again."

type Project = NonNullable<ReturnType<Board["projects"]["get"]>>

/** The repositories a session of a project works in; refused where one left out is not one of its others. */
export const reposFor = (
	project: Project | undefined,
	base: SessionBase | null,
	without: ReadonlyArray<string>,
): ReadonlyArray<SessionRepo> => {
	const given = reposGiven(project ?? { repo: null }, without)
	if (given._tag === "Refused") {
		throw refusal("BadInput", given.why)
	}
	// one on someone else's code is given that repository alone
	return trustOf(base) === "foreign" ? given.repos.slice(0, 1) : given.repos
}

/** What a session started for a project is given of it, a line each, as the card that asks says it. */
export const givenOf = (
	project: Project | undefined,
	repos: ReadonlyArray<SessionRepo>,
	onHost: boolean,
): ReadonlyArray<string> => {
	if (!onHost) {
		return repos.length < 2
			? []
			: [`Repositories: ${repos.map(({ repo }) => repoName(repo)).join(", ")}`]
	}
	return [
		// what a yes sends out of kira, said where the yes is given
		SENT_TO_HOST,
		// a yes lets the session push a branch to each
		...repos.map(({ repo }) => pushesTo(repo)),
		// a project with vaults: a yes gives the session their secrets
		...(project === undefined || project.vaults === null
			? []
			: [
					secretsFrom(
						vaultsOf(project.vaults).length,
						repos.map(({ repo }) => repo),
					),
				]),
	]
}

/** How a session's agent works, which one it starts begins as: its mode, and what else it is set to. */
export const worksAs = ({ modes, options }: AgentOptions): string => {
	const mode = modes?.offered.find(({ id }) => id === modes.current)?.name ?? modes?.current
	const words = [
		...(mode === undefined ? [] : [mode]),
		...options.flatMap(({ kind, name, current, choices }) =>
			kind === "other"
				? [`${name}: ${choices.find(({ id }) => id === current)?.name ?? current}`]
				: [],
		),
	]
	return words.length === 0 ? "The tool's own way" : words.join(", ")
}

/**
 * What an agent's own calls changed today for the person it acts for, and still stands: a shared
 * bot's other people's are theirs, and an automation's run as it is the run's. For an undo that
 * waited for a yes, what stood when it asked: nothing it did since, on the day it asked.
 */
export const undoable = (
	board: Pick<Board, "standingCalledBy">,
	{ actor, askedAt }: Pick<DoorCall, "actor" | "askedAt">,
): ReadonlyArray<Change> => {
	const start = Date.parse(`${dayOf(askedAt ?? actor.at)}T00:00:00.000Z`)
	const until = askedAt === undefined ? start + 86_400_000 : askedAt + 1
	return board.standingCalledBy(actor.by, start, until).filter((line) => line.for === actor.for)
}

/** The lines and the words of a card that are read again, as they would be written now. */
interface Rests {
	readonly lines: ReadonlyArray<string>
	readonly said?: string
}

const restsOn = (
	board: Board,
	finders: Pick<DoorFinders, "findIssue" | "findProject" | "onHost">,
	command: Command,
	input: unknown,
	call: DoorCall,
): Rests => {
	if (isBotCommand(command)) {
		return { lines: botRests(board, command, input, call.actor) }
	}
	if (isMachineCommand(command)) {
		return { lines: machineRests(board, command, input, call.actor) }
	}
	switch (command) {
		case "CodeStart": {
			const given = decode(Acts.CodeStart.input, input)
			if (call.code !== undefined) {
				const { options } = board.code.helpers.lead(call.code, call.actor)
				return { lines: [`Works as: ${worksAs(options)}`] }
			}
			// a project the card names is held by its id: without one, the issue may have come into one since
			const id =
				given.project === undefined
					? given.issue === undefined
						? null
						: finders.findIssue(given.issue).project
					: finders.findProject(given.project).id
			const project = id === null ? undefined : board.projects.get(id)
			return {
				lines: [
					...(given.project === undefined && project !== undefined
						? [`Project: ${project.title}`]
						: []),
					...givenOf(
						project,
						reposFor(
							project,
							board.code.startsFrom(id, given.base) ?? null,
							given.withoutRepos ?? [],
						),
						finders.onHost(given) === null,
					),
				],
			}
		}
		case "CodeRun": {
			const given = decode(Acts.CodeRun.input, input)
			const project = board.code.get(given.code)?.project ?? null
			return given.do === "stop"
				? { lines: [] }
				: {
						lines: [],
						said: plainly(
							(project === null ? null : board.projects.get(project)?.run_script) ?? "",
						),
					}
		}
		case "TaskChange": {
			const made = board.automations.get(decode(Acts.TaskChange.input, input).task)
			return { lines: made === undefined ? [] : [`Automation: ${made.title}`] }
		}
		case "InstructionsSet": {
			const now = board.hosted.get(call.actor.by)?.instructions ?? ""
			const { text } = decode(Acts.InstructionsSet.input, input)
			return { lines: [], said: linesOf(instructionsCard(now, text)).said }
		}
		default:
			return { lines: [] }
	}
}

/** Refuses a held command whose card no longer says what it would do. */
export const standsAsSaid = (
	board: Board,
	finders: Pick<DoorFinders, "findIssue" | "findProject" | "onHost">,
	{ shown }: Pick<Approval, "shown">,
	command: Command,
	input: unknown,
	call: DoorCall,
): void => {
	const card = linesOf(shown)
	const { lines, said } = restsOn(board, finders, command, input, call)
	const now = linesOf(cardOf(lines, said))
	if (
		now.head.some((line) => !card.head.includes(line)) ||
		(said !== undefined && now.said !== card.said)
	) {
		throw refusal("Changed", CARD_CHANGED)
	}
}
