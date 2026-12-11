import { readdirSync } from "node:fs"
import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { Counter, TASKS, NumberTaken } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { Workspace } from "@kira/core/Workspace"
import { PersonJoined, PersonName } from "@kira/core/Person/JoinWorkspace.command"
import { Person } from "@kira/core/Person/Person.aggregate"
import { Task } from "@kira/tasks/Task.aggregate"
import { TaskId } from "@kira/tasks/Task.id"
import { TaskDescription, TaskTitle } from "@kira/tasks/Task.values"
import { TaskArchived, TaskRestored } from "@kira/tasks/TaskArchive.command"
import { TaskAssigned } from "@kira/tasks/TaskAssign.command"
import { TaskDescribed } from "@kira/tasks/TaskDescribe.command"
import { TaskFiled } from "@kira/tasks/TaskFile.command"
import { TaskRenamed } from "@kira/tasks/TaskRename.command"
import { TaskPrioritySet } from "@kira/tasks/TaskSetPriority.command"
import { TaskStatusSet } from "@kira/tasks/TaskSetStatus.command"
import { TaskProjectSet } from "@kira/tasks/TaskSetProject.command"
import { Project } from "@kira/core/Project/Project.aggregate"
import { ProjectCreated } from "@kira/core/Project/ProjectCreate.command"
import {
	ProjectArchived,
	ProjectDescribed,
	ProjectLeadSet,
	ProjectPrioritySet,
	ProjectRenamed,
	ProjectRestored,
	ProjectStartSet,
	ProjectStatusSet,
	ProjectTargetSet,
} from "@kira/core/Project/ProjectEdit.command"
import { ProjectId } from "@kira/core/Project/Project.id"
import { ProjectDescription, ProjectTitle } from "@kira/core/Project/Project.values"
import type { Opposite } from "@kira/kit/Opposite"
import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import type * as SchemaAST from "effect/SchemaAST"
import * as Schema from "effect/Schema"
import { Identifier, isIdentifier } from "@kira/kit/Identifier"
import { TaskOpposites } from "@kira/tasks/Task.opposites"
import { CoreOpposites } from "@kira/core/Core.opposites"
import { ProjectOpposites } from "@kira/core/Project/Project.opposites"
import { CodeSessionOpposites } from "@kira/code/CodeSession.opposites"
import { Kira, KiraInMemory } from "../src/Kira.model.ts"
import { refusalWords } from "../src/Refusals.ts"
import { refusals } from "@kira/kit/Refusal"

/**
 * CI's checks of the ground rules that the prover does not cover: no free
 * text in an event (7), no list in a record's state (11), and every event
 * names its opposite (6).
 */

const aggregates = Kira.definitions.aggregates.map((aggregate) => aggregate.definition)
const events = [...new Set(aggregates.flatMap((aggregate) => aggregate.events))]

const isSealed = (ast: SchemaAST.Objects) =>
	ast.propertySignatures.map((field) => field.name).join() === "subject,box"

/** The places in a schema where any text at all could go: a string with no check and no identifier mark, outside a sealed reference. */
export const freeText = (ast: SchemaAST.AST, at: string): ReadonlyArray<string> => {
	switch (ast._tag) {
		case "String":
			return ast.checks === undefined && !isIdentifier(ast) ? [at] : []
		case "Objects":
			return isSealed(ast)
				? []
				: [
						...ast.propertySignatures.flatMap((field) =>
							freeText(field.type, `${at}.${String(field.name)}`),
						),
						...ast.indexSignatures.flatMap((index) => freeText(index.type, `${at}[]`)),
					]
		case "Union":
			return ast.types.flatMap((type) => freeText(type, at))
		case "Declaration":
			return ast.typeParameters.flatMap((type) => freeText(type, at))
		case "Arrays":
			return [...ast.elements, ...ast.rest].flatMap((type) => freeText(type, `${at}[]`))
		default:
			return []
	}
}

/** The places in a schema that hold a list or a map. */
export const lists = (ast: SchemaAST.AST, at: string): ReadonlyArray<string> => {
	switch (ast._tag) {
		case "Arrays":
			return [at]
		case "Objects":
			return ast.indexSignatures.length > 0
				? [at]
				: ast.propertySignatures.flatMap((field) =>
						lists(field.type, `${at}.${String(field.name)}`),
					)
		case "Union":
			return ast.types.flatMap((type) => lists(type, at))
		default:
			return []
	}
}

