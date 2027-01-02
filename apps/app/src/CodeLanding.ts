import { shellWord } from "./ShellWord.ts"
import { branchOf } from "@kira/board/CodeSessions"
import type { CodeSession } from "@kira/board/CodeSessions"
import type { SessionRepo } from "@kira/board/ProjectRepos"
import { repoName, vaultsOf } from "@kira/board/Projects"
import { checksSentence, notLater } from "@kira/board/PullMerge"
import type { MergeMethod, PullNow } from "@kira/board/PullMerge"
import type { PullWords } from "@kira/wire/Machine"
import type { PullRequest } from "@kira/board/PullRequests"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { pullStanding } from "./IssuePullRequests.ts"
import { projectHref } from "./routes.ts"
import { CopyButton } from "./ui/uicontext/components/CopyButton.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// How a session's work lands: from its branch, through a pull request, into the repository.
// One state, from what kira already knows, said in the same words wherever the page says it.
// kira does not know whether a branch was pushed (only its agent, or its machine, does), so
// a session with work and no pull request is said to have its branch, and no more.

/** Where a branch with no pull request is, in each repository it is in: on the host's clone, or in a worktree on a machine. */
type BranchAt =
	| { readonly _tag: "Host"; readonly repos: ReadonlyArray<string> }
	| { readonly _tag: "Machine"; readonly paths: ReadonlyArray<string> }

/** Its pull request, or the one to go by of a session with several repositories. */
interface Pulls {
	readonly pull: PullRequest
	/** the newest in each of its other repositories, where it has several */
	readonly beside?: ReadonlyArray<PullRequest>
}

/**
 * How a session's work stands on its way into the repository:
 *
 * - `NoRepository`: nothing to land in. `project`: its project has no repository. `none`: it
 *   has no project, so there is no project's page to give one on. `folder`: on a machine it
 *   works in a folder itself, not a branch of its own.
 * - `NothingYet`: it has changed nothing kira knows of.
 * - `CannotPush`: it has work on its branch, and its agent has no way to open a pull request.
 *   `no_vault`: its project gives its sessions no vault, and a token for the code host is a
 *   secret a vault holds.
 * - `BranchOnly`: it has work on its branch, and no pull request is open for it.
 * - `Open`, `Merged`, `Closed`: its newest pull request, as the code host told of it. With several
 *   repositories it is open while any of theirs is, and merged once each one it changed has its own
 *   and none is open.
 *
 * `without` are the folders of the repositories it changed that have no pull request yet, for a
 * session with several.
 */
export type Landing =
	| { readonly _tag: "NoRepository"; readonly why: "project" | "none" | "folder" }
	| { readonly _tag: "NothingYet" }
	| {
			readonly _tag: "CannotPush"
			readonly why: "no_vault"
			readonly branch: string
			readonly repo: string
			/** the project whose page gives its sessions access */
			readonly project: string
	  }
	| {
			readonly _tag: "BranchOnly"
			readonly branch: string
			readonly at: BranchAt
			readonly without?: ReadonlyArray<string>
	  }
	| ({ readonly _tag: "Open"; readonly without?: ReadonlyArray<string> } & Pulls)
	| ({ readonly _tag: "Merged" } & Pulls)
	| ({ readonly _tag: "Closed" } & Pulls)

/** What `landingOf` goes by: all of it is on the page already. */
export interface LandingFacts {
	readonly session: Pick<CodeSession, "id" | "machine" | "place" | "repos">
	/** its project: its address, repository and vaults; null for no project */
	readonly project: {
		readonly id: string
		readonly repo: string | null
		readonly vaults?: string | null
	} | null
	/** how many files it changed, as its feed or its machine says */
	readonly changed: number
	/** those files' paths, each beginning with its repository's folder where the session has several */
	readonly paths?: ReadonlyArray<string>
	/** the pull requests from its branch, newest first */
	readonly pulls: ReadonlyArray<PullRequest>
}

const isOf =
	({ repo }: Pick<PullRequest, "repo">) =>
	(each: SessionRepo) =>
		repoName(each.repo).toLowerCase() === repo

/** What to call the repository of a session's pull request: its folder's name, which no other has; null for the only one. */
export const repoOfPull = (
	session: Pick<CodeSession, "repos"> | undefined,
	pull: Pick<PullRequest, "repo">,
): string | null =>
	session?.repos === undefined ? null : (session.repos.find(isOf(pull))?.name ?? pull.repo)

