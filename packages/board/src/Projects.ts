import { Effect, Schema } from "effect"
import { isCloudText } from "./CloudEnvironment.ts"
import { TAKEN_ALONG } from "./Records.ts"
import type { RecordType, Records } from "./Records.ts"
import { personOnly } from "./People.ts"
import { MergeMethod } from "./PullMerge.ts"
import { ReviewLooks } from "./CodeReviews.ts"
import { refusal } from "./Refused.ts"
import { PromptsText } from "./SavedPrompts.ts"
import { RefName as BaseBranch } from "./SessionBase.ts"
import { MoreRepos } from "./ProjectRepos.ts"
import type { SessionRepo } from "./ProjectRepos.ts"
import type { ScriptReview } from "./MachineArranging.ts"
import { CheckoutPaths, CopyFiles, SetupScript } from "./SetupWords.ts"
import { CodeEffort, SpendLimit } from "./SpendLimits.ts"
import { any, Flag, rows, Value, whereAll } from "./Sql.ts"
import type { Bind, Sql } from "./Sql.ts"
import { containing } from "./Issues.ts"
import { Day, Description, Email, Id, Priority, Title } from "./Values.ts"
import type { Actor, Page } from "./Values.ts"

/**
 * An issue's `status_rank` (Tables.ts), which a project's index of issues holds and its status is not
 * in: done, and the first of those that are not counted, canceled and duplicate.
 */
const RANK_DONE = 5
const RANK_CANCELED = 6

export const ProjectStatus = Schema.Literals([
	"backlog",
	"planned",
	"started",
	"paused",
	"completed",
	"canceled",
])
export type ProjectStatus = typeof ProjectStatus.Type

import { toolServersIn, ToolServersText } from "./ToolServers.ts"
import { Repo } from "./RepoAddress.ts"
export { Repo }

/** A repository as people say it: its owner and its name. */
export const repoName = (repo: string): string => repo.slice("https://github.com/".length)

/** Where the agents' host clones a project's repository: /workspace/<name>. */
export const cloneRoot = (repo: string): string =>
	`/workspace/${repoName(repo).split("/")[1] ?? ""}`

/**
 * Where the files of a session on the agents' host are told from: its repository, or the workspace,
 * for one with none, and for one with several, each in a folder of its own there.
 */
export const workRoot = (
	repo: string | null,
	session: { readonly repos?: ReadonlyArray<SessionRepo> },
): string => (repo === null || session.repos !== undefined ? "/workspace" : cloneRoot(repo))

/** Normalize a pasted GitHub clone address or repository page before validating it. */
export const repoFrom = (typed: string): Repo | undefined => {
	const match =
		/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:)([^/?#]+\/[^/?#]+)/iu.exec(
			typed.trim(),
		)
	const path = match?.[1]
	if (path === undefined) {
		return undefined
	}
	const address = "https://github.com/" + path.replace(/\.git$/u, "")
	return Schema.is(Repo)(address) ? address : undefined
}

/** Something the agents' host names, such as an environment or a vault: its id, as the host gives it. */
const HOST_ID = "[A-Za-z0-9][A-Za-z0-9_-]{0,99}"

/** Of all a session may name, the vaults a project picks leave room for the one its repository's credential is in. */
export const MOST_VAULTS = 19

/** One of the host's environments, by id. */
const HostEnvironment = Schema.String.check(Schema.isPattern(new RegExp(`^${HOST_ID}$`, "u")))

/**
 * The host's vaults a project's sessions get the secrets of: their ids, a
 * space between each, none twice. A field holds one value, so a list is one string.
 */
const HostVaults = Schema.String.check(
	Schema.isPattern(new RegExp(`^${HOST_ID}( ${HOST_ID}){0,${MOST_VAULTS - 1}}$`, "u")),
	Schema.makeFilter(
		(vaults: string) => new Set(vaults.split(" ")).size === vaults.split(" ").length,
	),
)

