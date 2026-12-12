import type { ProjectListed } from "@kira/board/Projects"
import { Refused } from "@kira/board/Refused"
import type { IssueListed } from "@kira/board/Issues"
import { Cause, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { Actor, Person } from "../Issue.ts"
import type { Project as ShownProject } from "../Project.ts"
import type { Failure } from "./Client.ts"

/* What the screens read off their queries. */
export type Loaded<A> = AsyncResult.AsyncResult<A, unknown>

export const valueOr = <A, B>(result: Loaded<A>, none: B, some: (value: A) => B): B =>
	Option.match(AsyncResult.value(result), { onNone: () => none, onSome: some })

export type IssuePages = Loaded<{
	readonly items: ReadonlyArray<IssueListed>
	readonly more: { readonly _tag: string }
}>

/** The issues a list has loaded so far, in the order the list asked for. */
export const loadedIssues = (pages: IssuePages): ReadonlyArray<IssueListed> =>
	valueOr(pages, [], ({ items }) => items)

/** Whether a list has more pages to ask for, and isn't asking already. */
export const hasMoreIssues = (pages: IssuePages): boolean =>
	valueOr(pages, false, ({ more }) => more._tag === "Available")

export type Counts = Loaded<Readonly<Record<string, number>>>

/** How many issues a list has in all, by status; undefined until the counts arrive. */
export const countsOf = (counts: Counts): Readonly<Record<string, number>> | undefined =>
	valueOr<Readonly<Record<string, number>>, Readonly<Record<string, number>> | undefined>(
		counts,
		undefined,
		(byStatus) => byStatus,
	)

/** Every issue a filter finds, from its counts. */
export const totalOf = (counts: Counts): number | undefined => {
	const byStatus = countsOf(counts)
	return byStatus === undefined
		? undefined
		: Object.values(byStatus).reduce((sum, count) => sum + count, 0)
}

export type ProjectsResult = Loaded<ReadonlyArray<ProjectListed>>

/** Every project, archived ones too. */
export const projectsOf = (projects: ProjectsResult): ReadonlyArray<ShownProject> =>
	valueOr(projects, [], (all) => all)

/** The projects an issue can join: the ones that aren't archived. */
export const liveProjectsOf = (projects: ProjectsResult): ReadonlyArray<ShownProject> =>
	projectsOf(projects).filter((project) => !project.archived)

/** Each project's progress, by its id: done issues out of its live ones. */
export const progressByProject = (projects: ProjectsResult) =>
	new Map(
		projectsOf(projects).map(
			(project) => [project.id, { done: project.done, total: project.issues }] as const,
		),
	)

export type MeResult = Loaded<{
	readonly email: string
	readonly name: string
	readonly prefix: string
}>

/** The prefix before every issue's number: KIR until the workspace has answered. */
export const prefixShown = (me: MeResult): string => valueOr(me, "KIR", ({ prefix }) => prefix)

/** The person signed in, once they have joined. */
export const meOf = (me: MeResult): Person | undefined =>
	valueOr<{ readonly email: string; readonly name: string }, Person | undefined>(
		me,
		undefined,
		({ email, name }) => ({ email, name }),
	)

export type PeopleResult = Loaded<ReadonlyArray<Person>>

export const peopleOf = (people: PeopleResult): ReadonlyArray<Person> =>
	valueOr(people, [], (all) => all.toSorted((a, b) => a.name.localeCompare(b.name)))

/** An agent as screens offer it: its app's name, and whether it can still be given work. */
export interface AgentChoice {
	readonly id: string
	readonly client: string
	readonly owner: string
	readonly connected: boolean
	readonly connectedAt: number
}

export type AgentsResult = Loaded<ReadonlyArray<AgentChoice>>

/** The signed-in person's agents, connected ones first. */
export const agentsOf = (agents: AgentsResult): ReadonlyArray<AgentChoice> =>
	valueOr(agents, [], (all) => all.toSorted((a, b) => Number(b.connected) - Number(a.connected)))

/** An agent as a page names it: whose it is and what its app is called. */
interface NamedAgent {
	readonly id: string
	readonly client: string
	readonly owner: string
}

/**
 * Everyone who can appear in a record's history: people, and agents, each as
 * its person via the agent ("Ada via Claude"). `agents` is the reader's own,
 * disconnected ones too; `named` is every member's connected agents, so
 * someone else's agent reads the same for everyone.
 */
export const actorsOf = (
	people: PeopleResult,
	agents: Loaded<ReadonlyArray<NamedAgent>>,
	named?: Loaded<ReadonlyArray<NamedAgent>>,
): ReadonlyArray<Actor> => {
	const everyone = peopleOf(people)
	const nameOf = (email: string) => everyone.find((p) => p.email === email)?.name ?? email
	const own = valueOr(agents, [], (all) => all)
	const others =
		named === undefined
			? []
			: valueOr(named, [], (all) =>
					all.filter((agent) => !own.some((mine) => mine.id === agent.id)),
				)
	return [
		...everyone,
		...[...own, ...others].map((agent) => ({
			email: agent.id,
			name: nameOf(agent.owner),
			via: agent.client,
		})),
	]
}

/** A person's name by their email: "Ada", the email's first part for someone unknown, "no one" for nobody. */
export const nameOf = (people: ReadonlyArray<Actor>, email: string | null) =>
	email === null
		? "no one"
		: (people.find((p) => p.email === email)?.name ?? email.split("@")[0] ?? email)

/**
 * Who did a thing, as every screen says it: "Ada", or "Ada via Claude" when
 * one of the reader's own agents did it for her, or "Ada via an agent" for
 * an agent the page doesn't know.
 */
export const actorName = (
	actors: ReadonlyArray<Actor>,
	line: { readonly by: string | null; readonly for?: string | null; readonly kind?: string | null },
): string => {
	const known = actors.find((actor) => actor.email === line.by)
	if (known !== undefined) {
		return known.via === undefined ? known.name : `${known.name} via ${known.via}`
	}
	const person = nameOf(actors, line.for ?? line.by)
	return line.kind === "agent" ? `${person} via an agent` : person
}

/** What a screen says in place of what it could not read. */
export const NOT_LOADED = "Try again in a moment. The rest of the page still works."

/**
 * Whether a read failed. A screen asks before it says "nothing here" or
 * "loading": a read that failed is neither, and saying either leaves a
 * person waiting for, or believing in, something that is not so.
 */
export const readFailed = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
	AsyncResult.isFailure(result)

/** Whether a read failed because the board refused it with this tag: NotFound, NotYours. */
export const refusedAs = (result: AsyncResult.AsyncResult<unknown, unknown>, tag: string) =>
	AsyncResult.isFailure(result) &&
	Option.match(Cause.findErrorOption(result.cause), {
		onNone: () => false,
		onSome: (error) => Schema.is(Refused)(error) && error.tag === tag,
	})

/** Why a change failed, in the same words the door gives an agent for the same refusal. */
export const failureText = (failure: typeof Failure.Type) =>
	failure._tag === "Refused"
		? failure.message
		: "This change couldn't be saved. Check your connection and try again."
