import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { attachmentType } from "../src/Attachments.ts"
import { automationType } from "../src/AutomationRecord.ts"
import { automationRunType } from "../src/AutomationRunTypes.ts"
import { botGroupType } from "../src/BotGroups.ts"
import { actorOf } from "../src/Bots.ts"
import { FIRST_PAGE } from "../src/CanvasStore.ts"
import { channelType } from "../src/Channels.ts"
import type { RecordTypeName } from "../src/Channels.ts"
import { CloudText, NO_CLOUD } from "../src/CloudEnvironment.ts"
import { codeCommentType } from "../src/CodeComments.ts"
import { codeSessionType } from "../src/CodeSessionRows.ts"
import { connectionType, toolType } from "../src/Connections.ts"
import { contactType } from "../src/Contacts.ts"
import { cycleType } from "../src/Cycles.ts"
import { dashboardType } from "../src/Dashboards.ts"
import { rowType, tableType } from "../src/DataTables.ts"
import { docType } from "../src/Docs.ts"
import { fileType } from "../src/Files.ts"
import { hostedBotType } from "../src/HostedBotRows.ts"
import { issueType } from "../src/Issues.ts"
import { templateType } from "../src/IssueTemplates.ts"
import { labelType } from "../src/Labels.ts"
import { linkType } from "../src/Links.ts"
import { messageType } from "../src/Messages.ts"
import { milestoneType } from "../src/Milestones.ts"
import { modelKeyType } from "../src/ModelKeys.ts"
import { pinType } from "../src/Pins.ts"
import { workspaceType } from "../src/Prefixes.ts"
import { projectType } from "../src/Projects.ts"
import type { RecordType } from "../src/Records.ts"
import { isRefused } from "../src/Refused.ts"
import { sharedNoteType } from "../src/SharedNotes.ts"
import { skillType } from "../src/Skills.ts"
import type { Sql, Value } from "../src/Sql.ts"
import { rows } from "../src/Sql.ts"
import { standingType } from "../src/Standing.ts"
import { suggestionType } from "../src/Suggestions.ts"
import { updateType } from "../src/Updates.ts"
import { person } from "../src/Values.ts"
import { chosenText, viewType } from "../src/Views.ts"
import { ADA, MACHINE, MAX, NOTHING, oneOfEach, SAM } from "./oneOfEach.ts"

// What offers an undo keeps its word: every kind of line history holds is made once in a made-up
// workspace and undone. One that is offered goes back, and one that can't go back is not offered.

type Workspace = ReturnType<typeof oneOfEach>
const ada = (at: number) => person(ADA, at)

/** Whether a line of each kind can be undone. A kind that is in neither fails until it is put in one. */
const SAID: Record<RecordTypeName, { readonly back: string; readonly stays: string }> = {
	issue: {
		back: "created archived title description status priority assignee project original parent delegate due estimate milestone cycle labels",
		stays: "purged",
	},
	project: {
		back: "created archived title description status priority lead members start target repo environment vaults session_hours prompts cloud setup_script copy_files checkout_paths run_script run_alone merge_method base_branch more_repos archive_script delete_branch review_looks spend_limit effort tool_servers",
		stays: "purged tools_allowed",
	},
	code_session: {
		back: "created archived title project reviewed pinned main spend_limit",
		stays:
			"purged terminal checkfu failure said unsent ended_why asked_by thread setting files_back run stopped",
	},
	code_comment: { back: "created archived text", stays: "purged" },
	message: {
		back: "created archived body resolved",
		stays: "purged placeholder mirror_edited_at mirror_deleted_at",
	},
	suggestion: { back: "created archived", stays: "purged" },
	update: { back: "created archived", stays: "purged" },
	link: { back: "created archived", stays: "purged" },
	file: { back: "created archived", stays: "purged" },
	contact: { back: "created archived", stays: "purged" },
	attachment: { back: "created archived", stays: "purged" },
	channel: { back: "created archived title description project listener", stays: "purged" },
	label: { back: "created archived name color", stays: "purged" },
	milestone: { back: "created archived name target position", stays: "purged" },
	cycle: { back: "created archived name days closed", stays: "purged" },
	hosted_bot: {
		back: "name emoji model instructions skills retired_at spend_limit effort mode tools_off sites pictures may_manage backups engine machine_folders",
		stays: "created archived purged deleted",
	},
	skill: { back: "created archived name use_when text saved files origin", stays: "purged" },
	shared_note: { back: "created archived path text", stays: "purged" },
	bot_group: {
		back: "created archived title lead answers instructions members",
		stays: "purged",
	},
	pin: { back: "created archived", stays: "purged" },
	connection: {
		back: "brings_outside label",
		stays:
			"created archived purged state why attempt checked checking_since signed_in_by tools_digest attached",
	},
	tool: { back: "policy", stays: "created archived purged" },
	standing: { back: "created", stays: "archived purged state" },
	doc: {
		back: "created archived title body home project icon cover canvas layout",
		stays: "purged",
	},
	view: {
		back: "name tab chosen layout grouping ordering display",
		stays: "created archived purged",
	},
	template: { back: "created archived", stays: "purged" },
	table: { back: "created archived title project fields views", stays: "purged" },
	row: { back: "created archived cells assignee", stays: "purged" },
	dashboard: { back: "created archived title description charts", stays: "purged" },
	automation: {
		back: "created archived title description project",
		stays: "purged latest live turned_on hook_made_at",
	},
	automation_run: {
		back: "",
		stays: "created archived purged state ended_how spent checkfu_run waiting_on stop_by",
	},
	model_key: { back: "", stays: "created archived purged replaced removed" },
	workspace: { back: "prefix", stays: "created archived purged" },
	// no lines are written of these: history knows their names, and no record has them
	error: { back: "", stays: "" },
	deploy: { back: "", stays: "" },
}