/** A project's vaults as a list. */
export const vaultsOf = (vaults: string | null): ReadonlyArray<string> =>
	vaults === null ? [] : vaults.split(" ")

/**
 * The fields that decide which secrets a project's sessions get: only its
 * lead, or whoever made it, sets them; and once either is set, the lead too.
 */
export const HOST_FIELDS: ReadonlyArray<string> = ["environment", "vaults", "cloud"]

/**
 * A project's `cloud` field: JSON text that reads as a CloudStored. A field is set only to such text,
 * never to a guess; a stored value that no longer reads is said so (CloudEnvironment.ts), not set over.
 */
const CloudFieldText = Schema.String.check(
	Schema.makeFilter((text: string) => isCloudText(text) || "That cloud environment can't be read."),
)

/** A project whose app is run once at a time on a machine. */
const RunAlone = Schema.Literals(["yes"])

/** When kira writes to a project's sessions by itself, and how their work is merged: people alone set these. */
const PEOPLE_FIELDS: ReadonlySet<string> = new Set([
	"merge_method",
	"spend_limit",
	"effort",
	"tool_servers",
])

/** How many hours a coding session of a project may work before it is ended: one unless set. */
export const SESSION_HOURS_DEFAULT = 1
/** The most a project may allow: three days. */
const SESSION_HOURS_MOST = 72
const SessionHours = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: SESSION_HOURS_MOST }))

const MEMBER_MOST = 50

/**
 * The people in a project beside its lead: their emails, a space between each, none twice. A field
 * holds one value, so a list is one string.
 */
export const Members = Schema.String.check(
	Schema.makeFilter((members: string) => {
		const each = members.split(" ")
		return (
			(each.length <= MEMBER_MOST &&
				new Set(each).size === each.length &&
				each.every(Schema.is(Email))) ||
			"A project's members are people's emails, each once."
		)
	}),
)

/** A project's members as a list. */
export const membersOf = (members: string | null | undefined): ReadonlyArray<string> =>
	members === null || members === undefined ? [] : members.split(" ")

const ProjectFields = {
	title: Title,
	description: Description,
	status: ProjectStatus,
	priority: Priority,
	lead: Schema.NullOr(Email),
	members: Schema.NullOr(Members),
	start: Schema.NullOr(Day),
	target: Schema.NullOr(Day),
	repo: Schema.NullOr(Repo),
	environment: Schema.NullOr(HostEnvironment),
	vaults: Schema.NullOr(HostVaults),
	session_hours: Schema.NullOr(SessionHours),
	prompts: Schema.NullOr(PromptsText),
	/**
	 * Its cloud environment: what its sessions' machines have installed and how they reach out, with
	 * the host's environment made for it (CloudStored, as JSON text). One that cannot be read is not
	 * set to a value by anyone: a field is set only to text that reads.
	 */
	cloud: Schema.NullOr(CloudFieldText),
	/** what makes a new worktree of its repository ready on a person's machine: see SetupWords.ts */
	setup_script: Schema.NullOr(SetupScript),
	copy_files: Schema.NullOr(CopyFiles),
	/** the folders its sessions on a person's machine check out: none is the whole repository */
	checkout_paths: Schema.NullOr(CheckoutPaths),
	/** what starts its app where a session works on a person's machine: see RunWords.ts */
	run_script: Schema.NullOr(SetupScript),
	/** "yes": one run of it at a time on each machine. None: as many as there are sessions */
	run_alone: Schema.NullOr(RunAlone),
	merge_method: Schema.NullOr(MergeMethod),
	/** the branch its new sessions start from: none is the repository's default branch */
	base_branch: Schema.NullOr(BaseBranch),
	/** the repositories its sessions work on beside `repo`, a line each (ProjectRepos.ts) */
	more_repos: Schema.NullOr(MoreRepos),
	/** what a person's machine does as it puts an archived session's worktree away */
	archive_script: Schema.NullOr(SetupScript),
	delete_branch: Schema.Boolean,
	/** what a review of its sessions' changes looks for, in its people's words (CodeReviews.ts) */
	review_looks: Schema.NullOr(ReviewLooks),
	/** what its new sessions on the agent service may each spend, and how hard they think (SpendLimits.ts) */
	spend_limit: Schema.NullOr(SpendLimit),
	effort: Schema.NullOr(CodeEffort),
	/** the tool servers its sessions are given, as JSON text (ToolServers.ts) */
	tool_servers: Schema.NullOr(ToolServersText),
}