/** The pull requests to show of a session, given newest first: the newest, in each of its repositories where it has several. */
export const pullsShown = (
	session: Pick<CodeSession, "repos"> | undefined,
	pulls: ReadonlyArray<PullRequest>,
): ReadonlyArray<PullRequest> => {
	const repos = session?.repos
	if (repos === undefined) {
		return pulls.slice(0, 1)
	}
	const newest = pulls.filter(
		(pull, at) => pulls.findIndex(({ repo }) => repo === pull.repo) === at,
	)
	// in the order of its repositories, and one its agent opened in another after them
	const place = (pull: PullRequest) => {
		const at = repos.findIndex(isOf(pull))
		return at === -1 ? repos.length : at
	}
	return newest.toSorted((one, other) => place(one) - place(other))
}

/** The repositories a session changed that have no pull request, where it has several. */
export const withoutPull = (
	session: Pick<CodeSession, "repos"> | undefined,
	paths: ReadonlyArray<string>,
	pulls: ReadonlyArray<PullRequest>,
): ReadonlyArray<SessionRepo> =>
	(session?.repos ?? []).filter(
		(repo) =>
			paths.some((path) => path.startsWith(`${repo.name}/`)) &&
			!pulls.some((pull) => isOf(pull)(repo)),
	)

/**
 * The folders of a session's repositories whose branch can be pushed to a pull request, new or open;
 * nothing for a session with one. One merged or closed takes no more: once its commits are squashed
 * into the default branch they still look like work of its own.
 */
export const pushableRepos = (
	session: Pick<CodeSession, "repos"> | undefined,
	pulls: ReadonlyArray<PullRequest>,
): ReadonlyArray<string> | undefined => {
	const over = pullsShown(session, pulls).filter(({ state }) => state !== "open")
	return session?.repos
		?.filter((repo) => !over.some((pull) => isOf(pull)(repo)))
		.map(({ name }) => name)
}

/** How a session's work stands on its way into the repository. */
export const landingOf = ({
	session,
	project,
	changed: files,
	paths = [],
	pulls,
}: LandingFacts): Landing => {
	const shown = pullsShown(session, pulls)
	const several = session.repos !== undefined
	const left = withoutPull(session, paths, pulls)
	const names = left.map(({ name }) => name)
	// a pull request the code host told of says more than anything kira can work out
	const pull =
		shown.find(({ state }) => state === "open") ??
		(left.length > 0 ? undefined : (shown.find(({ state }) => state === "merged") ?? shown[0]))
	if (pull !== undefined) {
		const beside = shown.filter((each) => each !== pull)
		const all = { pull, ...(beside.length === 0 ? {} : { beside }) }
		return pull.state === "open"
			? { _tag: "Open", ...all, ...(left.length === 0 ? {} : { without: names }) }
			: { _tag: pull.state === "merged" ? "Merged" : "Closed", ...all }
	}
	// what its agent left beside its repositories is in none of them
	const changed = several ? left.length : files
	if (session.machine !== null) {
		const place = session.place
		if (place === null || place._tag === "Cleared") {
			return { _tag: "NothingYet" }
		}
		if (place._tag === "Folder") {
			return { _tag: "NoRepository", why: "folder" }
		}
		return changed === 0
			? { _tag: "NothingYet" }
			: {
					_tag: "BranchOnly",
					branch: place.branch,
					at: {
						_tag: "Machine",
						paths: several ? names.map((name) => `${place.path}/${name}`) : [place.path],
					},
					...(several ? { without: names } : {}),
				}
	}
	if (changed === 0) {
		return { _tag: "NothingYet" }
	}
	if (project === null) {
		return { _tag: "NoRepository", why: "none" }
	}
	const repos = several
		? left.map((each) => each.repo)
		: project.repo === null
			? []
			: [project.repo]
	const [repo] = repos
	if (repo === undefined) {
		return { _tag: "NoRepository", why: "project" }
	}
	const branch = branchOf(session.id)
	return vaultsOf(project.vaults ?? null).length === 0
		? { _tag: "CannotPush", why: "no_vault", branch, repo, project: project.id }
		: {
				_tag: "BranchOnly",
				branch,
				at: { _tag: "Host", repos },
				...(several ? { without: names } : {}),
			}
}

const LISTED = new Intl.ListFormat("en")

/** How its pull requests stand, a sentence each, by their repositories where there are several. */
const pullsWords = ({ pull, beside = [] }: Pulls, several = beside.length > 0): string =>
	[pull, ...beside]
		.map((each) => {
			const named = `Pull request #${each.number}${several ? ` in ${each.repo}` : ""}`
			return each.state === "merged"
				? `${named} was merged.`
				: each.state === "closed"
					? `${named} was closed without merging.`
					: `${named} is ${pullStanding(each)}.`
		})
		.join(" ")

