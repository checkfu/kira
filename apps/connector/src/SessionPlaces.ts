import { fileQuery, LEFT_BEHIND_MOST, TRACKED_MOST } from "@kira/wire/Machine"
import type { LeftBehind } from "@kira/wire/Machine"
import { FILES_FOUND_MOST, REPOS_MOST } from "@kira/wire/MachineApi"
import type {
	FilePatch,
	FilesTold,
	FilesWant,
	MachineFork,
	MachineStart,
	ScriptEnd,
	SessionPlace,
	SessionWork,
	Stay,
	TurnTold,
	TurnWant,
} from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import { ChildProcess } from "effect/process"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { stays } from "./Archiving.ts"
import type { Stays } from "./Archiving.ts"
import type { Machine } from "./Machine.ts"
import { paths } from "./Paths.ts"
import { isNameable, makePlaces, NO_FILES, sessionOf, worktreesPath, writeWhole } from "./Places.ts"
import { makeSessionFiles } from "./SessionFiles.ts"
import { turnNotes } from "./TurnNotes.ts"
import { share, turnsAcross, workAcross } from "./TurnsAcross.ts"
import type { RepoTurns } from "./TurnsAcross.ts"

const { join } = paths

/**
 * Where a session works on this machine: in one place (Places.ts), or, where its project has several
 * repositories, in a folder of its own with a worktree of each in it, all on a branch of one name.
 *
 * Each worktree is a place like any other, kept under the session's id and its number (`code_a@1`),
 * and what is safe for one is safe for each. What is one for the session is kept here: which
 * repositories it has, what kira last took of it, and its archive script. A file is named from the
 * session's folder, so its path begins with its repository's: `api/src/a.ts`.
 *
 * A session with one repository has no record here and goes straight to its place.
 */
const Group = Schema.Struct({
	repos: Schema.Array(Schema.Struct({ key: Schema.String, name: Schema.String })),
	/** the name of its folder, where it took that over from the session it goes on from */
	folder: Schema.optional(Schema.String.check(Schema.makeFilter(isNameable))),
	/** the place kira last took for the session */
	said: Schema.NullOr(Schema.String),
	/** what its work changed, as kira last took it */
	worked: Schema.optional(Schema.String),
	/** its work as it was left when its session ended has been read */
	settled: Schema.optional(Schema.Literal("read")),
	/** how its project's archive script went, run since it was archived */
	script: Schema.optional(Schema.String),
})
type Group = typeof Group.Type
type Member = Group["repos"][number]
const readGroup = Schema.decodeUnknownOption(Schema.fromJsonString(Group))

/** One repository a session is to have: its name in the session's folder, and this machine's folder of it. */
export interface RepoStart {
	readonly name: string
	readonly folder: string
	readonly start: MachineStart
}

const RECORD = ".repos"
/** A repository's name, which becomes a folder's and begins the names of its files. Checked here again, whatever kira checked. */
const REPO_NAME = /^(?!\.{1,2}$)(?!\.git$)[A-Za-z0-9._-]{1,200}$/iu
const areNameable = (names: ReadonlyArray<string>) =>
	names.length > 1 &&
	names.length <= REPOS_MOST &&
	names.every((name) => REPO_NAME.test(name)) &&
	// a disk may take two names that differ in capitals for one
	new Set(names.map((name) => name.toLowerCase())).size === names.length
const isAlone = (key: string) => !key.includes("@")
/** What a file browser leaves in any folder it was opened on. */
const NOTHING_OF_ANYONES = ".DS_Store"

const recordPath = (session: string) => join(worktreesPath(), `${session}${RECORD}`)
const folderOf = (session: string, { folder }: Pick<Group, "folder">) =>
	join(worktreesPath(), folder ?? session)

/** Which repository a path from the session's folder is in, and where in it. */
const within = ({ repos }: Group, path: string) => {
	const repo = repos.find(({ name }) => path.startsWith(`${name}/`))
	return repo === undefined ? undefined : { ...repo, path: path.slice(repo.name.length + 1) }
}

const groupFor = (session: string, repos: ReadonlyArray<{ readonly name: string }>): Group => ({
	repos: repos.map(({ name }, at) => ({ key: `${session}@${at + 1}`, name })),
	said: null,
})