describe("ground rule 7: free text is stored by reference", () => {
	const found = events.flatMap((event) => freeText(event.ast, event.tag))

	it("no event has a field that holds free text", () => {
		expect(found).toEqual([])
	})

	it("finds free text, and passes ids, choices and references", () => {
		const planted = Schema.Struct({
			note: Schema.String,
			reasons: Schema.Array(Schema.NullOr(Schema.String)),
			id: Identifier,
			key: Schema.String.check(Schema.isPattern(/^[A-Z]+$/)),
			stage: Schema.Literals(["open", "done"]),
			body: Schema.Struct({ subject: Schema.String, box: Schema.String }),
		})
		expect(freeText(planted.ast, "Planted")).toEqual(["Planted.note", "Planted.reasons[]"])
	})
})

describe("ground rule 11: a record's state holds no lists", () => {
	it("no aggregate's state holds a list", () => {
		expect(aggregates.flatMap((aggregate) => lists(aggregate.state.ast, "state"))).toEqual([])
	})

	it("finds a list or a map", () => {
		const planted = Schema.Struct({
			labels: Schema.Array(Schema.String),
			votes: Schema.Record(Schema.String, Schema.Int),
			count: Schema.Int,
		})
		expect(lists(planted.ast, "state")).toEqual(["state.labels", "state.votes"])
	})
})

/**
 * A view of the whole workspace is one stored value, written again and sent
 * whole to every open screen each time it changes. One that holds a list
 * grows with the list: slower with every entry, and past what a Durable
 * Object stores in one value (2 MiB), it stops. The board of every task was
 * one, and froze the screen at a few hundred tasks.
 *
 * What grows with the work is read a page at a time from a projection's
 * table (see TaskCards, TaskSearch). A view of the workspace holds what
 * stays one size (see TaskPulse).
 *
 * These lists are here already. Each says why it may stay, or what is to
 * replace it. Nothing is to be added.
 */
const WORKSPACE_LISTS = {
	"Directory.people": "grows with the people in the workspace, who are few",
	"Agents.agents": "grows with the people in the workspace and the agents each connects",
	"Projects.projects":
		"to go: projects are to be read a page at a time, as tasks are (ProjectCards holds them already)",
	"CodeSessions.sessions":
		"to go: every session ever started is here; they are to be read a page at a time, as tasks are",
} as const

describe("a view of the whole workspace holds no list", () => {
	const found = Kira.definitions.views
		.filter((view) => view.definition.key === Workspace && view.definition.state !== undefined)
		.flatMap((view) => lists(view.definition.state?.ast ?? Schema.Void.ast, view.viewName))

	it("none holds a list but the ones allowed, each for its reason", () => {
		expect(found.toSorted()).toEqual(Object.keys(WORKSPACE_LISTS).toSorted())
	})
})

describe("ground rule 6: every event names its opposite", () => {
	const named = new Set(
		Object.keys({
			...CoreOpposites,
			...TaskOpposites,
			...ProjectOpposites,
			...CodeSessionOpposites,
		}),
	)
	const tags = new Set(events.map((event) => event.tag))

	it("every event of the model has an entry", () => {
		expect([...tags].filter((tag) => !named.has(tag))).toEqual([])
	})

	it("every entry is an event of the model", () => {
		expect([...named].filter((tag) => !tags.has(tag))).toEqual([])
	})
})