/**
 * How it lands, in a sentence; null where the page has nothing to add (nothing changed yet, no
 * project to give a repository, or a folder on a machine, which the page already says it works in).
 * The commands to run on its machine stand in the Changes panel alone: over the message box they would
 * take most of a phone's screen.
 */
export const landingWords = (
	landing: Landing,
	place: "dock" | "panel" = "panel",
): string | null => {
	switch (landing._tag) {
		case "NoRepository": {
			return landing.why === "project"
				? "Its project has no repository, so there is no branch for this work to land on. Give the project one on its page: sessions started after that work on a branch of their own."
				: null
		}
		case "NothingYet": {
			return null
		}
		case "CannotPush": {
			// the branch is named on the header's chip, and in the address of the link beside this
			return "Its work is on its own branch, but its agent can't open a pull request: this project gives its sessions no access to its repository. Access given now is for sessions started after."
		}
		case "BranchOnly": {
			if (place === "dock" && landing.at._tag === "Machine") {
				return landing.without === undefined
					? `Its work is on branch ${landing.branch} on its machine. No pull request is open for it.`
					: `Its work is on branch ${landing.branch} on its machine, in ${LISTED.format(landing.without)}. No pull request is open for it there.`
			}
			if (landing.without !== undefined) {
				const names = LISTED.format(landing.without)
				return landing.at._tag === "Host"
					? `Its work is on a branch of its own in ${names}. No pull request is open for it there.`
					: `Its work is on branch ${landing.branch} on its machine, in ${names}. Its owner can open a pull request in each from here, or run these there.`
			}
			return landing.at._tag === "Host"
				? "Its work is on its own branch. No pull request is open for it."
				: `Its work is on branch ${landing.branch} on its machine. Its owner can open a pull request from here, or run these there.`
		}
		case "Open": {
			return landing.without === undefined
				? pullsWords(landing)
				: `${pullsWords(landing, true)} None is open for its work in ${LISTED.format(landing.without)}.`
		}
		case "Merged":
		case "Closed": {
			return pullsWords(landing)
		}
	}
}

/** Where the code host lets a person open a pull request for a branch themselves. */
export const compareHref = (repo: string, branch: string): string =>
	`${repo}/compare/${branch}?expand=1`

/** The two commands that push a machine's branch and open its pull request, run on that machine. */
export const machineCommands = (path: string, branch: string): readonly [string, string] => [
	`git -C ${shellWord(path)} push -u origin ${shellWord(branch)}`,
	`(cd ${shellWord(path)} && gh pr create --fill --head ${shellWord(branch)})`,
]

/**
 * What its person asks its agent with one press: to open the pull request for its branch.
 * `fixes` is the key of the issue it works on, which the description then names, so the
 * pull request moves the issue. `as` is what its person wrote of it, used as written. `repos` are
 * the repositories to open one in, for a session with several.
 */
export const askForPull = (
	branch: string,
	fixes: string | null,
	as: PullWords = {},
	repos: ReadonlyArray<string> = [],
): string => {
	const unsaid = [
		...(as.title === undefined ? ["a title"] : []),
		...(as.body === undefined ? ["a description"] : []),
	]
	const names = `"Fixes ${fixes}" in the description`
	const naming = fixes === null || as.body?.includes(`Fixes ${fixes}`) === true
	return [
		`Open a ${as.draft === true ? "draft " : ""}pull request for your branch ${branch} ${
			repos.length === 0
				? "against the repository's default branch."
				: `in ${repos.length === 1 ? "this repository" : "each of these repositories"}, against its default branch: ${repos.join(", ")}.`
		}`,
		"Commit and push what is left first.",
		...(as.title === undefined ? [] : [`Use this title exactly: ${JSON.stringify(as.title)}.`]),
		...(unsaid.length === 0
			? naming
				? []
				: [`Write ${names}, after what is below.`]
			: [
					`Give it ${unsaid.join(" and ")} that ${unsaid.length === 2 ? "say" : "says"} what changed and why${
						naming ? "" : `, and write ${names}`
					}.`,
				]),
		...(repos.length < 2 ? [] : ["Have each description link to the other pull requests."]),
		"If you cannot (there is no `gh`, or it is not signed in), say exactly what is missing and stop.",
		...(as.body === undefined
			? []
			: [`Use this as the description, exactly as it is written:\n\n${as.body}`]),
	].join(" ")
}

/** The checks failing on a pull request, by the code host's names for them. */
const failingChecks = (pull: PullRequest): ReadonlyArray<string> =>
	pull.checks === null
		? []
		: pull.checks.runs.filter((run) => run.state === "failed").map((run) => run.name)