const typesOf = (sql: Sql): ReadonlyArray<RecordType> => [
	issueType(sql),
	projectType(sql),
	codeSessionType(sql),
	codeCommentType(sql),
	messageType(sql),
	suggestionType(sql),
	updateType(sql),
	linkType(sql),
	fileType(sql),
	contactType,
	attachmentType(sql),
	channelType(sql),
	labelType(sql),
	milestoneType(sql),
	cycleType(sql),
	hostedBotType(sql, { end: () => {}, giveBack: () => {}, moved: () => {} }),
	skillType(sql),
	sharedNoteType(sql),
	botGroupType(sql),
	pinType(sql),
	connectionType(sql),
	toolType(sql),
	standingType(sql),
	docType(sql),
	viewType(sql),
	templateType(sql),
	tableType(sql),
	rowType(sql),
	dashboardType(),
	automationType(sql),
	automationRunType(),
	modelKeyType(),
	workspaceType(sql),
]
/** Something for each kind of line it names: "issue.title", or a record's type. */
interface ByKind<Of> {
	readonly [kind: string]: Of
}
const words = (list: string) => list.split(" ").filter((each) => each !== "")

/** The id of the made-up workspace's record of a type. */
const idOf = ({ sql, ids }: Workspace, type: string): string => {
	const named: ByKind<string> = {
		hosted_bot: MAX,
		tool: "connection/send",
		pin: "pin_message",
		code_session: "code",
		link: ids.link,
		contact: ids.contact,
		bot_group: ids.group,
		automation_run:
			rows(sql, Schema.Struct({ id: Schema.String }), "SELECT id FROM automation_runs")[0]?.id ??
			"",
	}
	return named[type] ?? type
}

