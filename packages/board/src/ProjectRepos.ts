import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { REPOS_MOST } from "./MachineWords.ts"
import { Repo } from "./RepoAddress.ts"
import { RefName } from "./SessionBase.ts"

// A project's repositories beside its first, and which of them a session was given. The first is the
// project's `repo` with its `base_branch`, as it always was, so a page, a bot or a backup from before
// there could be more reads the project as it did. The rest are one text, a line each: the address,
// then the branch new sessions start from there, where that is not the repository's default.

const MORE_MOST = REPOS_MOST - 1

/** One line of the text, read: `why` where it is no repository to add. */
type Line =
	| { readonly _tag: "Repo"; readonly repo: string; readonly base: string | null }
	| { readonly _tag: "Refused"; readonly why: string }

const lineRead = (line: string): Line => {
	const [repo = "", base, more] = line.split(/\s+/u)
	if (!Schema.is(Repo)(repo)) {
		return {
			_tag: "Refused",
			why: `${repo} is not a repository's address, like https://github.com/owner/name.`,
		}
	}
	return more !== undefined || (base !== undefined && !Schema.is(RefName)(base))
		? { _tag: "Refused", why: `After ${repo} goes one branch name, or nothing.` }
		: { _tag: "Repo", repo, base: base ?? null }
}
const linesIn = (text: string): ReadonlyArray<Line> =>
	text.split("\n").flatMap((line) => (line.trim() === "" ? [] : [lineRead(line.trim())]))

/** Why a text can't be a project's other repositories; null when it can. `own` is its first, where that is known. */
export const moreReposRefused = (text: string, own: string | null = null): string | null => {
	const lines = linesIn(text)
	const refused = lines.find((line) => line._tag === "Refused")
	if (refused !== undefined) {
		return refused.why
	}
	if (lines.length > MORE_MOST) {
		return `A project has ${REPOS_MOST} repositories at most, its first among them.`
	}
	const names = lines.flatMap((line) => (line._tag === "Repo" ? [line.repo.toLowerCase()] : []))
	if (own !== null && names.includes(own.toLowerCase())) {
		return `${own} is the project's own repository: every session is given it already.`
	}
	return new Set(names).size === names.length ? null : "Name each repository once."
}

/** A project's repositories beside its first. */
export const MoreRepos = Schema.String.check(
	Schema.isMaxLength(MORE_MOST * 400),
	Schema.makeFilter(
		(text: string) =>
			(text.trim() === "" ? "Name a repository, or set none." : moreReposRefused(text)) ?? true,
	),
)

/** One of several repositories: its address, the folder it is in beside the others, and where a session starts in it. */
export const SessionRepo = Schema.Struct({
	repo: Repo,
	name: Schema.String.check(Schema.isPattern(/^(?!\.{1,2}$)[A-Za-z0-9._-]{1,150}$/u)),
	/** null for the repository's default branch */
	base: Schema.NullOr(RefName),
})
export type SessionRepo = typeof SessionRepo.Type

/**
 * A project's repositories, its first first, each with a folder's name no other of them has, whatever
 * its capitals: its own name, or its owner's with it where that is taken. One named again is not
 * said twice, so a project whose first is changed to one of the others still reads.
 */
export const reposOf = (project: {
	readonly repo: string | null
	readonly base_branch?: string | null | undefined
	readonly more_repos?: string | null | undefined
}): ReadonlyArray<SessionRepo> => {
	if (project.repo === null) {
		return []
	}
	const named: Array<SessionRepo> = []
	const isTaken = (name: string) =>
		named.some((each) => each.name.toLowerCase() === name.toLowerCase())
	const add = (repo: string, base: string | null) => {
		if (named.some((each) => each.repo.toLowerCase() === repo.toLowerCase())) {
			return
		}
		const [owner = "", own = ""] = repo.split("/").slice(-2)
		// a name with its owner's may still be another's own name: `a-b/c` beside `a/b-c`
		const names = [own, `${owner}-${own}`, ...named.map((_, at) => `${owner}-${own}-${at + 2}`)]
		named.push({ repo, name: names.find((name) => !isTaken(name)) ?? own, base })
	}
	add(project.repo, project.base_branch ?? null)
	for (const line of linesIn(project.more_repos ?? "")) {
		if (line._tag === "Repo") {
			add(line.repo, line.base)
		}
	}
	return named.slice(0, REPOS_MOST)
}

/**
 * What a session of a project is given of it: its first, and each other not left out. Or why not, in
 * words: what is left out is not one of the others.
 */
export const reposGiven = (
	project: Parameters<typeof reposOf>[0],
	without: ReadonlyArray<string>,
):
	| { readonly _tag: "Given"; readonly repos: ReadonlyArray<SessionRepo> }
	| { readonly _tag: "Refused"; readonly why: string } => {
	const all = reposOf(project)
	const others = all.slice(1)
	const wrong = without.find((repo) => !others.some((each) => each.repo === repo))
	return wrong === undefined
		? { _tag: "Given", repos: all.filter(({ repo }) => !without.includes(repo)) }
		: { _tag: "Refused", why: `${wrong} is not one of the project's other repositories.` }
}

/** A project's repositories left out of one session, by their addresses. Never its first. */
export const ReposLeftOut = Schema.Array(Repo).check(Schema.isMaxLength(MORE_MOST))

const SessionRepos = Schema.fromJsonString(Schema.Array(SessionRepo))
export const writeRepos = Schema.encodeSync(SessionRepos)
const readRepos = Schema.decodeUnknownOption(SessionRepos)

/** The repositories a session's row keeps, where it has several. */
export const reposIn = (kept: string | null): { readonly repos?: ReadonlyArray<SessionRepo> } => {
	const repos = kept === null ? [] : Option.getOrElse(readRepos(kept), () => [])
	return repos.length > 1 ? { repos } : {}
}