/** What its person asks its agent with one press: to fix the checks failing on its pull request. */
const askToFixChecks = (pull: PullRequest, branch: string, several: boolean): string =>
	`These checks are failing on your pull request #${pull.number}${several ? ` in ${pull.repo}` : ""}: ${failingChecks(pull).join(", ")}. Find out why, fix it on your branch ${branch}, and push.`

/**
 * The one next step for a session's owner, on its way to merged:
 *
 * - `Pull`, `Checks`: ask its agent for the pull request, or to fix the checks failing on it.
 * - `Push`: have its machine push its branch and open the pull request, once no agent there can.
 * - `Merge`: ask about merging it, which reads it from the code host first.
 * - `End`: it is merged, and the session is still there.
 * - `LookedOver`, `Archive`: it is merged and the session is over: its person says they looked it
 *   over, then puts it away.
 * - `None`: nothing to press now. Only its owner has a next step, and an agent at work is not
 *   interrupted with one. An agent at rest is asked; once it is over, only a machine can still push.
 */
export type NextStep =
	| { readonly _tag: "None" }
	| {
			readonly _tag: "Pull"
			readonly branch: string
			readonly fixes: string | null
			/** where to open one, for a session with several repositories */
			readonly repos?: ReadonlyArray<string>
	  }
	| { readonly _tag: "Push" }
	| { readonly _tag: "Checks"; readonly text: string }
	| { readonly _tag: "Merge"; readonly pull: PullRequest }
	| { readonly _tag: "End" }
	| { readonly _tag: "LookedOver" }
	| { readonly _tag: "Archive" }

const NO_STEP: NextStep = { _tag: "None" }

interface StepFacts {
	readonly id: string
	readonly owner: boolean
	/** its agent is there and at rest: it takes what is asked of it */
	readonly listening: boolean
	/** it runs on a person's machine, whose own git and gh land its work once its agent is gone */
	readonly onMachine: boolean
	readonly over: boolean
	readonly reviewed: boolean
	readonly archived: boolean
}

export const nextStep = (landing: Landing, is: StepFacts, fixes: string | null): NextStep => {
	if (!is.owner || is.archived) {
		return NO_STEP
	}
	switch (landing._tag) {
		case "NoRepository":
		case "NothingYet":
		case "CannotPush":
		case "Closed": {
			return NO_STEP
		}
		case "BranchOnly": {
			return is.listening
				? {
						_tag: "Pull",
						branch: landing.branch,
						fixes,
						...(landing.without === undefined ? {} : { repos: landing.without }),
					}
				: is.onMachine && is.over
					? { _tag: "Push" }
					: NO_STEP
		}
		case "Open": {
			const { pull, beside = [] } = landing
			const open = [pull, ...beside].filter(({ state }) => state === "open")
			const failing = open.find((each) => failingChecks(each).length > 0)
			return is.listening && failing !== undefined
				? {
						_tag: "Checks",
						text: askToFixChecks(failing, branchOf(is.id), beside.length > 0),
					}
				: is.listening || (is.onMachine && is.over)
					? {
							_tag: "Merge",
							pull: open.find((each) => failingChecks(each).length === 0) ?? pull,
						}
					: NO_STEP
		}
		case "Merged": {
			return !is.over ? { _tag: "End" } : is.reviewed ? { _tag: "Archive" } : { _tag: "LookedOver" }
		}
	}
}

/** The question before merging: the pull request, and the branch the host says it goes into. */
export const mergeQuestion = ({ number, into }: PullNow): string =>
	`Merge pull request #${number} into ${into}?`

const METHOD_WORDS = {
	squash: "as one commit",
	merge: "with a merge commit",
	rebase: "by rebasing its commits",
} as const satisfies Record<MergeMethod, string>

/** Who merges it at the press: the session's agent, its machine, or GitHub for whoever pressed. */
export type MergedBy = "agent" | "machine" | "you"
const MERGES = {
	agent: { who: "Its agent merges it", how: "" },
	machine: { who: "Its machine merges it", how: " with the gh signed in there" },
	you: { who: "GitHub merges it as you,", how: "" },
} as const satisfies Record<MergedBy, { readonly who: string; readonly how: string }>

const atCommit = (now: PullNow): string =>
	`${now.repo} at commit ${now.head.slice(0, 10)}. ${checksSentence(now.checks)}`

/** Who GitHub has the merge from when it waits for the checks. */
const LEFT_BY = {
	agent: "Its agent sets this.",
	machine: "Its machine sets this, with the gh signed in there.",
	you: "It is merged as you.",
} as const satisfies Record<MergedBy, string>