/** Something else for each field to be, where the field is changed as any caller changes it. */
const OTHERWISE: ByKind<Value> = {
	"issue.title": "Ship 2",
	"issue.description": "Words",
	"issue.status": "done",
	"issue.priority": "high",
	"issue.assignee": ADA,
	"issue.project": null,
	"issue.original": "other",
	"issue.parent": "other",
	"issue.delegate": MAX,
	"issue.due": 20_270_201,
	"issue.estimate": 3,
	"issue.milestone": "milestone",
	"issue.cycle": "cycle",
	"issue.labels": '["label"]',
	"project.title": "Store",
	"project.description": "Words",
	"project.status": "started",
	"project.priority": "high",
	"project.lead": ADA,
	"project.members": ADA,
	"project.start": 20_270_101,
	"project.target": 20_270_201,
	"project.repo": "https://github.com/acme/shop",
	"project.environment": "env_1",
	"project.vaults": "vlt_1",
	"project.session_hours": 2,
	"project.prompts": '[{"name":"Fix","text":"Fix it"}]',
	"project.cloud": Schema.encodeSync(CloudText)({
		cloud: { ...NO_CLOUD, apt: ["jq"] },
		env: "env_1",
	}),
	"project.setup_script": "npm i",
	"project.copy_files": ".env",
	"project.checkout_paths": "apps/web",
	"project.run_script": "npm start",
	"project.run_alone": "yes",
	"project.merge_method": "merge",
	"project.base_branch": "dev",
	"project.more_repos": "https://github.com/acme/api",
	"project.archive_script": "rm x",
	"project.delete_branch": true,
	"project.review_looks": "Bugs",
	"project.spend_limit": 50_000,
	"project.effort": "low",
	"project.tool_servers": "[]",
	"code_session.title": "Mend",
	"code_session.project": "project",
	"code_session.pinned": true,
	"code_session.spend_limit": 50_000,
	"code_comment.text": "Call it",
	"message.body": "Monday",
	"channel.title": "all",
	"channel.description": "Talk",
	"channel.project": "project",
	"channel.listener": MAX,
	"label.name": "Fault",
	"label.color": "blue",
	"milestone.name": "GA",
	"milestone.target": 20_270_201,
	"milestone.position": "z",
	"cycle.name": "Cycle 2",
	"cycle.days": "20270118-20270131",
	"cycle.closed": true,
	"hosted_bot.name": "Maxine",
	"hosted_bot.emoji": "🐢",
	"hosted_bot.model": "m",
	"hosted_bot.instructions": "Do.",
	"hosted_bot.skills": '["skill"]',
	"hosted_bot.retired_at": 50,
	"hosted_bot.spend_limit": 50_000,
	"hosted_bot.effort": "low",
	"hosted_bot.mode": "careful",
	"hosted_bot.tools_off": '["web"]',
	"hosted_bot.sites": '[{"host":"a.example.com","says":"block"}]',
	"hosted_bot.pictures": 1,
	"hosted_bot.may_manage": 1,
	"hosted_bot.backups": '["m2"]',
	"hosted_bot.engine": JSON.stringify({
		machine: MACHINE,
		tool: "t",
		name: "T",
	}),
	"hosted_bot.machine_folders": JSON.stringify([
		{ machine: MACHINE, project: "project", name: "Shop", writes: "no" },
	]),
	"skill.name": "report-2",
	"skill.use_when": "Fridays",
	"skill.text": "Write.",
	"skill.saved": null,
	"skill.files": '[{"path":"a.md","size":1,"digest":"d"}]',
	"skill.origin": "https://example.com/skill",
	"shared_note.path": "home",
	"shared_note.text": "Be kinder.",
	"bot_group.title": "Weekly",
	"bot_group.lead": SAM,
	"bot_group.answers": "everyone",
	"bot_group.instructions": "Short.",
	"bot_group.members": `${SAM},${MAX}`,
	"connection.brings_outside": false,
	"connection.label": "Work",
	"tool.policy": "off",
	"doc.title": "Plan 2",
	"doc.home": "issue:issue",
	"doc.project": "project",
	"doc.icon": "🦊",
	"doc.layout": '{"wide":true,"small":false}',
	"view.name": "Mine",
	"view.tab": "backlog",
	"view.chosen": chosenText({ ...NOTHING, status: ["done"] }),
	"view.layout": "board",
	"view.grouping": "status",
	"view.ordering": "due",
	"view.display": '{"hidden":["priority"],"subIssues":true}',
	"table.title": "People",
	"table.project": "project",
	"row.assignee": ADA,
	"dashboard.title": "Digest 2",
	"dashboard.description": "Words",
	"automation.title": "Notes 2",
	"automation.description": "Words",
	"automation.project": "project",
	"workspace.prefix": "ACME",
}

