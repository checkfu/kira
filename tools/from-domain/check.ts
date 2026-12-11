/** Restores a backup into memory and compares it with the saved tables it came from. */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { Schema } from "effect"
import { Backup, restore } from "../../packages/board/src/Backup.ts"
import { makeBoard } from "../../packages/board/src/Board.ts"
import { memory } from "../../packages/board/test/sqlite.ts"

const [folder, file] = process.argv.slice(2)
if (folder === undefined || file === undefined) {
	throw new Error("usage: node tools/from-domain/check.ts <folder> <backup.json>")
}
const sql = memory()
const board = makeBoard(sql)
restore(sql, Schema.decodeUnknownSync(Backup)(JSON.parse(readFileSync(file, "utf8"))))

const lines = (name: string) =>
	readFileSync(join(folder, `${name}.jsonl`), "utf8")
		.split("\n")
		.filter((line) => line !== "")
		.map((line) => JSON.parse(line) as { [key: string]: unknown })
const texts = new Map(
	lines("text").map((row) => [
		`text.${String(row["digest"])}`,
		JSON.parse(String(row["body"])) as string,
	]),
)

let wrong = 0
const differ = (what: string, got: unknown, want: unknown) => {
	if (JSON.stringify(got) !== JSON.stringify(want)) {
		wrong += 1
		console.log(`DIFFERENT ${what}`)
	}
}
// Every task, read a page at a time as a screen would, against its old card.
const listed = []
for (let after: string | undefined, more = true; more;) {
	const page = board.tasks.list(
		{ archived: true },
		{ take: 50, ...(after === undefined ? {} : { after }) },
	)
	listed.push(...page.entries)
	more = page.cursor !== null
	after = page.cursor ?? undefined
}
const cards = lines("task_cards").map(
	(row) => JSON.parse(String(row["card"])) as { [key: string]: any },
)
differ("task count", listed.length, cards.length)
for (const card of cards) {
	const task = board.tasks.get(card["id"])
	differ(
		`task ${card["number"]}`,
		task && [
			task.number,
			task.title,
			task.status,
			task.priority,
			task.assignee,
			task.project,
			task.archived,
			task.createdAt,
		],
		[
			card["number"],
			texts.get(card["title"].box)?.trim().slice(0, 256),
			card["status"],
			card["priority"],
			card["assignee"],
			card["project"],
			card["archived"],
			new Date(card["filedAt"]).getTime(),
		],
	)
}
const projects = lines("project_cards").map(
	(row) => JSON.parse(String(row["card"])) as { [key: string]: any },
)
const shown = board.projects.list({ archived: true }, { take: 100 }).entries
differ("project count", shown.length, projects.length)
for (const card of projects) {
	const project = board.projects.get(card["id"])
	differ(
		`project ${card["id"]}`,
		project && [project.title, project.status, project.priority, project.lead, project.archived],
		[
			texts.get(card["title"].box),
			card["status"],
			card["priority"],
			card["lead"],
			card["archived"],
		],
	)
}
// History replays to the present: start from each creation and apply every change.
for (const task of listed) {
	const history = board.history("task", task.id)
	const state: { [field: string]: unknown } = { ...(history[0]?.now as object), archived: false }
	for (const line of history.slice(1)) {
		differ(`history of ${task.number}: ${line.field} was`, state[line.field], line.was)
		state[line.field] = line.now
	}
	const now = board.tasks.get(task.id)
	differ(
		`history of ${task.number} ends at now`,
		[
			state["title"],
			state["description"],
			state["status"],
			state["priority"],
			state["assignee"],
			state["project"],
			state["archived"],
		],
		now && [
			now.title,
			now.description,
			now.status,
			now.priority,
			now.assignee,
			now.project,
			now.archived,
		],
	)
}
const described = listed.filter(
	(task) => (board.tasks.get(task.id)?.description ?? "") !== "",
).length
console.log(
	JSON.stringify({
		tasks: listed.length,
		projects: shown.length,
		withDescription: described,
		counts: board.tasks.counts({}),
		people: board.people.list().length,
		pulse: board.pulse(),
		search: board.tasks.list({ text: "deploy" }, { take: 100 }).entries.length,
		next: "would be " + (207 + 1),
		wrong,
	}),
)
