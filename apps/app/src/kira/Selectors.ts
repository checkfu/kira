import { askWords, hasRole } from "@kira/board/People"
import type { ProjectListed } from "@kira/board/Projects"
import { Refused } from "@kira/board/Refused"
import type { IssueListed } from "@kira/board/Issues"
import { Cause, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { Actor, Person } from "../Issue.ts"
import { isMember } from "../Members.ts"
import type { Project as ShownProject } from "../Project.ts"
import { SYSTEM_NAMES } from "@kira/board/Values"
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

/** Whether a list has more issues to give: a page still to ask for, or one on its way. */
export const moreIssuesComing = (pages: IssuePages): boolean =>
	valueOr(pages, false, ({ more }) => more._tag === "Available" || more._tag === "Loading")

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

type ProjectsResult = Loaded<ReadonlyArray<ProjectListed>>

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
	readonly formerPrefixes?: ReadonlyArray<string>
}>

/** The prefix before every issue's number: KIR until the workspace has answered. */
export const prefixShown = (me: MeResult): string => valueOr(me, "KIR", ({ prefix }) => prefix)

/** One list for one answer, so a view drawn lazily from it is not drawn again for a new list. */
const PREFIXES_OF = new WeakMap<object, ReadonlyArray<string>>()
const BEFORE_ANSWERED: ReadonlyArray<string> = ["KIR"]

/**
 * Every prefix a key written here may have: the one now, then those it had before, which still
 * name its issues (a key written before a rename is still a link).
 */
export const keyPrefixes = (me: MeResult): ReadonlyArray<string> =>
	valueOr(me, BEFORE_ANSWERED, (value) => {
		const kept = PREFIXES_OF.get(value)
		if (kept !== undefined) {
			return kept
		}
		const made = [value.prefix, ...(value.formerPrefixes ?? [])]
		PREFIXES_OF.set(value, made)
		return made
	})

/** The person signed in, once they have joined. */
export const meOf = (me: MeResult): Person | undefined =>
	valueOr<{ readonly email: string; readonly name: string }, Person | undefined>(
		me,
		undefined,
		({ email, name }) => ({ email, name }),
	)

type PeopleResult = Loaded<ReadonlyArray<Person>>

export const peopleOf = (people: PeopleResult): ReadonlyArray<Person> =>
	valueOr(people, [], (all) => all.toSorted((a, b) => a.name.localeCompare(b.name)))

/**
 * What a member reads where an admin finds controls: who to ask, in the board's own words. Null for
 * an admin, and until it is known who is looking.
 */
export const askAnAdmin = (me: MeResult, people: PeopleResult): string | null => {
	// someone invited is not here to be asked yet
	const everyone = peopleOf(people).flatMap((each) =>
		isMember(each) && each.role !== undefined ? [{ ...each, role: each.role }] : [],
	)
	const email = valueOr(me, null, (each) => each.email)
	const role = everyone.find((person) => person.email === email)?.role
	return role === undefined || hasRole(role, "admin") ? null : askWords("admin", everyone)
}

/** Whether who is looking is an admin; false until it is known. */
export const isAdmin = (me: MeResult, people: PeopleResult): boolean => {
	const email = valueOr(me, null, (each) => each.email)
	const role = peopleOf(people).find((each) => each.email === email)?.role
	return role !== undefined && hasRole(role, "admin")
}

/** A bot as screens offer it: its app's name, and whether it can still be given work. */
export interface BotChoice {
	readonly id: string
	readonly client: string
	readonly owner: string
	readonly connected: boolean
	readonly connectedAt: number
	/** the mark its face is drawn from; none for an app someone connected */
	readonly emoji?: string | undefined
}

type BotsResult = Loaded<ReadonlyArray<BotChoice>>

/**
 * The signed-in person's bots, connected ones first. With the ones made in kira (`hosted`), each of
 * those carries the mark of its face.
 */
export const botsOf = (
	bots: BotsResult,
	hosted?: Loaded<ReadonlyArray<{ readonly id: string; readonly emoji: string }>>,
): ReadonlyArray<BotChoice> => {
	const marks = new Map(
		hosted === undefined
			? []
			: valueOr(hosted, [], (all) => all.map(({ id, emoji }) => [id, emoji] as const)),
	)
	return valueOr(bots, [], (all) =>
		all
			.map((bot): BotChoice => ({ ...bot, emoji: marks.get(bot.id) }))
			.toSorted((a, b) => Number(b.connected) - Number(a.connected)),
	)
}

/** A bot as a page names it: whose it is and what its app is called. */
interface NamedBot {
	readonly id: string
	readonly client: string
	readonly owner: string
}

/**
 * Everyone who can appear in a record's history: people, and bots, each as
 * its person via the bot ("Ada via Claude"). `bots` is the reader's own,
 * disconnected ones too; `named` is every member's connected bots, so
 * someone else's bot reads the same for everyone.
 */