/** The kinds made another way than by setting the workspace's record of the type. */
const MADE: ByKind<(made: Workspace) => void> = {
	"code_session.reviewed": ({ board }) => {
		board.code.attach("code", "run_1", ada(50), "attached")
		board.code.finished("code", 51, "finished")
		board.code.edit("code", "reviewed", false, true, ada(52), "made")
	},
	"code_session.main": ({ board }) => {
		board.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi", main: true }, ada(50))
		board.editChat("chat_00000001", "main", true, false, ada(52), "made")
	},
	"message.resolved": ({ board }) => {
		board.messages.post({ id: "note", homeType: "issue", home: "issue", body: "?" }, ada(50), "n")
		board.messages.edit("note", "resolved", false, true, ada(52), "made")
	},
	"table.fields": ({ board }) => {
		board.tables.addField("table", { id: "due", name: "Due", kind: "date" }, ada(52), "made")
	},
	"table.views": ({ board }) => {
		board.tables.changeView(
			"table",
			{ _tag: "Widened", view: "first", field: "said", width: 240 },
			ada(52),
			"made",
		)
	},
	"row.cells": ({ board }) => {
		board.tables.setCells("row", { said: "First" }, { said: "Second" }, ada(52), "made")
	},
	"dashboard.charts": ({ board }) => {
		const charts = JSON.stringify([
			{
				title: "Done",
				question: {
					view: "lake_issues",
					filters: [],
					group: "assignee",
					bucket: "week",
					measure: { count: true },
					order: "label",
					limit: 100,
					shape: "bar",
				},
			},
		])
		board.records.edit("dashboard", "dashboard", "charts", "[]", charts, ada(52), "made")
	},
	"doc.body": ({ board }) => {
		board.docs.save(
			"doc",
			board.docs.get("doc")?.body ?? "",
			"Ship it now.\n",
			ada(9_000_000),
			"made",
		)
	},
	"doc.cover": ({ board }) => {
		board.files.begin(
			{ id: "cover", name: "a.png", kind: "image/png", size: 3, digest: "b".repeat(64) },
			"blob_2",
			ada(50),
		)
		board.files.attach("cover", "doc", "doc", ada(51), "cover")
		board.docs.edit("doc", "cover", null, "cover", ada(52), "made")
	},
	"doc.canvas": ({ board }) => {
		board.docs.create({ id: "design", kind: "design", title: "Look" }, ada(50), "design")
		const { seq } = board.designs.edit("design", 0, [], ada(51))
		board.designs.edit(
			"design",
			seq,
			[
				{
					id: "o1",
					_tag: "AddLayer",
					layer: "card",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "i",
				},
			],
			ada(52),
			"made",
		)
	},
}

const Seq = Schema.Struct({ seq: Schema.Int })
/** A line as its page reads it: with whether an undo of it is offered. */
const read = ({ board }: Workspace, seq: number | undefined) => {
	const line = seq === undefined ? undefined : board.records.line(seq)
	return line === undefined ? undefined : board.records.withUndo([line])[0]
}
/** The newest line of a kind, if there is one. */
const newest = (made: Workspace, type: string, field: string) =>
	read(
		made,
		rows(
			made.sql,
			Seq,
			"SELECT seq FROM changes WHERE type = ? AND field = ? ORDER BY seq DESC LIMIT 1",
			type,
			field,
		)[0]?.seq,
	)
const tagOf = (work: () => void) => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}
const Held = Schema.Struct({
	value: Schema.Union([Schema.String, Schema.Finite, Schema.Null]),
})
/** What a record's column holds. */
const holds = (made: Workspace, type: RecordType, id: string, field: string) =>
	rows(
		made.sql,
		Held,
		`SELECT "${field}" AS value FROM ${type.table} WHERE ${type.key ?? "id"} = ?`,
		id,
	)[0]?.value

/** Puts a line of a kind in the workspace, made as such a line is made. */
const makeLine = (made: Workspace, type: RecordType, field: string): void => {
	const kind = `${type.name}.${field}`
	const special = MADE[kind]
	// each record's making is a line already
	if (field === "created") {
		return
	}
	if (special !== undefined) {
		special(made)
		return
	}
	const id = idOf(made, type.name)
	const to = field === "archived" ? true : OTHERWISE[kind]
	if (to === undefined) {
		throw new Error(`Say what ${kind} can be changed to.`)
	}
	const was = holds(made, type, id, field) ?? null
	// a yes or no is asked for as one, where its column holds 1 or 0
	const asked = typeof to === "boolean" ? was === 1 : was
	made.board.records.edit(type.name, id, field, asked, to, ada(52), "made")
}

