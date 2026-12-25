import { assert, describe, it } from "vitest"
import { Api } from "../src/Api.ts"
import { COMMANDS } from "../src/Door.ts"
import { GET_TAKES } from "../src/DoorRead.ts"
import { PERSON_ONLY } from "../src/People.ts"
import { BY_ROUTE, REACH } from "../src/Gate.ts"
import type { Reach } from "../src/Gate.ts"

// A screen and a bot send the same commands. Every RPC the screens use is in the gate's REACH
// (Gate.ts) as one of: a read; reachable through the door's `act`, by the commands named; a
// person's alone; or not yet reachable, with why. A new RPC that is none of these fails this
// test, so nothing reaches the screens that bots were simply forgotten for.

type Read = {
	[Rpc in keyof typeof REACH]: (typeof REACH)[Rpc] extends "read" ? Rpc : never
}[keyof typeof REACH]

/**
 * How an agent reads what each of the screens' reads answers: the door's tool that does (`get` with
 * the lookup), or why it has none. A new read that is neither fails the types here, so an agent is
 * not left unable to see something nobody decided it shouldn't.
 */
const AT_DOOR: Record<Read, { readonly by: string } | { readonly none: string }> = {
	Me: { by: "whoami" },
	People: { none: "an agent names a person by email or name; it can't list them yet" },
	Bots: { by: "whoami" },
	BotNames: { by: "whoami" },
	Pulse: { none: "tells an open page to read again" },
	IssueList: { by: "search" },
	IssuePlace: { none: "where a page scrolls to" },
	IssueCounts: { none: "a page's headings; counting questions come with dashboards" },
	IssueGet: { by: "get issue" },
	ActivityPage: { by: "activity issue" },
	IssueDelegation: { by: "get issue" },
	ProjectList: { by: "search" },
	ProjectGet: { by: "get project" },
	DocList: { by: "search" },
	DocGet: { by: "get doc" },
	DocVersionGet: { none: "older versions are a person's to compare and restore" },
	DocEdits: { none: "older versions are a person's to compare and restore" },
	DocMentionedIn: { none: "a page's list of links back" },
	DocSuggestions: { by: "get doc" },
	CodePromptSearch: { none: "finds earlier prompts for a person's message box" },
	CodeList: { by: "get codes" },
	CodeGet: { by: "get code" },
	SessionPulls: { by: "get code" },
	PullsOpen: { by: "get pulls" },
	PullGet: {
		none: "a pull request's own page: an agent lists them, and what is written on one is outside words",
	},
	PullsToStart: {
		none: "what a person picks from; an agent gives CodeStart the number it was told",
	},
	CodePullComments: {
		none: "words from outside: they reach an agent only as its owner sends them",
	},
	CodeNotes: { none: "a person's review notes, sent to the session as its message" },
	Search: { by: "search" },
	Refusals: { none: "what agents were refused, for the people who look after them" },
	Sessions: { none: "agents' days at the door, for the people who look after them" },
	SessionChanges: { by: "activity" },
	BotTimeline: { none: "what a bot did, on its page" },
	Approvals: { by: "approvals" },
	ApprovalsPast: { by: "approvals" },
	Machines: { none: "a person's own computers" },
	Channels: { by: "search" },
	ProjectThreads: { by: "get project" },
	MessageGet: { by: "get channel" },
	ChannelGet: { by: "get channel" },
	Stars: { none: "a person's own sidebar" },
	Views: { by: "search" },
	NotificationsGet: { none: "a person's own settings" },
	PreferencesGet: { none: "a person's own settings" },
	InboxRead: { none: "a person's own inbox" },
	Following: { none: "a person's own inbox" },
	Thread: { by: "get issue" },
	ThreadPage: { by: "get issue" },
	ChannelPage: { by: "get channel" },
	ChannelThread: { by: "get channel" },
	ChannelFiles: { none: "files aren't listed for an agent yet" },
	ChannelPins: { by: "get channel" },
	Attachments: { by: "get issue" },
	Contacts: { none: "whom a person may write to directly" },
	Files: { by: "get issue" },
	DesignCompare: { none: "versions are a person's to compare" },
	DocBodyGet: { by: "get doc" },
	DesignGet: { by: "get doc" },
	DesignVersions: { none: "versions are a person's to compare" },
	DesignAgentEdits: { none: "an open canvas shows what agents draw" },
	WhiteboardGet: { by: "get doc" },
	WhiteboardItems: { by: "get library" },
	HostedBots: { by: "whoami" },
	HostedBotsShared: { by: "whoami" },
	HostedBotVersions: { none: "a bot reads its own instructions with whoami" },
	HostedBotsRetired: { none: "for bringing one back, which is a person's" },
	BotChats: { none: "a conversation with a bot is its person's alone" },
	BotChatsMine: { none: "a conversation with a bot is its person's alone" },
	BotReplyPins: { none: "a conversation with a bot is its person's alone" },
	BotReplyReactions: { none: "a conversation with a bot is its person's alone" },
	BotPlacesGet: { none: "a person's own sidebar" },
	BotChatGet: { none: "a conversation with a bot is its person's alone" },
	BotChatMade: { none: "a conversation with a bot is its person's alone" },
	BotChatHandoffs: { none: "a conversation with a bot is its person's alone" },
	BotChatHelpers: { none: "a conversation with a bot is its person's alone" },
	BotChatCosts: { none: "a conversation with a bot is its person's alone" },
	BotSpend: { none: "a bot's costs, on its page" },
	BotsMuted: { none: "a person's own settings" },
	BotVoices: { none: "a person's own settings" },
	BotNotes: { by: "whoami" },
	BotNoteSearch: { by: "whoami" },
	BotNoteGet: { by: "act Recall" },
	BotNoteHistory: { none: "a note's older versions are its person's" },
	BotNoteProposals: { none: "waits for its person" },
	BotSuggestions: { none: "waits for its person" },
	BotCheckIn: { none: "a person's settings for a bot" },
	BotLearning: { none: "a person's settings for a bot" },
	SharedNotesGet: { none: "whoami's shared; its proposals wait for people" },
	SharedNoteGet: { none: "a bot reads one with Recall, scope shared" },
	SkillList: { none: "a bot is given its skills" },
	SkillFileGet: { none: "a bot is given its skills" },
	SkillGet: { none: "a bot is given its skills" },
	BotWatches: { by: "whoami" },
	BotTemplates: { none: "for making a bot, which is a person's" },
	WorkspaceSizeGet: { none: "for the people who look after the workspace" },
	Labels: { by: "get issue" },
	Milestones: { by: "get project" },
	Cycles: { by: "get cycles" },
	CycleAdded: { none: "a page's fold; an issue's activity says when it was planned" },
	ProjectChannels: { by: "get project" },
	ThreadsMine: { none: "a person's own inbox" },
	IssueTemplates: { by: "get template" },
	DashboardList: { by: "search" },
	DashboardGet: { by: "get dashboard" },
	QuestionAsk: { by: "get question" },
	Usage: { by: "get question" },
	AutomationList: { by: "search" },
	AutomationGlances: { by: "get automation" },
	AutomationsHere: { none: "a record's menu" },
	AutomationGet: { by: "get automation" },
	AutomationsPaused: { by: "act AutomationRun" },
	BuiltInRules: { none: "a page's list; a rule that is an automation is found as one" },
	TriageRules: { none: "a page's list; a rule that is an automation is found as one" },
	StaleRules: { none: "settings that are a person's" },
	StaleRuleCount: { none: "settings that are a person's" },
	Slas: { none: "settings that are a person's" },
	AutomationSecretList: { none: "names of secrets a person saved" },
	AutomationSamples: { none: "example deliveries for the editor" },
	SecretAsks: { none: "waits for its person" },
	ConnectionOffers: { none: "waits for its person" },
	AutomationRunGet: { by: "get run" },
	AutomationRunTrace: { by: "get run" },
	AutomationStepTest: { none: "tries an unsaved draft from the editor" },
	AutomationActionsOf: { none: "the editor's list of an app's actions" },
	AutomationRunList: { by: "get automation" },
	AutomationRunsWaiting: { none: "a person's own yeses" },
	AutomationRunsListed: { by: "get automation" },
	TableList: { by: "search" },
	RowsOpen: { none: "an open grid's rows, kept up to date" },
	TableGet: { by: "get table" },
	RowList: { by: "get table" },
	RowsMovedSince: { none: "an open grid's rows, kept up to date" },
	RowGet: { by: "get table" },
	RowCards: { by: "get table" },
	WorkspacePrefix: { by: "get issue" },
	Connections: { by: "whoami" },
	ConversationsOpened: { none: "a person's own reading" },
	ConnectionGet: { none: "a connected app's settings are a person's" },
	StandingList: { none: "what a person always allows" },
}