describe("ground rule 6: an undo puts back what its event changed", () => {
	const story = Story.make(Kira, {
		layer: KiraInMemory.pipe(Layer.provideMerge(Domain.VaultTest)),
	})
	const ada = Email.make("ada@example.com")
	const grace = Email.make("grace@example.com")
	const task = Task.ref(TaskId.make("task-1"))
	const stamp = personOnScreen(ada)
	const title = (text: string) => Domain.sealedInTest(TaskTitle, task.id, text)
	const description = (text: string) => Domain.sealedInTest(TaskDescription, task.id, text)
	const filed = new TaskFiled({
		counter: TASKS,
		number: 1,
		title: title("Add search"),
		description: description(""),
		status: "backlog",
		priority: "none",
		assignee: null,
		stamp,
	})

	type TaskEvent =
		| TaskFiled
		| TaskArchived
		| TaskRestored
		| TaskRenamed
		| TaskDescribed
		| TaskStatusSet
		| TaskPrioritySet
		| TaskAssigned

	/** Given the task filed and then `after`, the undo of `event` records `opposite`. */
	const undoes = <E extends TaskEvent>(
		entry: Opposite<E>,
		event: E,
		opposite: TaskEvent,
		after: ReadonlyArray<TaskEvent> = [event],
	) =>
		entry._tag === "UndoneBy"
			? story(
					Story.given(Counter.ref(TASKS), new NumberTaken({ from: 0, to: 1, stamp })),
					Story.given(
						Person.ref(ada),
						new PersonJoined({ name: Domain.sealedInTest(PersonName, ada, "Ada"), stamp }),
					),
					Story.given(task, filed, ...after),
					Story.provide(CurrentStamp, stamp),
					Story.when(entry.undo(event, task.id)),
					Story.then(task, opposite),
				)
			: Effect.die(`${event._tag} has no undo`)

	it.effect("a filing", () =>
		undoes(TaskOpposites.TaskFiled, filed, new TaskArchived({ stamp }), []),
	)
	it.effect("an archive", () =>
		undoes(TaskOpposites.TaskArchived, new TaskArchived({ stamp }), new TaskRestored({ stamp })),
	)
	it.effect("a restore", () =>
		undoes(TaskOpposites.TaskRestored, new TaskRestored({ stamp }), new TaskArchived({ stamp }), [
			new TaskArchived({ stamp }),
			new TaskRestored({ stamp }),
		]),
	)
	it.effect("a rename", () =>
		undoes(
			TaskOpposites.TaskRenamed,
			new TaskRenamed({ from: title("Add search"), to: title("Find"), stamp }),
			new TaskRenamed({ from: title("Find"), to: title("Add search"), stamp }),
		),
	)
	it.effect("a description", () =>
		undoes(
			TaskOpposites.TaskDescribed,
			new TaskDescribed({ from: description(""), to: description("By key."), stamp }),
			new TaskDescribed({ from: description("By key."), to: description(""), stamp }),
		),
	)
	it.effect("a status", () =>
		undoes(
			TaskOpposites.TaskStatusSet,
			new TaskStatusSet({ from: "backlog", to: "done", stamp }),
			new TaskStatusSet({ from: "done", to: "backlog", stamp }),
		),
	)
	it.effect("a priority", () =>
		undoes(
			TaskOpposites.TaskPrioritySet,
			new TaskPrioritySet({ from: "none", to: "urgent", stamp }),
			new TaskPrioritySet({ from: "urgent", to: "none", stamp }),
		),
	)
	it.effect("an assignment", () =>
		undoes(
			TaskOpposites.TaskAssigned,
			new TaskAssigned({ from: null, to: grace, stamp }),
			new TaskAssigned({ from: grace, to: null, stamp }),
		),
	)
})

/** Each app's prefix. Core is not an app: its names carry none (ground rule 1). */
const APPS = { tasks: "Task", code: "Code" } as const
const KINDS = new Set(["Aggregate", "Command", "Event", "Rejection", "Decision", "View", "Query"])

interface Named {
	readonly kind: string
	readonly tag?: string
	readonly aggregateName?: string
	readonly name: string
}

const isNamed = (value: unknown): value is Named =>
	typeof value === "function" && "kind" in value && KINDS.has(String(value.kind))

const nameOf = (value: Named) => value.tag ?? value.aggregateName ?? value.name

/** The names of every command, event, type and part a package's source exports. */
const namesIn = async (pkg: string) => {
	const dir = new URL(`../../${pkg}/src/`, import.meta.url)
	const files = readdirSync(dir, { recursive: true })
		.map(String)
		.filter((file) => file.endsWith(".ts"))
	const modules = await Promise.all(
		files.map((file): Promise<object> => import(new URL(file, dir).href)),
	)
	return [
		...new Set(modules.flatMap((module) => Object.values(module).filter(isNamed).map(nameOf))),
	]
}

/** The names that break NamesCarryTheirApp: one without its app's prefix, one over 64 characters, one used twice. */
export const badNames = (names: ReadonlyArray<string>, prefix: string | undefined) => [
	...(prefix === undefined ? [] : names.filter((name) => !name.startsWith(prefix))),
	...names.filter((name) => name.length > 64),
	...names.filter((name, index) => names.indexOf(name) !== index),
]

describe("NamesCarryTheirApp", () => {
	it("every app has a prefix", () => {
		const packages = readdirSync(new URL("../../", import.meta.url), { withFileTypes: true })
			.filter(
				(entry) => entry.isDirectory() && !["core", "kit", "domain", "board"].includes(entry.name),
			)
			.map((entry) => entry.name)
		expect(packages.filter((pkg) => !Object.hasOwn(APPS, pkg))).toEqual([])
	})

	it("every name in an app starts with its prefix", async () => {
		for (const [pkg, prefix] of Object.entries(APPS)) {
			const names = await namesIn(pkg)
			expect(names.length).toBeGreaterThan(0)
			expect(badNames(names, prefix)).toEqual([])
		}
	})

	it("every name fits in 64 characters and no two are the same", async () => {
		const names = (await Promise.all(["core", ...Object.keys(APPS)].map(namesIn))).flat()
		expect(badNames(names, undefined)).toEqual([])
	})

	it("finds a planted name without its prefix, too long, or used twice", () => {
		const long = `Task${"x".repeat(61)}`
		expect(badNames(["TaskFiled", "Filed", long, "TaskFiled"], "Task")).toEqual([
			"Filed",
			long,
			"TaskFiled",
		])
	})
})