export const actorsOf = (
	people: PeopleResult,
	bots: Loaded<ReadonlyArray<NamedBot>>,
	named?: Loaded<ReadonlyArray<NamedBot>>,
	/** people outside the team an import or a bridge met: each named, never a member */
	contacts?: Loaded<ReadonlyArray<{ readonly id: string; readonly name: string }>>,
): ReadonlyArray<Actor> => {
	const everyone = peopleOf(people)
	const nameOf = (email: string) => everyone.find((p) => p.email === email)?.name ?? email
	const own = valueOr(bots, [], (all) => all)
	const others =
		named === undefined
			? []
			: valueOr(named, [], (all) => all.filter((bot) => !own.some((mine) => mine.id === bot.id)))
	return [
		...everyone,
		...[...own, ...others].map((bot) => ({
			email: bot.id,
			name: nameOf(bot.owner),
			via: bot.client,
		})),
		...(contacts === undefined
			? []
			: valueOr(contacts, [], (all) => all.map((each) => ({ email: each.id, name: each.name })))),
		// what the board itself, or the code host, did: named, never a person
		...Object.entries(SYSTEM_NAMES).map(([id, name]) => ({ email: id, name })),
	]
}

/**
 * What an address not known by name reads as: an email's first part, and for someone from
 * outside ("github:octo") what follows the source, never the source's own prefix.
 */
const shortOf = (address: string) =>
	address.includes("@")
		? (address.split("@")[0] ?? address)
		: address.slice(address.indexOf(":") + 1) || address

/** A person's name by their email: "Ada", the email's first part for someone unknown, "no one" for nobody. */
export const nameOf = (people: ReadonlyArray<Actor>, email: string | null) =>
	email === null ? "no one" : (people.find((p) => p.email === email)?.name ?? shortOf(email))

/** An agent's own name by its id: "Claude", not the person it acts for; "a bot" for one the page doesn't know. */
export const botNameOf = (actors: ReadonlyArray<Actor>, id: string): string => {
	const known = actors.find((actor) => actor.email === id)
	return known === undefined ? "a bot" : (known.via ?? known.name)
}

/**
 * Who did a thing, as every screen says it: "Ada", or "Ada via Claude" when
 * a bot the page knows did it for her, or "Ada via a bot" for a bot the page
 * doesn't know. A bot names the person the line says it acted for: a shared
 * bot acts for whichever teammate chats with it, not only its own person.
 */
export const actorName = (
	actors: ReadonlyArray<Actor>,
	line: { readonly by: string | null; readonly for?: string | null; readonly kind?: string | null },
): string => {
	const known = actors.find((actor) => actor.email === line.by)
	if (known !== undefined) {
		if (known.via === undefined) {
			return known.name
		}
		const person =
			line.for === undefined || line.for === null ? known.name : nameOf(actors, line.for)
		return `${person} via ${known.via}`
	}
	const person = nameOf(actors, line.for ?? line.by)
	return line.kind === "agent" ? `${person} via a bot` : person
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

/**
 * Whether any of these reads failed and left nothing to show. The one question a place asks
 * before it says nothing is here: what was read before a later failure is still shown.
 */
export const nothingRead = (
	...results: ReadonlyArray<AsyncResult.AsyncResult<unknown, unknown>>
): boolean =>
	results.some((result) => readFailed(result) && Option.isNone(AsyncResult.value(result)))

/**
 * The words of a list that holds nothing: its own once it was read, and that it could not be
 * read when that is why. For a list drawn by a component that takes its empty words as data.
 */
export const emptyWords = <E extends { readonly title: string; readonly hint?: string }>(
	result: AsyncResult.AsyncResult<unknown, unknown>,
	what: string,
	empty: E,
): E | { readonly title: string; readonly hint: string } =>
	nothingRead(result) ? { title: `Couldn't load ${what}`, hint: NOT_LOADED } : empty

/** Whether a read failed because the board refused it with this tag: NotFound, NotYours. */
export const refusedAs = (result: AsyncResult.AsyncResult<unknown, unknown>, tag: string) =>
	AsyncResult.isFailure(result) &&
	Option.match(Cause.findErrorOption(result.cause), {
		onNone: () => false,
		onSome: (error) => Schema.is(Refused)(error) && error.tag === tag,
	})

/**
 * What a read last gave, while the board still lets its reader have it. A read that fails keeps what
 * it gave before, and a page goes on showing that while kira can't be reached. Once the board says it
 * is not there for them (they were taken off it, say), an open page shows what one opened now would.
 */
export const stillOpen = <A>(result: Loaded<A>): Option.Option<A> =>
	refusedAs(result, "NotFound") || refusedAs(result, "NotYours")
		? Option.none()
		: AsyncResult.value(result)

/** What the board said as it refused a read; nothing for one that failed another way. */
export const refusalWords = (result: AsyncResult.AsyncResult<unknown, unknown>): string => {
	const error = AsyncResult.isFailure(result)
		? Option.getOrUndefined(Cause.findErrorOption(result.cause))
		: undefined
	return Schema.is(Refused)(error) ? error.message : ""
}

/** Why a change failed, in the same words the door gives a bot for the same refusal. */
export const failureText = (failure: typeof Failure.Type) =>
	failure._tag === "Refused"
		? failure.message
		: "This change couldn't be saved. Check your connection and try again."
