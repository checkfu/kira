import {
	BOT_FOLDERS_MOST,
	BRANCHES_MOST,
	CONVERSATIONS_MOST,
	ConversationId,
	MachineBotId,
	OFFERED_MOST,
	Repo,
	WorktreeScripts,
	isRefName,
} from "@kira/wire/MachineApi"
import type {
	ArrangeChange as AnyChange,
	Arranged,
	ArrangedFolder,
	Arrangement,
	FolderFault,
	MachineConversations,
	StartBranches,
} from "@kira/wire/MachineApi"
import { fileQuery } from "@kira/wire/Machine"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import * as Semaphore from "effect/Semaphore"
import { homedir } from "node:os"
import { paths } from "./Paths.ts"
import { botFoldersPath, dropFolder, folderOf, keepFolder, keptFolders } from "./Folders.ts"
import { canRunBots, readAgents, shownAgent, withWhatIsSet, writeAgents } from "./Agents.ts"
import type { KeptAgent } from "./Agents.ts"
import { makeAcp, probeWith } from "./Acp.ts"
import type { FoldersError } from "./Folders.ts"
import { makeGit } from "./Machine.ts"
import { withoutSecrets } from "./Secrets.ts"
import { repoOfAddress } from "./Origin.ts"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import type { Git } from "./Places.ts"
import { namesIn } from "./TrackedNames.ts"

/** A change of what is kept here; a tool server is tried by the bridge, which knows what was allowed. */
type ArrangeChange = Exclude<AnyChange, { readonly _tag: "TestServer" | "TestProgram" }>

const { join, resolve } = paths

const parseScripts = Schema.decodeUnknownOption(Schema.fromJsonString(WorktreeScripts), {
	onExcessProperty: "error",
})
const isRepo = Schema.is(Repo)

/** What git says of a clone that could not read the repository: it is private, or there is no such address. */
const CLONE_NO_ACCESS =
	/could not read (?:Username|Password)|Authentication failed|Repository not found|Permission denied|returned error: 40[34]/iu

/**
 * This machine's setup, read and changed from kira by its owner: the folder each project's sessions
 * start in, and the agents it runs. The files here are the truth (Folders.ts, Agents.ts);
 * kira asks, and keeps nothing.
 *
 * What it tells of the disk is little. A folder its owner names is looked at for two things: that it
 * is there, and that git says it is in a repository. The ones offered are repositories already in
 * use and those right inside the folder sessions start in, by their paths. What a folder holds is
 * never said.
 */

/** A folder as its owner wrote it, whole: "~" is their home. */
const whole = (path: string) =>
	resolve(path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : path)

/** Where kira keeps what origin said its branches are, in the person's repository. */
const HEARD = "refs/kira/origin/"
/** The person's own branches. */
const OWN = "refs/heads/"
/** What the person's own git last heard of origin's. */
const REMOTE = "refs/remotes/origin/"
/** How long origin is waited for before the branches are listed as last heard. */
const ORIGIN_WAIT = "8 seconds"

/** The branches git printed, newest first, each once: a session's own, only on this machine, is no place to start. */
const branchesIn = (printed: string) => {
	const found = new Map<string, { readonly name: string; readonly at: number; here: boolean }>()
	for (const said of printed.split("\n")) {
		const space = said.indexOf(" ")
		const ref = said.slice(space + 1)
		const kept = [HEARD, OWN, REMOTE].find((prefix) => ref.startsWith(prefix))
		const name = kept === undefined ? "" : ref.slice(kept.length)
		const at = Number(said.slice(0, space))
		if (!isRefName(name) || name === "HEAD" || !Number.isSafeInteger(at)) {
			continue
		}
		const here = kept === OWN
		const before = found.get(name)
		if (before === undefined) {
			found.set(name, { name, at, here })
		} else if (!here) {
			before.here = false
		}
	}
	return [...found.values()].filter(({ name, here }) => !here || !name.startsWith("kira/"))
}

const isBotId = Schema.is(MachineBotId)
const isConversation = Schema.is(ConversationId)
/** An agent's name for a conversation, which may be its first words: on one line, and no secret in it. */
const titleSaid = (title: string | null | undefined): string | null => {
	const words = withoutSecrets(title ?? "")
		.replaceAll(/\s+/gu, " ")
		.trim()
	return words === "" ? null : words.slice(0, 200)
}

interface ArrangingOptions {
	/** the folder every other session starts in */
	readonly start: string
	readonly run?: Git
	/** whether an agent here can be given a browser; left out, none can */
	readonly browser?: Effect.Effect<boolean>
}