describe("OneSetOfRefusals", () => {
	const kit = new Set<string>(refusals.map((refusal) => refusal.tag))

	it("no app defines a refusal the kit has", async () => {
		const names = (await Promise.all(["core", "code", ...Object.keys(APPS)].map(namesIn))).flat()
		expect(names.filter((name) => kit.has(name))).toEqual([])
	})

	it("every refusal the model declares has its one sentence", () => {
		const declared = Kira.commands.flatMap((command): ReadonlyArray<unknown> => command.rejects)
		const tags = declared.map((refusal) =>
			typeof refusal === "function" && "tag" in refusal ? String(refusal.tag) : "untagged",
		)
		expect(tags.filter((tag) => !refusalWords.has(tag))).toEqual([])
		expect([...kit].filter((tag) => !refusalWords.has(tag))).toEqual([])
	})
})

describe("ground rule 6: an undo puts back what a project event changed", () => {
	const story = Story.make(Kira, {
		layer: KiraInMemory.pipe(Layer.provideMerge(Domain.VaultTest)),
	})
	const ada = Email.make("ada@example.com")
	const grace = Email.make("grace@example.com")
	const project = Project.ref(ProjectId.make("project-1"))
	const task = Task.ref(TaskId.make("task-1"))
	const stamp = personOnScreen(ada)
	const title = (text: string) => Domain.sealedInTest(ProjectTitle, project.id, text)
	const description = (text: string) => Domain.sealedInTest(ProjectDescription, project.id, text)
	const created = new ProjectCreated({
		title: title("Launch"),
		description: description(""),
		status: "planned",
		priority: "none",
		lead: null,
		start: null,
		target: null,
		stamp,
	})

	type ProjectEvent =
		| ProjectCreated
		| ProjectArchived
		| ProjectRestored
		| ProjectRenamed
		| ProjectDescribed
		| ProjectStatusSet
		| ProjectPrioritySet
		| ProjectStartSet
		| ProjectTargetSet
		| ProjectLeadSet

	/** Given the project created and then `after`, the undo of `event` records `opposite`. */
	const undoes = <E extends ProjectEvent>(
		entry: Opposite<E>,
		event: E,
		opposite: ProjectEvent,
		after: ReadonlyArray<ProjectEvent> = [event],
	) =>
		entry._tag === "UndoneBy"
			? story(
					Story.given(
						Person.ref(grace),
						new PersonJoined({ name: Domain.sealedInTest(PersonName, grace, "Grace"), stamp }),
					),
					Story.given(project, created, ...after),
					Story.provide(CurrentStamp, stamp),
					Story.when(entry.undo(event, project.id)),
					Story.then(project, opposite),
				)
			: Effect.die(`${event._tag} has no undo`)

	it.effect("a creation", () =>
		undoes(ProjectOpposites.ProjectCreated, created, new ProjectArchived({ stamp }), []),
	)
	it.effect("an archive", () =>
		undoes(
			ProjectOpposites.ProjectArchived,
			new ProjectArchived({ stamp }),
			new ProjectRestored({ stamp }),
		),
	)
	it.effect("a restore", () =>
		undoes(
			ProjectOpposites.ProjectRestored,
			new ProjectRestored({ stamp }),
			new ProjectArchived({ stamp }),
			[new ProjectArchived({ stamp }), new ProjectRestored({ stamp })],
		),
	)
	it.effect("a rename", () =>
		undoes(
			ProjectOpposites.ProjectRenamed,
			new ProjectRenamed({ from: title("Launch"), to: title("Ship"), stamp }),
			new ProjectRenamed({ from: title("Ship"), to: title("Launch"), stamp }),
		),
	)
	it.effect("a description", () =>
		undoes(
			ProjectOpposites.ProjectDescribed,
			new ProjectDescribed({ from: description(""), to: description("Out by March."), stamp }),
			new ProjectDescribed({ from: description("Out by March."), to: description(""), stamp }),
		),
	)
	it.effect("a status", () =>
		undoes(
			ProjectOpposites.ProjectStatusSet,
			new ProjectStatusSet({ from: "planned", to: "completed", stamp }),
			new ProjectStatusSet({ from: "completed", to: "planned", stamp }),
		),
	)
	it.effect("a priority", () =>
		undoes(
			ProjectOpposites.ProjectPrioritySet,
			new ProjectPrioritySet({ from: "none", to: "high", stamp }),
			new ProjectPrioritySet({ from: "high", to: "none", stamp }),
		),
	)
	it.effect("a start", () =>
		undoes(
			ProjectOpposites.ProjectStartSet,
			new ProjectStartSet({ from: null, to: 20_270_101, stamp }),
			new ProjectStartSet({ from: 20_270_101, to: null, stamp }),
		),
	)
	it.effect("a target", () =>
		undoes(
			ProjectOpposites.ProjectTargetSet,
			new ProjectTargetSet({ from: null, to: 20_270_331, stamp }),
			new ProjectTargetSet({ from: 20_270_331, to: null, stamp }),
		),
	)
	it.effect("a lead", () =>
		undoes(
			ProjectOpposites.ProjectLeadSet,
			new ProjectLeadSet({ from: null, to: grace, stamp }),
			new ProjectLeadSet({ from: grace, to: null, stamp }),
		),
	)
	it.effect("a task moved into a project", () => {
		const entry = TaskOpposites.TaskProjectSet
		const moved = new TaskProjectSet({ from: null, to: project.id, stamp })
		return entry._tag === "UndoneBy"
			? story(
					Story.given(Counter.ref(TASKS), new NumberTaken({ from: 0, to: 1, stamp })),
					Story.given(project, created),
					Story.given(
						task,
						new TaskFiled({
							counter: TASKS,
							number: 1,
							title: Domain.sealedInTest(TaskTitle, task.id, "Write the post"),
							description: Domain.sealedInTest(TaskDescription, task.id, ""),
							status: "backlog",
							priority: "none",
							assignee: null,
							stamp,
						}),
						moved,
					),
					Story.provide(CurrentStamp, stamp),
					Story.when(entry.undo(moved, task.id)),
					Story.then(task, new TaskProjectSet({ from: project.id, to: null, stamp })),
				)
			: Effect.die("TaskProjectSet has no undo")
	})
})

