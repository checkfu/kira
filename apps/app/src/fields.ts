import { filedOn } from "./Dates.ts"
import type { Item, Property, Value } from "./ui/uicontext/components/domain/Record.ts"
import { isMember } from "./Members.ts"
import type { Task, TaskChange, Person } from "./Task.ts"
import {
	taskKey,
	Priority,
	PRIORITIES,
	priorityLabel,
	Status,
	STATUSES,
	statusLabel,
} from "./Task.ts"
import { Schema } from "effect"
import { color, signal, status as statusColor } from "./ui/uicontext/components/tokens.stylex.ts"
import { taskHref } from "./routes.ts"
import type { AgentChoice } from "./Kira.ts"
import type { Project } from "./Project.ts"
import { projectRing } from "./Project.ts"

const ring = (status: Status) => {
	const label = statusLabel[status]
	switch (status) {
		case "triage":
			return {
				_tag: "Ring" as const,
				color: statusColor.triage,
				progress: 1,
				mark: "swap" as const,
				label,
			}
		case "backlog":
			return { _tag: "Ring" as const, color: statusColor.backlog, progress: 0, dashed: true, label }
		case "todo":
			return { _tag: "Ring" as const, color: statusColor.todo, progress: 0, label }
		case "in_progress":
			return { _tag: "Ring" as const, color: statusColor.progress, progress: 0.5, label }
		case "in_review":
			return { _tag: "Ring" as const, color: signal.success, progress: 0.75, label }
		case "done":
			return {
				_tag: "Ring" as const,
				color: color.accent,
				progress: 1,
				mark: "check" as const,
				label,
			}
		case "duplicate":
			return {
				_tag: "Ring" as const,
				color: statusColor.canceled,
				progress: 1,
				mark: "slash" as const,
				label,
			}
		case "canceled":
			return {
				_tag: "Ring" as const,
				color: statusColor.canceled,
				progress: 1,
				mark: "cross" as const,
				label,
			}
	}
}

const bars: Record<Exclude<Priority, "none">, number> = { urgent: 3, high: 3, medium: 2, low: 1 }

export const statusField: Property = {
	key: "status",
	label: "Status",
	kind: "select",
	required: true,
	options: STATUSES.map((status) => ({
		value: status,
		label: statusLabel[status],
		glyph: ring(status),
		// a duplicate names its original: "Duplicate of" in the properties gives the status
		...(status === "duplicate" ? { offered: false } : {}),
	})),
}

export const priorityField: Property = {
	key: "priority",
	label: "Priority",
	kind: "select",
	empty: "No priority",
	emptyAs: "dash",
	options: PRIORITIES.filter((p) => p !== "none").map((priority) => ({
		value: priority,
		label: priorityLabel[priority],
		glyph: {
			_tag: "Bars" as const,
			level: bars[priority],
			...(priority === "urgent" ? { alert: true } : {}),
			label: priorityLabel[priority],
		},
	})),
}

export const taskFields: ReadonlyArray<Property> = [statusField, priorityField]

const HEALTHS = [
	{ value: "on_track", label: "On track", color: color.success },
	{ value: "at_risk", label: "At risk", color: color.warning },
	{ value: "off_track", label: "Off track", color: color.danger },
] as const

/** How a project is going, from its latest update: a coloured dot and its words. */
export const healthField: Property = {
	key: "health",
	label: "Health",
	kind: "select",
	required: true,
	options: HEALTHS.map((health) => ({
		value: health.value,
		label: health.label,
		glyph: { _tag: "Swatch" as const, color: health.color, label: health.label },
	})),
}

/** A health's option: its label and dot. */
export const healthOption = (health: string | null) =>
	healthField.options?.find((option) => option.value === health)

export const toItem =
	(prefix: string) =>
	(task: Task): Item => ({
		id: task.id,
		title: task.title,
		href: taskHref(prefix, task),
		prefix: taskKey(prefix, task),
		values: {
			status: task.status,
			priority: task.priority === "none" ? null : task.priority,
			created: filedOn(task.createdAt),
			assignee: task.assignee,
			delegate: task.delegate,
			project: task.project,
			subtasks: task.subtasks === 0 ? null : task.subtasksDone / task.subtasks,
		},
	})

const decodeStatus = Schema.decodeUnknownOption(Status)
const decodePriority = Schema.decodeUnknownOption(Priority)

