import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A made-up workspace with one record of every type that has history, made as people and bots make
// them, for a test that asks something of each kind of line.

export const ADA = "ada@example.com"
export const BEN = "ben@example.com"
export const MAX = `agent_${"a".repeat(32)}`
export const SAM = `agent_${"b".repeat(32)}`
export const MACHINE = `machine_${"1".repeat(32)}`
const GROUP = "group_abcdefgh"
const ada = (at: number) => person(ADA, at)

/** A view that filters nothing. */
export const NOTHING = {
	status: [],
	priority: [],
	assignee: [],
	delegate: [],
	project: [],
	archived: [],
	parent: [],
	outside: [],
	labels: [],
	creator: [],
	member: [],
	milestone: [],
	cycle: [],
	due: [],
	created: [],
	updated: [],
	title: [],
	not: [],
}

export const oneOfEach = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada(1))
	board.people.invite(BEN, ada(1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	for (const [id, name] of [
		[MAX, "Max"],
		[SAM, "Sam"],
	] as const) {
		board.hosted.make({ id, name, emoji: "🦊", instructions: "Help." }, ada(2), null)
		board.hosted.made(id, { agent: `host_${name}`, vault: `vlt_${name}`, keyDigest: name }, 3)
	}
	board.machines.connect({ id: MACHINE, name: "Studio" }, ada(3))
	board.machines.saidRunsBots(MACHINE, true)
	board.labels.create({ id: "label", name: "Bug", color: "red" }, ada(4), "label")
	board.projects.create({ id: "project", title: "Shop" }, ada(4), "project")
	board.milestones.create({ id: "milestone", project: "project", name: "Beta" }, ada(4), "ms")
	board.cycles.create(
		{ id: "cycle", name: "Cycle 1", start: 20_270_104, end: 20_270_117 },
		ada(4),
		"cycle",
	)
	board.issues.file({ id: "issue", title: "Ship", project: "project" }, ada(5), "issue")
	board.issues.file({ id: "other", title: "Plan", project: "project" }, ada(5), "other")
	const link = board.links.link(
		{ sourceType: "issue", source: "issue", kind: "blocks", targetType: "issue", target: "other" },
		ada(6),
		"link",
	)
	board.attachments.attach(
		{
			id: "attachment",
			homeType: "issue",
			home: "issue",
			address: "https://design.example/f/1",
			title: "Frame",
		},
		ada(6),
		"attachment",
	)
	board.files.begin(
		{ id: "file", name: "a.txt", kind: "text/plain", size: 3, digest: "a".repeat(64) },
		"blob",
		ada(6),
	)
	board.files.attach("file", "issue", "issue", ada(6), "file")
	board.channels.create({ id: "channel", title: "general" }, ada(6), "channel")
	board.messages.post(
		{ id: "message", homeType: "channel", home: "channel", body: "Friday" },
		ada(7),
		"message",
	)
	board.pins.set("message", true, ada(8), "pin")
	board.docs.create({ id: "doc", title: "Plan", text: "Ship it.\n" }, ada(8), "doc")
	board.suggestions.suggest(
		{
			id: "suggestion",
			doc: "doc",
			summary: "Reword",
			edits: [{ _tag: "Insert", markdown: "Then rest.", after: null }],
		},
		{ by: MAX, kind: "agent", for: ADA, door: "mcp", at: 9 },
	)
	board.tables.create({ id: "table", title: "Hires" }, ada(9), "table")
	board.tables.addField("table", { id: "said", name: "Said", kind: "text" }, ada(9), "field")
	board.tables.addRow({ id: "row", table: "table", cells: { said: "First" } }, ada(9), "row")
	board.views.save(
		{
			id: "view",
			name: "Urgent",
			home: "all",
			tab: "active",
			chosen: { ...NOTHING, priority: ["urgent"] },
			layout: "list",
		},
		ada(9),
	)
	board.views.share("view", true, ada(9))
	board.issueTemplates.save({ id: "template", name: "Chore" }, ada(9), "template")
	board.dashboards.create({ id: "dashboard", title: "Digest", charts: [] }, ada(9), "dashboard")
	board.sharedNotes.make({ id: "shared_note", path: "house", text: "Be kind." }, ada(9), "note")
	board.skills.make({ id: "skill", name: "report", when: "Mondays", text: "Read." }, ada(9), "sk")
	board.botGroups.create({ id: GROUP, title: "Planning", bots: [MAX, SAM] }, ada(9), "group")
	const contact = board.contacts.mirror(
		{ source: "chat", sourceId: "U1", name: "Cy" },
		ada(9),
		"contact",
	)
	board.code.host({ id: "code", title: "Fix", prompt: "Fix it", model: "m" }, ada(9), "code")
	board.codeComments.add(
		{
			id: "code_comment",
			session: "code",
			path: "src/a.ts",
			side: "after",
			from: 3,
			to: 5,
			quoted: "const a = 1\n",
			text: "Name it",
		},
		ada(10),
		"code_comment",
	)
	board.connections.start(
		{ id: "connection", owner: "workspace", server: "https://chat.example.com/mcp" },
		ada(10),
		"connection",
	)
	board.connections.checked(
		"connection",
		{ attempt: 1, ok: true, tools: [{ name: "send", description: "Sends", readOnly: false }] },
		11,
	)
	board.connections.confirm(
		"connection",
		board.connections.get("connection")?.foundDigest ?? "",
		["send"],
		ada(12),
		"confirm",
	)
	board.connections.attach("connection", MAX, true, ada(12), "attach")
	board.standing.grant(
		{
			id: "standing",
			bot: MAX,
			connection: "connection",
			tool: "send",
			fixed: {},
			uses: 2,
			expiresAt: 1_000_000,
		},
		ada(13),
		"standing",
	)
	board.automations.create({ id: "automation", title: "Notes" }, ada(13), "automation")
	const saved = board.automations.saveDraft(
		"automation",
		0,
		{
			trigger: { kind: "manual" },
			start: "wait",
			steps: { wait: { kind: "wait", seconds: 1, next: null } },
			bot: MAX,
			budget: 100,
		},
		ada(13),
		"draft",
	)
	board.automations.turnOn("automation", 1, saved.digest, {}, ada(13), "on")
	board.automations.runNow("automation", ada(14), "run")
	board.modelKeys.kept("openai", "model_key", "Ada", ada(14), "model_key")
	board.prefixes.set("SHOP", undefined, ada(14), "prefix")
	// a posted update has no way to be made now: one from before is a row and its line
	sql.run(
		`INSERT INTO updates (id, project, author, by, health, description, created_at, updated_at)
		VALUES ('update', 'project', ?1, ?1, 'on_track', 'Fine', 14, 14)`,
		ADA,
	)
	board.records.created("update", "update", { health: "on_track" }, ada(14), "update")
	return { sql, board, ids: { link, contact: contact.id, group: GROUP } }
}
