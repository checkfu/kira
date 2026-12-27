import { dayLabel, exactMoment, filedOn, slaLeft, todayIso, dayFromIso, dayToIso } from "./Dates.ts"
import type { Item, Property, Value } from "./ui/uicontext/components/domain/Record.ts"
import { isMember } from "./Members.ts"
import type { Issue, IssueChange, Person } from "./Issue.ts"
import {
	dueStanding,
	issueKey,
	Priority,
	PRIORITIES,
	priorityLabel,
	Status,
	STATUSES,
	statusLabel,
} from "./Issue.ts"
import { connectionName } from "@kira/board/Bots"
import { ESTIMATES, Estimate } from "@kira/board/Issues"
import { Schema } from "effect"
import { color, signal, status as statusColor } from "./ui/uicontext/components/tokens.stylex.ts"
import { issueHref } from "./routes.ts"
import { faceOf } from "./bots/Face.ts"
import type { BotChoice, CycleListed, Label, MilestoneListed } from "./Kira.ts"
import type { Project } from "./Project.ts"
import { projectRing, projectStatusLabel } from "./Project.ts"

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
	// what is being done heads a list, as the board reads it out (see status_rank in Tables.ts)
	groupOrder: [
		"in_progress",
		"in_review",
		"todo",
		"backlog",
		"triage",
		"done",
		"canceled",
		"duplicate",
	] satisfies ReadonlyArray<Status>,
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

export const issueFields: ReadonlyArray<Property> = [statusField, priorityField]

/** A status's mark, as every list of issues draws it. */
export const statusGlyph = (status: string) =>
	issueFields
		.find((field) => field.key === "status")
		?.options?.find((option) => option.value === status)?.glyph

/** An issue's points: 1, 2, 3, 5 or 8, or none. A choice, its values the points as text. */
export const estimateField: Property = {
	key: "estimate",
	label: "Estimate",
	kind: "select",
	empty: "No estimate",
	emptyAs: "blank",
	options: ESTIMATES.map((points) => ({
		value: String(points),
		label: points === 1 ? "1 point" : `${points} points`,
		glyph: { _tag: "Text" as const, text: String(points) },
	})),
}

/**
 * The day an issue is due. A list shows it quietly, in the danger colour once it is past and the
 * issue still owed; it is set on the issue's page.
 */
const dueField: Property = {
	key: "due",
	label: "Due date",
	kind: "date",
	empty: "No due date",
	emptyAs: "blank",
	readOnly: "Set on the issue's page",
}

/** Today, as an issue's due day is kept. */
export const today = () => dayFromIso(todayIso()) ?? 0

/** The time an issue's SLA leaves it, as a list and a board show it; undefined while none runs. */
export const slaOf = (
	issue: { readonly slaBy?: number | null | undefined },
	now: number | null,
) => {
	const by = issue.slaBy ?? null
	return by === null || now === null
		? undefined
		: {
				label: slaLeft(by, now),
				note: `SLA: by ${exactMoment(by)}`,
				tone: by <= now ? ("danger" as const) : ("quiet" as const),
			}
}

export const toItem =
	(
		prefix: string,
		on = today(),
		/** the shared time (`nowOf(h)`), for what an SLA leaves; null, as before its first reading, says none */
		now: number | null = null,
	) =>
	(issue: Issue): Item => {
		const sla = slaOf(issue, now)
		return {
			id: issue.id,
			title: issue.title,
			href: issueHref(prefix, issue),
			prefix: issueKey(prefix, issue),
			values: {
				status: issue.status,
				priority: issue.priority === "none" ? null : issue.priority,
				created: filedOn(issue.createdAt),
				assignee: issue.assignee,
				delegate: issue.delegate,
				labels: issue.labels.length === 0 ? null : [...issue.labels],
				project: issue.project,
				// counted in the words the issue's own page uses: a percent alone ("0%") says not of what
				subIssues:
					issue.subIssues === 0 ? null : `${issue.subIssuesDone} of ${issue.subIssues} done`,
				due: dayToIso(issue.due),
				estimate: issue.estimate === null ? null : String(issue.estimate),
				// the issue it is under: the list nests a sub-issue beneath it (`shownOf`'s subItems)
				parent: issue.parent,
				// the group by milestone: an id, named by the field `groupFields` makes
				milestone: issue.milestone,
				// the group by cycle, the same
				cycle: issue.cycle,
				// what the groups by due day and by month filed are made of: not a column of its own
				dueDay: dayToIso(issue.due),
				createdMonth: monthOf(issue.createdAt),
				sla: sla?.label ?? null,
			},
			// said by a sub-issue that stands apart from its parent: whose it is
			...(issue.parentNumber === null || issue.parentNumber === undefined
				? {}
				: { under: `↳ parent ${issueKey(prefix, { number: issue.parentNumber })}` }),
			cells: {
				// a row shows two dates side by side: each says on hover which one it is
				...(issue.due === null
					? {}
					: {
							due: {
								note: `Due ${dayLabel(issue.due) ?? ""}`,
								...(dueStanding(issue, on) === "overdue" ? { tone: "danger" as const } : {}),
							},
						}),
				...(sla === undefined
					? {}
					: {
							sla: {
								note: sla.note,
								...(sla.tone === "danger" ? { tone: "danger" as const } : {}),
							},
						}),
				created: {
					note: `Filed ${dayLabel(dayFromIso(todayIso(new Date(issue.createdAt)))) ?? ""}`,
				},
			},
		}
	}

