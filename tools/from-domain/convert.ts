/**
 * Turns a saved copy of a workspace kept by the old event-sourced version
 * into a backup the board restores. Run once, at the switch:
 *
 *   node tools/from-domain/convert.ts <folder with the saved tables> <backup.json>
 *
 * The folder holds one .jsonl file per table: history_events, text,
 * task_cards, project_cards. What records are now comes from the cards;
 * their history comes from the events.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

type Json = null | string | number | boolean | Array<Json> | { [key: string]: Json }
type Line = { [key: string]: Json }

const [folder, out] = process.argv.slice(2)
if (folder === undefined || out === undefined) {
	throw new Error("usage: node tools/from-domain/convert.ts <folder> <backup.json>")
}
const table = (name: string): Array<Line> =>
	readFileSync(join(folder, `${name}.jsonl`), "utf8")
		.split("\n")
		.filter((line) => line !== "")
		.map((line) => JSON.parse(line) as Line)

const texts = new Map(
	table("text").map((row) => [`text.${row["digest"]}`, JSON.parse(String(row["body"])) as string]),
)
const problems: Array<string> = []
const textOf = (box: Json | undefined): string => {
	const text = typeof box === "string" ? texts.get(box) : undefined
	if (text === undefined) {
		problems.push(`no text for ${String(box)}`)
		return ""
	}
	return text
}
const title = (text: string, id: string) => {
	const fitted = text.trim().slice(0, 256)
	if (fitted !== text) {
		problems.push(`title of ${id} trimmed or cut to 256`)
	}
	return fitted === "" ? "Untitled" : fitted
}

const events = table("history_events")
	.map((event) => ({
		record: String(event["record"]),
		seq: Number(event["seq"]),
		id: String(event["id"]),
		type: String(event["type"]),
		name: String(event["name"]),
		at: Number(event["at"]),
		by: String(event["stamp_by"]),
		kind: String(event["stamp_kind"]),
		for: event["stamp_for"] === null ? null : String(event["stamp_for"]),
		door:
			event["door"] === "mcp" || event["door"] === "bridge"
				? "mcp"
				: event["door"] === "import"
					? "import"
					: event["door"] === "system"
						? "system"
						: "screen",
		payload: JSON.parse(String(event["payload"] ?? "{}")) as { [key: string]: Json },
	}))
	.toSorted((a, b) => a.at - b.at || a.record.localeCompare(b.record) || a.seq - b.seq)

/** What an event changed: a field with what it was and became, or the record's creation. */
const FIELDS: { [suffix: string]: string } = {
	Renamed: "title",
	Described: "description",
	StatusSet: "status",
	PrioritySet: "priority",
	Assigned: "assignee",
	ProjectSet: "project",
	LeadSet: "lead",
	StartSet: "start",
	TargetSet: "target",
}
const CREATED = ["TaskFiled", "TaskImported", "ProjectCreated"]
const changeOf = (event: (typeof events)[number]) => {
	if (CREATED.includes(event.name)) {
		return { field: "created" as const }
	}
	const suffix = event.name.replace(/^(Task|Project)/u, "")
	if (suffix === "Archived" || suffix === "Restored") {
		return { field: "archived", was: suffix === "Restored", now: suffix === "Archived" }
	}
	const field = FIELDS[suffix]
	if (field === undefined) {
		return undefined
	}
	const value = (side: Json | undefined): Json =>
		field === "title" || field === "description" ? textOf(side) : (side ?? null)
	return { field, was: value(event.payload["from"]), now: value(event.payload["to"]) }
}

const tasks: Array<Line> = []
const projects: Array<Line> = []
const changes: Array<Line> = []
const records = new Map<
	string,
	{ type: "task" | "project"; row: Line; first: { [field: string]: Json } }
>()