/** What came of undoing a line of a kind: "goes back" is an undo offered, done, not done twice, and undone. */
const undoing = (made: Workspace, type: RecordType, field: string): string => {
	const { board } = made
	makeLine(made, type, field)
	const line = newest(made, type.name, field)
	if (line === undefined) {
		return "no line was made"
	}
	const moves = field === "created" ? (type.undoEnds?.field ?? "archived") : field
	const set = holds(made, type, line.record, moves)
	const did = tagOf(() => board.undo(line.seq, ada(9_000_100), "undo"))
	if (!line.undo || did !== "ran") {
		return `${line.undo ? "offered" : "not offered"}, and the undo: ${did}`
	}
	const undone = newest(made, type.name, moves)
	if (undone?.undoes !== line.seq || holds(made, type, line.record, moves) === set) {
		return "nothing went back"
	}
	const again = tagOf(() => board.undo(line.seq, ada(9_000_101), "again"))
	if (read(made, line.seq)?.undo !== false || again !== "Changed") {
		return `offered a second time, or: ${again}`
	}
	const redone = tagOf(() => board.undo(undone.seq, ada(9_000_102), "redo"))
	if (!undone.undo && (redone === "NotAllowedHere" || redone === "CannotUndo")) {
		return "goes back for good"
	}
	return undone.undo && redone === "ran" && read(made, line.seq)?.undo === true
		? "goes back"
		: `the undo is not undone: ${redone}`
}

/** What a line that can't be undone answers. One no way here makes is written as an older board left it. */
const staying = (made: Workspace, type: RecordType, field: string): string => {
	const { sql, board } = made
	if (newest(made, type.name, field) === undefined) {
		sql.run(
			`INSERT INTO changes (key, type, record, field, was, now, by, kind, door, at, outside)
			VALUES ('kept', ?, ?, ?, '0', '1', ?, 'person', 'screen', 52, 0)`,
			type.name,
			idOf(made, type.name),
			field,
			ADA,
		)
	}
	const line = newest(made, type.name, field)
	const counted = board.records
		.standingIn({ from: 0, until: Number.MAX_SAFE_INTEGER })
		.some(({ seq }) => seq === line?.seq)
	const did = tagOf(() => board.undo(line?.seq ?? 0, ada(60), "undo"))
	return line?.undo === false && !counted && did === "CannotUndo"
		? "stays"
		: `offered: ${line?.undo}, counted: ${counted}, and the undo: ${did}`
}

/**
 * The kinds whose undo is offered no undo of its own: a bot goes to a machine from its page alone,
 * and what it may do without asking is granted again, never given back by an undo.
 */
const FOR_GOOD: ReadonlySet<string> = new Set(["hosted_bot.engine", "standing.created"])

describe("a line of history", () => {
	// one workspace for all, as making it takes most of the time: what each kind does to it is taken back
	const made = oneOfEach()
	const types = typesOf(made.sql)
	const andBack = (work: () => string): string => {
		let answer = ""
		class Back extends Error {}
		try {
			made.sql.atomically(() => {
				answer = work()
				throw new Back()
			})
		} catch (error) {
			if (!(error instanceof Back)) {
				return String(error)
			}
		}
		return answer
	}

	it("is of a kind somebody has said can be undone, or can't", () => {
		assert.deepStrictEqual(
			types.map(({ name }) => name).toSorted(),
			Object.keys(SAID)
				.filter((name) => name !== "error" && name !== "deploy")
				.toSorted(),
		)
		for (const type of types) {
			const { back, stays } = SAID[type.name]
			assert.deepStrictEqual(
				[...words(back), ...words(stays)].toSorted(),
				[
					...new Set([
						"created",
						"archived",
						"purged",
						...Object.keys(type.fields),
						...(type.facts ?? []),
						...(type.notes ?? []),
					]),
				].toSorted(),
				type.name,
			)
		}
	})

	for (const type of types) {
		const { back, stays } = SAID[type.name]
		it(`of a ${type.name} is offered an undo only where it goes back, once`, () => {
			assert.deepStrictEqual(
				Object.fromEntries([
					...words(back).map((field) => [field, andBack(() => undoing(made, type, field))]),
					...words(stays).map((field) => [field, andBack(() => staying(made, type, field))]),
				]),
				Object.fromEntries([
					...words(back).map((field) => [
						field,
						FOR_GOOD.has(`${type.name}.${field}`) ? "goes back for good" : "goes back",
					]),
					...words(stays).map((field) => [field, "stays"]),
				]),
			)
		})
	}
})