/** What leaving it to merge does, in words: what GitHub waits for, and what it does not. */
export const laterWords = (now: PullNow, method: MergeMethod, by: MergedBy): string =>
	`${atCommit(now)} GitHub can merge it ${METHOD_WORDS[method]} by itself, once it has the checks and reviews ${now.into} requires. It waits for no other check, and merges what is pushed meanwhile too. ${LEFT_BY[by]} kira can't undo a merge.`

/** What merging does, in words: at which commit, how its checks stand there, and how. */
export const mergeWords = (now: PullNow, method: MergeMethod, by: MergedBy): string =>
	`${atCommit(now)} ${now.checks === "running" || now.later === "set" ? `${notLater(now) ?? ""} ` : ""}${MERGES[by].who} ${METHOD_WORDS[method]}${MERGES[by].how}, if GitHub's rules for the branch allow it. kira can't undo a merge.`

const styles = stylex.create({
	line: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		margin: 0,
		marginBlockEnd: space.sm,
		paddingBlock: space.md,
		paddingInline: space.lg,
		borderRadius: 8,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		fontSize: font.sm,
		color: color.muted,
		minWidth: 0,
	},
	row: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: space.md,
		rowGap: space.sm,
		minWidth: 0,
	},
	words: { flex: "1 1 20rem", margin: 0, overflowWrap: "anywhere" },
	// the two ways on, under the words that say why there are two
	ways: { display: "flex", flexWrap: "wrap", gap: space.lg, flexBasis: "100%" },
	link: {
		color: color.fg,
		textDecoration: { default: "none", ":hover": "underline" },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	command: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		paddingBlock: space.xs,
		paddingInline: space.sm,
		borderRadius: corner.tag,
		backgroundColor: color.raised,
		fontFamily: family.mono,
		fontSize: font.xs,
		color: color.fg,
		minWidth: 0,
	},
	grow: { flex: "1 1 auto", minWidth: 0, overflowWrap: "anywhere" },
})

/**
 * How the session's work lands, where the page says what its person can do next: the sentence,
 * and the pull request when there is one. What to press is the header's (`nextStep`).
 * Nothing at all while there is nothing to say. `place` keys its copy buttons, since the
 * page says it in two places.
 */
export const LandingLine = <M>(h: Html.H<M>, landing: Landing, place: "dock" | "panel") => {
	const words = landingWords(landing, place)
	if (words === null) {
		return false
	}
	const commands =
		place === "panel" && landing._tag === "BranchOnly" && landing.at._tag === "Machine"
			? landing.at.paths.flatMap((path) => machineCommands(path, landing.branch))
			: []
	const pulls =
		landing._tag === "Open" || landing._tag === "Merged" || landing._tag === "Closed"
			? [landing.pull, ...(landing.beside ?? [])]
			: []
	const out = { target: "_blank", rel: "noopener noreferrer", "data-outside": "" }
	return h.div.attrs({ role: "status", "aria-label": "How it lands", ...sx(styles.line) }).children(
		h.div.attrs(sx(styles.row)).children(
			h.p.attrs(sx(styles.words)).children(words),
			pulls.map((pull) =>
				h.a
					.key(pull.id)
					.attrs({ href: pull.url, ...out, ...sx(styles.link) })
					.children(`${pull.repo} #${pull.number}`),
			),
			// the code host's own page for it always works, once the branch is pushed
			landing._tag === "BranchOnly" &&
				landing.at._tag === "Host" &&
				landing.at.repos.map((repo) =>
					h.a
						.key(repo)
						.attrs({ href: compareHref(repo, landing.branch), ...out, ...sx(styles.link) })
						.children(`Open it yourself on ${repoName(repo)}`),
				),
			landing._tag === "CannotPush" &&
				h.div.attrs(sx(styles.ways)).children(
					h.a
						.attrs({
							href: projectHref(landing.project),
							title: "A token under Repository access, on the project's page",
							...sx(styles.link),
						})
						.children("Give the project access"),
					h.a
						.attrs({ href: compareHref(landing.repo, landing.branch), ...out, ...sx(styles.link) })
						.children(`Open it yourself on ${repoName(landing.repo)}`),
				),
		),
		commands.map((command, index) =>
			h.div
				.key(`command:${index}`)
				.attrs(sx(styles.command))
				.children(
					h.span.attrs(sx(styles.grow)).children(command),
					CopyButton(h, {
						key: `landing:${place}:${index}`,
						props: {
							value: command,
							label: "Copy",
							accessibleName:
								index % 2 === 0 ? "Copy the push command" : "Copy the pull request command",
							iconOnly: true,
						},
					}),
				),
		),
	)
}
