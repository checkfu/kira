import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import {
	AutomationGet,
	BotListed,
	CodeGet,
	IssueGet,
	PauseShown,
	SessionPulls,
	Undone,
} from "../src/Api.ts"
import { Channel, ChannelListed } from "../src/Channels.ts"
import { BotChat } from "../src/HostedBots.ts"
import { CodeSessionListed, startFailedWords } from "../src/CodeSessions.ts"
import { Import } from "../src/Imports.ts"
import { Issue, IssueListed } from "../src/Issues.ts"
import { View, ViewChosen } from "../src/Views.ts"
import { Message, MessageFound } from "../src/Messages.ts"
import { CanvasEdited, CanvasVersion, LayerTold } from "../src/Designs.ts"
import {
	Automation,
	AutomationRun,
	conditionsOf,
	Definition,
	startsOn,
} from "../src/Automations.ts"
import { Inbox, InboxNotice } from "../src/Notices.ts"
import { PullRequest } from "../src/PullRequests.ts"
import { WhiteboardRead } from "../src/Whiteboards.ts"
import { DocInFull, IssueSummary } from "../src/DoorSchemas.ts"
import { Doc } from "../src/Docs.ts"
import { callStates, CodeEvent } from "../src/CodeFeed.ts"
import { Change } from "../src/Values.ts"

// For a while after a deploy, a page on the new version still meets a Durable Object running
// the one before: a field an answer gained reads as its default when that answer lacks it.