/** The fields of a struct or of a class built on one, such as an event. */
const fieldsOf = (ast: SchemaAST.AST): ReadonlyArray<SchemaAST.PropertySignature> => {
	switch (ast._tag) {
		case "Objects":
			return ast.propertySignatures
		case "Declaration":
			return ast.typeParameters.flatMap(fieldsOf)
		default:
			return []
	}
}

/** The tags a record's state can carry: Absent, Live, Archived and so on. */
const tagsOf = (ast: SchemaAST.AST): ReadonlyArray<string> => {
	switch (ast._tag) {
		case "Union":
			return ast.types.flatMap(tagsOf)
		case "Objects":
			return ast.propertySignatures.flatMap((field) =>
				field.name === "_tag" && field.type._tag === "Literal" ? [String(field.type.literal)] : [],
			)
		default:
			return []
	}
}

/** What ground rule 2 reads of a record: its name, the tags of its state, its commands, events and rules. */
export interface RecordParts {
	readonly name: string
	readonly states: ReadonlyArray<string>
	readonly commands: ReadonlyArray<string>
	readonly events: ReadonlyArray<string>
	readonly rules: ReadonlyArray<string>
}

/**
 * The archivable records the kit's common part does not build yet: a code
 * session is open or archived, has no description and is not yet a record of
 * the common part's kind.
 */
const NOT_ON_THE_KIT_YET: ReadonlySet<string> = new Set(["CodeSession"])

/**
 * The common part of a record (ground rule 2), in one place. Each entry says
 * which records it holds for, and the commands, events and rules (invariants
 * and transitions) each of them names, after the record's own name. The kit
 * builds the common part (packages/kit/src/Record.ts), and each record built
 * on it names its functions. Every record also keeps its opposites in one
 * table (checked below).
 */
export const COMMON_PARTS: ReadonlyArray<{
	readonly holdsFor: string
	readonly applies: (record: RecordParts) => boolean
	readonly commands: ReadonlyArray<string>
	readonly events: ReadonlyArray<string>
	readonly rules: ReadonlyArray<string>
}> = [
	{
		holdsFor: "a record that can be archived",
		applies: (record) => record.states.includes("Archived"),
		commands: ["Archive", "Restore"],
		events: ["Archived", "Restored"],
		rules: ["NothingIsLost", "ArchivedIsFrozen", "WasGuardsTheWrite"],
	},
	{
		holdsFor: "a record on the kit's common part",
		applies: (record) => record.states.includes("Archived") && !NOT_ON_THE_KIT_YET.has(record.name),
		commands: ["Rename", "Describe", "Archive", "Restore"],
		events: ["Renamed", "Described", "Archived", "Restored"],
		rules: [
			"TopsHaveNoHome",
			"NothingIsLost",
			"TypeNeverChanges",
			"FollowsLifecycle",
			"ArchivedIsFrozen",
			"UnlessChangedSinceGuards",
			"FromIsWhatWasThere",
			"WasGuardsTheWrite",
		],
	},
	{
		holdsFor: "a record that can be purged",
		applies: (record) => record.states.includes("Purged"),
		commands: ["Purge"],
		events: ["Purged"],
		rules: ["FollowsLifecycle", "ArchivedIsFrozen"],
	},
]