const decodeStatus = Schema.decodeUnknownOption(Status)
const decodePriority = Schema.decodeUnknownOption(Priority)

export const changeOf = (key: string, value: Value): IssueChange | undefined => {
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
	if (key === "estimate") {
		const points = value === null || value === "" ? null : Number(value)
		return points === null
			? { estimate: null }
			: Schema.is(Estimate)(points)
				? { estimate: points }
				: undefined
	}
	if (key === "milestone" && (value === null || typeof value === "string")) {
		return { milestone: value === null || value === "" ? null : value }
	}
	if (key === "cycle" && (value === null || typeof value === "string")) {
		return { cycle: value === null || value === "" ? null : value }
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

/** A project's own icon, wherever one is named on an issue: its status is another thing. */
const PROJECT_GLYPH = { _tag: "Text", text: "", icon: "cube" } as const

/**
 * The project field: the projects an issue can join. A picker shows each one's status ring; on an
 * issue, in a list or on a board, it is a chip with a project's icon that says the status on hover.
 */
export const projectField = (
	projects: ReadonlyArray<Project>,
	/** "live": an archived project still reads as an issue's value, but no picker offers it */
	offering: "live" | "all" = "all",
): Property => ({
	key: "project",
	label: "Project",
	kind: "select",
	empty: "No project",
	options: projects.map((project) => ({
		value: project.id,
		label: project.title,
		glyph: projectRing(project.status),
		...(offering === "live" && project.archived ? { offered: false } : {}),
		chip: {
			glyph: PROJECT_GLYPH,
			note: `${project.title}, ${projectStatusLabel[project.status]}`,
		},
	})),
})

/**
 * The milestone field on an issue's page: the milestones of the issue's own project, each with
 * how many of its issues are done. Offered only where the project has some.
 */
export const milestoneField = (milestones: ReadonlyArray<MilestoneListed>): Property => ({
	key: "milestone",
	label: "Milestone",
	kind: "select",
	empty: "No milestone",
	options: milestones.map((milestone) => ({
		value: milestone.id,
		label: milestone.name,
	})),
})

/**
 * What a list's group by milestone is made of: a group for each milestone, the projects in the
 * order of their names and each project's in the order it keeps them, named with its project's
 * where more than one project has milestones. Not a column, and set on the issue's page.
 */
export const milestonesField = (
	milestones: ReadonlyArray<MilestoneListed>,
	projects: ReadonlyArray<Project>,
): Property => {
	const titles = new Map(projects.map((project) => [project.id, project.title]))
	const several = new Set(milestones.map((milestone) => milestone.project)).size > 1
	const ordered = milestones.toSorted((a, b) =>
		(titles.get(a.project) ?? "").localeCompare(titles.get(b.project) ?? ""),
	)
	return {
		key: "milestone",
		label: "Milestone",
		kind: "select",
		empty: "No milestone",
		readOnly: "Set on the issue's page",
		options: ordered.map((milestone) => ({
			value: milestone.id,
			label: several
				? `${titles.get(milestone.project) ?? "Project"} · ${milestone.name}`
				: milestone.name,
		})),
	}
}

/**
 * The cycle field: the workspace's cycles, the earliest first. A closed one still names what is in
 * it, but no picker offers it; the filter offers them all.
 */
export const cycleField = (
	cycles: ReadonlyArray<CycleListed>,
	offering: "open" | "all" = "open",
): Property => ({
	key: "cycle",
	label: "Cycle",
	kind: "select",
	empty: "No cycle",
	options: cycles.map((cycle) => ({
		value: cycle.id,
		label: cycle.name,
		...(offering === "open" && cycle.closed ? { offered: false } : {}),
	})),
})

/** A field that names another issue, picked from the issues a search finds. */
const issueField =
	(key: string, label: string, empty: string) =>
	(candidates: ReadonlyArray<{ readonly id: string; readonly label: string }>): Property => ({
		key,
		label,
		kind: "select",
		empty,
		options: candidates.map((issue) => ({ value: issue.id, label: issue.label })),
	})

/** The issue a duplicate points at. */
export const originalField = issueField("original", "Duplicate of", "Not a duplicate")
/** The issue a sub-issue is under. */
export const parentField = issueField("parent", "Parent", "No parent")

export const personGlyph = (person: Person) => ({
	_tag: "Person" as const,
	id: person.email,
	name: person.name,
	agent: false,
})

/**
 * The assignee: whose the issue is. With `bots`, its menu offers the connected ones after the
 * people: picking one gives it the work and leaves the assignee as they are.
 */
export const assigneeField = (
	people: ReadonlyArray<Person>,
	bots: ReadonlyArray<BotChoice> = [],
): Property => ({
	key: "assignee",
	label: "Assignee",
	kind: "person",
	empty: "No assignee",
	emptyAs: "ring",
	// someone invited or removed still names the issues they hold; no picker offers them
	options: people.map((person) => ({
		value: person.email,
		label: person.name,
		glyph: personGlyph(person),
		offered: isMember(person),
	})),
	...(bots.some((bot) => bot.connected)
		? {
				also: {
					key: "delegate",
					heading: "Bots",
					empty: NO_BOT,
					options: delegateField(bots).options ?? [],
				},
			}
		: {}),
})

/** What an issue no bot is doing reads as. */
const NO_BOT = "No bot"

/**
 * What each of a person's bots is called where they are listed together, by id: its one name
 * (`connectionName`), numbered among every connection of its app, as the door names it. One no
 * longer connected says so.
 */
export const botNames = (bots: ReadonlyArray<BotChoice>): ReadonlyMap<string, string> =>
	new Map(
		bots.map((bot) => {
			const name = connectionName(bots, bot)
			return [bot.id, bot.connected ? name : `${name} · disconnected`]
		}),
	)

/**
 * The delegate field. A picker offers the bots that can be given work, and
 * keeps the one named now (`current`) even if it was disconnected, so its name
 * still shows; a list shows every bot ever named (`current: "all"`). Each is
 * named apart from the others it is listed with (`botNames`). A bot made in kira is drawn by its
 * own face, as in the Bots list and a chat; an app someone connected has none, so the agent's mark.
 */
export const delegateField = (
	bots: ReadonlyArray<BotChoice>,
	current: string | null | "all" = null,
): Property => {
	const listed = bots.filter((bot) => current === "all" || bot.connected || bot.id === current)
	const names = botNames(bots)
	return {
		key: "delegate",
		label: "Delegate",
		kind: "person",
		empty: NO_BOT,
		emptyAs: "dash",
		options: listed.map((bot) => {
			const name = names.get(bot.id) ?? bot.client
			return {
				value: bot.id,
				label: name,
				glyph:
					bot.emoji === undefined
						? { _tag: "Person" as const, id: bot.id, name, agent: true }
						: {
								_tag: "Face" as const,
								persona: faceOf({ id: bot.id, emoji: bot.emoji }),
								small: true,
							},
			}
		}),
	}
}

/** An archived label can still be picked for removal after its name has been reused. */
export const labelChoices = (labels: ReadonlyArray<Label>) => {
	const names = Map.groupBy(labels, (label) => label.name.toLowerCase())
	const suffixes = new Map<string, string>()
	for (const group of names.values()) {
		if (group.length > 1) {
			const archived = group.filter((label) => label.archived)
			for (const [index, label] of archived.entries()) {
				suffixes.set(label.id, archived.length === 1 ? " (archived)" : ` (archived ${index + 1})`)
			}
		}
	}
	return labels.map((label) => ({ label, name: label.name + (suffixes.get(label.id) ?? "") }))
}

/**
 * The labels field: the workspace's labels, each a dot of its colour and its name. With `makes`, a
 * name typed into the picker that no label has becomes a new one. One archived still shows where
 * it stays; its pickers leave it out (`hidden`), or offer it `marked` as archived, as the filter
 * does, which still narrows a list to one.
 */
export const labelsField = (
	labels: ReadonlyArray<Label>,
	makes = true,
	archived: "hidden" | "marked" = "hidden",
): Property => ({
	key: "labels",
	label: "Labels",
	kind: "multiSelect",
	empty: "No labels",
	emptyAs: "blank",
	...(makes ? { create: "New label" } : {}),
	options: labelChoices(labels).map(({ label, name }) => ({
		value: label.id,
		label: name,
		tone: label.color,
		...(!label.archived ? {} : archived === "hidden" ? { offered: false } : { hint: "Archived" }),
	})),
})

/** The month a time falls in, "2026-12", as a person's clock has it. */
const monthOf = (time: number): string => {
	const at = new Date(time)
	return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}`
}

/**
 * The fields a list's groups by due day and by month filed are made of: a group for each day or
 * month the issues held fall in, the soonest due first and the latest filed first. They are not
 * columns, and name nothing a person edits.
 */
const groupFields = (
	issues: ReadonlyArray<Issue>,
	milestones: ReadonlyArray<MilestoneListed>,
	projects: ReadonlyArray<Project>,
	cycles: ReadonlyArray<CycleListed>,
): ReadonlyArray<Property> => {
	const days = [
		...new Set(issues.flatMap((issue) => (issue.due === null ? [] : [dayToIso(issue.due) ?? ""]))),
	]
		.filter((day) => day !== "")
		.toSorted()
	const months = [...new Set(issues.map((issue) => monthOf(issue.createdAt)))]
		.toSorted()
		.toReversed()
	return [
		{
			key: "dueDay",
			label: "Due date",
			kind: "select",
			empty: "No due date",
			readOnly: "Set on the issue's page",
			options: days.map((day) => ({ value: day, label: dayLabel(dayFromIso(day)) ?? day })),
		},
		milestonesField(milestones, projects),
		cycleField(cycles),
		{
			key: "createdMonth",
			label: "Created",
			kind: "select",
			readOnly: "Set when the issue was filed",
			options: months.map((month) => ({
				value: month,
				label: new Date(`${month}-15T12:00:00`).toLocaleDateString("en-US", {
					month: "long",
					year: "numeric",
				}),
			})),
		},
	]
}

export const listAccess = (fields: ReadonlyArray<Property>, looking: boolean) =>
	looking
		? fields.map((field) =>
				field.readOnly === undefined
					? { ...field, readOnly: "Only members can change this." }
					: field,
			)
		: fields

export const listFields = (
	people: ReadonlyArray<Person>,
	projects: ReadonlyArray<Project>,
	bots: ReadonlyArray<BotChoice> = [],
	labels: ReadonlyArray<Label> = [],
	issues: ReadonlyArray<Issue> = [],
	milestones: ReadonlyArray<MilestoneListed> = [],
	cycles: ReadonlyArray<CycleListed> = [],
): ReadonlyArray<Property> => [
	...issueFields,
	assigneeField(people, bots),
	// in a list an issue with no bot shows nothing there, not a dash
	{ ...delegateField(bots, "all"), emptyAs: "blank" },
	labelsField(labels),
	projectField(projects, "live"),
	estimateField,
	dueField,
	{ key: "sla", label: "SLA", kind: "text", empty: "", readOnly: "Counted down to by its SLA" },
	// no column: the list nests a sub-issue under the issue this names
	{ key: "parent", label: "Parent", kind: "text", empty: "", readOnly: "Set on the issue's page" },
	{ key: "created", label: "Created", kind: "text", readOnly: "Set when the issue was filed" },
	...groupFields(issues, milestones, projects, cycles),
	{
		key: "subIssues",
		label: "Sub-issues done",
		kind: "text",
		empty: "",
		readOnly: "Worked out from its sub-issues",
	},
]

/**
 * The keys that open an issue's field, the same in the list, on the issue's own
 * page and in the actions palette.
 */
export const ISSUE_KEYS = [
	{ id: "issue.status", key: "s", field: "status" },
	{ id: "issue.priority", key: "p", field: "priority" },
	{ id: "issue.assignee", key: "a", field: "assignee" },
	{ id: "issue.project", key: "m", field: "project" },
] as const

/**
 * The keys a list's rows and an issue's page take: the issue keys, and L for the labels. A board
 * takes the issue keys alone, since its L goes to the column beside.
 */
export const LIST_FIELD_KEYS = [
	...ISSUE_KEYS,
	{ id: "issue.labels", key: "l", field: "labels" },
] as const

/** The key for an issue's field and the id a person changes it by, as the palette's entry holds them. */
export const issueKeyFor = (field: (typeof LIST_FIELD_KEYS)[number]["field"]) => {
	const row = LIST_FIELD_KEYS.find((entry) => entry.field === field)
	return { key: row?.key, keyId: row?.id }
}