export const makeSessionPlaces = (machine: Machine) => {
	const { files, spawner } = machine
	const places = makePlaces(machine)
	const readFiles = makeSessionFiles(machine.git, files)

	const groupOf = (session: string): Effect.Effect<Group | undefined> =>
		isNameable(session)
			? Effect.map(Effect.option(files.readFileString(recordPath(session))), (stored) =>
					Option.getOrUndefined(Option.flatMap(stored, readGroup)),
				)
			: Effect.undefined
	const write = (session: string, group: Group) =>
		writeWhole(files, recordPath(session), `${JSON.stringify(group, null, "\t")}\n`)
	const drop = (session: string) =>
		Effect.ignore(files.remove(recordPath(session), { force: true }))
	/** The sessions with several, each with its record. */
	const groups = Effect.gen(function* () {
		const names = yield* Effect.orElseSucceed(
			files.readDirectory(worktreesPath()),
			(): Array<string> => [],
		)
		const found: Array<{ readonly session: string; readonly group: Group }> = []
		for (const name of names) {
			const session = name.slice(0, -RECORD.length)
			const group = name.endsWith(RECORD) ? yield* groupOf(session) : undefined
			if (group !== undefined) {
				found.push({ session, group })
			}
		}
		return found
	})

	/** What stands in the session's folder beside its repositories: in none of them, so in no save. */
	const loose = (session: string, group: Group) =>
		Effect.map(
			Effect.orElseSucceed(files.readDirectory(folderOf(session, group)), (): Array<string> => []),
			(names) =>
				names.filter(
					(name) => name !== NOTHING_OF_ANYONES && !group.repos.some((repo) => repo.name === name),
				),
		)

	/** Removes the session's folder once nothing is in it: `rmdir`, which removes no folder that holds anything. */
	const removeEmpty = (session: string, group: Group) =>
		Effect.gen(function* () {
			const folder = folderOf(session, group)
			const names = yield* files.readDirectory(folder)
			if (names.some((name) => name !== NOTHING_OF_ANYONES)) {
				return
			}
			yield* files.remove(join(folder, NOTHING_OF_ANYONES), { force: true })
			yield* Effect.scoped(
				Effect.flatMap(
					spawner.spawn(ChildProcess.make("rmdir", [folder], { stdin: "ignore" })),
					(child) => child.exitCode,
				),
			)
		}).pipe(Effect.ignore, Effect.andThen(loose(session, group)))

	/** Where the session works, told from where each of its worktrees is; nothing once none is kept. */
	const placeOf = (session: string, group: Group): Effect.Effect<SessionPlace | undefined> =>
		Effect.gen(function* () {
			const each = (yield* Effect.forEach(group.repos, ({ key, name }) =>
				Effect.map(places.place(key), (place) => (place === undefined ? [] : [{ name, place }])),
			)).flat()
			const [first] = each
			if (first === undefined) {
				return undefined
			}
			const script = group.script === undefined ? {} : { script: group.script }
			const why = each.flatMap(({ place }) =>
				place._tag !== "Folder" && place.stays !== undefined ? [place.stays] : [],
			)[0]
			const there = each.flatMap(({ place }) => (place._tag === "Worktree" ? [place] : []))
			const [one] = there
			if (one === undefined) {
				const cleared = each.flatMap(({ place }) => (place._tag === "Cleared" ? [place] : []))
				const saved = cleared.filter((place) => place.saved === true)
				const left: Stay | undefined =
					(yield* loose(session, group)).length > 0 ? "loose_files" : undefined
				const said = why ?? left
				return {
					_tag: "Cleared",
					branch: (saved[0] ?? cleared[0])?.branch ?? "",
					...(saved.length === 0 ? {} : { saved: true as const }),
					...(saved.length > 0 && saved.every(({ dropped }) => dropped === true)
						? { dropped: true as const }
						: {}),
					...(said === undefined ? {} : { stays: said }),
					...script,
				}
			}
			const sizes = there.flatMap(({ size }) => (size === undefined ? [] : [size]))
			const fellBack = there.find((place) => place.fellBack !== undefined)?.fellBack
			return {
				_tag: "Worktree",
				path: folderOf(session, group),
				branch: one.branch,
				base: one.base,
				...(sizes.length === there.length
					? { size: sizes.reduce((sum, size) => sum + size, 0) }
					: {}),
				...(fellBack === undefined ? {} : { fellBack }),
				...(why === undefined ? {} : { stays: why }),
				...script,
				repos: each.map(({ name, place }) => ({
					name,
					...(place._tag === "Worktree"
						? {
								branch: place.branch,
								...(place.folders === undefined ? {} : { folders: place.folders }),
								...(place.fellBack === undefined ? {} : { fellBack: place.fellBack }),
							}
						: {}),
					...(place._tag === "Cleared" && place.saved === true ? { saved: true as const } : {}),
					...(place._tag !== "Folder" && place.stays !== undefined ? { stays: place.stays } : {}),
				})),
			}
		})

	/** Whether any of a session's worktrees may still be worked in. */
	const isOpen = ({ repos }: Group) =>
		Effect.map(places.open, (open) => repos.some(({ key }) => open.includes(key)))

	const workOf = ({ repos }: Group): Effect.Effect<SessionWork | undefined> =>
		Effect.gen(function* () {
			const works: Array<{ readonly name: string; readonly work: SessionWork }> = []
			for (const { key, name } of repos) {
				const work = yield* places.work(key)
				if (work === undefined) {
					return undefined
				}
				works.push({ name, work })
			}
			return workAcross(works)
		})

	/** Makes a place for each, or none: what was made for the ones before one that could not be goes again. */
	const making = (
		session: string,
		asked: Group,
		make: (member: Member, at: string) => Effect.Effect<{ readonly note?: string } | undefined>,
	) =>
		Effect.gen(function* () {
			const before = yield* groupOf(session)
			const group = before ?? asked
			if (before === undefined) {
				// first, so one cut off on the way is found again by its session
				yield* write(session, group)
				if ((yield* groupOf(session)) === undefined) {
					return { _tag: "Unmade", name: group.repos[0]?.name ?? "" } as const
				}
			}
			const made: Array<string> = []
			const notes: Array<string> = []
			for (const member of group.repos) {
				const held = yield* places.place(member.key)
				const one = yield* make(member, join(folderOf(session, group), member.name))
				if (one === undefined) {
					// made just now, and nobody's yet
					const left = (yield* Effect.forEach(made, (key) => places.forget(key))).flat()
					yield* removeEmpty(session, group)
					// what could not go is still found through it
					yield* before === undefined && left.length === 0 ? drop(session) : Effect.void
					return { _tag: "Unmade", name: member.name } as const
				}
				if (held === undefined) {
					made.push(member.key)
				}
				if (one.note !== undefined) {
					notes.push(`${member.name}: ${one.note}`)
				}
			}
			const place = yield* placeOf(session, group)
			return place === undefined
				? ({ _tag: "Unmade", name: group.repos[0]?.name ?? "" } as const)
				: ({
						_tag: "Made",
						place,
						cwd: folderOf(session, group),
						...(notes.length === 0 ? {} : { note: notes.join(" ") }),
					} as const)
		})

	return {
		house: places.house,

		/**
		 * The place for a session with several repositories: a folder of its own with a worktree of each,
		 * or the name of the one that could not be made. It is never housed in a person's own folder.
		 */
		houseEach: (session: string, repos: ReadonlyArray<RepoStart>) =>
			isNameable(session) && areNameable(repos.map(({ name }) => name))
				? making(session, groupFor(session, repos), ({ key, name }, at) =>
						Effect.gen(function* () {
							const repo = repos.find((each) => each.name === name)
							const housed =
								repo === undefined
									? undefined
									: yield* places
											.house(key, repo.folder, repo.start, at)
											.pipe(Effect.catchTag("NotHoused", () => Effect.succeed(undefined)))
							return housed?.place._tag === "Worktree" ? housed : undefined
						}),
					)
				: Effect.succeed({ _tag: "Unmade", name: repos[0]?.name ?? "" } as const),

		/** The place for a session made from a turn of another: each of that one's repositories as it was then. */
		fork: (session: string, { session: from, next }: Pick<MachineFork, "session" | "next">) =>
			Effect.gen(function* () {
				const first = yield* groupOf(from)
				if (first === undefined) {
					return yield* places.fork(session, { session: from, next })
				}
				if (!isNameable(session)) {
					return undefined
				}
				const made = yield* making(session, groupFor(session, first.repos), ({ key, name }, at) =>
					Effect.gen(function* () {
						const its = first.repos.find((each) => each.name === name)
						const place =
							its === undefined
								? undefined
								: yield* places.fork(key, { session: its.key, next }, at)
						return place === undefined ? undefined : {}
					}),
				)
				return made._tag === "Made" ? { place: made.place, cwd: made.cwd } : undefined
			}),

		/**
		 * The place for a session that goes on from another on this machine: that one's own folder, with
		 * each of its worktrees and branches as they are, or none of them (see `takeUp` in Places.ts).
		 */
		takeUp: (session: string, from: string) =>
			Effect.gen(function* () {
				const first = yield* groupOf(from)
				const before = yield* groupOf(session)
				if (before !== undefined && before.folder === undefined) {
					// it has a folder of its own already: there was none to take over
					return "none" as const
				}
				if (before === undefined && (first === undefined || !isNameable(session))) {
					return first === undefined ? yield* places.takeUp(session, from) : ("none" as const)
				}
				if (before === undefined && first !== undefined) {
					const stand = yield* Effect.forEach(first.repos, ({ key }) => places.standing(key))
					if (stand.some((one) => one !== "there")) {
						return stand.every((one) => one === "none") ? ("none" as const) : ("gone" as const)
					}
				}
				const group = before ?? {
					...groupFor(session, first?.repos ?? []),
					folder: first?.folder ?? from,
				}
				// first, so one cut off on the way is gone on with by its session
				yield* before === undefined ? write(session, group) : Effect.void
				if ((yield* groupOf(session)) === undefined) {
					return "gone" as const
				}
				for (const [at, { key }] of group.repos.entries()) {
					const taken = yield* places.takeUp(key, `${from}@${at + 1}`)
					if (typeof taken === "string") {
						return "gone" as const
					}
				}
				yield* drop(from)
				const place = yield* placeOf(session, group)
				return place === undefined ? ("gone" as const) : { place, cwd: folderOf(session, group) }
			}),

		/**
		 * The worktree made for a session, as its scripts are told of it, with a way to copy in the files
		 * git ignores. Of one with several, the first is said as the only one always was, and each by name.
		 */
		made: (session: string) =>
			Effect.gen(function* () {
				const group = yield* groupOf(session)
				if (group === undefined) {
					const alone = yield* places.made(session)
					return alone === undefined ? undefined : { env: placeEnv(alone, []), copy: alone.copy }
				}
				const each = (yield* Effect.forEach(group.repos, ({ key, name }) =>
					Effect.map(places.made(key), (made) => (made === undefined ? [] : [{ name, made }])),
				)).flat()
				const [first] = each
				return first === undefined
					? undefined
					: {
							env: placeEnv(
								first.made,
								each.map(({ name, made }) => ({ name, path: made.path })),
							),
							copy: (names: string | null) =>
								Effect.map(
									Effect.forEach(each, ({ name, made }) =>
										Effect.map(made.copy(names), (copied) =>
											copied.map((path) => `${name}/${path}`),
										),
									),
									(all) => all.flat(),
								),
						}
			}),

		/**
		 * Where a session's branch is, to land it from: the first of several, or the one named.
		 */
		landing: (session: string, review = false, repo?: string) =>
			Effect.gen(function* () {
				const group = yield* groupOf(session)
				if (group === undefined) {
					return yield* places.landing(session, review)
				}
				const its =
					repo === undefined ? group.repos[0] : group.repos.find(({ name }) => name === repo)
				return its === undefined ? undefined : yield* places.landing(its.key, review)
			}),

		/** Each of a session's worktrees that can be landed from: one put away already is left out. */
		landings: (session: string) =>
			Effect.gen(function* () {
				const keys = (yield* groupOf(session))?.repos.map(({ key }) => key) ?? [session]
				const each = yield* Effect.forEach(keys, (key) => places.landing(key))
				return each.filter((at) => at !== undefined)
			}),

		/** The sessions whose worktrees may still be worked in. */
		open: Effect.map(places.open, (keys) => [...new Set(keys.map(sessionOf))]),

		/**
		 * A session's agent is over: its worktrees are removed with their branches if all of them were left
		 * as they were found, and all are kept otherwise.
		 */
		settle: (session: string): Effect.Effect<SessionPlace | undefined> =>
			Effect.gen(function* () {
				const group = yield* groupOf(session)
				if (group === undefined) {
					return yield* places.settle(session)
				}
				const untouched =
					(yield* loose(session, group)).length === 0 &&
					(yield* Effect.forEach(group.repos, ({ key }) => places.isUntouched(key))).every(Boolean)
				yield* Effect.forEach(group.repos, ({ key }) => places.settle(key, !untouched), {
					discard: true,
				})
				if (untouched) {
					yield* removeEmpty(session, group)
				}
				return yield* placeOf(session, group)
			}),

		putAway: (session: string, deleteBranch = false) =>
			Effect.gen(function* () {
				const group = yield* groupOf(session)
				if (group === undefined) {
					return yield* places.putAway(session, deleteBranch)
				}
				let stayed: Stays | undefined
				let went = false
				for (const { key } of group.repos) {
					const came = yield* places.putAway(key, deleteBranch)
					went ||= came !== undefined
					if (came !== undefined && "why" in came) {
						stayed ??= came
					}
				}
				if (stayed !== undefined) {
					return stayed
				}
				// the rest of its folder is in no repository, so in nothing that was saved: it stays
				const left = yield* removeEmpty(session, group)
				if (left.length > 0) {
					return stays("loose_files")
				}
				return went ? yield* placeOf(session, group) : undefined
			}),

		/** Where an archived session's script is to run before its worktrees are put away; nothing once it ran. */
		scripting: (session: string) =>
			Effect.gen(function* () {
				const group = yield* groupOf(session)
				if (group === undefined) {
					return yield* places.scripting(session)
				}
				// as with one: not once any of its work was saved
				const begun =
					group.script !== undefined ||
					(yield* places.away).some((key) => sessionOf(key) === session)
				const [run] = begun
					? []
					: (yield* Effect.forEach(group.repos, ({ key }) => places.scripting(key))).flatMap(
							(each) => (each === undefined ? [] : [each]),
						)
				return run === undefined
					? undefined
					: {
							...run,
							cwd: folderOf(session, group),
							output: join(worktreesPath(), `${session}.archive.log`),
							env: {
								...run.env,
								KIRA_SESSION: session,
								...reposEnv(
									group.repos.map(({ name }) => ({
										name,
										path: join(folderOf(session, group), name),
									})),
								),
							},
						}
			}),

		/** Writes down how a session's archive script went. */
		scripted: (session: string, script: ScriptEnd) =>
			Effect.gen(function* () {
				const group = yield* groupOf(session)
				yield* group === undefined
					? places.scripted(session, script)
					: write(session, { ...group, script })
			}),

		restore: (session: string) =>
			Effect.gen(function* () {
				const group = yield* groupOf(session)
				if (group === undefined) {
					return yield* places.restore(session)
				}
				const { script: _, ...rest } = group
				let stayed: Stays | undefined
				let back = false
				let whole = true
				for (const { key } of group.repos) {
					const came = yield* places.restore(key)
					if (came !== undefined && "why" in came) {
						stayed ??= came
					} else if (came !== undefined) {
						back = true
						whole &&= came.whole
					}
				}
				yield* write(session, rest)
				if (!back) {
					return stayed
				}
				const place = yield* placeOf(session, rest)
				return place === undefined
					? undefined
					: ({ _tag: "Back", place, whole: whole && stayed === undefined } as const)
			}),

		measure: places.measure,

		/** The sessions that are put away, or were about to be. */
		away: Effect.gen(function* () {
			const keys = yield* places.away
			const scripted = (yield* groups).flatMap(({ session, group }) =>
				group.script === undefined ? [] : [session],
			)
			return [...new Set([...keys.map(sessionOf), ...scripted])]
		}),

		names: (session: string, query: string) =>
			Effect.gen(function* () {
				const group = yield* groupOf(session)
				if (group === undefined) {
					return yield* places.names(session, query)
				}
				if (!fileQuery(query)) {
					return []
				}
				const each = yield* Effect.forEach(group.repos, ({ key, name }) =>
					Effect.map(
						places.names(key, query.startsWith(`${name}/`) ? query.slice(name.length + 1) : query),
						(found) => found.map((path) => `${name}/${path}`),
					),
				)
				return share(each, TRACKED_MOST).flat()
			}),

		/** One file a session's work changed, read now for its person. */
		patch: (session: string, path: string): Effect.Effect<FilePatch> =>
			Effect.gen(function* () {
				const group = yield* groupOf(session)
				if (group === undefined) {
					return yield* places.patch(session, path)
				}
				const at = within(group, path)
				return at === undefined
					? { _tag: "Failed", why: "That is not a file in one of its repositories." }
					: yield* places.patch(at.key, at.path)
			}),

		/**
		 * A deleted session's leftovers go from this machine. Answers what stayed, for its person to let
		 * go; its record stays while anything did, so the next ask goes on from there.
		 */
		forget: (session: string): Effect.Effect<ReadonlyArray<LeftBehind>> =>
			Effect.gen(function* () {
				const group = yield* groupOf(session)
				if (group === undefined) {
					return isNameable(session) ? yield* places.forget(session) : []
				}
				const folder = folderOf(session, group)
				// a session that goes on from it has its folder, or was cut off taking it over: what is in
				// there is that one's work now, so no more than what is written down of this one goes
				if (
					(yield* groups).some(
						(other) => other.session !== session && folderOf(other.session, other.group) === folder,
					)
				) {
					yield* Effect.forEach(group.repos, ({ key }) => places.dropHandedOn(key), {
						discard: true,
					})
					yield* drop(session)
					return []
				}
				const left = (yield* Effect.forEach(group.repos, ({ key }) => places.forget(key))).flat()
				if (left.length > 0) {
					return left.slice(0, LEFT_BEHIND_MOST)
				}
				yield* Effect.ignore(files.remove(folder, { recursive: true, force: true }))
				if (yield* Effect.orElseSucceed(files.exists(folder), () => true)) {
					return [{ _tag: "Folder", path: folder }]
				}
				yield* Effect.ignore(
					files.remove(join(worktreesPath(), `${session}.archive.log`), { force: true }),
				)
				yield* drop(session)
				return []
			}),

		/** Answers what its owner asks of a session's turns: of several repositories, of all of them as one. */
		turns: (session: string, want: TurnWant): Effect.Effect<TurnTold> =>
			Effect.gen(function* () {
				const group = yield* groupOf(session)
				if (group === undefined) {
					return yield* places.turns(session, want)
				}
				const repos: Array<RepoTurns> = []
				for (const { key, name } of group.repos) {
					const its = yield* places.turnsIn(key)
					if (its === undefined) {
						return { _tag: "Not", why: "no_worktree" }
					}
					repos.push({ name, ...its })
				}
				return yield* turnsAcross(repos, want)
			}),

		/** Reads the files of a session for its owner, as they are now, or writes one. */
		files: (session: string, want: FilesWant): Effect.Effect<FilesTold> =>
			Effect.gen(function* () {
				const group = yield* groupOf(session)
				if (group === undefined) {
					return yield* places.files(session, want)
				}
				if (!(yield* Effect.orElseSucceed(files.exists(folderOf(session, group)), () => false))) {
					return { _tag: "Not", why: NO_FILES }
				}
				if (want._tag !== "Find") {
					return yield* readFiles(folderOf(session, group), want, (name) => {
						const at = within(group, name)
						return at === undefined
							? Effect.fail("in_none" as const)
							: places.edited(at.key, at.path)
					})
				}
				const found: Array<Extract<FilesTold, { _tag: "Find" }>["found"]> = []
				for (const { key, name } of group.repos) {
					const told = yield* places.files(key, want)
					if (told._tag === "Not" && told.why === NO_FILES) {
						// its own worktree is gone, and another's is not
						continue
					}
					if (told._tag !== "Find") {
						return told
					}
					found.push({
						...told.found,
						matches: told.found.matches.map((match) => ({
							...match,
							path: `/${name}${match.path}`,
						})),
					})
				}
				const all = found.flatMap(({ matches }) => matches)
				return {
					_tag: "Find",
					found: {
						matches: share(
							found.map(({ matches }) => matches),
							FILES_FOUND_MOST,
						).flat(),
						truncated: all.length > FILES_FOUND_MOST || found.some(({ truncated }) => truncated),
					},
				}
			}),

		/**
		 * A turn of a session's agent begins with the message at `said`: the files of each repository are
		 * kept as they are before it, all under one number. Answers what its agent is to be told.
		 */
		turnBegins: (session: string, said: number): Effect.Effect<ReadonlyArray<string>> =>
			Effect.gen(function* () {
				const group = yield* groupOf(session)
				if (group === undefined) {
					return turnNotes(yield* places.turnBegins(session, said))
				}
				const last = yield* Effect.forEach(group.repos, ({ key }) => places.lastTurn(key))
				const number = Math.max(...last) + 1
				const each = yield* Effect.forEach(group.repos, ({ key, name }) =>
					Effect.map(places.turnBegins(key, said, number), (came) => ({ name, ...came })),
				)
				return turnNotes({
					putBack: each.some(({ putBack }) => putBack),
					edited: each.flatMap(({ name, edited }) => edited.map((path) => `${name}/${path}`)),
					commits: each.flatMap(({ name, commits }) =>
						commits.map((commit) => ({ ...commit, name: `${name} ${commit.name}` })),
					),
				})
			}),

		/** The sessions whose work kira has not taken as it now is, each with its work. */
		unworked: (only: (session: string) => boolean = () => true) =>
			Effect.gen(function* () {
				const unworked: Array<{ readonly session: string; readonly work: SessionWork }> = [
					...(yield* places.unworked((key) => isAlone(key) && only(key))),
				]
				for (const { session, group } of yield* groups) {
					const open = yield* isOpen(group)
					if (!only(session) || (!open && group.settled === "read")) {
						continue
					}
					const work = yield* workOf(group)
					if (work !== undefined && JSON.stringify(work) !== group.worked) {
						unworked.push({ session, work })
					} else if (work !== undefined && !open) {
						yield* write(session, { ...group, settled: "read" })
					}
				}
				return unworked
			}),

		/** kira took what a session's work changed, or will never take it: it is not said again as it is. */
		worked: (session: string, work: SessionWork) =>
			Effect.gen(function* () {
				const group = yield* groupOf(session)
				if (group === undefined) {
					return yield* places.worked(session, work)
				}
				yield* write(session, {
					...group,
					worked: JSON.stringify(work),
					...((yield* isOpen(group)) ? {} : { settled: "read" as const }),
				})
			}),

		/** The places kira has not taken yet, each with its session. */
		unsaid: Effect.gen(function* () {
			const unsaid = (yield* places.unsaid).filter(({ session }) => isAlone(session))
			for (const { session, group } of yield* groups) {
				const place = yield* placeOf(session, group)
				if (place !== undefined && group.said !== JSON.stringify(place)) {
					unsaid.push({ session, place })
				}
			}
			return unsaid
		}),

		/** kira took a session's place, or will never take it: it is not said again. */
		said: (session: string, place: SessionPlace) =>
			Effect.gen(function* () {
				const group = yield* groupOf(session)
				if (group === undefined) {
					return yield* places.said(session, place)
				}
				yield* write(session, { ...group, said: JSON.stringify(place) })
				const now = yield* placeOf(session, group)
				// nothing is left of a cleared one once kira knows
				if (now?._tag === "Cleared" && now.saved !== true && now.stays === undefined) {
					yield* Effect.forEach(group.repos, ({ key }) => places.said(key, place), {
						discard: true,
					})
					yield* drop(session)
				}
			}),
	}
}