/** The parts of the common part a record lacks. */
export const missingCommonParts = (record: RecordParts): ReadonlyArray<string> =>
	COMMON_PARTS.flatMap((part) => {
		if (!part.applies(record)) {
			return []
		}
		const lacks = (what: string, names: ReadonlyArray<string>, has: ReadonlyArray<string>) =>
			names.flatMap((name) =>
				has.includes(name) ? [] : [`${record.name} lacks the ${what} ${name} (${part.holdsFor})`],
			)
		return [
			...lacks(
				"command",
				part.commands.map((command) => `${record.name}${command}`),
				record.commands,
			),
			...lacks(
				"event",
				part.events.map((event) => `${record.name}${event}`),
				record.events,
			),
			...lacks("rule", part.rules, record.rules),
		]
	})

/** A record whose events are not all in one opposites table, or are in more than one. */
export const scatteredOpposites = (
	record: RecordParts,
	tables: Readonly<Record<string, ReadonlyArray<string>>>,
): ReadonlyArray<string> => {
	const holding = Object.entries(tables).filter(([, table]) =>
		record.events.some((event) => table.includes(event)),
	)
	const [only] = holding
	return holding.length === 1 &&
		only !== undefined &&
		record.events.every((event) => only[1].includes(event))
		? []
		: [
				`${record.name}'s opposites are in ${holding.map(([name]) => name).join(", ") || "no table"}`,
			]
}

const OPPOSITES = {
	CoreOpposites: Object.keys(CoreOpposites),
	TaskOpposites: Object.keys(TaskOpposites),
	ProjectOpposites: Object.keys(ProjectOpposites),
	CodeSessionOpposites: Object.keys(CodeSessionOpposites),
}

const records: ReadonlyArray<RecordParts> = Kira.aggregates.map((aggregate) => ({
	name: aggregate.aggregateName,
	states: tagsOf(aggregate.definition.state.ast),
	commands: (aggregate.definition.commands ?? []).map((command) => command.tag),
	events: aggregate.definition.events.map((event) => event.tag),
	rules: [
		...Object.keys(aggregate.definition.invariants ?? {}),
		...Object.keys(aggregate.definition.transitions ?? {}),
	],
}))

describe("ground rule 2: every record has the common part", () => {
	it("knows which records can be archived", () => {
		expect(
			records.flatMap((record) => (record.states.includes("Archived") ? [record.name] : [])),
		).toEqual(["Task", "Project", "CodeSession"])
	})

	it("every record names each command, event and rule of the common part it is held to", () => {
		expect(records.flatMap(missingCommonParts)).toEqual([])
	})

	it("every record keeps all its opposites in one table", () => {
		expect(records.flatMap((record) => scatteredOpposites(record, OPPOSITES))).toEqual([])
	})

	it("finds a planted record without its restore, its frozen rule or its opposites", () => {
		const widget: RecordParts = {
			name: "Widget",
			states: ["Absent", "Live", "Archived"],
			commands: ["WidgetArchive"],
			events: ["WidgetArchived", "WidgetRestored"],
			rules: ["NothingIsLost", "WasGuardsTheWrite"],
		}
		expect(
			missingCommonParts(widget).filter((line) => line.endsWith("(a record that can be archived)")),
		).toEqual([
			"Widget lacks the command WidgetRestore (a record that can be archived)",
			"Widget lacks the rule ArchivedIsFrozen (a record that can be archived)",
		])
		expect(
			scatteredOpposites(widget, {
				A: ["WidgetArchived"],
				B: ["WidgetRestored"],
			}),
		).toEqual(["Widget's opposites are in A, B"])
		expect(scatteredOpposites(widget, { A: ["WidgetArchived"] })).toEqual([
			"Widget's opposites are in A",
		])
		expect(missingCommonParts({ ...widget, states: ["Absent", "Live"] })).toEqual([])
	})

	it("finds a planted record on the kit that can be purged, without its purge or one of the kit's rules", () => {
		const gadget: RecordParts = {
			name: "Gadget",
			states: ["Absent", "Live", "Archived", "Purged"],
			commands: ["GadgetRename", "GadgetDescribe", "GadgetArchive", "GadgetRestore"],
			events: ["GadgetRenamed", "GadgetDescribed", "GadgetArchived", "GadgetRestored"],
			rules: [
				"TopsHaveNoHome",
				"NothingIsLost",
				"FollowsLifecycle",
				"ArchivedIsFrozen",
				"UnlessChangedSinceGuards",
				"FromIsWhatWasThere",
				"WasGuardsTheWrite",
			],
		}
		expect(missingCommonParts(gadget)).toEqual([
			"Gadget lacks the rule TypeNeverChanges (a record on the kit's common part)",
			"Gadget lacks the command GadgetPurge (a record that can be purged)",
			"Gadget lacks the event GadgetPurged (a record that can be purged)",
		])
	})
})

