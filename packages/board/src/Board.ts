import { READY_BOTS } from "./ReadyBots.ts"
import { lineHolding } from "./DocLine.ts"
import { makeReadSources } from "./ReadSources.ts"
import { makeActivity } from "./Activity.ts"
import { makeAtWork } from "./AtWork.ts"
import { labelType, makeLabels } from "./Labels.ts"
import { makeCodeScriptRuns } from "./CodeScriptRuns.ts"
import { makeCodeSetup } from "./CodeSetup.ts"
import { helperWords, makeCodeHelpers } from "./CodeHelpers.ts"
import { makeCodeSessionKeys } from "./CodeSessionKeys.ts"
import { codeCommentType, makeCodeComments } from "./CodeComments.ts"
import { makeCodeWaiting } from "./CodeWaiting.ts"
import type { WaitingMessage } from "./CodeWaiting.ts"
import { makeCosts } from "./Costs.ts"
import { makeHostSilence } from "./HostAway.ts"
import { makeRunSpends } from "./RunSpends.ts"
import { rowStepProblem } from "./RowSteps.ts"
import { makeMilestones, milestoneType } from "./Milestones.ts"
import { cycleType, makeCycles } from "./Cycles.ts"
import type { CycleMove } from "./Cycles.ts"
import { makeBotChatChannels } from "./BotChatChannels.ts"
import { makeConnectionSignIns } from "./ConnectionSignIns.ts"
import { makeProjectChatApp } from "./ProjectChatApp.ts"
import { makeBotAsks } from "./BotAsks.ts"
import { makeBotPictures } from "./BotPictures.ts"
import { makeScriptKeys } from "./ScriptKeys.ts"
import { makeBotSiblings } from "./BotSiblings.ts"
import { makeBotHandoffs } from "./BotHandoffs.ts"
import { makeBotHelpers } from "./BotHelpers.ts"
import { makeBotNotes } from "./BotNotes.ts"
import { makeBotPlaces } from "./BotPlaces.ts"
import { makeBotReactions } from "./BotReactions.ts"
import { makeBotRecall } from "./BotRecall.ts"
import { makeBotLearning } from "./BotLearning.ts"
import { makeNoteProposals } from "./BotNoteProposals.ts"
import { makePins, pinType } from "./Pins.ts"
import { actProblem } from "./AutomationActs.ts"
import { toolProblem } from "./AutomationTools.ts"
import { makeStanding, standingType } from "./Standing.ts"
import { makeBridge } from "./Bridge.ts"
import { connectionType, makeConnections, system, toolType } from "./Connections.ts"
import { makeOpened } from "./Opened.ts"
import { Schema } from "effect"
import { botsIn, makeBotMentions } from "./BotMentions.ts"
import { actorOf, BOT_NAME_MOST, cannotRun, connectionName, makeBots } from "./Bots.ts"
import { EventOn } from "./AutomationEvents.ts"
import type { Happening } from "./AutomationEvents.ts"
import { startedWords } from "./FieldWords.ts"
import type { TaskHappened } from "./BotTasks.ts"
import { makeBotBackups } from "./BotBackups.ts"
import { budgetNotice, HELD_REPLY, leftWords, makeBotBudgets, monthOf } from "./BotBudgets.ts"
import type { AtLimit } from "./BotBudgets.ts"
import { makeBotMachines, NO_FILES_THERE } from "./BotMachines.ts"
import { makeBotPrograms } from "./BotPrograms.ts"
import { makeBotDelegations } from "./BotDelegations.ts"
import { makeChatMade } from "./ChatMade.ts"
import { GROUP_SKILLS_MOST, makeBotFiles } from "./BotFile.ts"
import type { StartsWith } from "./BotFile.ts"
import { botGroupType, makeBotGroups } from "./BotGroups.ts"
import { makeBotSuggestions } from "./BotSuggestions.ts"
import { makeBotTasks, shortOf } from "./BotTasks.ts"
import { BOT_VERSIONS_SHOWN, titleOf } from "./HostedBotTypes.ts"
import type { BotVersion, NewBotChat } from "./HostedBotTypes.ts"
import { makeBotReviews } from "./BotReviews.ts"
import { makeBotSites } from "./BotSiteAnswers.ts"
import { makeBotTimeline } from "./BotTimeline.ts"
import { makeMachineActs } from "./MachineActs.ts"
import { makeConversationRuns, RUNS_IN_NEW } from "./ConversationRuns.ts"
import { makeBotWatches } from "./BotWatches.ts"
import { makeHostHook } from "./HostHook.ts"
import { guestFiles, guestPage, hiddenIn } from "./DesignGuest.ts"
import { wordsFromOutside } from "./CopiedWords.ts"
import { copyFiles, guestCopy, guestDoc, keysShown } from "./DocGuest.ts"
import { makePublicLinks } from "./PublicLinks.ts"
import { makePush } from "./Push.ts"
import { makeGitHubApps } from "./GitHubApps.ts"
import { gitHubPerson, makeSealedSecrets } from "./SealedSecrets.ts"
import { makeSharedNotes, sharedNoteType } from "./SharedNotes.ts"
import { makeSkills, skillType } from "./Skills.ts"
import { hostedBotType, makeHostedBots } from "./HostedBots.ts"
import type { BotChat, BotChatField, HostedBot } from "./HostedBots.ts"
import { makeBuiltInRules } from "./BuiltInRules.ts"
import { HookEvent, makeHookEvents } from "./HookEvents.ts"
import { makePullComments } from "./PullComments.ts"
import { makePullRequests } from "./PullRequests.ts"
import { makeStaleRules } from "./StaleRules.ts"
import { makeSlas } from "./Slas.ts"
import {
	codeSessionType,
	HARNESS_LABELS,
	makeCodeSessions,
	startFailedWords,
} from "./CodeSessions.ts"
import type {
	CodeSession,
	CodeSessionField,
	CodeStanding,
	CodeStartFailed,
	CodeState,
	EndedWhy,
	HostedStartFailed,
	NewCodeSession,
	NewFork,
	NewHostedSession,
} from "./CodeSessions.ts"
import {
	happensOf,
	RESUME_MISSED,
	SETTLED,
	standOf,
	stillSo,
	TOLD_WORDS,
	toldOf,
} from "./CodeTold.ts"
import type { StandingDetail } from "./MachineWords.ts"
import type { Doer, Told } from "./CodeTold.ts"
import { linkType, makeLinks } from "./Links.ts"
import { makeMachines } from "./Machines.ts"
import type { Machine } from "./Machines.ts"
import { makeApprovals } from "./Approvals.ts"
import type { Approval } from "./Approvals.ts"
import { askTold } from "./ApprovalWords.ts"
import { attachmentType, makeAttachments } from "./Attachments.ts"
import { contactType, makeContacts } from "./Contacts.ts"
import { makeBlobCopies } from "./BlobCopies.ts"
import { fileType, makeFiles } from "./Files.ts"
import { makeGoBack } from "./GoBack.ts"
import { makeRefusals } from "./Refusals.ts"
import { IMPORT_KEY_GONE, makeImports } from "./Imports.ts"
import { makeSessions, makeUndoGroups, undoLines } from "./Sessions.ts"
import type { PutsBack } from "./Sessions.ts"
import { makeEmoji } from "./Emoji.ts"
import { makeStars } from "./Stars.ts"
import { makeWhiteboardItems } from "./WhiteboardItems.ts"
import { makeDataTables, rowType, tableType } from "./DataTables.ts"
import { makeModelKeys, modelKeyType } from "./ModelKeys.ts"
import { makePrefixes, workspaceType } from "./Prefixes.ts"
import {
	automationRunType,
	automationType,
	EVENT_TEXT_MOST,
	makeAutomations,
} from "./Automations.ts"
import { makeDeliveries } from "./Deliveries.ts"
import { scheduleEnded } from "./AutomationSchedule.ts"
import type { Automations, Happened } from "./Automations.ts"
import { makeWebhookSamples } from "./WebhookSamples.ts"
import { makeWebhookVerifySecrets } from "./WebhookVerifySecrets.ts"
import { makeAutomationSecrets } from "./AutomationSecrets.ts"
import { makeConnectionOffers } from "./ConnectionOffers.ts"
import { makeSecretAsks } from "./SecretAsks.ts"
import { makeHostKeys } from "./HostKeys.ts"
import { dashboardType, makeDashboards } from "./Dashboards.ts"
import { ask } from "./Questions.ts"
import type { Question } from "./Questions.ts"
import { makeIssueTemplates, templateType } from "./IssueTemplates.ts"
import { makeViews, viewType } from "./Views.ts"
import {
	channelType,
	makeChannels,
	mayReadChange,
	mayReadHome,
	readable,
	readerOf,
} from "./Channels.ts"
import { makeNotices } from "./Notices.ts"
import { makePreferences } from "./Preferences.ts"
import { makeSuggestions, suggestionType } from "./Suggestions.ts"
import { makeMessages, messageType } from "./Messages.ts"
import type { Message, NewMessage } from "./Messages.ts"
import { projectOfUpdate, updateType } from "./Updates.ts"
import { periodOf, usageIn } from "./Usage.ts"
import type { UsageBy, UsageLine, UsagePeriod, UsageRead } from "./Usage.ts"
import { emailOf, makePeople, personOnly, roleOnly } from "./People.ts"
import type { Person, Role } from "./People.ts"
import { backup, mustBeEmpty, restore } from "./Backup.ts"
import { dropLogs, makeBackupReads, restoringLines } from "./BackupLines.ts"
import type { Backup } from "./Backup.ts"
import { makeProjectTools } from "./ProjectTools.ts"
import { reposOf } from "./ProjectRepos.ts"
import { makeProjects, projectType, repoName } from "./Projects.ts"
import { makeDesignThumbs } from "./DesignThumbs.ts"
import { makeDesigns } from "./Designs.ts"
import { makeDuplicates } from "./Duplicates.ts"
import { makeWhiteboards } from "./Whiteboards.ts"
import { docPath } from "./DocLinks.ts"
import { docType, makeDocs } from "./Docs.ts"
import type { DocListed } from "./Docs.ts"
import { ADDED_WITH, makeRecords, postedWith, stands } from "./Records.ts"
import type { ChangesOf, Inside } from "./Records.ts"
import { isRefused, refusal } from "./Refused.ts"
import type { RefusalTag } from "./Refused.ts"
import { makeSpendLimits } from "./SpendLimits.ts"
import type { LimitStop } from "./SpendLimits.ts"
import { keepWith, noteOf } from "./SentWith.ts"
import { makeSaid } from "./Said.ts"
import { any, migrate, rows } from "./Sql.ts"
import type { BackupKept } from "./WorkspaceSize.ts"
import { makeTriageRules } from "./TriageRules.ts"
import { makeRepeats } from "./Repeats.ts"
import type { Sql, Value } from "./Sql.ts"
import { MIGRATIONS } from "./Tables.ts"
import type { Actor, Change } from "./Values.ts"
import { ISSUE_COUNTER, issueType, makeIssues, namedIssue } from "./Issues.ts"
import type { Issue, IssueToFile } from "./Issues.ts"
import { holdsEachWord, inSearchOrder, SEARCH_READS } from "./SearchOrder.ts"

export { FIRST_PREFIX } from "./Values.ts"
import { person, personFor } from "./Values.ts"

/**
 * A workspace: everything it holds, in one SQLite database.
 *
 * On Cloudflare the database is a Durable Object's own: one object for the
 * workspace, one writer at a time, real transactions. A command reads the
 * row, checks it, changes it and writes one line of history, together. What
 * a list reads is what a command wrote: there is no second copy to keep in
 * step.
 */
/** A sentence as the clause after a colon: lower-case first letter, no closing period. */
const asClause = (sentence: string) =>
	`${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}`.replace(/\.$/u, "")

/**
 * `said` hears what the board has no one to refuse to: a stored row it had to
 * leave out of an answer. Whoever holds the board says where that goes.
 */
/** What an automation is told of any ask for a yes: which one, and the command's name. */
const aboutAsk = ({ id, command, why }: Approval) => ({ approval: id, command, why })

/** Who hears each line of history besides people and bots: automations, once they are made. */
interface Hearing {
	automations?: Automations
	/** issues' moments, put right as each is filed or changed */
	slas?: ReturnType<typeof makeSlas>
}

/** A message's home, for the pages that have its thread open. */
const Home = Schema.Struct({ home: Schema.String })

/**
 * What a session started by a delegation is asked to do. The bot's own instructions follow,
 * marked as the bot's: they are what its person told it, and say how it works.
 */
const delegationPrompt = (issueKey: string, bot: string, instructions: string): string =>
	[
		`Work on ${issueKey}, as told above. Open a draft pull request whose description says "Fixes ${issueKey}".`,
		...(instructions.trim() === ""
			? []
			: [
					`You are doing this as ${bot}. ${bot}'s instructions from its person:\n${instructions.trim()}`,
				]),
	]
		.join("\n\n")
		.slice(0, 100_000)

/** What the lines that take a bot's issues and channels from it begin with: that one end of its access. */
const endedKey = (id: string, at: number): string => `${id}:disconnect:${at}:`

const IdRow = Schema.Struct({ id: Schema.String })
const SeqRow = Schema.Struct({ seq: Schema.Int })
const BodyRow = Schema.Struct({ body: Schema.String })
const ValueRow = Schema.Struct({ value: Schema.String })
const IdRepoRow = Schema.Struct({ id: Schema.String, repo: Schema.String })

const isEventOn = Schema.is(EventOn)