describe("screens and bots share commands", () => {
	it("every RPC is a read, reachable through act, a person's alone, or listed as not yet", () => {
		const rpcs = [...Api.requests.keys()].toSorted()
		assert.deepStrictEqual(Object.keys(REACH).toSorted(), rpcs)
		const commands = new Set<string>(COMMANDS)
		const personOnly = new Set<string>(PERSON_ONLY)
		for (const [rpc, reach] of Object.entries<Reach>(REACH)) {
			if (typeof reach === "object" && "act" in reach) {
				assert.isTrue(
					reach.act.every((command) => commands.has(command)),
					rpc,
				)
			}
			if (typeof reach === "object" && "person" in reach) {
				assert.isTrue(personOnly.has(reach.person), rpc)
			}
		}
	})

	it("every read names the door's tool that answers it, or why there is none", () => {
		const reads = Object.entries<Reach>(REACH).flatMap(([rpc, reach]) =>
			reach === "read" ? [rpc] : [],
		)
		assert.deepStrictEqual(Object.keys(AT_DOOR).toSorted(), reads.toSorted())
		const words = GET_TAKES.replace("key (", "issue (")
		for (const [rpc, at] of Object.entries(AT_DOOR)) {
			const [tool, lookup] = "by" in at ? at.by.split(" ") : []
			if (tool === "get") {
				assert.match(words, new RegExp(`\\b${lookup}(?: \\(|: true)`, "u"), rpc)
			}
			if (tool === "act") {
				assert.include(COMMANDS, lookup, rpc)
			}
		}
	})

	it("every door command serves some RPC: none reaches what the screens can't", () => {
		const served = new Set([
			...Object.values<Reach>(REACH).flatMap((reach) =>
				typeof reach === "object" && "act" in reach ? reach.act : [],
			),
			...Object.keys(BY_ROUTE),
		])
		assert.deepStrictEqual(
			COMMANDS.filter((command) => !served.has(command)),
			[],
		)
	})
})