/** Moving a date past the other end changes both dates, so the page sends both as displayed. */
export const ProjectWas = Schema.Union([
	Value,
	Schema.Struct({ start: ProjectFields.start, target: ProjectFields.target }),
])

export const ProjectField = Schema.Literals([
	"title",
	"description",
	"status",
	"priority",
	"lead",
	"members",
	"start",
	"target",
	"repo",
	"environment",
	"vaults",
	"session_hours",
	"prompts",
	"cloud",
	"setup_script",
	"copy_files",
	"checkout_paths",
	"run_script",
	"run_alone",
	"merge_method",
	"base_branch",
	"more_repos",
	"archive_script",
	"delete_branch",
	"review_looks",
	"spend_limit",
	"effort",
	"tool_servers",
	"archived",
])

export const Project = Schema.Struct({
	id: Id,
	...ProjectFields,
	/** absent from a server from before it was a setting: the standard hours */
	session_hours: Schema.optional(Schema.NullOr(SessionHours)),
	/**
	 * its saved prompts as they are stored, readable or not (see SavedPrompts.ts): a value that can't
	 * be read must not take the project with it. Absent from a server from before them
	 */
	prompts: Schema.optional(Schema.NullOr(Schema.String)),
	/**
	 * its cloud environment as it is stored, readable or not (see CloudEnvironment.ts): a value that
	 * can't be read must not take the project with it, and is said so, never taken for none. Absent
	 * from a server from before it was a setting
	 */
	cloud: Schema.optional(Schema.NullOr(Schema.String)),
	/** absent from a server from before projects had members: none */
	members: Schema.optional(Schema.NullOr(Members)),
	/** absent from a server from before they were settings: it asks, and listens to no bot */
	/** absent from a server from before they could be set: none */
	setup_script: Schema.optional(Schema.NullOr(Schema.String)),
	copy_files: Schema.optional(Schema.NullOr(Schema.String)),
	checkout_paths: Schema.optional(Schema.NullOr(Schema.String)),
	run_script: Schema.optional(Schema.NullOr(Schema.String)),
	run_alone: Schema.optional(Schema.NullOr(RunAlone)),
	/** absent from a server from before it was a setting: squash */
	merge_method: Schema.optional(Schema.NullOr(MergeMethod)),
	/** absent from a server from before it could be set: the repository's default branch */
	base_branch: Schema.optional(Schema.NullOr(Schema.String)),
	/** absent from a server from before a project had more than one: none. Read with `reposOf` */
	more_repos: Schema.optional(Schema.NullOr(Schema.String)),
	/** absent from a server from before they could be set: none, and the branch is kept */
	archive_script: Schema.optional(Schema.NullOr(Schema.String)),
	delete_branch: Schema.optional(Schema.Boolean),
	review_looks: Schema.optional(Schema.NullOr(Schema.String)),
	/** absent from a server from before they could be set: no limit, and the model's own */
	spend_limit: Schema.optional(Schema.NullOr(SpendLimit)),
	effort: Schema.optional(Schema.NullOr(CodeEffort)),
	/** absent from a server from before it could be set: none. As it is stored, readable or not */
	tool_servers: Schema.optional(Schema.NullOr(Schema.String)),
	/** the yeses to its connections' use by its hosted sessions (ProjectTools.ts), which no edit sets */
	tools_allowed: Schema.optional(Schema.NullOr(Schema.String)),
	/** whether this project is one of Code's: absent from a server from before they were, none */
	code: Schema.optional(Schema.Boolean).pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	archived: Schema.Boolean,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type Project = typeof Project.Type

/** A project as lists show it, with how far along its issues are: without its long words. */
export const ProjectListed = Schema.Struct({
	// a project's script and packages, and its saved prompts, are read with the project, not with every row of a list
	...Project.mapFields(
		({
			description: _,
			prompts: __,
			cloud: ___,
			setup_script: ____,
			copy_files: _____,
			checkout_paths: ____________,
			more_repos: _____________,
			archive_script: ______,
			delete_branch: _______,
			review_looks: ________,
			run_script: _________,
			tool_servers: __________,
			tools_allowed: ___________,
			...fields
		}) => fields,
	).fields,
	issues: Schema.Int,
	done: Schema.Int,
	/**
	 * Always null: projects have no health any more. A page open since they had one fails without
	 * the field, and a server from then still gives a word here.
	 */
	health: Schema.optional(Schema.NullOr(Schema.String)),
})
export type ProjectListed = typeof ProjectListed.Type

export const ProjectFilter = Schema.Struct({
	/** Archived projects too. */
	archived: Schema.optional(Schema.Boolean),
	/** Only Code's projects (true), or only the projects Issues shows (false). Absent: both. */
	code: Schema.optional(Schema.Boolean),
	/** The whole name, whatever its case, or the id. */
	name: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
	/** Words of the name. */
	text: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
	ids: Schema.optional(Schema.Array(Id).check(Schema.isMaxLength(200))),
})
export type ProjectFilter = typeof ProjectFilter.Type

export const NewProject = Schema.Struct({
	id: Id,
	title: Title,
	description: Schema.optional(Description),
	status: Schema.optional(ProjectStatus),
	priority: Schema.optional(Priority),
	lead: Schema.optional(Schema.NullOr(Email)),
	start: Schema.optional(Schema.NullOr(Day)),
	target: Schema.optional(Schema.NullOr(Day)),
	/** the repository a project of Code is made from, whole */
	repo: Schema.optional(Repo),
	/** whether it is one of Code's: absent, it is an Issues project */
	code: Schema.optional(Schema.Boolean),
})
export type NewProject = typeof NewProject.Type

const Row = Schema.Struct({
	...Project.fields,
	delete_branch: Flag,
	archived: Flag,
	code: Flag,
})
const ListedRow = Schema.Struct({ ...ProjectListed.fields, archived: Flag, code: Flag })

/** The person who made a project: who made it, or the person an agent made it for. */
const makerOf = (sql: Sql, id: string): string | null =>
	rows(
		sql,
		Schema.Struct({ maker: Schema.String }),
		"SELECT COALESCE(on_behalf, by) AS maker FROM changes WHERE type = 'project' AND record = ? AND field = 'created' ORDER BY seq LIMIT 1",
		id,
	)[0]?.maker ?? null

/** Who alone sets a project's `HOST_FIELDS`: its lead, or, with none, whoever made it. */
const answersOf = (sql: Sql, id: string, lead: string | null): string | null =>
	lead ?? makerOf(sql, id)

export const projectType = (sql: Sql): RecordType => ({
	name: "project",
	table: "projects",
	fields: ProjectFields,
	facts: ["tools_allowed"],
	check: (field, value) => {
		if (
			field === "lead" &&
			typeof value === "string" &&
			!any(sql, "SELECT 1 FROM people WHERE email = ? AND state = 'active'", value)
		) {
			throw refusal("NotFound", "Nobody here has that email.")
		}
		if (
			field === "members" &&
			typeof value === "string" &&
			!membersOf(value).every((email) =>
				any(sql, "SELECT 1 FROM people WHERE email = ? AND state = 'active'", email),
			)
		) {
			throw refusal("NotFound", "Nobody here has one of those emails.")
		}
		if (
			field === "tool_servers" &&
			typeof value === "string" &&
			!toolServersIn(value).every(
				(server) =>
					server._tag === "Program" ||
					any(
						sql,
						"SELECT 1 FROM connections WHERE id = ? AND owner = 'workspace' AND kind = 'mcp'",
						server.connection,
					),
			)
		) {
			throw refusal("NotFound", "That connection isn't one of the workspace's.")
		}
	},
	checkChange: (record, field, to) => {
		if (typeof to !== "number") {
			return
		}
		const start = record["start"]
		const target = record["target"]
		if (field === "start" && typeof target === "number" && to > target) {
			throw refusal(
				"CannotUndo",
				"This would move the start past the target. Undo the target date change first.",
			)
		}
		if (field === "target" && typeof start === "number" && to < start) {
			throw refusal(
				"CannotUndo",
				"This would move the target before the start. Undo the start date change first.",
			)
		}
	},
	// which secrets its sessions get is its lead's to say, or, with no lead, whoever made it
	mayChange: (record, actor, field) => {
		// what wakes a session by itself spends its owner's money, and how work is merged is the team's
		// to say: a person sets these
		if (PEOPLE_FIELDS.has(field) && actor.kind !== "person") {
			throw refusal("PeopleOnly")
		}
		// once it gives its sessions anything, who leads it decides that too: nobody makes
		// themselves its lead to get at its secrets
		const gives =
			record["environment"] !== null || record["vaults"] !== null || record["cloud"] !== null
		if (!HOST_FIELDS.includes(field) && !(field === "lead" && gives)) {
			return
		}
		if (actor.kind !== "person") {
			throw refusal("PeopleOnly")
		}
		const lead = typeof record["lead"] === "string" ? record["lead"] : null
		const answerable = answersOf(sql, String(record["id"]), lead)
		if (actor.for !== answerable) {
			const what =
				field === "lead"
					? "changes the lead of a project whose sessions get an environment or secrets"
					: "sets where its sessions run, the secrets they get and what their machines hold"
			throw refusal(
				"NotYours",
				lead === null
					? `Only whoever made this project ${what}.`
					: `Only this project's lead ${what}.`,
			)
		}
	},
	heldBy: (id) =>
		any(sql, "SELECT 1 FROM issues WHERE project = ? LIMIT 1", id)
			? "Issues are still in it. Move them to another project first."
			: any(sql, "SELECT 1 FROM code_sessions WHERE project = ? LIMIT 1", id)
				? "Coding sessions still belong to it."
				: undefined,
})

export const makeProjects = (sql: Sql, records: Records) => {
	const type = projectType(sql)
	/**
	 * Who of a project's members is still here: a person who left drops off when it is read, the
	 * stored list is not rewritten.
	 */
	const present = (members: string | null | undefined): string | null => {
		if (members === null || members === undefined) {
			return null
		}
		const here = membersOf(members).filter((email) =>
			any(sql, "SELECT 1 FROM people WHERE email = ? AND state = 'active'", email),
		)
		return here.length === 0 ? null : here.join(" ")
	}
	const rawMembers = (id: string): string | null =>
		rows(
			sql,
			Schema.Struct({ members: Schema.NullOr(Schema.String) }),
			"SELECT members FROM projects WHERE id = ?",
			id,
		)[0]?.members ?? null
	const read = (id: string): Project | undefined => {
		const [row] = rows(
			sql,
			Row,
			"SELECT id, title, description, status, priority, lead, members, start, target, repo, environment, vaults, session_hours, prompts, cloud, setup_script, copy_files, checkout_paths, run_script, run_alone, merge_method, base_branch, more_repos, archive_script, delete_branch, review_looks, spend_limit, effort, tool_servers, tools_allowed, code, archived, created_at AS createdAt, updated_at AS updatedAt FROM projects WHERE id = ?",
			id,
		)
		return row === undefined
			? undefined
			: {
					...row,
					members: present(row.members),
					delete_branch: row.delete_branch === 1,
					archived: row.archived === 1,
					code: row.code === 1,
				}
	}
	/**
	 * Bots name projects, so no two live projects share a name: a second
	 * one would make every command that names it a question.
	 */
	const nameIsFree = (title: string, except: string) => {
		if (
			any(
				sql,
				"SELECT 1 FROM projects WHERE name = ? AND archived = 0 AND id <> ?",
				title.trim().toLowerCase(),
				except,
			)
		) {
			throw refusal("NameTaken", `There's already a project named ${title}.`)
		}
	}
	const existing = (id: string): Project => {
		const project = read(id)
		if (project === undefined) {
			throw refusal("NotFound")
		}
		return project
	}

	return {
		/** Who alone sets where a project's sessions run and what they are given. */
		answers: ({ id, lead }: Pick<Project, "id" | "lead">): string | null =>
			answersOf(sql, id, lead),

		/**
		 * Whether an actor may change a field of a project, asked before work that would be wasted if
		 * they may not (the host's environment is made before the field is set). Throws Refused.
		 */
		mayEdit: (id: string, field: typeof ProjectField.Type, actor: Actor): void => {
			const project = existing(id)
			type.mayChange?.(
				{
					id: project.id,
					lead: project.lead,
					environment: project.environment,
					vaults: project.vaults,
					cloud: project.cloud ?? null,
				},
				actor,
				field,
			)
		},

		create: (project: NewProject, actor: Actor, key: string): Project =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewProject)(project)) {
						throw refusal("BadInput")
					}
					const fields = {
						id: project.id,
						title: project.title,
						description: project.description ?? "",
						status: project.status ?? "backlog",
						priority: project.priority ?? "none",
						lead: project.lead ?? null,
						start: project.start ?? null,
						target: project.target ?? null,
						repo: project.repo ?? null,
						code: project.code === true,
					}
					type.check?.("lead", fields.lead)
					nameIsFree(fields.title, fields.id)
					if (read(project.id) !== undefined) {
						throw refusal("IdTaken")
					}
					sql.run(
						`INSERT INTO projects (id, title, description, status, priority, lead, start, target, repo, code, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						fields.id,
						fields.title,
						fields.description,
						fields.status,
						fields.priority,
						fields.lead,
						fields.start,
						fields.target,
						fields.repo,
						fields.code ? 1 : 0,
						actor.at,
						actor.at,
					)
					records.created("project", project.id, fields, actor, key)
					return project.id
				}),
			),

		importScripts: (
			id: string,
			{ source, before }: ScriptReview,
			actor: Actor,
			key: string,
		): void => {
			personOnly("Machine", actor)
			sql.atomically(() => {
				const project = existing(id)
				if (project.archived) {
					throw refusal("Archived")
				}
				const fields = ["setup_script", "archive_script", "run_script"] as const
				if (fields.some((field) => (project[field] ?? null) !== before[field])) {
					throw refusal("Changed", "The project scripts changed. Review them again.")
				}
				for (const field of fields) {
					const next = source.scripts[field]
					if (next !== undefined && next !== before[field]) {
						records.edit("project", id, field, before[field], next, actor, key + "-" + field)
					}
				}
			})
		},
		/** Changes one field; see `Records.edit`. */
		edit: (
			id: string,
			field: typeof ProjectField.Type,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
			/** A page's other date. A command working directly on the board reads it here. */
			other?: Day | null,
		): Project =>
			existing(
				records.once(key, () => {
					if (field === "title" && typeof to === "string") {
						nameIsFree(to, id)
					}
					if (field === "archived" && to === false) {
						nameIsFree(existing(id).title, id)
					}
					// A project never ends before it starts: moving one day past the other takes the other
					// along. The other moves first, so the dates hold at every line of history: the undo
					// key puts back one line a press, and the picked date is the one it meets first.
					const before = existing(id)
					if (
						field === "start" &&
						typeof to === "number" &&
						before.target !== null &&
						to > before.target
					) {
						records.edit(
							"project",
							id,
							"target",
							other === undefined ? before.target : other,
							to,
							actor,
							`${key}${TAKEN_ALONG}start`,
						)
					} else if (
						field === "target" &&
						typeof to === "number" &&
						before.start !== null &&
						before.start > to
					) {
						records.edit(
							"project",
							id,
							"start",
							other === undefined ? before.start : other,
							to,
							actor,
							`${key}${TAKEN_ALONG}target`,
						)
					}
					// what the page saw is who is here; the stored list may still name one who left
					const stored = field === "members" && was === before.members ? rawMembers(id) : was
					records.edit("project", id, field, stored, to, actor, key)
					return id
				}),
			),

		/** Erases an archived project that no issue is in. Only a person may. */
		purge: (id: string, actor: Actor, key: string): void => {
			personOnly("PurgeProject", actor)
			records.once(key, () => {
				records.purge("project", id, actor, key)
				return id
			})
		},

		get: (id: string) => read(id),

		/** The live projects with tool servers. */
		withToolServers: () =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String, title: Schema.String, tool_servers: Schema.String }),
				"SELECT id, title, tool_servers FROM projects WHERE archived = 0 AND tool_servers IS NOT NULL ORDER BY created_at, id",
			),

		/** A page of projects, newest first, each with its issues counted. */
		list: (
			filter: ProjectFilter,
			page: { readonly after?: string; readonly take: number },
		): Page<ProjectListed> => {
			const where: Array<string> = []
			const binds: Array<Bind> = []
			if (filter.archived !== true) {
				where.push("projects.archived = 0")
			}
			if (filter.code !== undefined) {
				where.push("projects.code = ?")
				binds.push(filter.code ? 1 : 0)
			}
			if (filter.name !== undefined) {
				where.push("(projects.id = ? OR projects.name = ?)")
				binds.push(filter.name, filter.name.trim().toLowerCase())
			}
			if (filter.ids !== undefined) {
				where.push("projects.id IN (SELECT value FROM json_each(?))")
				binds.push(JSON.stringify(filter.ids))
			}
			const found = containing(
				filter.text ?? "",
				"project_words",
				"(projects.title || ' ' || projects.description)",
				"projects.rowid",
			)
			where.push(...found.where)
			binds.push(...found.binds)
			if (page.after !== undefined) {
				const [at, ...id] = page.after.split(":")
				where.push("(projects.created_at, projects.id) < (?, ?)")
				binds.push(Number(at), id.join(":"))
			}
			const listed = rows(
				sql,
				ListedRow,
				`SELECT projects.id, projects.title, projects.status, projects.priority, lead, members, start, target, repo, environment, vaults, session_hours, merge_method, projects.spend_limit, projects.effort, projects.code,
					projects.archived, projects.created_at AS createdAt, projects.updated_at AS updatedAt,
					(SELECT COUNT(*) FROM issues WHERE project = projects.id AND archived = 0 AND status_rank < ${RANK_CANCELED}) AS issues,
					(SELECT COUNT(*) FROM issues WHERE project = projects.id AND archived = 0 AND status_rank = ${RANK_DONE}) AS done
				FROM projects ${whereAll(where)}
				ORDER BY projects.created_at DESC, projects.id DESC LIMIT ?`,
				...binds,
				page.take + 1,
			)
			const held = listed.slice(0, page.take)
			const last = held.at(-1)
			return {
				entries: held.map((row) => ({
					...row,
					members: present(row.members),
					archived: row.archived === 1,
					code: row.code === 1,
					health: null,
				})),
				cursor:
					listed.length > page.take && last !== undefined ? `${last.createdAt}:${last.id}` : null,
			}
		},
	}
}
export type Projects = ReturnType<typeof makeProjects>