export const makeBoard = (
	database: Sql,
	said: (line: string) => void = () => {},
	/** whether this workspace has an agent service: without one, what needs it is refused, not queued */
	{
		agentService = true,
		bytes = () => null,
		backedUp = () => null,
	}: {
		readonly agentService?: boolean
		/** how large the database is, where it says */
		readonly bytes?: () => number | null
		/** the last backup kept in the bucket; without it, none is known */
		readonly backedUp?: () => BackupKept | null
	} = {},
) => {
	// a backup that was being read when the object ended goes on watching its tables until they are let go
	dropLogs(database)
	migrate(database, MIGRATIONS)
	const sources = makeReadSources(database)
	const { sql } = sources
	const backupReads = makeBackupReads(sql)
	const people = makePeople(sql, () => records.beat())
	// automations hear each line once they are made: none listens while the board is put together
	const hearing: Hearing = {}
	/** What an automation makes of something that happened never stops the thing itself. */
	const hear = (work: () => void): void => {
		try {
			work()
		} catch (error) {
			said(`automations: a change could not be heard: ${String(error)}`)
		}
	}
	/** Something that happened to a bot, which is said by its name. */
	const ofBot = (
		bot: string,
		event: Happening,
		key: string,
		actor: Actor,
		more: Pick<Happened, "about" | "within"> = {},
	): Happened => ({
		on: "bot",
		record: bot,
		event,
		key,
		...more,
		about: { name: hosted.get(bot)?.name ?? bots.get(bot)?.client ?? bot, ...more.about },
		actor,
	})
	/** Tells automations of something that happened to a bot. */
	const toBot = (...told: Parameters<typeof ofBot>): void =>
		hear(() => {
			const it = ofBot(...told)
			hearing.automations?.happened(it)
			watches.happened(it)
		})
	const bots = makeBots(sql, people, (bot, event, actor) => {
		botAsks.turnedOff(bot, actor.at)
		toBot(bot, event, String(actor.at), actor)
	})
	// what a chat said stays between its person and the bot: only which task it was is told
	const taskHappened: TaskHappened = ({ bot, person: whose, task, chat }, event, at) =>
		toBot(bot, event, `${chat}:${at}`, actorOf(whose, bot, "system", at), { about: { task } })
	const openedEarly = makeOpened(sql)
	const hosted = makeHostedBots(
		sql,
		people,
		bots,
		() => records.beat(),
		taskHappened,
		(id, field, was, to, actor, key) => records.edit("hosted_bot", id, field, was, to, actor, key),
		openedEarly,
	)
	const botBudgets = makeBotBudgets(sql, () => records.beat())
	const botMachines = makeBotMachines(sql, () => records.beat())
	const botPrograms = makeBotPrograms(sql, bots.mark)
	const botBackups = makeBotBackups(sql, botBudgets)
	/**
	 * Ends a bot's access, and leaves it no work: the open issues it was delegated lose it, each a
	 * change in history by its person. The same for a connected app and a bot that lives here.
	 */
	const endAccess = (id: string, actor: Actor): void => {
		bots.disconnect(id, actor)
		const key = endedKey(id, actor.at)
		for (const row of rows(
			sql,
			IdRow,
			"SELECT id FROM issues WHERE delegate = ? AND archived = 0",
			id,
		)) {
			records.edit("issue", row.id, "delegate", id, null, actor, `${key}${row.id}`)
		}
		// nor does it listen anywhere
		for (const row of rows(
			sql,
			IdRow,
			"SELECT id FROM channels WHERE listener = ? AND archived = 0",
			id,
		)) {
			records.edit("channel", row.id, "listener", id, null, actor, `${key}unlisten:${row.id}`)
		}
		// nor uses a tool without asking
		standing.revokeFor({ bot: id }, actor.at)
	}
	/**
	 * Gives a retired bot its access back, with the issues and channels it had, where nobody took
	 * them since. What it may use without asking is not given back: it asks again. What was said
	 * while it was away starts none of its watches.
	 */
	const giveAccessBack = (id: string, actor: Actor): void => {
		const key = endedKey(id, bots.get(id)?.disconnectedAt ?? 0)
		bots.reconnect(id, actor)
		// a paused bot may not listen to a channel (channelType): it comes back without them, and
		// listens again when its person sets it to, once it is resumed
		const listens = bots.mayActNow(id) ? 1 : 0
		for (const line of rows(
			sql,
			SeqRow,
			`SELECT c.seq FROM changes c WHERE c.key >= ?1 AND c.key < ?1 || char(1114111)
				AND ${stands("c")}
				AND ((c.type = 'issue' AND EXISTS (SELECT 1 FROM issues i WHERE i.id = c.record AND i.delegate IS NULL AND i.archived = 0))
					OR (?2 = 1 AND c.type = 'channel' AND EXISTS (SELECT 1 FROM channels h WHERE h.id = c.record AND h.listener IS NULL AND h.archived = 0)))
			ORDER BY c.seq`,
			key,
			listens,
		)) {
			records.undo(line.seq, actor, `${id}:restore:${actor.at}:${line.seq}`)
		}
		sql.run("UPDATE bot_watches SET seen_at = MAX(seen_at, ?) WHERE bot = ?", actor.at, id)
	}
	const notices = makeNotices(sql, () => records.beat())
	const preferences = makePreferences(sql, () => records.beat())
	const conversationRuns = makeConversationRuns(sql, () => records.beat())
	const tasks = makeBotTasks(
		sql,
		hosted,
		notices,
		conversationRuns,
		() => records.beat(),
		taskHappened,
		botBudgets.stopped,
		botMachines,
	)
	const deliveries = makeDeliveries(sql)
	const watches = makeBotWatches(
		sql,
		deliveries,
		hosted,
		conversationRuns,
		// event watches match with the automations' own matching
		() => hearing.automations,
		() => records.beat(),
		botBudgets.stopped,
		({ person, bot, watch, said }, at) =>
			notices.fromBotTask(
				{ person, bot, task: watch, said, key: `watch_stopped:${watch}:${at}` },
				at,
			),
		(bot) => connections.listForBot(bot),
	)
	// one bot hands work to another of its person's: the first is told in its chat when it stops
	const handoffs = makeBotHandoffs(
		sql,
		hosted,
		(chat, bot, person, at) => tasks.followCode(chat, bot, person, at),
		botBudgets.stopped,
		() => records.beat(),
	)
	/** Retires a bot that lives in kira: a line of history, which its person can undo. */
	const retireBot = (id: string, actor: Actor, key: string): void => {
		records.edit("hosted_bot", id, "retired_at", null, actor.at, actor, key)
	}
	const siblings = makeBotSiblings(sql, hosted, retireBot, bots.mayActUnasked)
	const botHelpers = makeBotHelpers(sql, hosted, handoffs, botBudgets.stopped, () => records.beat())
	// what a bot keeps between conversations: its person's alone
	const botReactions = makeBotReactions(sql, hosted)
	const botRecall = makeBotRecall(sql)
	const botPlaces = makeBotPlaces(
		sql,
		(item, who) =>
			[...hosted.of(who), ...hosted.sharedWith(who)].some((bot) => bot.id === item) ||
			botGroups.get(item)?.person === who,
	)
	const botNotes = makeBotNotes(
		sql,
		(bot) => bots.get(bot)?.owner,
		bots.outsideWhy,
		() => records.beat(),
	)
	// notes a shared bot proposes from a teammate's conversation, for its person to add
	const noteProposals = makeNoteProposals(
		sql,
		(bot) => bots.get(bot)?.owner,
		botNotes,
		() => records.beat(),
	)
	// a member's private conversation in a team chat app, linked to a bot: a channel of their own
	const chatChannels = makeBotChatChannels(sql, botBudgets.stopped)
	// the same for a project's code agent, and the sessions kira took up by such a channel
	const projectChat = makeProjectChatApp(sql)
	// a person's sign-in to an app, at the app's own page, for a connection of theirs
	const signIns = makeConnectionSignIns(sql)
	const delegations = makeBotDelegations(
		sql,
		hosted,
		() => prefix(),
		() => records.beat(),
		botBudgets.stopped,
	)
	const botMentions = makeBotMentions(
		sql,
		(bot, message, actor) => {
			const [posted] = rows(sql, BodyRow, "SELECT body FROM messages WHERE id = ?", message)
			toBot(bot, "mentioned", `${message}:${actor.at}`, actor, {
				about: { message, body: (posted?.body ?? "").slice(0, EVENT_TEXT_MOST) },
				within: { type: "message", record: message },
			})
		},
		botBudgets.stopped,
	)
	/**
	 * What the pages seated on it should read again at once, since the server last asked: a home
	 * whose thread changed (a message posted, edited, retracted or restored), and a doc, design or
	 * whiteboard whose text or canvas someone edited. Two people in one doc would otherwise see
	 * each other only at the pulse's paced reading, which grows to half a minute while changes
	 * keep coming. Memory only: never a table or a backup; lost, the pulse still brings the
	 * change a moment later.
	 */
	let nudged = new Set<string>()
	const records = makeRecords(
		sql,
		[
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
			hostedBotType(sql, {
				end: endAccess,
				giveBack: giveAccessBack,
				moved: (bot, to) => botMachines.moved(bot, to),
			}),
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
		],
		// whoever a line concerns hears of it in the same transaction: people, then bots it names
		(line) => {
			notices.tell(line)
			botMentions.tell(line)
			if (line.type === "message") {
				const [found] = rows(sql, Home, "SELECT home FROM messages WHERE id = ?", line.record)
				if (found !== undefined) {
					nudged.add(found.home)
				}
			}
			// a doc's text, or a design's or whiteboard's canvas: the pages on it are seated on its id
			if (line.type === "doc" && (line.field === "body" || line.field === "canvas")) {
				nudged.add(line.record)
			}
			if (line.type === "doc" && line.field === "body" && line.undoes !== undefined) {
				suggestions.undone(line.undoes)
			}
			hear(() => hearing.automations?.heard(line))
			hear(() => watches.heard(line))
			if (line.type === "issue") {
				hear(() => hearing.slas?.changed(line.record, line.field))
			}
		},
	)
	const setting = (name: string): string | undefined =>
		rows(sql, ValueRow, "SELECT value FROM settings WHERE name = ?", name)[0]?.value
	const setSetting = (name: string, value: string): void =>
		sql.run(
			"INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
			name,
			value,
		)

	const files = makeFiles(sql, records)
	const issues = makeIssues(sql, records, files.carry)
	const projects = makeProjects(sql, records)
	const tables = makeDataTables(sql, records)
	const docs = makeDocs(sql, records, notices, tables.copy, files.carry)
	const copies = makeBlobCopies(sql)
	// a design draws only the files attached to it
	// what bots do to designs, for the pages that have them open: memory only, as `nudged` is
	const atWork = makeAtWork((bot) => ({
		name: hosted.get(bot)?.name ?? bots.get(bot)?.client ?? "A bot",
		mark: hosted.get(bot)?.emoji ?? "",
	}))
	const designs = makeDesigns(
		sql,
		records,
		docs,
		(design, file) => files.attachedTo("doc", design, file),
		(design, bot, layers) => atWork.did(design, bot, layers, false),
	)
	const designThumbs = makeDesignThumbs(
		sql,
		(design) => designs.canvas(design),
		() => records.beat(),
	)
	const whiteboards = makeWhiteboards(sql, records, docs)
	const duplicates = makeDuplicates(sql, records, docs, designs, whiteboards, files.carry)
	const suggestions = makeSuggestions(sql, docs, records, notices.suggestionStands)
	const machines = makeMachines(sql)
	const code = makeCodeSessions(sql, records, machines, said)
	const helpers = makeCodeHelpers(sql, code, machines)
	const codeKeys = makeCodeSessionKeys(sql)
	const scriptKeys = makeScriptKeys(sql, bots)
	const codeScriptRuns = makeCodeScriptRuns(
		sql,
		records,
		code,
		projects,
		machines.steers,
		people.works,
	)
	const codeSetup = makeCodeSetup(sql, records, code, projects, machines.steers, {
		nameOf: (owner, machine) =>
			machines.of(owner, { revoked: true }).find((each) => each.id === machine)?.name ??
			"its machine",
		told: (who, session, said, key, at) =>
			notices.fromCode({ person: who, session, said, key: `code:${session}:setup:${key}` }, at),
		settled: (session) => notices.codePast(session, []),
	})
	const codeComments = makeCodeComments(sql, records, code.get)
	const pullComments = makePullComments(sql, { sessionOf: code.get, beat: () => records.beat() })
	// a bot's chat is a session too: what is written to it while its bot works waits the same way
	const codeWaiting = makeCodeWaiting(sql, (id) => {
		const chat = code.get(id) === undefined ? hosted.chat(id) : undefined
		return chat === undefined
			? code.get(id)
			: { owner: chat.person, archived: chat.archived === true }
	})
	// an app connected from outside kira talks to its person's bots, in conversations of theirs
	const botAsks = makeBotAsks(
		sql,
		hosted,
		bots,
		codeWaiting,
		(app) => {
			const bot = bots.get(app)
			return bot === undefined ? undefined : connectionName(bots.of(bot.owner), bot)
		},
		botBudgets.stopped,
		() => records.beat(),
	)
	const costs = makeCosts(sql, () => records.beat())
	const hostSilence = makeHostSilence(sql)
	const conversations = makeSaid(sql)
	const botLearning = makeBotLearning(sql, {
		bots,
		botNotes,
		costs,
		stopped: botBudgets.stopped,
		beat: () => records.beat(),
	})
	const runSpends = makeRunSpends(sql)
	const spendLimits = makeSpendLimits(sql, () => records.beat())
	const messages = makeMessages(sql, records)
	const channels = makeChannels(sql, records)
	const labels = makeLabels(sql, records)
	const milestones = makeMilestones(sql, records)
	const cycles = makeCycles(sql, records)
	/** The limit a bot is stopped at, as this reader is told of it; null when it is not. */
	const atLimit = (bot: string, reader: string, now: number): AtLimit | null => {
		const at = botBudgets.stoppedAt(bot, now)
		return at === null
			? null
			: {
					name: hosted.get(bot)?.name ?? "The bot",
					limit: at.limit,
					why: at.why,
					raiser: at.owner === emailOf(reader) ? null : nameOf(at.owner),
				}
	}
	const botGroups = makeBotGroups(sql, records, hosted, atLimit, openedEarly)
	const pins = makePins(sql, records, channels, (id) => messages.get(id))
	const links = makeLinks(sql, records)
	const activity = makeActivity(records, links, suggestions, milestones)
	const stars = makeStars(sql)
	const whiteboardItems = makeWhiteboardItems(sql, () => records.beat())
	const views = makeViews(sql, records)
	const issueTemplates = makeIssueTemplates(sql, records)
	const dashboards = makeDashboards(sql, records)
	const skills = makeSkills(sql, records, GROUP_SKILLS_MOST)
	const sharedNotes = makeSharedNotes(sql, records)
	// a bot an automation runs as acts only while connected, not paused, and allowed to write
	const hostHook = makeHostHook(sql)
	const sealed = makeSealedSecrets(sql)
	const pictures = makeBotPictures(
		sql,
		hosted,
		botBudgets,
		() => sealed.read("picture_key") !== undefined,
		() => records.beat(),
	)
	const machineActs = makeMachineActs(sql, hosted, bots, () => records.beat())
	const github = makeGitHubApps(sql, (repo) => {
		hookEvents.listed(repo, HookEvent.literals)
	})
	// what webhooks have delivered while nobody watched, and the signing secrets their checks read
	const webhookSamples = makeWebhookSamples(sql)
	const webhookVerifySecrets = makeWebhookVerifySecrets(sql)
	const nameOfPerson = (email: string): string => {
		const name = people.list().find((each) => each.email === email)?.name ?? ""
		return name === "" ? email : name
	}
	const approvals = makeApprovals(
		sql,
		() => records.beat(),
		(approval, event, at) =>
			toBot(
				approval.bot,
				event,
				approval.id,
				approval.answeredBy === null
					? actorOf(approval.for, approval.bot, "mcp", at)
					: person(approval.answeredBy, at),
				{
					// what it would run is for the person asked: only the command's name is told
					about: {
						...aboutAsk(approval),
						...(event === "approval_answered" ? { answer: approval.state } : {}),
					},
				},
			),
		notices.waitingPast,
	)
	const push = makePush(sql, {
		openApprovals: (at) => approvals.open(at),
		nameOf: (bot) => hosted.get(bot)?.name ?? bots.get(bot)?.client ?? "An agent",
	})
	/** What a link shows of a design: as it is now, or one version; nothing once it is put away. */
	const openDesign = (id: string) => {
		const file = docs.get(id)
		return file?.kind === "design" && !file.archived && !file.hidden ? file : undefined
	}
	const guestCanvas = (id: string, version: string | null) =>
		openDesign(id) === undefined ? undefined : designs.shared(id, version)
	const openDoc = (id: string) => {
		const doc = docs.get(id)
		return doc?.kind === "doc" && !doc.archived && !doc.hidden ? doc : undefined
	}
	/** What a record a chart's label names is called. */
	const guestTitleOf = (id: string): string | undefined =>
		projects.get(id)?.title ??
		milestones.get(id)?.name ??
		cycles.get(id)?.name ??
		automations.get(id)?.title ??
		hosted.get(id)?.name ??
		bots.get(id)?.client
	const publicLinks = makePublicLinks(sql, {
		design: {
			title: (id) => openDesign(id)?.title,
			pins: (id, version) =>
				designs.history(id).some(({ mark, label }) => label !== null && String(mark) === version),
			view: ({ id, version, kept }, at, link) => {
				const canvas = guestCanvas(id, version)
				return canvas === undefined
					? undefined
					: guestPage(docs.get(id)?.title ?? "", canvas, at, kept, link)
			},
			hides: (id, version) => {
				const canvas = guestCanvas(id, version)
				return canvas === undefined ? undefined : hiddenIn(docs.get(id)?.title ?? "", canvas)
			},
			mark: ({ id, version, kept }) => {
				const file = openDesign(id)
				const mark = file === undefined ? undefined : designs.sharedMark(id, version)
				return file === undefined || mark === undefined
					? undefined
					: JSON.stringify([file.title, version, mark, kept])
			},
			files: ({ id, version }) => {
				const canvas = guestCanvas(id, version)
				return canvas === undefined ? [] : guestFiles(canvas)
			},
		},
		// a copy, made when it is shared: a guest's look never asks the workspace a chart's question
		doc: {
			title: (id) => openDoc(id)?.title,
			keep: (id, { at, site, confirmed, keys, chartTime }) => {
				const doc = openDoc(id)
				if (doc === undefined) {
					throw refusal("NotFound")
				}
				if (confirmed !== null && confirmed !== doc.body) {
					throw refusal("Changed", "This doc changed since you looked at its charts. Look again.")
				}
				if (keys !== doc.body && keysShown(doc, site).length > 0) {
					throw keys === null
						? refusal(
								"NotAllowedHere",
								"This doc holds what looks like a key or a password. Take it out, or tick that it may be seen. If there is nothing to tick, load this page again.",
							)
						: refusal("Changed", "This doc changed since you looked at the key in it. Look again.")
				}
				return guestCopy(doc, {
					at,
					site,
					ask: (question) => ask(sql, question, at, chartTime?.offset, chartTime?.zone),
					titleOf: guestTitleOf,
					cycles: cycles.list().map((cycle) => cycle.id),
					charts: confirmed !== null || wordsFromOutside(sql, "doc", id, ["body"]).length === 0,
				})
			},
			view: ({ id, kept }, at) => (openDoc(id) === undefined ? undefined : guestDoc(kept, at)),
			// a guest sees the copy and nothing newer: it alone says whether what they see has moved
			mark: ({ id, kept }) => (openDoc(id) === undefined || kept === null ? undefined : kept),
			files: ({ id, kept }) => (openDoc(id) === undefined ? [] : copyFiles(kept)),
		},
	})
	const modelKeys = makeModelKeys(sql, records)
	const secrets = makeAutomationSecrets(sql, records, (person) => automations.secretsMoved(person))
	const secretAsks = makeSecretAsks(
		sql,
		hosted,
		(id) => connections.get(id),
		() => records.beat(),
	)
	const automations = makeAutomations(
		sql,
		records,
		approvals,
		notices,
		(id) => {
			const bot = bots.get(id)
			const why = cannotRun(bot)
			// named as its person named it: a bot made here by its name, a connected app by its app's
			return why === null ? null : { why, name: hosted.get(id)?.name ?? bot?.client ?? id }
		},
		{
			ownerOf: (id) => bots.get(id)?.owner,
			actProblem: (command, input) =>
				actProblem(command, input) ?? rowStepProblem(tables, command, input),
			toolProblem: (bot, connection, action, input, person) =>
				toolProblem(
					connection === null ? undefined : connections.get(connection),
					connection,
					action,
					bot,
					Schema.is(Schema.Json)(input) ? input : null,
					person,
				),
			bringsOutside: (connection) => connections.get(connection)?.bringsOutside !== false,
			toolPolicy: (bot, connection, tool) => {
				const found = connections.get(connection)
				return found !== undefined && (found.owner === "workspace" || found.owner === bot)
					? found.tools.find((each) => each.name === tool)?.policy
					: undefined
			},
			agentService,
			secretOf: (person, name) => secrets.held(person, name),
			nameOf: nameOfPerson,
			askWaiting: (approval, reader) =>
				ofBot(
					approval.bot,
					"approval_waiting",
					approval.id,
					{
						...actorOf(approval.for, approval.bot, "mcp", approval.askedAt),
						// the bot's own words for what it asks: marked as whatever else it wrote then
						...(bots.writesOutside(approval.bot, approval.for, approval.askedAt)
							? { outside: true }
							: {}),
					},
					{
						about: {
							...aboutAsk(approval),
							...askTold(approval, { by: reader, for: null }, nameOfPerson),
						},
					},
				),
		},
		messages,
		conversationRuns,
		botMachines,
	)
	hearing.automations = automations
	/** Something that happened, told to automations and to bots' watches alike. */
	const happenedBoth = (it: Happened): void => {
		automations.happened(it)
		watches.happened(it)
	}
	// an emoji writes no change line: the pulse is moved and the thread's pages nudged by hand
	const emoji = makeEmoji(sql, (home) => {
		nudged.add(home)
		records.beat()
	})
	const refusals = makeRefusals(sql)
	const contacts = makeContacts(sql, records)
	const bridge = makeBridge(sql, records)
	const connections = makeConnections(sql, records)
	const hostKeys = makeHostKeys(sql)
	const connectionOffers = makeConnectionOffers(sql, hosted, connections, () => records.beat())
	const botSites = makeBotSites(sql)
	const botReviews = makeBotReviews(sql, {
		bots,
		connections,
		stopped: botBudgets.stopped,
		beat: () => records.beat(),
	})
	const projectTools = makeProjectTools(sql, records, projects, connections)
	const standing = makeStanding(sql, records)
	const goBack = makeGoBack(sql, records)
	const attachments = makeAttachments(sql, records)
	const putsBack: PutsBack = {
		rowChangedSince: records.rowChangedSince,
		movedWith: records.movedWith,
		undo: (seq, actor, key, other) =>
			other === undefined
				? putBack(seq, actor, key)
				: atomically(() => putBackTogether(seq, [other], actor, key)),
	}
	const sessions = makeSessions(sql)
	/** Everything `work` does, or none of it, the refresh hints it left in memory included. */
	const atomically = <A>(work: () => A): A => {
		const pending = nudged
		nudged = new Set()
		try {
			const result = sql.atomically(work)
			for (const home of nudged) {
				pending.add(home)
			}
			return result
		} finally {
			nudged = pending
		}
	}
	const undoGroups = makeUndoGroups({ all: sql.all, run: sql.run, atomically }, records, putsBack)
	const timeline = makeBotTimeline(sql, records, (bot) => bots.get(bot)?.owner, machineActs)
	/**
	 * Whether the reader may read a thread's home and what is said there, a message's, or a
	 * file's where it is attached: the one rule in Channels.ts, asked of one place. Only a direct
	 * conversation holds anything back. A home that is gone holds nothing to read.
	 */
	const readsHome = (homeType: string, home: string, reader: string): boolean => {
		if (homeType === "message") {
			const message = messages.get(home)
			return message === undefined || mayReadHome(sql, message.homeType, message.home, reader)
		}
		if (homeType === "file") {
			const file = files.get(home)
			return file === undefined || file.homeType === null || file.home === null
				? true
				: readsHome(file.homeType, file.home, reader)
		}
		return mayReadHome(sql, homeType, home, reader)
	}
	/** What an undo says it did. */
	interface PutBack {
		readonly type: string
		readonly record: string
		readonly left?: number
		/** a whiteboard's: how many shapes went back to how they were */
		readonly putBack?: number
		/** the first line the undo wrote under its key, if any: undoing it puts all of it back again */
		readonly line?: number
		readonly what?: string
	}
	/** An undo's answer with the first line it wrote under its key, when it wrote one. */
	const withLine = (done: PutBack, key: string): PutBack => {
		const line = records.firstUnder(key)?.seq
		return line === undefined ? done : { ...done, line }
	}
	/** What an undo sent before under this key did, when there was one: it does nothing more. */
	const undidUnder = (key: string): PutBack | undefined => {
		const did = records.ran(key) ?? records.firstUnder(key)
		return did === undefined ? undefined : withLine({ type: did.type, record: did.record }, key)
	}
	/**
	 * Puts back one change, with what only goes back with it (`Records.wholeOf`): a doc's move whole
	 * or not at all, and all that the undo a redo names put back and that still stands.
	 */
	const undo = (seq: number, actor: Actor, key: string): PutBack =>
		sql.atomically(() => {
			const before = undidUnder(key)
			if (before !== undefined) {
				return before
			}
			const whole = records.wholeOf(seq)
			const [first, ...rest] = whole.standing
			if (whole.all < 2 || first === undefined) {
				return withLine(putBack(seq, actor, key), key)
			}
			if (rest.some(({ record }) => record !== first.record)) {
				return undoRowsTogether(first, whole.standing, actor, key)
			}
			return withLine(putBackTogether(first.seq, rest, actor, key), key)
		})
	const putBackTogether = (
		seq: number,
		rest: ReadonlyArray<Change>,
		actor: Actor,
		key: string,
	): PutBack => {
		const done = putBack(seq, actor, key)
		rest.forEach((each, at) => putBack(each.seq, actor, `${key}${ADDED_WITH}${at + 1}`))
		return done
	}
	/**
	 * Puts back one line; see `Records.undo`. A doc's body that has moved on since the line
	 * is undone block by block (`Docs.revert`): what the line did is put back where it still
	 * stands, and `left` counts the blocks someone has changed since, left as they are.
	 */
	const putBack = (seq: number, actor: Actor, key: string): PutBack =>
		sql.atomically(() => {
			const before = records.ran(key)
			if (before !== undefined) {
				return before
			}
			const line = records.line(seq)
			// a line the caller may not read is not there to undo
			if (line !== undefined && !mayReadChange(sql, seq, readerOf(sql, actor))) {
				throw refusal("NotFound")
			}
			if (
				line?.type === "doc" &&
				line.field === "body" &&
				docs.get(line.record)?.body !== line.now
			) {
				return { type: "doc", record: line.record, left: docs.revert(seq, actor, key) }
			}
			// a whiteboard's step is undone shape by shape, as a new step (`Whiteboards.undo`)
			if (
				line?.type === "doc" &&
				line.field === "canvas" &&
				typeof line.now === "number" &&
				docs.get(line.record)?.kind === "whiteboard"
			) {
				return {
					type: "doc",
					record: line.record,
					...whiteboards.undo(line.record, seq, line.now, actor, key),
				}
			}
			return records.undo(seq, actor, key)
		})
	type ScheduleOrigin =
		| { readonly kind: "suggestion" }
		| { readonly kind: "move"; readonly id: string }
		| { readonly kind: "copy"; readonly source: "task" | "automation"; readonly id: string }
	const botSchedule = (
		origin: ScheduleOrigin,
		{
			bot,
			person,
			words,
			cron,
			timezone,
			once,
			through,
			catchUp,
		}: {
			readonly bot: string
			readonly person: string
			readonly words: string
			readonly cron: string
			readonly timezone: string
			/** set for one moment: it runs then, once */
			readonly once?: number | undefined
			readonly through?: string | undefined
			readonly catchUp?: boolean | undefined
		},
		actor: Actor,
		on = true,
	): string => {
		// Only a suggestion restores the same automation after Undo.
		const identity =
			origin.kind === "suggestion"
				? `${bot}:${words}`
				: origin.kind === "move"
					? `move:${origin.id}`
					: `copy:${bot}:${origin.source}:${origin.id}`
		const id = `auto_${shortOf(identity)}`
		const made = automations.get(id)
		if (made !== undefined && origin.kind !== "suggestion") {
			throw refusal("IdTaken")
		}
		if (made === undefined) {
			automations.create(
				{ id, title: titleOf(words), description: "", madeByBot: bot },
				{ ...actor, by: emailOf(person) },
				`auto:${id}:create:${actor.at}`,
			)
		} else if (made.archived) {
			automations.edit(
				id,
				"archived",
				true,
				false,
				{ ...actor, by: emailOf(person) },
				`auto:${id}:back:${actor.at}`,
			)
		}
		automations.saveDraft(
			id,
			made?.latest ?? 0,
			{
				trigger: {
					kind: "schedule",
					cron,
					timezone,
					...(once === undefined ? {} : { once }),
					...(through === undefined ? {} : { through }),
					...(catchUp === undefined ? {} : { catchUp }),
				},
				start: "chat",
				steps: { chat: { kind: "chat", prompt: words, bot, next: null } },
				bot: "",
				budget: 0,
			},
			actor,
			`auto:${id}:draft:${actor.at}`,
		)
		if (on) {
			automations.turnOnMadeByBot(id, emailOf(person), actor, `auto:${id}:on:${actor.at}`)
		}
		return id
	}
	/** Gives a bot just made what it does on its own: the tasks and watches of what it was made from. */
	const startsWith = (
		bot: string,
		{ tasks: given, watches: listening }: StartsWith,
		/** they arrive turned off, for its person to turn on */
		off: boolean,
		actor: Actor,
	): void => {
		for (const { source, id, prompt, cron, timezone, through, catchUp } of given) {
			const task = botSchedule(
				{ kind: "copy", source, id },
				{ bot, person: personFor(actor), words: prompt, cron, timezone, through, catchUp },
				actor,
			)
			if (off) {
				automations.turnOff(task, actor, `auto:${task}:copy:off`)
			}
		}
		for (const [index, asked] of listening.entries()) {
			const watch = watches.add(
				{ ...asked, id: `watch_${shortOf(`${bot}:watch:${index}`)}`, bot },
				actor,
			)
			if (off) {
				watches.pause(watch.id, true, actor)
			}
		}
	}
	const templateParts = (template: string, by: string, at: number, zone?: string) => {
		const schedules = automations.ofBot(template, at).flatMap((each) =>
			each.on && each.trigger?.kind === "schedule" && each.prompt !== ""
				? [
						{
							source: "automation" as const,
							id: each.id,
							prompt: each.prompt,
							cron: each.trigger.cron,
							timezone: each.trigger.timezone,
							once: (each.trigger.once ?? null) !== null,
							catchUp: each.trigger.catchUp,
							through: each.trigger.through,
							ended:
								each.ended === true ||
								(zone !== undefined && scheduleEnded(each.trigger.through, zone, at)),
						},
					]
				: [],
		)
		const legacy = tasks
			.of(template, by)
			.map((each) => ({ ...each, source: "task" as const, through: undefined, ended: false }))
		const theirs = {
			tasks: [...legacy, ...schedules],
			watches: watches.of(template, by),
		}
		const left = [
			...(schedules.some((each) => each.ended) ? ["A schedule whose final day has ended"] : []),
			...(theirs.tasks.some((each) => each.once)
				? ["A task set for one time, which has passed"]
				: []),
			...(theirs.watches.some((each) => each.kind === "hook")
				? ["A watch that starts on a webhook: its address is its owner's"]
				: []),
			...(theirs.watches.some((each) => each.kind === "app")
				? ["A watch on a connected app: connect the app, then set it again"]
				: []),
			"Its memory, its chats, and its connections with their keys: connect them again",
		]
		return {
			tasks: theirs.tasks.filter((each) => !each.once && !each.ended),
			watches: theirs.watches.filter((each) => each.kind !== "hook" && each.kind !== "app"),
			left,
		}
	}
	const botFiles = makeBotFiles({
		sql,
		bots,
		hosted,
		automations,
		watches,
		skills,
		connections,
		groups: botGroups,
		startsWith,
	})
	const botSuggestions = makeBotSuggestions(sql, {
		hosted,
		tasks,
		makeAutomation: (asked, actor) => botSchedule({ kind: "suggestion" }, asked, actor),
		// undoing an add puts the automation away, as the door's TaskRemove does
		takeAutomationBack: (id, actor) => {
			const made = automations.get(id)
			if (made !== undefined && !made.archived) {
				automations.edit(id, "archived", false, true, actor, `auto:${id}:undo`)
			}
		},
		// a person's go-ahead delegates as any person's delegation does: it starts the bot's session
		issues: {
			get: issues.get,
			edit: (id, field, was, to, actor, key) => editIssue(id, field, was, to, actor, key),
		},
		undo,
		beat: () => records.beat(),
	})
	/** Who wrote a message or started something, as the app names them. */
	const nameOf = (author: string): string =>
		people.everyone(0).find((each) => each.email === author)?.name || author
	/** Who starts a session asked for in a message: marked outside where the message's words are. */
	const asking = (actor: Actor, askedIn: string | null, after?: string): Actor =>
		(askedIn !== null && records.outsideAmong("message", [askedIn]).has(askedIn)) ||
		// what the session it goes on from was told from outside is in what it is told
		(after !== undefined && records.outsideAmong("code_session", [after]).has(after))
			? { ...actor, outside: true }
			: actor
	/** The issue a new session works on is one that stands; a start sent again is the session there is. */
	const worksOnStanding = (session: {
		readonly id: string
		readonly issue?: string | null | undefined
	}) => {
		if (
			session.issue === undefined ||
			session.issue === null ||
			code.get(session.id) !== undefined
		) {
			return
		}
		if (issues.get(session.issue)?.archived !== false) {
			throw refusal("NotFound", "The issue to work on is archived or gone.")
		}
	}
	/** Starts a session on one of the person's machines. */
	const start = (
		session: NewCodeSession,
		actor: Actor,
		key: string,
		askedIn: string | null = null,
		hostWords: string | null = null,
	): CodeSession =>
		sql.atomically(() => {
			worksOnStanding(session)
			return code.start(session, asking(actor, askedIn, session.after), key, askedIn, hostWords)
		})
	/**
	 * Starts a session a session asked for: one more of its person's, where and as that one works
	 * (CodeHelpers.ts). It is given none of kira's tools.
	 */
	const startHelper = (
		lead: string,
		helper: Pick<NewCodeSession, "id" | "title" | "prompt" | "base" | "issue">,
		actor: Actor,
		key: string,
	): CodeSession =>
		sql.atomically(() => {
			const led = helpers.lead(lead, actor)
			const made: NewCodeSession = {
				...helper,
				project: led.session.project,
				machine: led.machine.id,
				harness: "acp",
				agent: led.agent,
				...(led.session.agentName === null ? {} : { agentName: led.session.agentName }),
				without: code.leftOutOf(lead),
			}
			worksOnStanding(made)
			// what the one that started it holds of outside words may be in what it asks
			const marked = records.outsideAmong("code_session", [lead]).has(lead)
			return code.start(made, marked ? { ...actor, outside: true } : actor, key, null, null, led)
		})
	/**
	 * Starts a session on the agents' host. The issue it works on, if one is named, is only
	 * linked: its status, assignee and delegate stay as they are.
	 */
	const host = (
		session: NewHostedSession,
		actor: Actor,
		key: string,
		askedIn: string | null = null,
		hostWords: string | null = null,
	): CodeSession =>
		sql.atomically(() => {
			worksOnStanding(session)
			return code.host(session, asking(actor, askedIn, session.after), key, askedIn, hostWords)
		})
	/**
	 * Makes a session from a turn of another (see CodeSessions.ts). What the first was told from
	 * outside is in the turns it carries over, so a fork of one that holds outside words does too.
	 */
	const fork = (made: NewFork, actor: Actor, key: string): CodeSession =>
		sql.atomically(() =>
			code.fork(
				made,
				records.outsideAmong("code_session", [made.from.session]).has(made.from.session)
					? { ...actor, outside: true }
					: actor,
				key,
			),
		)
	// Delegating an issue to a bot that lives in kira starts a coding session on it, for the
	// person who delegated it; when that session ends without a pull request that fixes the
	// issue, the bot no longer has it and its assignee is told. A bot signed in from outside
	// is only named on the issue, as before: it acts when it next calls.

	/**
	 * Whether a delegation's session on an issue is still going. One a person started from the issue
	 * is their own work beside it: it holds no bot back, and its end takes the issue from none.
	 */
	const delegateAtWork = (issue: string): boolean =>
		rows(
			sql,
			IdRow,
			`SELECT id FROM code_sessions WHERE issue = ? AND bot IS NULL AND archived = 0
				AND COALESCE(state, '') != 'ended' AND json_extract(sent_with, '$.kira.kind') = 'delegated' LIMIT 1`,
			issue,
		).length > 0
	/** Whether a bot lives in kira and may be given work now: made on the host, not paused. */
	const livesHere = (bot: string): boolean => {
		const life = hosted.life(bot)
		return life?._tag === "Ready" && life.now !== "Paused"
	}
	/**
	 * After a person delegated an issue to a bot that lives in kira: its session, in the same
	 * write. Only a person's delegation starts one; a bot's at the door does not. An issue that
	 * already has a bot's session going gets no second. With no repository to work in none is started:
	 * the bot is woken in a chat instead.
	 */
	const delegated = (issue: Issue, bot: string, actor: Actor, key: string): void => {
		if (actor.kind !== "person" || !livesHere(bot) || delegateAtWork(issue.id)) {
			return
		}
		// the delegation moves the issue on, as its starter's own change
		if (issue.status === "triage" || issue.status === "backlog" || issue.status === "todo") {
			issues.edit(issue.id, "status", issue.status, "in_progress", actor, `${key}:issue`)
		}
		const told = hosted.get(bot)
		const name = told?.name ?? "The bot"
		const issueKey = `${prefix()}-${issue.number}`
		const repo = issue.project === null ? null : (projects.get(issue.project)?.repo ?? null)
		// no repository to work in: the work is not code, and the bot is woken in a chat instead
		// (BotDelegations.ts)
		if (repo === null) {
			return
		}
		const session = host(
			{
				// short and plain, so its branch name reads back as this session (PullRequests.ts)
				id: `code_d${actor.at}_${issue.number}`,
				title: issue.title.trim().slice(0, 200) || issueKey,
				prompt: delegationPrompt(issueKey, name, told?.instructions ?? ""),
				project: issue.project,
				issue: issue.id,
			},
			actor,
			`${key}:session`,
		)
		keepWith(sql, session.id, {
			kira: noteOf("delegated", `${issueKey} was given to ${name}`),
		})
	}
	/**
	 * A delegation's session ended: if the issue's delegate lives in kira, it opened no pull
	 * request that fixes the issue, and no other of a delegation is going, the bot no
	 * longer has it. The clear is a line of history of its own, so it can be put back, and the
	 * assignee is told. A person who delegated it to another bot meanwhile keeps that. Answers
	 * whom it told on the issue, null for nobody.
	 */
	const sessionEnded = (session: CodeSession, at: number): string | null => {
		const issue = session.issue === null ? undefined : issues.get(session.issue)
		if (
			issue === undefined ||
			session.sentWith?.kira?.kind !== "delegated" ||
			issue.archived ||
			issue.delegate === null ||
			hosted.get(issue.delegate) === undefined ||
			delegateAtWork(issue.id) ||
			// given to this bot after the session began: that is a newer word, and stays
			records
				.history("issue", issue.id)
				.some((line) => line.field === "delegate" && line.at > session.createdAt) ||
			pullRequests.fixing(issue.id).some((change) => change.session === session.id)
		) {
			return null
		}
		const name = hosted.get(issue.delegate)?.name ?? "its bot"
		records.edit(
			"issue",
			issue.id,
			"delegate",
			issue.delegate,
			null,
			{ by: "code", kind: "system", for: null, door: "system", at },
			`${session.id}:ended:delegate`,
		)
		if (issue.assignee !== null) {
			notices.fromCodeSession(
				{
					person: issue.assignee,
					issue: issue.id,
					session: session.id,
					reason: "unassigned",
					said: `Its session ended without a pull request that fixes it, so ${name} no longer has it.`,
					key: `${session.id}:ended:told`,
				},
				at,
			)
		}
		return issue.assignee
	}
	/** What a session's person is told, in words: why it did not start is said with it. */
	const toldWords = (told: Told, now: CodeSession): string => {
		if (told !== "not_started" || now.life._tag !== "NotStarted") {
			return TOLD_WORDS[told]
		}
		const machine =
			now.machine === null
				? undefined
				: machines.of(now.owner, { revoked: true }).find((each) => each.id === now.machine)
		return `${TOLD_WORDS.not_started} ${startFailedWords(
			now.life.why,
			{ tool: HARNESS_LABELS[now.harness], machine: machine?.name ?? "its machine" },
			now.startWords,
		)}`
	}
	/**
	 * Tells a session's person how it came to stand, when they should hear (CodeTold.ts): it rests
	 * with something to read, needs them, or is over. One notice per session, a cause per time; a
	 * change that changes nothing tells nobody.
	 */
	const tell = (was: CodeSession | undefined, now: CodeSession, at: number, by: Doer): void => {
		if (was === undefined) {
			return
		}
		const before = standOf(was.life, was.endedWhy, was.limitStop)
		const after = standOf(now.life, now.endedWhy, now.limitStop)
		const events = happensOf(before, after)
		const lead = now.startedBy ?? null
		const speaker = lead === null ? undefined : helpers.botOf(now.id)
		// a session that started it goes on from there; what its person did by hand is theirs to say
		if (
			lead !== null &&
			speaker !== undefined &&
			by !== "owner" &&
			events.length > 0 &&
			helpers.hears(lead)
		) {
			codeWaiting.fromHelper(lead, now.id, { text: helperWords(now, events), by: speaker, at })
		}
		for (const event of events) {
			hear(() =>
				happenedBoth({
					on: "code_session",
					record: now.id,
					event,
					key: String(at),
					// its person's own doing on its page, else what the host or a machine said
					actor:
						by === "owner"
							? person(now.owner, at)
							: { by: "code", kind: "system", for: null, door: "system", at },
				}),
			)
		}
		if (before !== after) {
			// what they were told of how it stood goes, in the same write as the change
			notices.codePast(now.id, stillSo(before, after, by))
		}
		const told = toldOf(before, after, by)
		if (told === SETTLED) {
			notices.codeLookedOver(now.owner, now.id, at)
			return
		}
		if (told !== null) {
			notices.fromCode(
				{
					person: now.owner,
					session: now.id,
					said: toldWords(told, now),
					key: `code:${now.id}:${told}:${at}`,
				},
				at,
			)
		}
	}
	/** A change to how a session stands, and its person told of it in the same write. */
	const telling = (id: string, at: number, by: Doer, change: () => CodeSession): CodeSession =>
		sql.atomically(() => {
			const was = code.get(id)
			const now = change()
			tell(was, now, at, by)
			return now
		})
	/**
	 * Revokes a person's machine, and says its sessions are over: their agents go with its line, and it
	 * never comes back under the same id. The apps it shared are members' to open no more. Their
	 * person did it, so they are told nothing.
	 */
	const revokeMachine = (id: string, actor: Actor): Machine =>
		sql.atomically(() => {
			const machine = machines.revoke(id, actor)
			botMachines.closeOn(id)
			codeScriptRuns.unshareOn(id)
			for (const session of code.unendedOn(id)) {
				telling(session, actor.at, "owner", () => code.told(session, "ended", actor, actor.at))
			}
			return machine
		})
	/** Who was told of what a bot's limit left waiting is told no more once none of it waits. */
	const botLeftPast = (): void => {
		if (notices.anyBotLeft()) {
			notices.botLeftOnly({
				chats: codeWaiting.heldBefore(Number.MAX_SAFE_INTEGER).map(({ chat }) => chat),
				named: botMentions.heldBefore(Number.MAX_SAFE_INTEGER).flatMap(({ bot }) => {
					const owner = botBudgets.ownerOf(bot)
					return owner === undefined ? [] : [{ bot, owner }]
				}),
			})
		}
	}
	const triage = makeTriageRules(sql, records, automations, labels, (person) =>
		people.list().some((each) => each.email === person),
	)
	const rules = makeBuiltInRules(sql, records, () => any(sql, "SELECT 1 FROM code_changes LIMIT 1"))
	const stale = makeStaleRules(sql, records, {
		paused: () => automations.pausing()._tag === "Paused",
		edit: (id, field, was, to, actor, key) => {
			issues.edit(id, field, was, to, actor, key)
		},
		say: (id, issue, body, actor, key) => {
			messages.post({ id, homeType: "issue", home: issue, body }, actor, key)
		},
	})
	const slas = makeSlas(sql, records, {
		paused: () => automations.pausing()._tag === "Paused",
		happened: (it) => hear(() => happenedBoth(it)),
	})
	hearing.slas = slas
	const pullRequests = makePullRequests(sql, {
		// one read of the standing projects that have a repository, matched on owner/name
		projectsOn: (repo) =>
			rows(
				sql,
				Schema.Struct({ ...IdRepoRow.fields, more_repos: Schema.NullOr(Schema.String) }),
				"SELECT id, repo, more_repos FROM projects WHERE archived = 0 AND repo IS NOT NULL",
			)
				.filter((project) =>
					reposOf(project).some((each) => repoName(each.repo).toLowerCase() === repo),
				)
				.map((project) => project.id),
		codeOn: (repo) =>
			rows(
				sql,
				IdRepoRow,
				"SELECT id, repo FROM projects WHERE archived = 0 AND code = 1 AND repo IS NOT NULL",
			).find((project) => repoName(project.repo).toLowerCase() === repo)?.id,
		mergesBy: (project) => projects.get(project)?.merge_method,
		repoOf: (project) => {
			const held = projects.get(project)
			return held === undefined || held.archived || held.repo === null
				? undefined
				: repoName(held.repo)
		},
		hasPrefix: (letters) => prefixes.has(letters),
		issueByNumber: (number) => issues.byNumber(number),
		issueHistory: (id) => records.history("issue", id),
		moveIssue: (id, was, to, actor, key) => {
			issues.edit(id, "status", was, to, actor, key)
		},
		branchHeldBy: code.branchHeldBy,
		ruleDoes: rules.does,
		beat: () => records.beat(),
		happened: (it) => hear(() => happenedBoth(it)),
	})
	const hookEvents = makeHookEvents(sql)
	const imports = makeImports(sql)
	const prefixes = makePrefixes(sql, records, ISSUE_COUNTER)
	const prefix = (): string => prefixes.current()
	const setPrefix = (to: string) => prefixes.start(to, 0)

	/** A change in words, as an undo and its refusal name it: "your due date change on KIR-12". */
	const yourChange = (line: Change) => {
		const what =
			line.type === "hosted_bot" && line.field === "retired_at"
				? line.now === null
					? "restoring of"
					: "retiring of"
				: line.field === "created"
					? "new"
					: line.field === "archived"
						? line.now === true
							? "archive of"
							: "restore of"
						: `${startedWords(isEventOn(line.type) ? line.type : undefined, line.field)} change on`
		const issue = line.type === "issue" ? issues.get(line.record) : undefined
		const project = line.type === "project" ? projects.get(line.record) : undefined
		const record =
			issue !== undefined
				? `${prefix()}-${issue.number}`
				: project !== undefined
					? project.title
					: line.type === "hosted_bot"
						? (hosted.nameOf(line.record) ?? "bot")
						: line.type.replace("_", " ")
		return line.field === "created" ? `your new ${record}` : `your ${what} ${record}`
	}
	/**
	 * A paste keeps its edit checks even when only one row still stands. A row added
	 * individually has no group and uses ordinary undo.
	 */
	const cameWith = (line: Change, actor: Actor): ReadonlyArray<Change> => {
		if (line.type === "issue") {
			const edited = records.editedWith(line.seq)
			return edited.all > 1 ? edited.standing : []
		}
		if (line.type === "cycle" && line.field === "closed") {
			return records.closedWith(line.seq).standing
		}
		if (line.type !== "row" || line.field !== "created") {
			return []
		}
		const added = records.addedWith(line.seq)
		const pasted = added.import
		if (pasted === undefined) {
			return added.grid || added.all > 1 ? added.standing : []
		}
		const state = imports.get(pasted)?.state
		if (state === "uploaded" || state === "running") {
			imports.stop(pasted, actor)
		}
		return records.standingIn({ import: pasted })
	}
	/** Puts back what one press made together as one undo; one changed since stays, and is said. */
	const undoRowsTogether = (
		line: Change,
		together: ReadonlyArray<Change>,
		actor: Actor,
		key: string,
	) => {
		const ran = undoLines(putsBack, together, actor, key, (_, at) =>
			at === 0 ? key : `${key}${ADDED_WITH}${at}`,
		)
		const all = together.length
		if (all === 1) {
			if (ran.undone === 0) {
				throw refusal("Changed", "Can't undo your new row: it changed since it was added.")
			}
			return withLine({ type: line.type, record: line.record, what: yourChange(line) }, key)
		}
		// the rows a paste added, the issues one press changed, or a cycle closed with the issues it moved
		const things =
			line.type === "issue"
				? `changes to ${all} issues`
				: line.type === "cycle"
					? `closing of a cycle, with ${all - 1} ${all === 2 ? "issue" : "issues"} moved`
					: `${all} new rows`
		if (ran.undone === 0) {
			throw refusal("Changed", `Can't undo your ${things}: every one of them has changed since.`)
		}
		const what =
			ran.left === 0
				? `your ${things}`
				: `${ran.undone} of your ${things}; ${ran.left} changed since, so ${ran.left === 1 ? "it stays" : "they stay"}`
		return withLine({ type: line.type, record: line.record, what }, key)
	}
	const why: Partial<Record<RefusalTag, string>> = {
		Changed: "it changed since",
		Archived: "it is archived",
		CannotUndo: "that kind of change can't be put back",
		NotYours: "it isn't yours to change",
	}

	const repeats = makeRepeats(
		sql,
		automations,
		issues.get,
		(id) => labels.get(id)?.name,
		(bot) => bots.get(bot)?.owner,
	)

	/** Changes one field of an issue (see Issues.ts); a delegation to a bot that lives in kira starts its session. */
	const editIssue = (
		id: string,
		field: Parameters<typeof issues.edit>[1],
		was: Value,
		to: Value,
		actor: Actor,
		key: string,
	): Issue =>
		sql.atomically(() => {
			const before = issues.get(id)?.delegate
			const edited = issues.edit(id, field, was, to, actor, key)
			if (field === "delegate" && typeof to === "string" && before !== to) {
				delegated(edited, to, actor, key)
				// as it is now: the session may have moved it on
				return issues.get(id) ?? edited
			}
			return edited
		})

	/** An import a backup was taken in the middle of cannot go on in the workspace it was put into. */
	const seeded = (at: number) => {
		for (const { id } of rows(
			sql,
			IdRow,
			"SELECT id FROM imports WHERE state IN ('uploaded', 'running')",
		)) {
			imports.finish(id, { why: IMPORT_KEY_GONE }, at)
		}
	}

	/** the pulse open pages were last told */
	let told = records.pulse()
	/**
	 * Ends what someone has going that takes more than the role they have now, null once they are
	 * gone: the invitations they sent, each of which stands on its inviter's word, and an admin's
	 * imports.
	 */
	const endAbove = (was: string, role: Role | null, at: number): void => {
		if (role === "owner") {
			return
		}
		const admin = role === "admin"
		sql.run(
			`UPDATE people SET state = 'removed', removed_at = ?, invited_by = NULL, invited_at = NULL
			WHERE state = 'invited' AND invited_by = ?${admin ? " AND role = 'owner'" : ""}`,
			at,
			was,
		)
		if (admin) {
			return
		}
		for (const { id } of rows(
			sql,
			IdRow,
			"SELECT id FROM imports WHERE by = ? AND ended_at IS NULL",
			was,
		)) {
			imports.stop(id, person(was, at))
		}
	}
	/**
	 * Stops everything that works for a person who does no work here now: their agents are
	 * disconnected and hold no issue, channel or standing yes, the questions asked of them and by
	 * their bots are withdrawn, their machines revoked, their tasks, watches and automations off.
	 * Their sessions on the host are ended by the clock that follows them (CodeStandings.ts), which
	 * asks again until it is done.
	 */
	const endWork = (
		gone: string,
		/** what became of them, said of each automation */
		why: string,
		automationsTo: string | null,
		actor: Actor,
		key: string,
	): void => {
		const name = people.get(gone)?.name ?? gone
		sealed.drop(gitHubPerson(gone))
		automations.personGone({ email: gone, name }, why, automationsTo, actor, key)
		const theirs = bots.of(gone)
		sql.run(
			"UPDATE bots SET connected = 0, disconnected_at = ? WHERE owner = ? AND connected = 1",
			actor.at,
			gone,
		)
		sql.run(
			`UPDATE approvals SET state = 'withdrawn', input = NULL, shown = command, answered_at = ?
			WHERE state = 'asked' AND ("for" = ? OR bot IN (SELECT id FROM bots WHERE owner = ?))`,
			actor.at,
			gone,
			gone,
		)
		// the keys teammates' shared bots act for them by: each one's vault is queued to be dropped
		sql.run("DELETE FROM hosted_bot_keys WHERE person = ?", gone)
		sql.run("UPDATE bot_tasks SET paused = 1, next_at = NULL WHERE person = ?", gone)
		sql.run("UPDATE bot_watches SET paused = 1 WHERE person = ?", gone)
		sql.run(
			"DELETE FROM bot_watch_hits WHERE watch IN (SELECT id FROM bot_watches WHERE person = ?)",
			gone,
		)
		// their own account, connected for everyone: only they could end it, and now they can't
		for (const { id } of rows(
			sql,
			IdRow,
			"SELECT id FROM connections WHERE own_account = ? AND owner = 'workspace' AND state != 'disconnected'",
			gone,
		)) {
			connections.disconnect(id, person(gone, actor.at), `${key}:account:${id}`)
		}
		// a machine is a shell on their computer: none stays connected
		for (const machine of machines.of(gone)) {
			revokeMachine(machine.id, person(gone, actor.at))
		}
		for (const bot of theirs) {
			// their bots use no tool without asking
			standing.revokeFor({ bot: bot.id }, actor.at)
			// whoever muted theirs
			hosted.dropChoicesOf({ bot: bot.id })
			for (const { id } of rows(
				sql,
				IdRow,
				"SELECT id FROM issues WHERE delegate = ? AND archived = 0",
				bot.id,
			)) {
				records.edit("issue", id, "delegate", bot.id, null, actor, `${key}:delegate:${id}`)
			}
			for (const { id } of rows(
				sql,
				IdRow,
				"SELECT id FROM channels WHERE listener = ? AND archived = 0",
				bot.id,
			)) {
				records.edit("channel", id, "listener", bot.id, null, actor, `${key}:unlisten:${id}`)
			}
		}
	}
	/** Deletes all that the bots of a person who left could sign in to. */
	const dropSignIns = (gone: string, actor: Actor): void => {
		connections.endOf(gone, actor)
		hosted.signInsGone(gone, actor.at)
	}
	const searchRowsAndAutomations = (words: string, take: number, archived: boolean) => ({
		rows: inSearchOrder(tables.found(words, SEARCH_READS, archived), words).slice(0, take),
		automations: inSearchOrder(
			[...automations.list(), ...(archived ? automations.list(true) : [])].flatMap((automation) =>
				holdsEachWord(automation.title, words)
					? [{ id: automation.id, title: automation.title, archived: automation.archived }]
					: [],
			),
			words,
		).slice(0, take),
	})
	return {
		/** Issues that are filed again and again; see Repeats.ts. */
		repeats,
		/** What puts back each line of an undo of many: the board's own undo, line by line. */
		putsBack,
		issues: {
			...issues,
			/**
			 * Files an issue (see Issues.ts), and attaches the pictures its description names that its
			 * filer uploaded and has not attached anywhere: a picture pasted into the new issue dialog
			 * is uploaded before there is an issue to hold it. One that cannot be attached (not theirs,
			 * more than an hour old, already on something) is left as it was; filing never fails for it.
			 * Filed for a bot, it is given to it in the same step, as a change of its own: whoever files
			 * it takes it on when it has no assignee, as with any issue handed to a bot.
			 */
			file: (
				issue: IssueToFile,
				actor: Actor,
				key: string,
				copied: ReadonlyArray<string> = [],
			): Issue =>
				sql.atomically(() => {
					const filed = issues.file(issue, actor, key, copied)
					for (const match of new Set(
						(issue.description ?? "").matchAll(/\/api\/files\/(file_[0-9a-f]{32})\b/gu),
					)) {
						const id = match[1]
						if (id === undefined) {
							continue
						}
						try {
							files.attach(id, "issue", filed.id, actor, `${key}${postedWith}${id}`)
						} catch {
							// not attachable: the picture stays as it was, and so does the issue
						}
					}
					const placed =
						issue.milestone === undefined
							? filed
							: editIssue(filed.id, "milestone", null, issue.milestone, actor, `${key}:milestone`)
					const planned =
						issue.cycle === undefined
							? placed
							: editIssue(filed.id, "cycle", null, issue.cycle, actor, `${key}:cycle`)
					const { delegate = null } = issue
					return delegate === null
						? planned
						: editIssue(filed.id, "delegate", null, delegate, actor, `${key}:delegate`)
				}),
			edit: editIssue,
		},
		projects,
		docs,
		suggestions,
		designs,
		whiteboards,
		duplicates,
		/** Pull requests the code host told of, and the issues they move; see PullRequests.ts. */
		pullRequests,
		/** What people and bots write on them at the code host; see PullComments.ts. */
		pullComments,
		/** The rules kira comes with, as each is set; see BuiltInRules.ts. */
		rules,
		/** Triage's rules, in order, and who is on triage; see TriageRules.ts. */
		triage,
		/** The built-in rules for issues nobody touches; see StaleRules.ts. */
		stale,
		/** How long an issue may take to reach a status; see Slas.ts. */
		slas,
		code: {
			...code,
			host,
			fork,
			/** Starts one on a machine (see CodeSessions.ts), told its issue when it has one. */
			start,
			startHelper,
			helpers,
			/** Something an agent says to its person's session (see CodeSessions.ts). */
			say: (
				id: string,
				say: { readonly id: string; readonly text: string },
				actor: Actor,
				key: string,
			): CodeSession =>
				sql.atomically(() =>
					code.say(id, say, actor, key, (waits) =>
						codeWaiting.add({ ...waits, session: id }, actor),
					),
				),
			/** The host said a run is over (see CodeSessions.ts); then what that means for its issue. */
			finished: (id: string, at: number, why: EndedWhy): CodeSession =>
				sql.atomically(() => {
					const was = code.get(id)
					const ended = code.finished(id, at, why)
					const onIssue =
						was?.life._tag !== "Ended" && ended.life._tag === "Ended"
							? sessionEnded(ended, at)
							: null
					// one notice for one ending: its owner, told on the issue that the session ended and
					// what that meant there, is not told again by the session itself
					if (onIssue !== ended.owner) {
						tell(was, ended, at, "host")
					} else if (was !== undefined) {
						// what the session itself told them of how it stood goes all the same
						notices.codePast(
							id,
							stillSo(standOf(was.life, was.endedWhy, was.limitStop), "finished"),
						)
					}
					return ended
				}),
			/**
			 * How a hosted session's agent stands (see CodeSessions.ts), and its person told when it
			 * came to rest or needs them. `by` is whose doing it was: one its person stopped on its
			 * page rests by their own hand, and they are not told of it.
			 */
			stood: (
				id: string,
				standing: CodeStanding,
				at: number,
				by: Doer = "host",
				ended?: { readonly stop: LimitStop | null; readonly at: number },
			): CodeSession => telling(id, at, by, () => code.stood(id, standing, at, ended)),
			/** A machine's word on its session (see CodeSessions.ts), and its person told as above. */
			told: (
				id: string,
				state: CodeState,
				actor: Actor,
				at: number,
				why?: CodeStartFailed,
				/** whose doing it was, where the server knows: one its owner stopped rests by their own hand */
				by: Doer = "machine",
				detail?: StandingDetail,
			): CodeSession =>
				telling(
					id,
					at,
					// and one its owner asked to end ended so
					state === "ended" && (code.get(id)?.endAskedAt ?? null) !== null ? "owner" : by,
					() => code.told(id, state, actor, at, why, detail),
				),
			/** Its run did not start (see CodeSessions.ts), and its person told. */
			fail: (
				id: string,
				failure: HostedStartFailed,
				actor: Actor,
				key: string,
				words?: string | null,
			): CodeSession =>
				telling(id, actor.at, "host", () => code.fail(id, failure, actor, key, words ?? null)),
			/** Tried again after it could not start, and its run or its terminal is there: it did not start no more. */
			retry: (id: string, actor: Actor, key: string): CodeSession =>
				telling(id, actor.at, "owner", () => code.retry(id, actor, key)),
			attach: (id: string, run: string, actor: Actor, key: string): CodeSession =>
				telling(id, actor.at, "host", () => code.attach(id, run, actor, key)),
			placed: (id: string, terminal: string, actor: Actor, key: string): CodeSession =>
				telling(id, actor.at, "host", () => code.placed(id, terminal, actor, key)),
			/** An edit (see CodeSessions.ts); one its person looked over has told them what it had to. */
			edit: (
				id: string,
				field: CodeSessionField,
				was: Value,
				to: Value,
				actor: Actor,
				key: string,
			): CodeSession =>
				sql.atomically(() => {
					const edited = code.edit(id, field, was, to, actor, key)
					if (field === "reviewed" && to === true) {
						notices.codeLookedOver(edited.owner, id, actor.at)
					}
					if (
						field === "archived" &&
						to === true &&
						(edited.life._tag === "Terminal" ||
							(edited.machine !== null &&
								edited.life._tag === "Starting" &&
								codeSetup.wanted(id).state?._tag === "Running"))
					) {
						code.askEnd(id, actor.at)
					}
					return edited
				}),
			/**
			 * Its person approved the plan its agent waits on: it plans first no more, and the go-ahead
			 * waits for its next turn. One step, so neither is ever without the other.
			 */
			approvePlan: (id: string, ask: string, goAhead: string, actor: Actor): CodeSession =>
				sql.atomically(() => {
					codeWaiting.goAhead(id, ask, goAhead, actor)
					return code.planApproved(id, actor.at)
				}),
			/** The plan is turned down: it plans first again, and a go-ahead an earlier yes left is gone. */
			turnDownPlan: (id: string, ask: string, at: number): CodeSession =>
				sql.atomically(() => {
					codeWaiting.noGoAhead(id, ask)
					return code.planTurnedDown(id, at)
				}),
		},
		messages,
		channels,
		labels,
		milestones,
		cycles: {
			...cycles,
			/** Closes a cycle, and moves its unfinished issues where the person says. */
			close: (id: string, move: CycleMove, actor: Actor, key: string) =>
				cycles.close(
					id,
					move,
					(issue, was, to, each) => editIssue(issue, "cycle", was, to, actor, each),
					actor,
					key,
				),
		},
		codeComments,
		hookEvents,
		codeWaiting: {
			...codeWaiting,
			/** Its person has a session stopped at its plan's limit go on by itself from `resets`, or calls that off. */
			resume: (session: string, resets: number | null, actor: Actor): CodeSession =>
				sql.atomically(() => {
					if (resets === null) {
						codeWaiting.noResume(session, actor)
					} else {
						codeWaiting.resume(session, resets, actor)
					}
					records.beat()
					const now = code.get(session)
					if (now === undefined) {
						throw refusal("NotFound")
					}
					return now
				}),
			/** It did not go on by itself in time: it waits for that no more, and its person is told. */
			resumeMissed: (message: WaitingMessage, at: number): void =>
				sql.atomically(() => {
					codeWaiting.delivered(message.id)
					notices.fromCode(
						{
							person: message.by,
							session: message.session,
							said: RESUME_MISSED,
							key: `code:${message.session}:resume:${message.id}`,
						},
						at,
					)
					records.beat()
				}),
			/** Sent, taken back or let go by hand: what a bot's limit left waiting may be dealt with. */
			delivered: (id: string): void =>
				sql.atomically(() => {
					codeWaiting.delivered(id)
					botLeftPast()
				}),
			remove: (id: string, actor: Actor, was?: string): void =>
				sql.atomically(() => {
					codeWaiting.remove(id, actor, was)
					botLeftPast()
				}),
			release: (id: string, actor: Actor): ReturnType<typeof codeWaiting.release> =>
				sql.atomically(() => {
					const released = codeWaiting.release(id, actor)
					botLeftPast()
					return released
				}),
		},
		costs,
		hostSilence,
		/** What was said in coding sessions and chats with bots, kept for search. */
		said: conversations,
		runSpends,
		spendLimits: {
			...spendLimits,
			/** The service was told a limit (see SpendLimits.ts); what its person was told of the stop is settled. */
			told: (session: string, limit: number | null, at: number): boolean =>
				sql.atomically(() => {
					notices.codeLimitKept(session)
					const goesOn = spendLimits.told(session, limit, at)
					if (goesOn) {
						notices.codePast(session, stillSo("at_limit", "idle"))
					}
					return goesOn
				}),
		},
		botBackups,
		botBudgets: {
			...botBudgets,
			/**
			 * The service said how a bot's budget stands. Its person is told once when four fifths of a
			 * limit are spent, and once when it is reached: each month, and again for a limit changed since.
			 */
			kept: (
				whose: Parameters<typeof botBudgets.kept>[0],
				said: Parameters<typeof botBudgets.kept>[1],
				at: number,
			): void =>
				sql.atomically(() => {
					botBudgets.kept(whose, said, at)
					if (botBudgets.stopped(whose.bot, at)) {
						codeWaiting.holdAtLimit(whose.bot)
						botMentions.holdAtLimit(whose.bot, at)
					} else {
						codeWaiting.letGo(whose.bot, monthOf(at).from)
					}
					const stands = botBudgets.standing(whose.bot, at)
					const keyOf = (limit: number, tag: "Near" | "Reached") =>
						`bot_budget:${whose.bot}:${monthOf(at).from}:${limit}:${tag}`
					// raised, or a new month: that it stopped, or was near stopping, is no longer so
					if (stands._tag === "Within") {
						notices.botLimitPast(whose.bot, null)
					} else if (stands._tag === "Near" || stands._tag === "Reached") {
						// only how it stands now: not that it was near, nor that its limit could not be kept
						notices.botLimitPast(whose.bot, keyOf(stands.limit, stands._tag))
					}
					const owner = botBudgets.ownerOf(whose.bot)
					if ((stands._tag === "Near" || stands._tag === "Reached") && owner !== undefined) {
						notices.fromBotLimit(
							{
								person: owner,
								bot: whose.bot,
								said: budgetNotice(stands),
								key: keyOf(stands.limit, stands._tag),
							},
							at,
						)
					}
				}),
			/** The service has a bot's budget no more: nothing holds the bot, so what waited goes. */
			dropped: (whose: { readonly bot: string; readonly agent: string }, at: number): void =>
				sql.atomically(() => {
					botBudgets.dropped(whose.agent)
					notices.botLimitPast(whose.bot, null)
					codeWaiting.letGo(whose.bot, monthOf(at).from)
				}),
			/** The bot at its limit, for the words someone who writes to it reads; null when it is not. */
			atLimit,
			/**
			 * Each thread that named a bot at its limit is answered once, in the bot's name: that it
			 * waits, and for what. Again only for another month, or another limit.
			 */
			answerHeld: (now: number, take: number): void => {
				for (const held of botMentions.heldUntold(take)) {
					// told or not, it is looked at once: a thread that is gone since is told nothing
					botMentions.heldTold(held.bot, held.message, now)
					const at = botBudgets.stoppedAt(held.bot, now)
					if (at === null) {
						continue
					}
					const first = held.parent ?? held.message
					// heard as its channel's listener, the channel is told once, not every thread in it
					const told = botsIn(held.body).includes(held.bot) ? first : held.home
					const key = `bot_limit:${held.bot}:${told}:${monthOf(now).from}:${at.limit}`
					try {
						messages.post(
							{
								id: `msg_${shortOf(held.bot)}${held.message.slice(-24)}`,
								homeType: held.homeType,
								home: held.home,
								parent: first,
								body: HELD_REPLY,
							},
							actorOf(at.owner, held.bot, "system", now),
							key,
						)
					} catch (error) {
						if (!isRefused(error)) {
							throw error
						}
						said(`bots: a thread could not be told of a limit: ${error.message}`)
					}
				}
			},
			/** Whether a month that is over left anything held. */
			leftOver: (now: number): boolean => {
				const month = monthOf(now).from
				return botMentions.heldBefore(month).length > 0 || codeWaiting.heldBefore(month).length > 0
			},
			/** As a month begins, who wrote to a bot at its limit, and its person, are told what still waits. */
			tellLeftOver: (now: number): void =>
				sql.atomically(() => {
					const month = monthOf(now).from
					const named = new Map(
						botMentions.heldBefore(month).map(({ bot, count }) => [bot, count] as const),
					)
					for (const { chat, bot, person, count } of codeWaiting.heldBefore(month)) {
						// its person hears of both at once: the inbox shows one line a bot
						const own = botBudgets.ownerOf(bot) === person
						const said = leftWords({ written: count, named: own ? (named.get(bot) ?? 0) : 0 })
						if (own) {
							named.delete(bot)
						}
						notices.fromBot({ person, bot, chat, said, key: `bot_left:${chat}:${month}` }, now)
					}
					for (const [bot, count] of named) {
						const person = botBudgets.ownerOf(bot)
						if (person !== undefined) {
							const said = leftWords({ written: 0, named: count })
							notices.fromBotLeft({ person, bot, said, key: `bot_left:${bot}:${month}` }, now)
						}
					}
				}),
		},
		codeScriptRuns,
		codeSetup,
		codeKeys,
		pins,
		/** The project an update from before was on (Updates.ts). */
		projectOfUpdate: (id: string) => projectOfUpdate(sql, id),
		links,
		stars,
		whiteboardItems,
		views,
		issueTemplates,
		tables,
		dashboards,
		automations,
		secrets,
		modelKeys,
		prefixes,
		secretAsks,
		connectionOffers,
		deliveries,
		/** What the automations' webhooks have delivered: see WebhookSamples.ts. */
		webhookSamples,
		/** The signing secrets webhook checks read: see WebhookVerifySecrets.ts. */
		webhookVerifySecrets,
		/** The agent service's webhook, when a person has registered it: see HostHook.ts. */
		hostHook,
		/** Secrets the server reads back, as sealed text: see SealedSecrets.ts. */
		sealed,
		/** The workspace's own app on GitHub: see GitHubApps.ts. */
		github,
		/** What each person's devices are to be told while kira is closed: see Push.ts. */
		push,
		/** Links that open one thing without a sign-in: see PublicLinks.ts. */
		publicLinks,
		/** What the models cost over a period; see Usage.ts. */
		usage: (
			{
				period,
				by,
				offset,
				zone,
			}: {
				period: UsagePeriod
				by: UsageBy
				offset?: number | undefined
				zone?: string | undefined
			},
			actor: Actor,
		): UsageRead => {
			const during = periodOf(period, actor.at)
			const { whole, lines, days } = usageIn(sql, during, by, offset, zone)
			const reader = emailOf(actor.by)
			const pageOf = (id: string | null): Pick<UsageLine, "limit" | "opens"> => {
				if (id !== null && by === "bot") {
					const bot = hosted.get(id)
					return {
						limit: botBudgets.limitOf(id),
						opens: bot !== undefined && hosted.reaches(bot.id, reader),
					}
				}
				const project = id !== null && by === "project" ? projects.get(id) : undefined
				return {
					limit: project?.spend_limit ?? null,
					opens:
						project !== undefined ||
						(id !== null && by === "automation" && automations.get(id) !== undefined),
				}
			}
			return {
				...during,
				whole,
				lines: lines.map((line) => ({ ...line, ...pageOf(line.id) })),
				days,
			}
		},
		/** Asks a question of the lake; see Questions.ts. */
		ask: (question: Question, now: number, offset?: number, zone?: string) =>
			ask(sql, question, now, offset, zone),
		botMentions: {
			...botMentions,
			/** Read by the bot, what its limit left unanswered is dealt with. */
			read: (actor: Actor): ReturnType<typeof botMentions.read> =>
				sql.atomically(() => {
					const read = botMentions.read(actor)
					botLeftPast()
					return read
				}),
		},
		emoji,
		machines: { ...machines, revoke: revokeMachine },
		refusals,
		files,
		copies,
		contacts,
		bridge,
		connections,
		/** Keys on the agent service that kira let go of: see HostKeys.ts. */
		hostKeys,
		projectTools,
		standing,
		goBack,
		attachments,
		imports,
		approvals,
		notices,
		preferences,
		sessions,
		atomically,
		undoGroups,

		people,
		bots,
		hosted: {
			...hosted,
			/**
			 * Starts a person's chat with a bot. Their own words to a bot of theirs go where they have it
			 * run: every other chat of a bot's, a group's too, is made elsewhere and runs on the service.
			 */
			startChat: (input: NewBotChat, actor: Actor): BotChat =>
				sql.atomically(() => {
					const before = hosted.chat(input.id)
					if (before !== undefined) {
						return hosted.startChat(input, actor)
					}
					if (input.asideOf !== undefined && hosted.onMachine(input.asideOf)) {
						throw refusal(
							"BadInput",
							"That conversation runs on your own machine, which takes no side questions. Ask in it, or start another.",
						)
					}
					const made = hosted.startChat(input, actor)
					if (made.asideOf === null && botMachines.engine(made.bot) !== null) {
						if ((input.attached ?? []).length > 0) {
							throw refusal("BadInput", NO_FILES_THERE)
						}
						botMachines.begin(made.id, made.bot, made.person)
					}
					return made
				}),
			/** Tries again to start a chat that could not: where its bot runs now, when it waited for a machine. */
			retryChat: (id: string, actor: Actor): void =>
				sql.atomically(() => {
					hosted.retryChat(id, actor)
					const found = hosted.chat(id)
					if (found !== undefined && botMachines.unplaced(id)) {
						botMachines.begin(id, found.bot, found.person)
					}
				}),
		},
		/** Bots that run on a machine of their person's; see BotMachines.ts. */
		botMachines: {
			...botMachines,
			/** Has the keys of a bot on its person's machine forgotten, at once: its conversations there are over. */
			forgetKeys: (bot: string, actor: Actor): void => {
				personOnly("ChangeBot", actor)
				hosted.own(bot, actor)
				botMachines.closeOf(bot)
			},
		},
		/** The programs of a person's own for a bot on their machine; see BotPrograms.ts. */
		botPrograms,
		tasks,
		delegations,
		watches,
		botNotes,
		botReactions,
		botRecall,
		botLearning,
		botPlaces,
		noteProposals,
		botSuggestions,
		chatChannels,
		projectChat,
		signIns,
		skills,
		sharedNotes,
		handoffs,
		siblings,
		helpers: botHelpers,
		botAsks,
		/** The pictures bots make, each a file of the conversation it was asked for in. */
		pictures,
		/** What bots do in their person's folders on their own computers. */
		machineActs,
		scriptKeys,
		botGroups,
		botFiles,
		timeline,
		botReviews,
		botSites,
		conversationRuns,

		/**
		 * Joins as the workspace's first person and picks its issue prefix, as one
		 * change: a refused join leaves the prefix as it was. Only the claimer picks it here;
		 * from anyone else it is refused, so a screen bug shows. Later it is changed with
		 * `prefixes.set`, by an admin.
		 */
		claim: (prefix: string, email: string, name: string, actor: Actor) =>
			sql.atomically(() => {
				if (!people.claiming()) {
					throw refusal("BadInput", "Only the person claiming the workspace picks its prefix.")
				}
				prefixes.start(prefix, actor.at)
				// only that: chat starts empty, and a person makes the first channel
				return people.join(email, name, actor)
			}),

		settings: {
			/** The letters before an issue's number: KIR-12. */
			prefix,
			setPrefix,
			/** The door address a request through the door last said; null before one has. */
			doorUrl: () => setting("door_url") ?? null,
			/** The workspace's vault on the agent service, once it was made there; null before. */
			workspaceVaultId: () => setting("workspace_vault") ?? null,
			sayWorkspaceVaultId: (id: string) => setSetting("workspace_vault", id),
			/** The digest of the key the workspace's vault holds to its door; null before. */
			workspaceVaultKeyDigest: () => setting("workspace_vault_key") ?? null,
			sayWorkspaceVaultKeyDigest: (digest: string) => setSetting("workspace_vault_key", digest),
		},

		/**
		 * One search over issues, projects, docs, messages, table rows and automations. An issue's number
		 * ("KIR-12", "12") finds that issue only; each kind gives at most `take`.
		 */
		mayReadHome: readsHome,
		/** Who a call reads as, by the rule in Channels.ts. */
		readerOf: (actor: Actor) => readerOf(sql, actor),

		searchRowsAndAutomations,
		search: (text: string, take: number, reader: string, channel?: string) => {
			const words = text.trim()
			if (words === "") {
				return {
					issues: [],
					projects: [],
					docs: [],
					messages: [],
					rows: [],
					automations: [],
					said: [],
				}
			}
			// inside one conversation: what was said there, and nothing else of the workspace
			if (channel !== undefined) {
				return {
					issues: [],
					projects: [],
					docs: [],
					messages: messages.find(words, take, reader, channel),
					rows: [],
					automations: [],
					said: [],
				}
			}
			// a number or this workspace's key puts the issue it names first; everything that holds
			// the words follows, so a year, a status code or a build number is found where it is said
			const named = namedIssue(issues, words, {}, (letters) => prefixes.has(letters))
			// archived ones too, after the rest: a search that leaves them out says nothing of them
			const listed = issues.list({ text: words, archived: true }, { take: SEARCH_READS }).entries
			return {
				// read by itself: a page of what holds the words may not reach it
				issues: [
					...(named === undefined ? [] : [named]),
					...inSearchOrder(
						listed.filter((issue) => issue.id !== named?.id),
						words,
					),
				].slice(0, take),
				projects: inSearchOrder(
					projects.list({ text: words, archived: true }, { take: SEARCH_READS }).entries,
					words,
				).slice(0, take),
				// by their titles and their text; the newest first among equals, as messages are
				docs: inSearchOrder(docs.found(words, true), words)
					.slice(0, take)
					.map((doc): DocListed & { readonly line?: string } => {
						const line = lineHolding(docs.get(doc.id)?.text ?? "", words)
						return line === undefined ? doc : { ...doc, line }
					}),
				// what the reader may read: a direct conversation's only for its members
				messages: messages.find(words, take, reader),
				// what was said in the coding sessions and bot chats the reader may open
				said: conversations.find(words, take, reader),
				...searchRowsAndAutomations(words, take, true),
			}
		},

		/**
		 * Where a doc is linked from: the issues and docs whose text links to it, and the newest
		 * fifty messages that do which the reader may read.
		 */
		mentionsOfDoc: (id: string, reader: string) => {
			const path = docPath(id)
			return {
				issues: issues.linkingTo(path),
				docs: docs.linkingTo(id),
				messages: messages.naming(path, 50, reader),
			}
		},

		/** How much its database holds. */
		size: () => ({ bytes: bytes(), backup: backedUp(), files: copies.count() }),

		/** The whole workspace; for a person, what they may read of it. */
		backup: (reader?: string) => backup(sql, reader),
		/** A seed carries import progress, but the job and source key live outside the backup. */
		seed: (from: Backup, at: number) =>
			sql.atomically(() => {
				restore(sql, from)
				seeded(at)
			}),
		/** The whole workspace as it stands now, read a stretch at a time while people go on working. */
		backupLines: backupReads.whole,
		/** A person's own copy, read the same way: what they may not read is left out. */
		ownBackup: (actor: Actor) => {
			personOnly("TakeBackup", actor)
			return backupReads.own(actor.by, actor.at)
		},
		/** A seed taken line by line. The caller runs all of it in one transaction. */
		seeding: () => {
			const { take, done } = restoringLines(sql)
			return {
				take,
				done: (at: number) => {
					done()
					seeded(at)
				},
			}
		},
		restore: (from: Backup) => restore(sql, from),
		/** Refuses when the workspace holds anything, as `restore` would: asked before a backup is read. */
		mustBeEmpty: () => mustBeEmpty(sql),

		/** The record a command with this key touched, if one ran. */
		ran: records.ran,
		lastLine: records.lastLine,
		/** What a bot made or changed from one of the caller's chats, by its acts' receipts (ChatMade.ts). */
		chatMade: makeChatMade(sql, {
			hosted,
			automations: (ids, at) =>
				// the list's own read, now: the card shows the name and whether it stands on beside the glance
				automations
					.glances(at)
					.filter((glance) => ids.includes(glance.id))
					.flatMap((glance) => {
						const record = automations.get(glance.id)
						return record === undefined ? [] : [{ ...glance, title: record.title, on: record.on }]
					}),
			tasks,
			watches,
			issue: issues.get,
			project: projects.get,
			doc: docs.get,
			code: code.get,
			bot: hosted.get,
			skill: skills.get,
		}),
		/** What a bot was told to do, each text of it, the newest first: for whoever may change it. */
		botVersions: (id: string, actor: Actor): ReadonlyArray<BotVersion> => {
			const bot = hosted.mayTell(id, actor)
			const history = records.history("hosted_bot", id)
			const lines = history.filter((line) => line.field === "instructions")
			// one on a machine is nobody else's, and its person read what it is told as they put it there
			const read =
				history.findLast((line) => line.field === "engine" && line.now !== null)?.seq ?? 0
			const text = Schema.decodeUnknownSync(Schema.String)
			const [first] = lines
			return (
				[
					{
						text: first === undefined ? bot.instructions : text(first.was),
						by: bot.owner,
						at: bot.createdAt,
					},
					...lines.map(({ seq, now, by, kind, at }) => ({
						text: text(now),
						by,
						at,
						// a bot writes this for its own person alone
						...(seq > read && kind === "person" && emailOf(by) !== bot.owner
							? { byAnother: true as const }
							: {}),
					})),
				]
					.map((version, i) => ({ number: i + 1, ...version }))
					.toReversed()
					// however many came after, one its person is still to read is never left out
					.filter((version, i) => i < BOT_VERSIONS_SHOWN || "byAnother" in version)
			)
		},
		/** A bot's one name (`connectionName`: "Claude", "Claude 2"), for "Ada via Claude". */
		botName: (id: string): string | undefined => {
			const bot = bots.get(id)
			return bot === undefined ? undefined : connectionName(bots.of(bot.owner), bot)
		},

		/** A record's history, oldest first. */
		history: records.history,
		opened: openedEarly,
		/** The records, for what runs many changes as one: a group undo. */
		records,
		standingCalledBy: records.standingCalledBy,
		/** One change, by its number. */
		line: records.line,
		/** Changes after a position, everywhere or one caller's in a window. */
		/** The workspace's history after a position, held back where the reader may not read it. */
		changesSince: (after: number | undefined, take: number, reader: string, of?: ChangesOf) =>
			records.since(after, take, of, { where: readable.change("changes"), binds: [reader] }),
		/** What an issue, a project or a doc shows as its activity, whole (Activity.ts). */
		activity: activity.whole,
		/** A page of full changes from a cursor, or the latest when none is given. */
		activitySince: activity.since,
		/** A page of changes for a list, with long text shortened. */
		activityPage: activity.page,
		/** The line that says who made a record; null for one from before lines were kept. */
		madeLine: activity.made,
		/** Posts a message and attaches the files it names, or does neither. */
		postMessage: (message: NewMessage, actor: Actor, key: string): Message =>
			sql.atomically(() => {
				const posted = messages.post(message, actor, key)
				for (const [index, file] of (message.files ?? []).entries()) {
					files.attach(file, "message", posted.id, actor, `${key}${postedWith}${index}`)
				}
				return posted
			}),

		/**
		 * Renames one of a person's chats with a bot, or puts it away or back; see `Records.edit`.
		 * Only its person, on a screen: anyone else is told there is no such chat.
		 */
		editChat: (
			id: string,
			field: BotChatField,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): BotChat =>
			sql.atomically(() => {
				personOnly("ChatWithBot", actor)
				records.once(key, () => {
					hosted.ownChat(id, actor)
					records.edit("code_session", id, field, was, to, actor, key)
					if (field === "archived" && to === true) {
						notices.botChatPast(id)
						botLeftPast()
					}
					return id
				})
				return hosted.ownChat(id, actor)
			}),

		templateParts,

		/**
		 * The tasks from before bots set their schedules as automations, all but check-ins, made
		 * their bots' automations once, as they stood: on or paused, in their zone; one set for a
		 * moment that has passed goes. A task whose bot is gone goes with it. How many moved.
		 */
		movedTasks: (at: number): number =>
			sql.atomically(() => {
				const old = rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					"SELECT id FROM bot_tasks WHERE id NOT IN (SELECT task FROM main_bots) ORDER BY created_at, id",
				).flatMap(({ id }) => tasks.get(id) ?? [])
				for (const task of old) {
					const theirs = person(task.person, at)
					const passed = task.once && (task.nextAt === null || task.nextAt <= at)
					if (hosted.get(task.bot) !== undefined && !passed) {
						const move = (on: boolean): string =>
							sql.atomically(() =>
								botSchedule(
									{ kind: "move", id: task.id },
									{
										bot: task.bot,
										person: task.person,
										words: task.prompt,
										cron: task.cron,
										timezone: task.timezone,
										once: task.once ? (task.nextAt ?? undefined) : undefined,
										catchUp: task.catchUp,
									},
									theirs,
									on,
								),
							)
						let id: string
						try {
							id = move(true)
						} catch (error) {
							// its bot is paused, say: it comes off, and its page says why it can't be on
							if (!isRefused(error) || error.tag !== "NotAllowedHere") {
								throw error
							}
							id = move(false)
						}
						if (task.paused) {
							automations.turnOff(id, theirs, `moved:${task.id}:off`)
						}
					}
					sql.run("DELETE FROM bot_tasks WHERE id = ?", task.id)
				}
				return old.length
			}),

		/**
		 * Copies a bot a teammate offers, or one of the caller's own: the new bot, its tasks and its
		 * watches, in one change. One part that can't be made leaves nothing: no bot with some of its
		 * tasks. Its memory, chats and connections stay behind.
		 *
		 * A teammate's tasks come on, in the caller's time zone. One's own come off, in the zone they had,
		 * and so do its watches: the first bot still has them, and each would run twice. What one of
		 * kira's ready bots does on its own comes off too, for its person to turn on.
		 */
		copyBot: (from: string, id: string, zone: string, actor: Actor, door: string | null) =>
			sql.atomically(() => {
				const mine = hosted.of(personFor(actor)).find((each) => each.id === from)
				const ready = READY_BOTS.find((each) => each.id === from)
				const template =
					ready ??
					(mine === undefined
						? hosted.templates(personFor(actor)).find((each) => each.id === from)
						: { ...mine, by: mine.owner })
				const off = mine !== undefined || ready !== undefined
				if (template === undefined) {
					throw refusal("NotFound", "That isn't offered as a template.")
				}
				const bot = hosted.make(
					{
						id,
						name:
							mine === undefined
								? template.name
								: `${template.name.slice(0, BOT_NAME_MOST - " copy".length).trimEnd()} copy`,
						...(mine === undefined ? {} : { mayWrite: mine.mayWrite }),
						emoji: template.emoji,
						instructions: template.instructions,
						model: template.model,
						effort: hosted.get(from)?.effort ?? null,
					},
					actor,
					door,
				)
				if (mine !== undefined) {
					const held = skills.given(mine.skills).map((each) => each.id)
					if (held.length > 0) {
						skills.give(id, [], held, actor, `${id}:copy:skills`)
					}
					hosted.edit(
						id,
						{
							mode: mine.mode,
							tools: mine.toolsOff.map((tool) => ({ tool, on: false })),
							sites: mine.sites,
							backups: mine.backups,
						},
						actor,
					)
					if (mine.purpose !== "") {
						hosted.edit(id, { purpose: mine.purpose }, actor)
					}
					const limit = botBudgets.limitOf(from)
					if (limit !== null) {
						hosted.edit(id, { limit }, actor)
					}
				}
				if (ready !== undefined) {
					hosted.edit(id, { purpose: ready.purpose }, actor)
				}
				const copied =
					ready === undefined
						? templateParts(template.id, template.by, actor.at, zone)
						: {
								tasks: ready.tasks.map((task, index) => ({
									...task,
									source: "automation" as const,
									id: `${ready.id}:${index}`,
									timezone: zone,
									catchUp: undefined,
									through: undefined,
								})),
								watches: ready.watches.map((watch) => ({
									kind: "phrase" as const,
									runsIn: RUNS_IN_NEW,
									phrase: "",
									event: null,
									page: null,
									filters: [],
									...watch,
								})),
								left: [],
							}
				startsWith(
					id,
					{
						tasks: copied.tasks.map((each) => ({
							...each,
							timezone: mine === undefined ? zone : each.timezone,
						})),
						watches: copied.watches.map((each) => ({
							runsIn: each.runsIn,
							prompt: each.prompt,
							kind: each.kind,
							...(each.kind === "phrase" ? { phrase: each.phrase } : {}),
							...(each.event === null ? {} : { event: each.event }),
							...(each.page === null
								? {}
								: {
										page: {
											url: each.page.url,
											every: each.page.every,
											...(each.page.pick === null ? {} : { pick: each.page.pick }),
										},
									}),
							...(each.filters.length === 0 ? {} : { filters: each.filters }),
						})),
					},
					off,
					actor,
				)
				// what a copy does not come with is said, not dropped in silence
				return { bot, left: copied.left }
			}),

		/**
		 * Ends a bot's access (see `endAccess`). One that lives in kira is retired, which its person
		 * can undo; a connected app is gone, and signs in anew.
		 */
		disconnectBot: (id: string, actor: Actor) =>
			sql.atomically(() => {
				if (hosted.life(id) === undefined) {
					endAccess(id, actor)
					// nor is it muted by anyone: it is gone
					hosted.dropChoicesOf({ bot: id })
				} else if (bots.get(id)?.connected === true) {
					personOnly("DisconnectBot", actor)
					retireBot(id, actor, `${id}:retire:${actor.at}`)
				}
				const ended = bots.get(id)
				if (ended === undefined) {
					throw refusal("NotFound")
				}
				return ended
			}),

		/** Brings a retired bot back as it was. Only its person; one that is here is left as it is. */
		restoreBot: (id: string, actor: Actor): HostedBot =>
			sql.atomically(() => {
				const here = hosted.get(id)
				if (here !== undefined) {
					hosted.own(id, actor)
					return here
				}
				hosted.own(id, actor, "retired")
				records.edit(
					"hosted_bot",
					id,
					"retired_at",
					hosted.retiredAt(id),
					null,
					actor,
					`${id}:restore:${actor.at}`,
				)
				const back = hosted.get(id)
				if (back === undefined) {
					throw refusal("NotFound")
				}
				return back
			}),

		/**
		 * Deletes a retired bot for good, which nothing undoes: its tasks, its watches, what it
		 * remembers, its connections, what it asked its person for and the list of what it did on their
		 * computer go, and the host lets go of its agent and its keys. Its name stays on what it did, and
		 * each person's conversations with it stay readable, though what was kept of them here for search
		 * goes.
		 */
		deleteBot: (id: string, actor: Actor): void =>
			sql.atomically(() => {
				hosted.letGo(id, actor)
				for (const connection of connections.list(id)) {
					if (connection.state !== "disconnected") {
						connections.disconnect(connection.id, actor, `${id}:deleted:${connection.id}`)
					}
				}
				connections.detachBot(id, actor, `${id}:deleted`)
				sql.run(
					"DELETE FROM bot_watch_hits WHERE watch IN (SELECT id FROM bot_watches WHERE bot = ?)",
					id,
				)
				for (const table of [
					"bot_tasks",
					"bot_watches",
					"bot_notes",
					"bot_note_history",
					"bot_note_proposals",
					"bot_suggestions",
					"main_bots",
					"bot_learning",
					"bot_programs",
					"bot_machine_acts",
					"connection_offers",
					"secret_asks",
				]) {
					sql.run(`DELETE FROM ${table} WHERE bot = ?`, id)
				}
				conversations.forgetBot(id)
				hosted.dropChoicesOf({ bot: id })
				botPlaces.gone({ bot: id })
				records.noted("hosted_bot", id, "deleted", false, true, actor, `${id}:deleted`)
			}),

		/**
		 * Removes a member, and what follows from it, together: their bots
		 * are disconnected (and the questions those left open withdrawn), their
		 * machines are revoked, the
		 * issues assigned to them are unassigned and lose those bots as
		 * delegates, the projects they lead have no lead, and the automations
		 * that run as them turn off and are offered to someone. Each is a change in
		 * history by whoever removed them, and can be put back, but for an automation, which
		 * someone turns on as theirs. Their direct
		 * conversations keep them: what was said there is theirs too.
		 */
		removePerson: (
			email: string,
			actor: Actor,
			key: string,
			/**
			 * who is asked to take over the automations that ran as them; left out, whoever removes
			 * them, or nobody when they leave by themself
			 */
			automationsTo: string | null = emailOf(actor.by) === emailOf(email) ? null : actor.by,
		): void =>
			sql.atomically(() => {
				const gone = emailOf(email)
				people.remove(email, actor)
				conversations.forgetPerson(gone)
				endWork(gone, "was removed", automationsTo, actor, key)
				endAbove(gone, null, actor.at)
				// the bots they muted
				hosted.dropChoicesOf({ person: gone })
				botPlaces.gone({ person: gone })
				for (const { id } of rows(
					sql,
					IdRow,
					"SELECT id FROM issues WHERE assignee = ? AND archived = 0",
					gone,
				)) {
					records.edit("issue", id, "assignee", gone, null, actor, `${key}:assignee:${id}`)
				}
				for (const { id } of rows(
					sql,
					IdRow,
					"SELECT id FROM projects WHERE lead = ? AND archived = 0",
					gone,
				)) {
					records.edit("project", id, "lead", gone, null, actor, `${key}:lead:${id}`)
				}
			}),
		/** An admin has what a person who left had their bots sign in to deleted now, not LEFT_RESTS after. */
		endSignIns: (email: string, actor: Actor): void =>
			sql.atomically(() => {
				personOnly("ManagePeople", actor)
				roleOnly(sql, "admin", actor)
				if (people.life(email, actor.at)?._tag !== "Removed") {
					throw refusal("NotAllowedHere", "They haven't left this workspace.")
				}
				dropSignIns(emailOf(email), actor)
			}),
		/** Deletes the same of everyone who left LEFT_RESTS ago or before; the server asks at each look. */
		signInsLeft: (now: number): void =>
			sql.atomically(() => {
				for (const gone of people.signInsDue(now)) {
					dropSignIns(gone, system(now))
				}
			}),
		/**
		 * Gives a member another role, and ends what the new one no longer allows: a viewer's work
		 * stops as a removed person's does, but what they are assigned stays theirs, and
		 * what takes an admin or an owner ends below that.
		 */
		setRole: (email: string, role: Role, actor: Actor): Person =>
			sql.atomically(() => {
				const who = emailOf(email)
				const before = people.get(who)?.role
				const person = people.setRole(who, role, actor)
				if (role === "viewer" && before !== "viewer") {
					const to = emailOf(actor.by) === who ? null : actor.by
					endWork(who, "can only look at this workspace now", to, actor, `role:${who}:${actor.at}`)
				}
				endAbove(who, role, actor.at)
				return person
			}),
		/** The fields of a record whose current words an untrusted bot wrote; see `Records.outside`. */
		outside: records.outside,
		/** Which of these records hold words from outside; see `Records.outsideAmong`. */
		outsideAmong: records.outsideAmong,
		/** The run each of these records was made in; see `Records.madeInRuns`. */
		madeInRuns: records.madeInRuns,
		/** Puts back one change; see `undo` above. */
		undo,
		/**
		 * Ctrl+Z: puts back the person's own latest change made on a screen
		 * since `since` (when their page opened) that nothing has put back.
		 * Pressed again, it walks further back. If that change can't be put
		 * back, the refusal names it, so they can look at it. With `inside` it
		 * walks that one thing's own changes only.
		 */
		undoLast: (actor: Actor, since: number, key: string, inside?: Inside): PutBack => {
			personOnly("UndoLast", actor)
			return sql.atomically(() => {
				const before = undidUnder(key)
				if (before !== undefined) {
					return before
				}
				const line = records.lastOwn(actor.by, since, inside)
				if (line === undefined) {
					throw refusal("NotFound", "Nothing of yours to undo here.")
				}
				const together = cameWith(line, actor)
				if (together.length > 1 || (line.type === "row" && together.length === 1)) {
					return undoRowsTogether(line, together, actor, key)
				}
				try {
					return { ...undo(line.seq, actor, key), what: yourChange(line) }
				} catch (error) {
					if (isRefused(error)) {
						throw refusal(
							error.tag,
							`Can't undo ${yourChange(line)}: ${asClause(why[error.tag] ?? error.message)}.`,
						)
					}
					throw error
				}
			})
		},
		/**
		 * The homes whose thread changed and the docs, designs and whiteboards edited since this was
		 * last asked, each once; asking empties it.
		 */
		toNudge: (): ReadonlyArray<string> => {
			const changed = [...nudged]
			nudged.clear()
			return changed
		},
		designThumbs,
		/** A bot said it is done with a design: the pages that have it open show it at work no longer. */
		designDone: (design: string, bot: string): void => atWork.did(design, bot, [], true),
		/** What bots did to designs since this was last asked, for the pages on them; asking empties it. */
		toShow: atWork.take,
		/** The last change's number. A screen holding an older one reads again. */
		pulse: records.pulse,
		/** Answers a read, by its name (ReadSources.ts). */
		reading: sources.reading,
		/**
		 * What open pages are told of the changes since this was last asked, or null for none: the
		 * pulse now and then, and the reads that all of them left as they were (ReadSources.ts).
		 */
		moved: () => {
			const pulse = records.pulse()
			if (pulse === told) {
				return null
			}
			const since = told
			told = pulse
			return { pulse, since, kept: sources.kept() }
		},
		/** Moves the pulse for a reading only (see `Records.beat`). */
		beat: () => {
			// asked from outside the board, for what no table may say: a machine's line that came up
			sources.unsaid()
			records.beat()
		},
	}
}
export type Board = ReturnType<typeof makeBoard>
