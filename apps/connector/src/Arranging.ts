import { OFFERED_MOST } from "@kira/wire/MachineApi"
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
import * as Semaphore from "effect/Semaphore"
import { homedir } from "node:os"
import { PATH_DELIMITER, paths } from "./Paths.ts"
import { dropFolder, folderOf, keepFolder, keptFolders } from "./Folders.ts"
import { readAgents, writeAgents } from "./Agents.ts"
import { makeAcp, probeWith, type ProbeResult } from "./Acp.ts"
import type { FoldersError } from "./Folders.ts"
import { keepCommand, keptCommand, readCommand } from "./Command.ts"
import { keepModel, keptModels, readModels } from "./Models.ts"
import { makeGit } from "./Machine.ts"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import type { Git } from "./Places.ts"

const { join, resolve } = paths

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
		const spawner = yield* ChildProcessSpawner
		const acp = yield* makeAcp
		const probeAgent = (
			command: string,
			cwd: string,
		): Effect.Effect<string | null, never, FileSystem.FileSystem> =>
			probeWith(acp)(command, cwd).pipe(
				Effect.map(probeWords),
				Effect.catch(() => Effect.succeed("It could not be tested just now. Try again.")),
			)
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
					const probe = yield* probeAgent(wanted.command, options.start)
					return probe === null ? ("not_kept" as const) : ({ _tag: "Probe", words: probe } as const)
				}
				if (wanted._tag === "Clone") {
					// cloned where this machine keeps its folders, with the machine's own git:
					// it is the person's machine, so their credentials are theirs to use
					const name = wanted.repo.slice("https://github.com/".length).replace(/\.git$/u, "")
					const path = `${options.start}/${name.split("/").pop()}`
					const cloned = yield* run(options.start, ["clone", wanted.repo, path])
					if (cloned !== null) {
						return "clone_failed" as const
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
				if (fault === null) {
					yield* here(keepFolder({ id: wanted.project, title: title ?? wanted.project }, path))
				}
				return fault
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
/** What testing an agent's command learned, in words for the person. */
const probeWords = (said: ProbeResult): string => {
	switch (said._tag) {
		case "Works":
			return `It speaks the protocol: ${said.name ?? "unnamed"}${said.version === null ? "" : ` ${said.version}`}${said.loadSession ? ", and can pick a session back up" : ""}.`
		case "NotInstalled":
			return "It is not installed on this machine, or the connector cannot find it."
		case "NotAcp":
			return "It started, but it is not speaking the agent protocol. Look for an acp mode in its own docs."
		case "SignInFirst":
			return `It wants a sign-in first: ${said.detail}`
		default:
			return said.detail !== "" ? said.detail : "It never answered."
	}
}

export type Arranging = Effect.Success<ReturnType<typeof makeArranging>>