export const changeOf = (key: string, value: Value): TaskChange | undefined => {
	if (key === "title" && typeof value === "string" && value.trim() !== "") {
		return { title: value.trim() }
	}
	if (key === "status") {
		const status = decodeStatus(value)
		return status._tag === "Some" ? { status: status.value } : undefined
	}
	if (key === "priority") {
		const priority = decodePriority(value ?? "none")
		return priority._tag === "Some" ? { priority: priority.value } : undefined
	}
	if (key === "assignee" && (value === null || typeof value === "string")) {
		return { assignee: value === null || value === "" ? null : value }
	}
	if (key === "project" && (value === null || typeof value === "string")) {
		return { project: value === null || value === "" ? null : value }
	}
	if (key === "delegate" && (value === null || typeof value === "string")) {
		return { delegate: value === null || value === "" ? null : value }
	}
	return undefined
}

/** The project field: the projects a task can join, each with its status ring. */
export const projectField = (projects: ReadonlyArray<Project>): Property => ({
	key: "project",
	label: "Project",
	kind: "select",
	empty: "No project",
	options: projects.map((project) => ({
		value: project.id,
		label: project.title,
		glyph: projectRing(project.status),
	})),
})

/** A field that names another task, picked from the tasks a search finds. */
const taskField =
	(key: string, label: string, empty: string) =>
	(candidates: ReadonlyArray<{ readonly id: string; readonly label: string }>): Property => ({
		key,
		label,
		kind: "select",
		empty,
		options: candidates.map((task) => ({ value: task.id, label: task.label })),
	})

/** The task a duplicate points at. */
export const originalField = taskField("original", "Duplicate of", "Not a duplicate")
/** The task a subtask is under. */
export const parentField = taskField("parent", "Parent", "No parent")

export const personGlyph = (person: Person) => ({
	_tag: "Person" as const,
	id: person.email,
	name: person.name,
	agent: false,
})

export const assigneeField = (people: ReadonlyArray<Person>): Property => ({
	key: "assignee",
	label: "Assignee",
	kind: "person",
	empty: "No assignee",
	emptyAs: "ring",
	// someone invited or removed still names the tasks they hold; no picker offers them
	options: people.map((person) => ({
		value: person.email,
		label: person.name,
		glyph: personGlyph(person),
		offered: isMember(person),
	})),
})

/**
 * The delegate field. A picker offers the agents that can be given work, and
 * keeps the one named now (`current`) even if it was disconnected, so its name
 * still shows; a list shows every agent ever named (`current: "all"`).
 */
export const delegateField = (
	agents: ReadonlyArray<AgentChoice>,
	current: string | null | "all" = null,
): Property => ({
	key: "delegate",
	label: "Delegate",
	kind: "person",
	empty: "No agent",
	emptyAs: "dash",
	options: agents.flatMap((agent) =>
		current === "all" || agent.connected || agent.id === current
			? [
					{
						value: agent.id,
						label: agent.client,
						glyph: { _tag: "Person" as const, id: agent.id, name: agent.client, agent: true },
					},
				]
			: [],
	),
})

export const listFields = (
	people: ReadonlyArray<Person>,
	projects: ReadonlyArray<Project>,
	agents: ReadonlyArray<AgentChoice> = [],
): ReadonlyArray<Property> => [
	...taskFields,
	assigneeField(people),
	// in a list a task with no agent shows nothing there, not a dash
	{ ...delegateField(agents, "all"), emptyAs: "blank" },
	projectField(projects),
	{ key: "created", label: "Created", kind: "text", readOnly: "Set when the task was filed" },
	{
		key: "subtasks",
		label: "Subtasks done",
		kind: "number",
		format: { style: "percent", decimals: 0 },
		empty: "",
		readOnly: "Worked out from its subtasks",
	},
]

/**
 * The keys that open a task's field, the same in the list, on the task's own
 * page and in the actions palette.
 */
export const TASK_KEYS = [
	{ key: "s", field: "status" },
	{ key: "p", field: "priority" },
	{ key: "a", field: "assignee" },
	{ key: "m", field: "project" },
] as const

/** The key for a task's field, as the palette shows it. */
export const taskKeyFor = (field: (typeof TASK_KEYS)[number]["field"]) =>
	TASK_KEYS.find((entry) => entry.field === field)?.key