/**
 * Each repository's folder by its name: `KIRA_REPO_API` for `api`. Of two names that come to one, as
 * `my-app` and `my_app` do, the later is numbered: `KIRA_REPO_MY_APP_2`.
 */
const reposEnv = (repos: ReadonlyArray<{ readonly name: string; readonly path: string }>) => {
	const env: Record<string, string> = {}
	for (const { name, path } of repos) {
		const wanted = `KIRA_REPO_${name.toUpperCase().replaceAll(/[^A-Z0-9]/gu, "_")}`
		let own = wanted
		for (let at = 2; own in env; at += 1) {
			own = `${wanted}_${at}`
		}
		env[own] = path
	}
	return env
}

/** Variables by name: a session's own, and one for each of its repositories. */
interface PlaceVariables {
	readonly [name: string]: string
}

/** What a script run in a session's folder is told of it. */
const placeEnv = (
	first: {
		readonly path: string
		readonly root: string
		readonly branch: string
		readonly base: string
	},
	repos: ReadonlyArray<{ readonly name: string; readonly path: string }>,
): PlaceVariables => ({
	KIRA_WORKTREE: first.path,
	KIRA_ROOT: first.root,
	KIRA_BRANCH: first.branch,
	KIRA_BASE: first.base,
	...reposEnv(repos),
})

export type SessionPlaces = ReturnType<typeof makeSessionPlaces>