describe("what has happened since", () => {
	const retitled = () => {
		const made = oneOfEach()
		made.board.issues.edit("issue", "title", "Ship", "Ship it", ada(20), "first")
		const title = newest(made, "issue", "title")?.seq ?? 0
		return { made, title }
	}

	it("a name changed again is undone from the newest back", () => {
		const { made, title } = retitled()
		made.board.issues.edit("issue", "title", "Ship it", "Ship it now", ada(21), "second")
		assert.isFalse(read(made, title)?.undo)
		assert.strictEqual(
			tagOf(() => made.board.undo(title, ada(22), "early")),
			"Changed",
		)
		made.board.undo(newest(made, "issue", "title")?.seq ?? 0, ada(23), "newest")
		assert.isTrue(read(made, title)?.undo)
		made.board.undo(title, ada(24), "then")
		assert.strictEqual(made.board.issues.get("issue")?.title, "Ship")
	})

	it("a record put away is brought back before anything else of it is undone", () => {
		const { made, title } = retitled()
		made.board.issues.edit("issue", "archived", false, true, ada(21), "away")
		assert.isFalse(read(made, title)?.undo)
		assert.strictEqual(
			tagOf(() => made.board.undo(title, ada(22), "early")),
			"Archived",
		)
		made.board.undo(newest(made, "issue", "archived")?.seq ?? 0, ada(23), "back")
		assert.isTrue(read(made, title)?.undo)
	})

	it("a record erased has nothing left to undo, nor to count", () => {
		const { made, title } = retitled()
		made.board.issues.edit("issue", "archived", false, true, ada(21), "away")
		made.board.issues.purge("issue", ada(22), "gone")
		const lines = made.board.history("issue", "issue")
		assert.isAbove(lines.length, 2)
		assert.deepStrictEqual(
			made.board.records.withUndo(lines).filter((line) => line.undo),
			[],
		)
		assert.strictEqual(
			tagOf(() => made.board.undo(title, ada(23), "late")),
			"NotFound",
		)
		assert.deepStrictEqual(
			made.board.records
				.standingIn({ from: 0, until: Number.MAX_SAFE_INTEGER })
				.filter((line) => line.type === "issue" && line.record === "issue"),
			[],
		)
	})

	it("a row whose other cell was filled since still takes its first cell back", () => {
		const made = oneOfEach()
		const { board } = made
		board.tables.addField("table", { id: "city", name: "City", kind: "text" }, ada(20), "city")
		board.tables.setCells("row", { said: "First" }, { said: "Second" }, ada(21), "one")
		const said = newest(made, "row", "cells")?.seq ?? 0
		board.tables.setCells("row", { city: null }, { city: "Pune" }, ada(22), "two")
		assert.isTrue(read(made, said)?.undo)
		board.tables.setCells("row", { said: "Second" }, { said: "Third" }, ada(23), "three")
		assert.isFalse(read(made, said)?.undo)
		assert.strictEqual(
			tagOf(() => board.undo(said, ada(24), "early")),
			"Changed",
		)
	})

	it("a design's edit is undone and what was drawn since stays, while its versions are kept", () => {
		const made = oneOfEach()
		const { sql, board } = made
		const draw = (layer: string, at: number) =>
			board.designs.edit(
				"design",
				board.designs.edit("design", 0, [], ada(at)).seq,
				[
					{
						id: `add-${layer}`,
						_tag: "AddLayer",
						layer,
						kind: "frame",
						home: { page: FIRST_PAGE },
						place: layer,
					},
				],
				ada(at),
				`draw-${layer}`,
			)
		board.docs.create({ id: "design", kind: "design", title: "Look" }, ada(20), "design")
		draw("h", 21)
		const first = newest(made, "doc", "canvas")?.seq ?? 0
		draw("i", 22)
		const second = newest(made, "doc", "canvas")?.seq ?? 0
		assert.isTrue(read(made, first)?.undo)
		board.undo(first, ada(23), "early")
		assert.deepStrictEqual(
			board.designs
				.edit("design", 0, [], ada(24))
				.layers.filter((layer) => !layer.deleted)
				.map((layer) => layer.id),
			["i"],
		)
		assert.isTrue(read(made, second)?.undo)
		sql.run(
			"DELETE FROM design_versions WHERE file = 'design' AND mark = ?",
			Number(read(made, second)?.was),
		)
		assert.deepStrictEqual(
			[read(made, second)?.undo, tagOf(() => board.undo(second, ada(25), "late"))],
			[false, "Changed"],
		)
	})

	it("a whiteboard's step is undone whatever was drawn since, while the step is kept", () => {
		const made = oneOfEach()
		const { sql, board } = made
		board.docs.create({ id: "drawn", kind: "whiteboard", title: "Plan" }, ada(20), "drawn")
		const draw = (id: string, at: number) => {
			board.whiteboards.change(
				"drawn",
				[{ _tag: "Create", shapes: [{ id, kind: "note", parent: null }] }],
				ada(at),
				`draw-${id}`,
			)
			return newest(made, "doc", "canvas")?.seq ?? 0
		}
		const first = draw("h", 21)
		const second = draw("i", 22)
		assert.isTrue(read(made, first)?.undo)
		board.undo(first, ada(23), "undo")
		assert.isFalse(read(made, first)?.undo)
		sql.run("DELETE FROM whiteboard_steps WHERE doc = 'drawn'")
		assert.deepStrictEqual(
			[read(made, second)?.undo, tagOf(() => board.undo(second, ada(24), "late"))],
			[false, "CannotUndo"],
		)
	})

	it("a doc's words go back block by block, while the words before are kept", () => {
		const made = oneOfEach()
		const { sql, board } = made
		const write = (words: string, at: number) => {
			board.docs.save("doc", board.docs.get("doc")?.body ?? "", words, ada(at), `words-${at}`)
			return newest(made, "doc", "body")?.seq ?? 0
		}
		write("One.\n\nTwo.\n", 9_000_000)
		const first = write("One more.\n\nTwo.\n", 18_000_000)
		write("One more.\n\nTwo more.\n", 27_000_000)
		assert.isTrue(read(made, first)?.undo)
		board.undo(first, ada(27_000_001), "undo")
		assert.strictEqual(board.docs.get("doc")?.text.trim(), "One.\n\nTwo more.")
		const last = newest(made, "doc", "body")
		assert.isTrue(last?.undo)
		sql.run("DELETE FROM doc_versions WHERE doc = 'doc' AND digest = ?", String(last?.was))
		assert.isFalse(read(made, last?.seq ?? 0)?.undo)
		assert.notStrictEqual(
			tagOf(() => board.undo(last?.seq ?? 0, ada(27_000_002), "late")),
			"ran",
		)
	})

	// SEEN: undoing that it was granted said it was undone, and the bot went on using it
	it("a yes a person gave ahead is revoked by an undo of it, once and for good", () => {
		const made = oneOfEach()
		const { board } = made
		const granted = newest(made, "standing", "created")?.seq ?? 0
		// what a person gave is theirs to take back: no bot does it, not even the one it was given to
		assert.notStrictEqual(
			tagOf(() => board.undo(granted, actorOf(ADA, MAX, "mcp", 20), "by a bot")),
			"ran",
		)
		assert.strictEqual(board.standing.get("standing")?.state, "active")
		board.undo(granted, ada(21), "undo")
		assert.strictEqual(board.standing.get("standing")?.state, "revoked")
		assert.strictEqual(
			tagOf(() => board.standing.revoke("standing", ada(22), "revoke")),
			"NotAllowedHere",
		)
		const revoked = newest(made, "standing", "state")
		assert.deepStrictEqual(
			[revoked?.was, revoked?.now, revoked?.undoes],
			["active", "revoked", granted],
		)
	})

	it("one that has ended by itself has nothing left to undo", () => {
		const made = oneOfEach()
		const { board } = made
		const granted = newest(made, "standing", "created")?.seq ?? 0
		board.standing.expire(Number.MAX_SAFE_INTEGER)
		assert.isFalse(read(made, granted)?.undo)
		assert.strictEqual(
			tagOf(() => board.undo(granted, ada(20), "undo")),
			"Changed",
		)
		assert.strictEqual(board.standing.get("standing")?.state, "expired")
	})
})
