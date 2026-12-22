import { OFFERED_MOST, Repo, WorktreeScripts } from "@kira/wire/MachineApi"
import type {
	ArrangeChange,
	Arranged,
	ArrangedFolder,
	ArrangedTool,
	Arrangement,
	FolderFault,
	NamedTool,
} from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Semaphore from "effect/Semaphore"
import { homedir } from "node:os"
import { PATH_DELIMITER, paths } from "./Paths.ts"
import { dropFolder, folderOf, keepFolder, keptFolders } from "./Folders.ts"
import { readAgents, writeAgents } from "./Agents.ts"
import { makeAcp, probeWith } from "./Acp.ts"
import type { FoldersError } from "./Folders.ts"
import { keepCommand, keptCommand, readCommand } from "./Command.ts"
import { keepModel, keptModels, readModels } from "./Models.ts"
import { makeGit } from "./Machine.ts"
import { repoOfAddress } from "./Origin.ts"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import type { Git } from "./Places.ts"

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
 * start in, and the model each tool starts on. The files here are the truth (Folders.ts, Models.ts);
 * kira asks, and keeps nothing.
 *
 * What it tells of the disk is little. A folder its owner names is looked at for two things: that it
 * is there, and that git says it is in a repository. The ones offered are repositories already in
 * use and those right inside the folder sessions start in, by their paths. What a folder holds is
 * never said.
 */

/** Each tool's program, looked for to say whether it is on this machine. */
const PROGRAMS: ReadonlyArray<readonly [NamedTool, string]> = [
	["claude-code", "claude"],
	["codex", "codex"],
]

/** A folder as its owner wrote it, whole: "~" is their home. */
const whole = (path: string) =>
	resolve(path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : path)

export interface ArrangingOptions {
	/** the folder every other session starts in */
	readonly start: string
	/** the models this connector was started with */
	readonly usual: Partial<Record<NamedTool, string>>
	/** where programs are looked for; this program's own PATH when left out */
	readonly path?: string
	readonly run?: Git
}

export const makeArranging = (options: ArrangingOptions) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const run = options.run ?? makeGit(yield* ChildProcessSpawner)
		const acp = yield* makeAcp
		const probeAgent = probeWith(acp)
		/** one change at a time: each reads the file it writes */
		const one = yield* Semaphore.make(1)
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

		const isInstalled = (program: string) =>
			Effect.map(
				Effect.forEach(
					(options.path ?? process.env["PATH"] ?? "").split(PATH_DELIMITER),
					(folder) =>
						folder === ""
							? Effect.succeed(false)
							: Effect.orElseSucceed(files.exists(join(folder, program)), () => false),
				),
				(found) => found.includes(true),
			)

		const read: Effect.Effect<Arrangement, FoldersError> = Effect.gen(function* () {
			const kept = yield* here(keptFolders)
			const models = yield* here(keptModels)
			const command = yield* here(keptCommand)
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
			const tools = yield* Effect.forEach(PROGRAMS, ([tool, program]) =>
				Effect.map(isInstalled(program), (installed): ArrangedTool => ({
					tool,
					installed,
					model: models[tool] ?? null,
					usual: options.usual[tool] ?? null,
					command: null,
				})),
			)
			// the tool of its owner's own: there where they have set its command line
			const other: ArrangedTool = {
				tool: "other",
				installed: command !== null,
				model: null,
				usual: null,
				command,
			}
			return {
				start: options.start,
				folders,
				offered: [...offered].slice(0, OFFERED_MOST),
				tools: [...tools, other],
				agents: yield* readAgents.pipe(Effect.provideService(FileSystem.FileSystem, files)),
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
				if (wanted._tag === "Model") {
					yield* here(keepModel(wanted.tool, wanted.model))
					return null
				}
				if (wanted._tag === "Command") {
					yield* here(keepCommand(wanted.command))
					return null
				}
				if (wanted._tag === "Agents") {
					yield* writeAgents(wanted.agents)
					return null
				}
				if (wanted._tag === "TestAgent") {
					const result = yield* probeAgent(wanted.command, options.start)
					return { _tag: "Probe", result } as const
				}
				if (wanted._tag === "Clone") {
					// cloned where this machine keeps what it clones, ~/kira-code/<owner>/<repo>, with the
					// machine's own git: it is the person's machine, so their credentials are theirs to use
					// what git is run on is an address the server sent: only a workspace's own kind of address,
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
				// a folder for a workspace is a clone of its repository, not another project's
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
			 * Whether a folder kept for a workspace is fit to run a session in: it is there, it is a git
			 * repository, and its origin is the workspace's repository. None when it is.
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
			/** The folder kept for a project. Read each time, so one set while this runs is used. */
			folderOf: (project: string) => here(folderOf(project)),
			/** The model a tool starts on: the one set, else the one this connector was started with. */
			modelOf: (tool: NamedTool) =>
				Effect.map(here(readModels), (models) => models[tool] ?? options.usual[tool]),
			/** The command line its owner set for the tool of their own; none until they do. Read each time. */
			commandOf: here(readCommand),
			/** The agents this machine runs: presets the first time, then what its owner set. */
			agentsOf: readAgents,
		}
	})
export type Arranging = Effect.Success<ReturnType<typeof makeArranging>>