const millis = (iso: Json | undefined) => new Date(String(iso)).getTime()
for (const stored of table("project_cards")) {
	const card = JSON.parse(String(stored["card"])) as { [key: string]: Json }
	const id = String(card["id"])
	const row: Line = {
		id,
		title: title(textOf((card["title"] as Line)["box"]), id),
		description: "",
		status: card["status"] ?? "backlog",
		priority: card["priority"] ?? "none",
		lead: card["lead"] ?? null,
		start: card["start"] ?? null,
		target: card["target"] ?? null,
		archived: card["archived"] === true ? 1 : 0,
		created_at: millis(card["createdAt"]),
		updated_at: millis(card["updatedAt"]),
	}
	projects.push(row)
	records.set(id, { type: "project", row, first: {} })
}
for (const stored of table("task_cards")) {
	const card = JSON.parse(String(stored["card"])) as { [key: string]: Json }
	const id = String(card["id"])
	const row: Line = {
		id,
		number: card["number"] ?? 0,
		title: title(textOf((card["title"] as Line)["box"]), id),
		description: "",
		status: card["status"] ?? "backlog",
		priority: card["priority"] ?? "none",
		assignee: card["assignee"] ?? null,
		project: card["project"] ?? null,
		archived: card["archived"] === true ? 1 : 0,
		created_at: millis(card["filedAt"]),
		updated_at: millis(card["updatedAt"]),
	}
	tasks.push(row)
	records.set(id, { type: "task", row, first: {} })
}

const agents = new Map<string, Line>()
const people: Array<Line> = []
let lastNumber = Math.max(0, ...tasks.map((task) => Number(task["number"])))
const skipped = new Map<string, number>()
const pending: Array<{ line: Line; created: boolean; record: string }> = []
for (const event of events) {
	if (event.name === "PersonJoined") {
		people.push({
			email: event.record,
			name: textOf((event.payload["texts"] as Line)["name"]),
			joined_at: event.at,
		})
		continue
	}
	// An app a person connected: its row, as it stands after its last event.
	if (event.name === "AgentConnected") {
		agents.set(event.record, {
			id: event.record,
			client: textOf((event.payload["texts"] as Line)["client"]),
			owner: event.for ?? event.by,
			connected: 1,
			connected_at: event.at,
			disconnected_at: null,
		})
		continue
	}
	if (event.name === "AgentDisconnected") {
		const agent = agents.get(event.record)
		if (agent !== undefined) {
			agent["connected"] = 0
			agent["disconnected_at"] = event.at
		}
		continue
	}
	if (event.name === "NumberTaken") {
		lastNumber = Math.max(lastNumber, Number(event.payload["to"] ?? 0))
		continue
	}
	const record = records.get(event.record)
	const change = changeOf(event)
	if (record === undefined || change === undefined) {
		skipped.set(event.name, (skipped.get(event.name) ?? 0) + 1)
		continue
	}
	if (change.field === "created") {
		// The description a record was created with: the cards don't hold it.
		const described = (event.payload["texts"] as Line | undefined)?.["description"]
		record.row["description"] = described === undefined ? "" : textOf(described)
	} else {
		if (!(change.field in record.first)) {
			record.first[change.field] = change.was ?? null
		}
		if (change.field === "description") {
			record.row["description"] = change.now ?? ""
		}
	}
	pending.push({
		record: event.record,
		created: change.field === "created",
		line: {
			key: `from-domain:${event.id}`,
			type: record.type,
			record: event.record,
			field: change.field,
			was: change.field === "created" ? "null" : JSON.stringify(change.was ?? null),
			now: change.field === "created" ? null : JSON.stringify(change.now ?? null),
			by: event.by,
			kind: event.kind,
			on_behalf: event.for,
			door: event.door,
			at: event.at,
			undoes: null,
		},
	})
}
// A creation's line holds the record as it was first: what it is now, with each field's first change put back.
for (const [index, { line, created, record }] of pending.entries()) {
	if (created) {
		const { row, first } = records.get(record) ?? { row: {}, first: {} }
		const { archived: _a, created_at: _c, updated_at: _u, number: _n, ...fields } = row
		line["now"] = JSON.stringify({ ...fields, ...first })
	}
	changes.push({ seq: index + 1, ...line })
}
for (const [id, record] of records) {
	if (!pending.some((entry) => entry.record === id && entry.created)) {
		problems.push(`${id} has no creation in the events`)
	}
	void record
}

writeFileSync(
	out,
	JSON.stringify({
		version: 1,
		tables: {
			settings: [],
			counters: [{ name: "task", last: lastNumber }],
			people,
			agents: [...agents.values()],
			projects,
			tasks,
			changes,
		},
	}),
)
console.log(
	JSON.stringify(
		{
			people: people.length,
			agents: agents.size,
			projects: projects.length,
			tasks: tasks.length,
			changes: changes.length,
			lastNumber,
			skipped: Object.fromEntries(skipped),
			problems,
		},
		null,
		1,
	),
)