describe("an answer from the version before", () => {
	it("reads a line of history without what took it along as made for itself", () => {
		const { along } = Change.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ along }))
		assert.deepStrictEqual(read({}), { along: null })
	})

	it("reads a line of history without its automation's run as made in none", () => {
		const { run } = Change.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ run }))
		assert.deepStrictEqual(read({}), { run: null })
	})

	it("reads an issue without the pull requests it gained", () => {
		const { pullRequests } = IssueGet.successSchema.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ pullRequests }))
		assert.deepStrictEqual(read({}), { pullRequests: [] })
	})

	it("reads a session without its issue, pull requests, whether it waits for a slot, or its outside mark", () => {
		const { issue, pullRequests, waitsForSlot, outside } = CodeGet.successSchema.fields
		const read = Schema.decodeUnknownSync(
			Schema.Struct({ issue, pullRequests, waitsForSlot, outside }),
		)
		assert.deepStrictEqual(read({}), {
			issue: null,
			pullRequests: [],
			waitsForSlot: false,
			outside: [],
		})
	})

	it("reads a reason a session did not start that came after this version as unknown, in general words", () => {
		const { life } = CodeGet.successSchema.fields.session.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ life }))
		assert.deepStrictEqual(read({ life: { _tag: "NotStarted", why: "a_reason_from_later" } }), {
			life: { _tag: "NotStarted", why: "unknown" },
		})
		assert.deepStrictEqual(read({ life: { _tag: "NotStarted", why: "asks" } }), {
			life: { _tag: "NotStarted", why: "asks" },
		})
		assert.include(startFailedWords("unknown", { tool: "", machine: "" }), "didn't start")
		// the service's own words stand in place of the guess about the model, when it gave some
		assert.include(
			startFailedWords("refused", { tool: "", machine: "" }, "Add a host to its allowed_hosts."),
			"wouldn't start this run: Add a host to its allowed_hosts.",
		)
		assert.include(startFailedWords("refused", { tool: "", machine: "" }), "may not be available")
	})

	it("reads a session from before it could ask as never asking", () => {
		const { asks } = CodeGet.successSchema.fields.session.fields
		assert.deepStrictEqual(Schema.decodeSync(Schema.Struct({ asks }))({}), { asks: "never" })
	})

	it("reads a session from before it said why it ended, or whether it was looked over", () => {
		const { endedWhy, reviewed } = CodeGet.successSchema.fields.session.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ endedWhy, reviewed }))
		assert.deepStrictEqual(read({}), { endedWhy: null, reviewed: false })
	})

	it("reads a session from before its machine said where it works", () => {
		const { doing } = CodeGet.successSchema.fields.session.fields
		const stands = Schema.decodeUnknownSync(Schema.Struct({ doing }))
		assert.deepStrictEqual(stands({}), { doing: null })
		// a kind this page does not know yet
		const later = { kind: "a_kind_from_later", since: 1, message: null }
		assert.deepStrictEqual(stands({ doing: later }), { doing: null })
		const { place } = CodeGet.successSchema.fields.session.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ place }))
		assert.deepStrictEqual(read({}), { place: null })
		const readListed = Schema.decodeUnknownSync(
			Schema.Struct({ place: CodeSessionListed.fields.place }),
		)
		assert.deepStrictEqual(readListed({}), { place: null })
	})

	it("reads a session's answer from before its machine said what it changed", () => {
		const { work } = CodeGet.successSchema.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ work }))
		assert.deepStrictEqual(read({}), { work: null })
	})

	it("reads a session's answer from before what its terminal showed was kept", () => {
		const { shown } = CodeGet.successSchema.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ shown }))
		assert.deepStrictEqual(read({}), { shown: null })
	})

	it("reads a listed session from before it said whether it is queued", () => {
		const { waitsForSlot } = CodeSessionListed.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ waitsForSlot }))
		assert.deepStrictEqual(read({}), { waitsForSlot: false })
	})

	it("reads the pulls of sessions without the count of pull requests seen", () => {
		const { seen } = SessionPulls.successSchema.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ seen }))
		assert.deepStrictEqual(read({}), { seen: 0 })
	})

	it("reads a pull request from before its checks", () => {
		const { checks } = PullRequest.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ checks }))
		assert.deepStrictEqual(read({}), { checks: null })
	})

	it("reads a notice without the message behind it", () => {
		const { message } = InboxNotice.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ message }))
		assert.deepStrictEqual(read({}), { message: null })
	})

	it("reads a connected bot from before it had a memory", () => {
		const { memory, hasNoteHistory } = BotListed.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ memory, hasNoteHistory }))
		assert.deepStrictEqual(read({}), { memory: null, hasNoteHistory: false })
		assert.deepStrictEqual(read({ memory: "doc" }), { memory: "doc", hasNoteHistory: false })
	})

	it("reads a design's layer from before components", () => {
		const { component, master } = LayerTold.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ component, master }))
		assert.deepStrictEqual(read({}), { component: false, master: null })
	})

	it("reads a layer from before an instance could change what its component draws", () => {
		const { parts, given } = LayerTold.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ parts, given }))
		assert.deepStrictEqual(read({}), {})
	})

	it("reads a layer from before links", () => {
		const { link } = LayerTold.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ link }))
		assert.deepStrictEqual(read({}), { link: null })
	})

	it("reads a canvas from before text styles", () => {
		const { textStyles } = CanvasEdited.fields
		const { textStyle } = LayerTold.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ textStyles, textStyle }))
		assert.deepStrictEqual(read({}), { textStyles: [], textStyle: null })
	})

	it("reads a canvas's version from before it said an Undo put it back, and from before labels, as neither", () => {
		const read = Schema.decodeUnknownSync(CanvasVersion)
		assert.deepStrictEqual(read({ mark: 3, by: "person_a", at: 1, shown: true }), {
			mark: 3,
			by: "person_a",
			at: 1,
			shown: true,
			undid: false,
			label: null,
		})
	})

	it("reads an undo from before it named its line as naming none: nothing to redo", () => {
		const read = Schema.decodeUnknownSync(Undone)
		assert.deepStrictEqual(read({ type: "doc", record: "f" }), { type: "doc", record: "f" })
	})

	it("reads a canvas from before fonts", () => {
		const { fonts } = CanvasEdited.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ fonts }))
		assert.deepStrictEqual(read({}), { fonts: [] })
	})

	it("reads an automation from before it said where it stands, to be worked out the same way", () => {
		const { standing } = Automation.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ standing }))
		assert.deepStrictEqual(read({}), { standing: null })
		assert.deepStrictEqual(read({ standing: { _tag: "On", version: 2 } }), {
			standing: { _tag: "On", version: 2 },
		})
	})

	it("reads a bot's chat from before its use was counted as having used nothing", () => {
		const { tokens } = BotChat.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ tokens }))
		assert.deepStrictEqual(read({}), { tokens: 0 })
		assert.deepStrictEqual(read({ tokens: 11_620 }), { tokens: 11_620 })
	})

	it("reads a run from before a test could stop after a step as a run of the whole", () => {
		const { only } = AutomationRun.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ only }))
		assert.deepStrictEqual(read({}), { only: null })
		assert.deepStrictEqual(read({ only: "summarize" }), { only: "summarize" })
	})

	it("reads an automation from before its runs and triggers", () => {
		const { runs, triggers } = AutomationGet.successSchema.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ runs, triggers }))
		assert.deepStrictEqual(read({}), { runs: [], triggers: [] })
	})

	it("reads an inbox from before automations told anyone anything", () => {
		const { automations } = Inbox.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ automations }))
		assert.deepStrictEqual(read({}), { automations: [] })
	})

	it("reads a notice of a reason and a kind of subject added since, and one from before its path", () => {
		const read = Schema.decodeUnknownSync(InboxNotice)
		const notice = read({
			kind: "notice",
			id: 1,
			subjectType: "automation",
			subject: "a1",
			title: "Morning summary",
			number: null,
			state: "unread",
			reason: "automation_off",
			count: 1,
			by: "kira",
			via: null,
			at: 1,
			excerpt: null,
		})
		assert.deepStrictEqual(
			[
				notice.subjectType,
				notice.reason,
				notice.message,
				notice.path,
				notice.latest,
				notice.reasons,
				// a server from before does not know a notice can sleep
				notice.snoozedUntil,
			],
			["automation", "automation_off", null, null, null, [], null],
		)
	})

	it("reads a coding session's own notice as any row: its kind and reason are words, its path where it opens", () => {
		// what a board with session notices answers, read by the schema a page from before holds:
		// the kind of subject and the reason are open strings there, and the path says where to go
		const notice = Schema.decodeSync(InboxNotice)({
			kind: "notice",
			id: 2,
			subjectType: "code_session",
			subject: "code_h1",
			title: "Fix login",
			number: null,
			state: "unread",
			reason: "session",
			count: 1,
			by: "code",
			via: null,
			at: 1,
			excerpt: "Finished.",
			message: null,
			path: "/code/code_h1",
		})
		assert.deepStrictEqual(
			[notice.subjectType, notice.reason, notice.excerpt, notice.path],
			["code_session", "session", "Finished.", "/code/code_h1"],
		)
	})

	it("reads whether automations are paused from before it said who paused them", () => {
		assert.deepStrictEqual(Schema.decodeSync(PauseShown)({ paused: true }), {
			_tag: "Paused",
			by: null,
			at: null,
			stopped: 0,
		})
		assert.deepStrictEqual(Schema.decodeSync(PauseShown)({ paused: false }), { _tag: "Running" })
	})

	// KIR-1093: the answer keeps the shape every release has sent, so an older page reads it as before
	it("sends the pause as the switch and who, when and how many, whichever case it is", () => {
		const sent = Schema.encodeSync(PauseShown)
		assert.deepStrictEqual(sent({ _tag: "Running" }), {
			paused: false,
			by: null,
			at: null,
			stopped: 0,
		})
		assert.deepStrictEqual(sent({ _tag: "Paused", by: "ada@example.com", at: 5, stopped: 2 }), {
			paused: true,
			by: "ada@example.com",
			at: 5,
			stopped: 2,
		})
	})

	it("reads a channel from before it could have a listener", () => {
		const { listener } = ChannelListed.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ listener }))
		assert.deepStrictEqual(read({}), { listener: null })
	})

	it("reads a channel from before it said where the person last looked as not saying", () => {
		const { seenAt } = ChannelListed.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ seenAt }))
		assert.deepStrictEqual(read({}), { seenAt: null })
	})

	it("reads a saved view from before labels as narrowed to none", () => {
		const { labels } = ViewChosen.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ labels }))
		assert.deepStrictEqual(read({}), { labels: [] })
	})

	it("reads a view ordered in a way this version doesn't know as the list's own order", () => {
		const read = Schema.decodeUnknownSync(Schema.Struct({ ordering: View.fields.ordering }))
		assert.deepStrictEqual(read({ ordering: "a_way_from_later" }), { ordering: null })
		assert.deepStrictEqual(read({ ordering: "due" }), { ordering: "due" })
		assert.deepStrictEqual(read({}), {})
	})

	it("reads an issue from before labels as carrying none", () => {
		const { labels } = Issue.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ labels }))
		assert.deepStrictEqual(read({}), { labels: [] })
	})

	it("reads an issue from before due days as due on none, listed or whole, here and at the door", () => {
		const read = Schema.decodeUnknownSync(Schema.Struct({ due: Issue.fields.due }))
		assert.deepStrictEqual(read({}), { due: null })
		assert.deepStrictEqual(read({ due: 20_261_231 }), { due: 20_261_231 })
		const listed = Schema.decodeUnknownSync(Schema.Struct({ due: IssueListed.fields.due }))
		assert.deepStrictEqual(listed({}), { due: null })
		const door = Schema.decodeUnknownSync(Schema.Struct({ due: IssueSummary.fields.due }))
		assert.deepStrictEqual(door({}), { due: null })
	})

	it("reads a run from before dry runs as not dry", () => {
		const { dry } = AutomationRun.fields
		const read = Schema.decodeSync(Schema.Struct({ dry }))
		assert.deepStrictEqual(read({}), { dry: false })
	})

	// an event trigger saved before it said which change starts it: every change, as it meant then
	it("reads an event trigger from before which change started it as any change", () => {
		const stored =
			'{"trigger":{"kind":"event","on":"issue","fields":{"priority":"urgent"}},"start":"a","steps":{"a":{"kind":"agent","prompt":"Go.","next":null}},"bot":"agent_1","budget":50}'
		const { trigger } = Schema.decodeSync(Schema.fromJsonString(Definition))(stored)
		assert.ok(trigger.kind === "event")
		assert.strictEqual(trigger.when, undefined)
		assert.deepStrictEqual(conditionsOf(trigger), [{ field: "priority", is: "urgent" }])
		assert.deepStrictEqual(
			["created", "title", "priority"].map((field) => startsOn(trigger.when, field)),
			[true, true, true],
		)
	})

	it("reads an automation from before queues as having no queue", () => {
		const { queueMatching } = AutomationGet.successSchema.fields
		const read = Schema.decodeSync(Schema.Struct({ queueMatching }))
		assert.deepStrictEqual(read({}), { queueMatching: null })
	})

	it("reads an import from before rows could be brought in as having no table", () => {
		const { target } = Import.fields
		const read = Schema.decodeSync(Schema.Struct({ target }))
		assert.deepStrictEqual(read({}), { target: null })
	})

	it("reads a channel and a message from before bridges as kira's own", () => {
		const { bridged } = Channel.fields
		assert.deepStrictEqual(Schema.decodeSync(Schema.Struct({ bridged }))({}), { bridged: null })
		const { source, placeholder } = Message.fields
		assert.deepStrictEqual(Schema.decodeSync(Schema.Struct({ source, placeholder }))({}), {
			source: null,
			placeholder: false,
		})
	})

	it("reads older message hits without an archive flag or doc kind", () => {
		const { homeArchived, homeKind } = MessageFound.fields
		assert.deepStrictEqual(Schema.decodeSync(Schema.Struct({ homeArchived, homeKind }))({}), {
			homeArchived: false,
			homeKind: null,
		})
	})

	it("reads a whiteboard from before it could say nothing had changed: its shapes, whole", () => {
		const read = Schema.decodeUnknownSync(WhiteboardRead)
		const before = { shapes: [{ id: "a", kind: "note", parent: null }], mark: 3 }
		const answer = read(before)
		assert.deepStrictEqual(answer, before)
		// with no `same`, a page that named its count takes what it was sent
		assert.isUndefined(answer.same)
	})

	it("reads a doc from before it counted its edits as counting none: the page goes by its digest", () => {
		const { edits } = Doc.fields
		assert.deepStrictEqual(Schema.decodeSync(Schema.Struct({ edits }))({}), { edits: 0 })
	})

	it("reads a channel from before direct conversations as one everybody reads", () => {
		const { direct, members } = Channel.fields
		assert.deepStrictEqual(Schema.decodeSync(Schema.Struct({ direct, members }))({}), {
			direct: false,
			members: [],
		})
	})

	it("reads a channel from before channels could be private as not private, listed or got", () => {
		for (const { private: held } of [Channel.fields, ChannelListed.fields]) {
			assert.deepStrictEqual(Schema.decodeSync(Schema.Struct({ private: held }))({}), {
				private: false,
			})
		}
	})

	it("reads a doc at the door from before a whiteboard's shapes were read there", () => {
		const { shapes, moreShapes } = DocInFull.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ shapes, moreShapes }))
		assert.deepStrictEqual(read({}), {})
	})

	it("reads a design at the door from before its tokens were listed there", () => {
		const { tokens } = DocInFull.fields
		assert.deepStrictEqual(Schema.decodeSync(Schema.Struct({ tokens }))({}), {})
	})

	it("reads a feed's event from before it said where a call's yes stands as not saying", () => {
		const event = Schema.decodeSync(CodeEvent)({
			seq: 1,
			id: "e1",
			type: "agent.tool_use",
			at: "",
			text: "ls",
			tool: "bash",
			toolId: null,
			kind: "execute",
			isError: false,
			tokens: 0,
		})
		assert.isUndefined(event.gate)
		// and so its call reads as one that runs, as it always did
		assert.strictEqual(callStates([event])(event)._tag, "Running")
	})

	it("reads a review's answer from before the reviewer, as the plain tool call it says it is", () => {
		const event = Schema.decodeSync(CodeEvent)({
			seq: 1,
			id: "e1",
			type: "agent.custom_tool_use",
			at: "",
			text: '{"findings":[]}',
			tool: "report_review",
			toolId: "sevt_1",
			kind: "other",
			isError: false,
			tokens: 0,
		})
		assert.strictEqual(event.tool, "report_review")
	})
})