export const makeArranging = (options: ArrangingOptions) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const real = (path: string) => Effect.orElseSucceed(files.realPath(path), () => path)
		const run = options.run ?? makeGit(yield* ChildProcessSpawner)
		const acp = yield* makeAcp
		const probeAgent = probeWith(acp)
		/** one change at a time: each reads the file it writes */
		const one = yield* Semaphore.make(1)
		/** those with something set that were taken out from kira while this runs: put back there, they have it again */
		const takenOut = yield* Ref.make<ReadonlyArray<KeptAgent>>([])
		const here = <A, E>(work: Effect.Effect<A, E, FileSystem.FileSystem>) =>
			Effect.provideService(work, FileSystem.FileSystem, files)

		const isFolder = (path: string) =>
			files.stat(path).pipe(
				Effect.map(({ type }) => type === "Directory"),
				Effect.orElseSucceed(() => false),
			)
		const faultOf = (path: string): Effect.Effect<FolderFault | null> =>
			Effect.gen(function* () {
				if (!(yield* isFolder(path))) {
					return "missing"
				}
				const top = yield* run(path, ["rev-parse", "--show-toplevel"])
				return top.code === 0 && top.out.trim() !== "" ? null : "no_repository"
			})

		/** Whether a repository's origin is this address, however either is written. */
		const isCloneOf = (path: string, repo: string) =>
			Effect.gen(function* () {
				const origin = yield* run(path, ["remote", "get-url", "origin"])
				const there = origin.code === 0 ? repoOfAddress(origin.out) : null
				return there !== null && there === repoOfAddress(repo)
			})

		/** The folder kept for a project, where it is a clone of the project's repository. */
		const cloneOf = (project: string, repo: string) =>
			Effect.gen(function* () {
				const folder = yield* here(folderOf(project)).pipe(Effect.orElseSucceed(() => undefined))
				return folder !== undefined &&
					(yield* faultOf(folder)) === null &&
					(yield* isCloneOf(folder, repo))
					? folder
					: undefined
			})

		/** The repositories right inside a folder: a folder of its own with a `.git` in it. */
		const repositoriesIn = (folder: string) =>
			Effect.gen(function* () {
				const names = yield* Effect.orElseSucceed(files.readDirectory(folder), () => [])
				const paths = names
					.filter((name) => !name.startsWith("."))
					.map((name) => join(folder, name))
				return yield* Effect.filter(
					paths.toSorted(),
					(path) => Effect.orElseSucceed(files.exists(join(path, ".git")), () => false),
					{ concurrency: 16 },
				)
			})

		const botFolders = Effect.gen(function* () {
			const names = yield* Effect.orElseSucceed(files.readDirectory(botFoldersPath()), () => [])
			const bots = yield* Effect.filter(names.filter(isBotId).toSorted(), (bot) =>
				isFolder(join(botFoldersPath(), bot)),
			)
			return bots
				.slice(0, BOT_FOLDERS_MOST)
				.map((bot) => ({ bot, path: join(botFoldersPath(), bot) }))
		})

		const read: Effect.Effect<Arrangement, FoldersError> = Effect.gen(function* () {
			const kept = yield* here(keptFolders)
			const folders = yield* Effect.forEach(
				Object.entries(kept),
				([id, { title, path }]) =>
					Effect.map(faultOf(path), (fault): ArrangedFolder => ({
						project: { id, title },
						path,
						fault,
					})),
				{ concurrency: 8 },
			)
			const used = folders.filter(({ fault }) => fault === null).map(({ path }) => path)
			const start = (yield* faultOf(options.start)) === null ? [options.start] : []
			const offered = new Set([...start, ...used, ...(yield* repositoriesIn(options.start))])
			const agents = yield* here(readAgents)
			return {
				start: options.start,
				folders,
				offered: [...offered].slice(0, OFFERED_MOST),
				tools: [],
				agents: agents.map(shownAgent),
				forBots: agents.flatMap((agent) => (canRunBots(agent) ? [agent.id] : [])).slice(0, 50),
				// the line knows them, from the sessions it runs
				plans: {},
				botFolders: yield* botFolders,
				...((yield* options.browser ?? Effect.succeed(false)) ? { browser: true as const } : {}),
			}
		})

		/** Makes one change. A folder is looked at before it is kept; one that won't do is not. */
		const change = (wanted: ArrangeChange, title: string | null) =>
			Effect.gen(function* () {
				if (wanted._tag === "Defaults") {
					const missing = { _tag: "Defaults", source: null } as const
					const folder = yield* here(folderOf(wanted.project))
					if (!folder || (wanted.repo && !(yield* isCloneOf(folder, wanted.repo)))) {
						return missing
					}
					const fromGit = (...args: ReadonlyArray<string>) =>
						Effect.map(run(folder, ["--no-replace-objects", ...args]), (r) =>
							r.code === 0 ? r.out : "",
						)
					const revision = (yield* fromGit("rev-parse", "--verify", "HEAD")).trim()
					if (!revision) {
						return missing
					}
					const entry = yield* fromGit(
						"ls-tree",
						"-l",
						"--full-tree",
						revision,
						"--",
						".kira/worktree.json",
					)
					const match = /^100(?:644|755) blob ([a-f0-9]+) +([0-9]+)\t/u.exec(entry)
					if (!match?.[1] || Number(match[2]) > 65_536) {
						return missing
					}
					const json = yield* fromGit("cat-file", "blob", match[1])
					const scripts = Option.getOrUndefined(parseScripts(json))
					if (
						!scripts ||
						json.includes("\uFFFD") ||
						(yield* fromGit("rev-parse", "--verify", "HEAD")).trim() !== revision
					) {
						return missing
					}
					return { _tag: "Defaults", source: { folder, revision, scripts } } as const
				}
				if (wanted._tag === "DeleteBotFolder") {
					// one already gone is deleted: its person may ask again after an answer that was lost
					return yield* files
						.remove(join(botFoldersPath(), wanted.bot), { recursive: true, force: true })
						.pipe(
							Effect.as(null),
							Effect.orElseSucceed(() => "not_deleted" as const),
						)
				}
				if (wanted._tag === "Agents") {
					const known = [...(yield* here(readAgents)), ...(yield* Ref.get(takenOut))]
					const next = withWhatIsSet(wanted.agents, known)
					yield* here(writeAgents(next))
					yield* Ref.set(
						takenOut,
						known.filter(
							({ id, env }) => env !== undefined && !next.some((each) => each.id === id),
						),
					)
					return null
				}
				if (wanted._tag === "TestAgent") {
					// what is set for one agent is given to its own command and to no other sent from kira
					const env = (yield* here(readAgents)).find(
						({ id, command }) => id === wanted.agent && command === wanted.command,
					)?.env
					const result = yield* probeAgent(wanted.command, options.start, env)
					return { _tag: "Probe", result } as const
				}
				if (wanted._tag === "Clone") {
					// cloned where this machine keeps what it clones, ~/kira-code/<owner>/<repo>, with the
					// machine's own git: it is the person's machine, so their credentials are theirs to use
					// what git is run on is an address the server sent: only a project's own kind of address,
					// and a place that stays inside the folder clones go in, are ever given to it
					const root = join(homedir(), "kira-code")
					const name = wanted.repo.slice("https://github.com/".length)
					const path = join(root, ...name.split("/"))
					if (!isRepo(wanted.repo) || !path.startsWith(`${root}/`)) {
						return "clone_failed" as const
					}
					// a folder already there is theirs: it is kept if it is that repository, never cloned over
					if (yield* isFolder(path)) {
						if ((yield* faultOf(path)) !== null || !(yield* isCloneOf(path, wanted.repo))) {
							return "other_repo" as const
						}
					} else {
						const cloned = yield* run(homedir(), ["clone", "--", wanted.repo, path])
						if (cloned.code !== 0) {
							return CLONE_NO_ACCESS.test(cloned.err ?? "")
								? ("no_access" as const)
								: ("clone_failed" as const)
						}
					}
					const project = { id: wanted.project, title: title ?? name }
					yield* here(keepFolder(project, path))
					return null
				}
				if (wanted.path === null) {
					yield* here(dropFolder(wanted.project))
					return null
				}
				const path = whole(wanted.path)
				const fault = yield* faultOf(path)
				if (fault !== null) {
					return fault
				}
				// a folder for a project is a clone of its repository, not another project's
				if (wanted.repo !== undefined && !(yield* isCloneOf(path, wanted.repo))) {
					return "other_repo" as const
				}
				yield* here(keepFolder({ id: wanted.project, title: title ?? wanted.project }, path))
				return null
			})

		return {
			/** Reads how this machine is set up, after a change if there is one. */
			arrange: (
				wanted: ArrangeChange | null,
				title: string | null,
			): Effect.Effect<Arranged, never, FileSystem.FileSystem> =>
				Effect.gen(function* () {
					const came = wanted === null ? null : yield* change(wanted, title)
					if (came === null) {
						return { _tag: "Stands", arrangement: yield* read } as const
					}
					return typeof came === "string" ? ({ _tag: "Refused", why: came } as const) : came
				}).pipe(
					Effect.orElseSucceed(() => ({ _tag: "Refused", why: "not_kept" }) as const),
					one.withPermits(1),
				),
			/**
			 * Whether a folder kept for a project is fit to run a session in: it is there, it is a git
			 * repository, and its origin is the project's repository. None when it is.
			 */
			checkFolder: (path: string, repo: string) =>
				Effect.gen(function* () {
					const fault = yield* faultOf(path)
					return fault !== null
						? fault
						: (yield* isCloneOf(path, repo))
							? null
							: ("other_repo" as const)
				}),
			/**
			 * The branches a session of a project can start from here. Origin is asked into refs of
			 * kira's own: what this person's git last heard of origin, and FETCH_HEAD, which a session
			 * starting now reads, stay as they are. A slow origin goes on being asked behind the
			 * answer, so the next one is fresh.
			 */
			branches: (project: string, repo: string): Effect.Effect<StartBranches> =>
				Effect.gen(function* () {
					const folder = yield* cloneOf(project, repo)
					if (folder === undefined) {
						return { _tag: "NoFolder" } as const
					}
					const asked = yield* Effect.forkDetach(
						run(folder, [
							"fetch",
							"--no-tags",
							"--no-write-fetch-head",
							"--prune",
							"--refmap=",
							"origin",
							`+refs/heads/*:${HEARD}*`,
						]),
					)
					const fresh = yield* Fiber.join(asked).pipe(
						Effect.timeoutOption(ORIGIN_WAIT),
						Effect.map(Option.exists(({ code }) => code === 0)),
					)
					const listed = yield* run(folder, [
						"for-each-ref",
						"--sort=-committerdate",
						"--format=%(committerdate:unix) %(refname)",
						HEARD,
						OWN,
						// never asked before, or not reached: what this person's git last heard
						...(fresh ? [] : [REMOTE]),
					])
					return {
						_tag: "Listed",
						branches: branchesIn(listed.code === 0 ? listed.out : "").slice(0, BRANCHES_MOST),
						fresh,
					} as const
				}),
			/**
			 * The conversations its owner had with one of the agents here, in the folder kept for a project.
			 * The agent is started only to be asked, and stopped after.
			 */
			conversations: (
				project: string,
				repo: string,
				agent: string,
			): Effect.Effect<MachineConversations> =>
				Effect.gen(function* () {
					const folder = yield* cloneOf(project, repo)
					if (folder === undefined) {
						return { _tag: "NoFolder" } as const
					}
					const runs = (yield* here(readAgents)).find(({ id }) => id === agent)
					if (runs === undefined) {
						return { _tag: "Failed", why: "That agent isn't set up on this machine." } as const
					}
					const connection = yield* acp.run({ command: runs.command, cwd: folder, env: runs.env })
					const about = yield* connection.initialize
					if (!about.loadSession || !about.listsSessions) {
						return { _tag: "CantList" } as const
					}
					const listed = yield* connection.listSessions(folder, CONVERSATIONS_MOST)
					const at = yield* real(folder)
					// one of another folder can't be opened in this one, whatever the agent made of being asked
					const mine = yield* Effect.filter(listed, ({ sessionId, cwd }) =>
						isConversation(sessionId)
							? Effect.map(real(cwd), (path) => path === at)
							: Effect.succeed(false),
					)
					return {
						_tag: "Listed",
						folder,
						conversations: mine
							.map(({ sessionId, title, updatedAt }) => ({
								id: sessionId,
								title: titleSaid(title),
								at: Option.match(DateTime.make(updatedAt ?? ""), {
									onNone: () => null,
									onSome: DateTime.toEpochMillis,
								}),
							}))
							.toSorted((one, other) => (other.at ?? 0) - (one.at ?? 0))
							.slice(0, CONVERSATIONS_MOST),
					} as const
				}).pipe(
					Effect.scoped,
					Effect.catch((error) =>
						Effect.succeed({ _tag: "Failed", why: error.message.slice(0, 1000) } as const),
					),
				),
			/** The files of a project's repository here whose path holds some letters; none where it has no folder. */
			names: (project: string, repo: string, query: string) =>
				Effect.flatMap(cloneOf(project, repo), (folder) =>
					folder === undefined || !fileQuery(query)
						? Effect.succeed([])
						: namesIn(run, files, folder, query),
				),
			/** The folder kept for a project. Read each time, so one set while this runs is used. */
			folderOf: (project: string) => here(folderOf(project)),
			/** The agents this machine runs: presets the first time, then what its owner set. */
			agentsOf: readAgents,
		}
	})
export type Arranging = Effect.Success<ReturnType<typeof makeArranging>>