/** What ground rule 4 reads of a record: where it starts, its events, and how each changes it. */
export interface RecordHistory {
	readonly initial: unknown
	readonly events: ReadonlyArray<{ readonly tag: string; readonly ast: SchemaAST.AST }>
	readonly evolve: { readonly [tag: string]: Evolve }
}

/**
 * How a record's evolve handler is called here: with its state, a stand-in
 * event and a stand-in envelope. Declared as a method, so that every record's
 * own handler, which takes its own state and event, is one.
 */
interface Handlers {
	evolve(state: unknown, event: unknown, envelope: unknown): object
}
type Evolve = Handlers["evolve"]

/** A stand-in for any value an event carries: each is new, so a field set from one is seen to change. */
const anyValue = () =>
	new Proxy(
		{},
		{
			get: (_, key) =>
				key === Symbol.toPrimitive ? () => "any" : typeof key === "symbol" ? undefined : anyValue(),
		},
	)

/** A state as it is, and its fields by name. */
interface Snapshot {
	readonly state: unknown
	readonly fields: ReadonlyMap<string, unknown>
}

const snapshot = (state: unknown): Snapshot => ({
	state,
	fields: new Map(typeof state === "object" && state !== null ? Object.entries(state) : []),
})

/**
 * What says where a record is rather than what it holds: its stage, and the
 * version of its stream every event moves (the kit's changedAt).
 */
const BOOKKEEPING = new Set(["_tag", "changedAt"])

const changesAField = (before: Snapshot, after: Snapshot) =>
	[...new Set([...before.fields.keys(), ...after.fields.keys()])].some(
		(key) => !BOOKKEEPING.has(key) && !Object.is(before.fields.get(key), after.fields.get(key)),
	)

/**
 * The events of a record that change a value and do not carry from and to
 * (ground rule 4). Each event is applied, with stand-in values, to the record
 * as each of its first events leaves it: an event that changes a field other
 * than the state's tag changes a value. A first event (one that moves the
 * record out of its initial tag) has nothing to change from.
 */
export const changesWithoutFromAndTo = (record: RecordHistory): ReadonlyArray<string> => {
	const apply = (tag: string, before: Snapshot): Snapshot => {
		const handler = record.evolve[tag]
		const event = new Proxy({}, { get: (_, key) => (key === "_tag" ? tag : anyValue()) })
		return handler === undefined ? before : snapshot(handler(before.state, event, anyValue()))
	}
	const initial = snapshot(record.initial)
	const initialTag = initial.fields.get("_tag")
	const firsts = new Set(
		record.events.flatMap((event) =>
			initialTag !== undefined && apply(event.tag, initial).fields.get("_tag") !== initialTag
				? [event.tag]
				: [],
		),
	)
	const started = firsts.size === 0 ? [initial] : [...firsts].map((tag) => apply(tag, initial))
	return record.events.flatMap((event) => {
		const names = new Set(fieldsOf(event.ast).map((field) => field.name))
		const changes =
			!firsts.has(event.tag) &&
			started.some((state) => changesAField(state, apply(event.tag, state)))
		return changes && (!names.has("from") || !names.has("to")) ? [event.tag] : []
	})
}

/**
 * Events that change a value without from and to, each with why. They are
 * stored as they are: carrying from and to would change what is stored.
 */
const CHANGES_WITHOUT_FROM = {
	CodeSessionPrompted:
		"sets the prompt once, from none, right after the start; it cannot be undone",
	CodeSessionAttached:
		"attaches the run once, from none (a session's run never changes), and clears a failure",
	CodeSessionFailedToStart: "records why the start failed, from none; an attach clears it",
} as const

describe("ground rule 4: an event that changes a value carries from and to", () => {
	const found = Kira.aggregates.flatMap((aggregate) =>
		changesWithoutFromAndTo({
			initial: aggregate.definition.initial,
			events: aggregate.definition.events,
			evolve: aggregate.definition.evolve,
		}),
	)

	it("every event that changes a value carries from and to, but the ones allowed, each for its reason", () => {
		expect(found.toSorted()).toEqual(Object.keys(CHANGES_WITHOUT_FROM).toSorted())
	})

	it("finds a planted change without from, and passes a first event, a move and an archive", () => {
		interface Widget {
			readonly _tag: "Absent" | "Live" | "Archived"
			readonly size: number
			readonly place: number
		}
		const stamp = Schema.Struct({ by: Schema.String })
		const planted: RecordHistory = {
			initial: { _tag: "Absent", size: 0, place: 0 },
			events: [
				{ tag: "Made", ast: Schema.Struct({ size: Schema.Int, stamp }).ast },
				{ tag: "Resized", ast: Schema.Struct({ to: Schema.Int, stamp }).ast },
				{ tag: "Moved", ast: Schema.Struct({ from: Schema.Int, to: Schema.Int, stamp }).ast },
				{ tag: "Archived", ast: Schema.Struct({ stamp }).ast },
			],
			evolve: {
				Made: (_: Widget, event: { readonly size: number }): Widget => ({
					_tag: "Live",
					size: event.size,
					place: 0,
				}),
				Resized: (widget: Widget, event: { readonly to: number }): Widget => ({
					...widget,
					size: event.to,
				}),
				Moved: (widget: Widget, event: { readonly to: number }): Widget => ({
					...widget,
					place: event.to,
				}),
				Archived: (widget: Widget): Widget => ({ ...widget, _tag: "Archived" }),
			},
		}
		expect(changesWithoutFromAndTo(planted)).toEqual(["Resized"])
	})
})
/**
 * The words of a field's name that say it holds a credential, a secret or a
 * tool's input (NoSecretInHistory). A name is split into its words: apiKey is
 * "api" and "key", tool_input is "tool" and "input".
 */
const SECRET_WORDS = new Set([
	"token",
	"tokens",
	"secret",
	"secrets",
	"password",
	"passwords",
	"passwd",
	"passphrase",
	"credential",
	"credentials",
	"key",
	"keys",
	"cookie",
	"cookies",
	"bearer",
	"authorization",
	"otp",
	"input",
	"inputs",
	"args",
	"arguments",
])

const wordsOf = (name: string) =>
	name
		.replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter((word) => word.length > 0)

/**
 * The places in a schema that could hold a credential, a secret or a tool's
 * input: a field whose name says so, or a value marked Redacted. A sealed
 * reference holds a reference, not the text.
 */
export const secrets = (ast: SchemaAST.AST, at: string): ReadonlyArray<string> => {
	switch (ast._tag) {
		case "Objects":
			return [
				...ast.propertySignatures.flatMap((field) => {
					const path = `${at}.${String(field.name)}`
					return [
						...(wordsOf(String(field.name)).some((word) => SECRET_WORDS.has(word)) ? [path] : []),
						...secrets(field.type, path),
					]
				}),
				...ast.indexSignatures.flatMap((index) => secrets(index.type, `${at}[]`)),
			]
		case "Union":
			return [...new Set(ast.types.flatMap((type) => secrets(type, at)))]
		case "Declaration":
			return ast.annotations?.["expected"] === "Redacted"
				? [at]
				: ast.typeParameters.flatMap((type) => secrets(type, at))
		case "Arrays":
			return [...ast.elements, ...ast.rest].flatMap((type) => secrets(type, `${at}[]`))
		default:
			return []
	}
}

/** Fields whose names read like a secret but hold none, each with why. None yet. */
const NOT_SECRETS: Readonly<Record<string, string>> = {}

describe("NoSecretInHistory: no credential, secret or tool input in an event", () => {
	const found = events.flatMap((event) => secrets(event.ast, event.tag))

	it("no event has a field that could hold one, but the ones allowed, each for its reason", () => {
		expect(found.toSorted()).toEqual(Object.keys(NOT_SECRETS).toSorted())
	})

	it("finds a planted key, token, password, tool input or redacted value", () => {
		const planted = Schema.Struct({
			apiKey: Schema.String,
			auth: Schema.Struct({ refresh_token: Schema.String, user: Schema.String }),
			password: Schema.NullOr(Schema.String),
			toolInput: Schema.Unknown,
			pin: Schema.Redacted(Schema.String),
			monkey: Schema.String,
			session: Schema.String,
			stamp: Schema.Struct({ by: Schema.String }),
		})
		expect(secrets(planted.ast, "Planted")).toEqual([
			"Planted.apiKey",
			"Planted.auth.refresh_token",
			"Planted.password",
			"Planted.toolInput",
			"Planted.pin",
		])
	})
})
