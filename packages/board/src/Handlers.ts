import { MEMORY_NOTE } from "./BotNotes.ts"
import type { Connection } from "./Connections.ts"
import { cellsOf } from "./DataTables.ts"
import { admitRpc } from "./Gate.ts"
import type { Rpc } from "./Gate.ts"
import { outwardOf } from "./Automations.ts"
import type { TraceStep } from "./Automations.ts"
import { runInput } from "./AutomationFill.ts"
import { startedWith, withWritten } from "./AutomationTrace.ts"
import { Clock, Effect, Layer, Option } from "effect"
import { Headers } from "effect/http"
import { actorOf } from "./Bots.ts"
import { Api, AutomationCalls, PageCalls, PeopleCalls, TalkCalls, WorkCalls } from "./Api.ts"
import type { Board } from "./Board.ts"
import { personsOwn } from "./Approvals.ts"
import { makeDoor } from "./Door.ts"
import { automationHookPath, newHookSecret, newMailSecret } from "./HookSecret.ts"
import { personOnly } from "./People.ts"
import { RUNS_AT_ONCE } from "./RunList.ts"
import { asking, refusal } from "./Refused.ts"
import type { Refused } from "./Refused.ts"
import type { Actor } from "./Values.ts"
import { NO_HOST } from "./CodeSessions.ts"

/**
 * The headers that say who is calling. Only the server may set them, and a
 * caller must not be able to: an RPC message can carry headers of its own,
 * which the library adds to the request's. So the server passes names no
 * caller can know (`callerHeaders`), and these plain names are only what its
 * gate uses between its own workers, and what tests use.
 */
export const ACTOR_HEADER = "x-kira-actor"
export const AGENT_HEADER = "x-kira-agent"
export interface CallerHeaders {
	readonly actor: string
	readonly bot: string
}

/** The header the door's worker names the app's origin in, so a bot's links open in the app. */
export const APP_URL_HEADER = "x-kira-app-url"
/**
 * Where the door is, as the screens' worker knows it from its own address: set by that worker
 * only (every x-kira- header a caller sends is dropped first). A bot made in Kira is given it.
 */
export const DOOR_URL_HEADER = "x-kira-door-url"
/**
 * The key a bot that lives in Kira opens the door with, passed on by the door's worker for the
 * server to check. Never a caller's word: the door drops every x-kira- header it is sent.
 */
export const BOT_KEY_HEADER = "x-kira-bot-key"
/**
 * On a 401 from the workspace to the door's worker: the app's sign-in has
 * ended (disconnected, or its person removed), so the worker ends its grant.
 */
export const SIGNED_OUT_HEADER = "x-kira-signed-out"

/** The plain names, as a test's caller sets them. The server never passes these. */
export const PLAIN_HEADERS: CallerHeaders = { actor: ACTOR_HEADER, bot: AGENT_HEADER }

/** Names for the caller's headers that nothing outside this process can guess. */
export const callerHeaders = (secret: string): CallerHeaders => ({
	actor: `${ACTOR_HEADER}-${secret}`,
	bot: `${AGENT_HEADER}-${secret}`,
})

/**
 * A read that failed for a reason the board didn't give (a database that
 * can't answer): logged under the call's name, as the bug it is, and
 * answered as Unavailable, a refusal the screen and the door can word and
 * try again, not a defect that fails the reader.
 */
export const unavailable =
	(name: string) =>
	<A, E>(read: Effect.Effect<A, E>): Effect.Effect<A, E | Refused> =>
		Effect.catchDefect(read, (defect) =>
			Effect.andThen(logUnreadable(name, defect), Effect.fail(refusal("Unavailable"))),
		)

/** The log line for a read that failed: its name, to find it by, and the defect. */
export const logUnreadable = (name: string, defect: unknown) =>
	Effect.logError(`${name} could not be read`, defect).pipe(Effect.annotateLogs({ read: name }))

const found = <A>(record: A | undefined): A => {
	if (record === undefined) {
		throw refusal("NotFound")
	}
	return record
}

/** What whoever holds the board gives its answers, each left out where there is nothing to give. */
export interface HandlerOptions {
	/** An import was confirmed or stopped: its job may have work, or a key to erase. */
	readonly importMoved?: (id: string) => Effect.Effect<void>
	/**
	 * Which of these machines have their line up. The board does not know: a
	 * line is held outside it, by whoever holds the board. Unsaid, none is up.
	 */
	readonly linesUp?: (machines: ReadonlyArray<string>) => Effect.Effect<ReadonlySet<string>>
	/**
	 * Whether this workspace has an agents' host. Whoever holds the board
	 * starts the runs of the sessions that wait for one; without a host,
	 * hosted sessions are refused in words.
	 */
	readonly hosted?: boolean
	/**
	 * A Checkfu run's steps as Checkfu ran them, each output already shown as a trace shows it; what
	 * each step's version wrote is put beside it here. Whoever holds the board reads Checkfu; unsaid,
	 * there is none to read.
	 */
	readonly stepsOf?: (checkfuRun: string) => Effect.Effect<ReadonlyArray<TraceStep>, Refused>
	/**
	 * Whether the agent service can call a tool of a connection by its name, with the credential it
	 * holds for the server: null when it can, else why not, in words. Unsaid, nothing can be checked.
	 */
	readonly checkTool?: (connection: Connection, tool: string) => Effect.Effect<string | null>
}

/**
 * The answers to everything in `Api`, from one board. Reading needs a
 * member; changing needs one too, and writes who it was into history.
 */
export const handlers = (
	board: Board,
	names: CallerHeaders,
	{
		importMoved = () => Effect.void,
		linesUp = () => Effect.succeed(new Set()),
		hosted = false,
		stepsOf = () => Effect.fail(refusal("Unavailable", "Runs' steps can't be read here.")),
		checkTool = () => Effect.succeed("Tools can't be checked here: there is no agent service."),
	}: HandlerOptions = {},
) => {
	/** A refusal in words where there is no host: never a session that nothing will run. */
	const hosting = (headers: Headers.Headers) =>
		hosted
			? Effect.void
			: Effect.flatMap(member(headers), () => Effect.fail(refusal("Unavailable", NO_HOST)))
	// a person's yes runs the held command through the door it came in by
	const door = makeDoor(board, hosted)
	/** What a doc's home names, for a page to link to: an issue by number, a doc by id. */
	const underOf = (home: string | null) => {
		if (home === null) {
			return null
		}
		const id = home.slice(home.indexOf(":") + 1)
		if (home.startsWith("issue:")) {
			const issue = board.issues.get(id)
			return issue === undefined
				? null
				: { type: "issue" as const, number: issue.number, title: issue.title }
		}
		const doc = board.docs.get(id)
		return doc === undefined ? null : { type: "doc" as const, id: doc.id, title: doc.title }
	}
	const signedIn = (headers: Headers.Headers) =>
		Effect.mapError(Effect.fromOption(Headers.get(headers, names.actor)), () =>
			refusal("SignedOut"),
		)
	/** The member calling, and the bot acting for them if one is. */
	const member = (headers: Headers.Headers) =>
		Effect.gen(function* () {
			const email = yield* signedIn(headers)
			const bot = Option.getOrNull(Headers.get(headers, names.bot))
			const at = yield* Clock.currentTimeMillis
			return yield* asking(() => board.bots.admit(email, bot, bot === null ? "screen" : "mcp", at))
		})
	/**
	 * The gate (Gate.ts), which every RPC but Me, Join and BackupRestore passes: a member, then
	 * whether this one may send it. A refusal of its own is noted in the gate log.
	 */
	const gate = (name: Rpc, headers: Headers.Headers) =>
		Effect.tap(member(headers), (actor) =>
			Effect.tapError(
				asking(() => admitRpc(name, actor, (bot) => board.bots.get(bot)?.mayWrite)),
				(refused) => Effect.sync(() => board.refusals.note(name, refused.tag, actor)),
			),
		)
	/**
	 * A read: for members only. Someone not let in is refused, as an answer
	 * the screen can word, not a defect.
	 */
	/** A message that still stands: not retracted, not purged. Anyone in the workspace reads it. */
	const standingMessage = (id: string) => {
		const message = board.messages.get(id)
		if (message === undefined || message.archived) {
			throw refusal("NotFound", "That message is gone.")
		}
		return message
	}
	/**
	 * A home the caller may read, or NotFound: a direct conversation is nothing to anyone but its
	 * members, not even there. The one rule, `board.mayReadHome`.
	 */
	const inReach = (homeType: string, home: string, actor: Actor): void => {
		if (!board.mayReadHome(homeType, home, board.readerOf(actor))) {
			throw refusal("NotFound")
		}
	}
	/**
	 * A message a Code session may start from, or the refusal. A session is the workspace's to
	 * see, so one started from a direct conversation would show it. The one rule for every way a
	 * session starts.
	 */
	const startable = (askedIn: string, actor: Actor): void => {
		inReach("message", askedIn, actor)
		const home = board.channels.get(standingMessage(askedIn).home)
		if (home?.direct === true) {
			throw refusal(
				"BadInput",
				"A session can't start from a direct conversation: start it from a channel or an issue.",
			)
		}
	}
	const read = <A>(name: Rpc, headers: Headers.Headers, work: (actor: Actor) => A) =>
		Effect.flatMap(gate(name, headers), (actor) => unavailable(name)(asking(() => work(actor))))
	/** A command: by a member, who is written into history. */
	const change = <A>(name: Rpc, headers: Headers.Headers, work: (actor: Actor) => A) =>
		Effect.flatMap(gate(name, headers), (actor) =>
			Effect.tapError(
				asking(() => work(actor)),
				(refused) => Effect.sync(() => board.refusals.note(name, refused.tag, actor)),
			),
		)
	return Api.of({
		// Read under the same guard as every other read: a database that can't answer is
		// Unavailable, which the screen words and tries again, where a throw here failed the
		// first call every page makes.
		Me: (_, { headers }) =>
			Effect.flatMap(Effect.zip(signedIn(headers), Clock.currentTimeMillis), ([email, at]) =>
				unavailable("Me")(
					asking(() => ({
						email,
						// a name only once they have joined: an invited person's row holds their address as a
						// placeholder, and a screen that took it for a name would never offer them Join
						name: ((known) => (known?.state === "active" ? known.name : null))(
							board.people.get(email),
						),
						prefix: board.settings.prefix(),
						mayJoin: board.people.mayJoin(email, at),
						claiming: board.people.claiming(),
					})),
				),
			),
		Join: ({ name, prefix }, { headers }) =>
			Effect.gen(function* () {
				const email = yield* signedIn(headers)
				const bot = Option.getOrNull(Headers.get(headers, names.bot))
				const at = yield* Clock.currentTimeMillis
				const actor = actorOf(email, bot, bot === null ? "screen" : "mcp", at)
				yield* asking(() =>
					prefix === undefined
						? board.people.join(email, name, actor)
						: board.claim(prefix, email, name, actor),
				)
			}),
		// everyone the workspace knows, each with their state: the invited and the removed too,
		// since history still names them
		People: (_, { headers }) => read("People", headers, (actor) => board.people.everyone(actor.at)),
		// you rename yourself: the payload names no one, the signed-in person is who is renamed
		PersonRename: ({ name }, { headers }) =>
			change("PersonRename", headers, (actor) => board.people.rename(actor.by, name, actor)),
		PersonInvite: ({ email }, { headers }) =>
			change("PersonInvite", headers, (actor) => board.people.invite(email, actor)),
		PersonWithdraw: ({ email }, { headers }) =>
			change("PersonWithdraw", headers, (actor) => board.people.withdraw(email, actor)),
		PersonRemove: ({ email, key }, { headers }) =>
			change("PersonRemove", headers, (actor) => board.removePerson(email, actor, key)),
		Bots: (_, { headers }) =>
			read("Bots", headers, (actor) =>
				board.bots
					.of(actor.for ?? actor.by)
					.map((bot) => ({ ...bot, memory: board.docs.memory(bot.id)?.id ?? null })),
			),
		BotNames: (_, { headers }) => read("BotNames", headers, () => board.bots.names()),
		BotDisconnect: ({ id }, { headers }) =>
			change("BotDisconnect", headers, (actor) => board.disconnectBot(id, actor)),
		Pulse: (_, { headers }) => read("Pulse", headers, () => board.pulse()),
		HostedBots: (_, { headers }) =>
			read("HostedBots", headers, (actor) => board.hosted.of(actor.for ?? actor.by)),
		HostedBotsShared: (_, { headers }) =>
			read("HostedBotsShared", headers, (actor) => board.hosted.sharedWith(actor.for ?? actor.by)),
		// a bot is refused as a bot first; a person, where there is no host to make it on
		HostedBotMake: ({ bot }, { headers }) =>
			change("HostedBotMake", headers, (actor) => {
				personOnly("MakeBot", actor)
				if (!hosted) {
					throw refusal("Unavailable", NO_HOST)
				}
				return board.hosted.make(
					bot,
					actor,
					Option.getOrNull(Headers.get(headers, DOOR_URL_HEADER)),
				)
			}),
		HostedBotCopy: ({ from, id, zone }, { headers }) =>
			change("HostedBotCopy", headers, (actor) => {
				personOnly("MakeBot", actor)
				if (!hosted) {
					throw refusal("Unavailable", NO_HOST)
				}
				return board.copyBot(
					from,
					id,
					zone,
					actor,
					Option.getOrNull(Headers.get(headers, DOOR_URL_HEADER)),
				)
			}),
		HostedBotEdit: ({ id, edit }, { headers }) =>
			change("HostedBotEdit", headers, (actor) => board.hosted.edit(id, edit, actor)),
		HostedBotRemove: ({ id }, { headers }) =>
			change("HostedBotRemove", headers, (actor) => {
				board.hosted.own(id, actor)
				return board.disconnectBot(id, actor)
			}),
		HostedBotsRetired: (_, { headers }) =>
			read("HostedBotsRetired", headers, (actor) => board.hosted.retired(actor.for ?? actor.by)),
		HostedBotRestore: ({ id }, { headers }) =>
			change("HostedBotRestore", headers, (actor) => board.restoreBot(id, actor)),
		HostedBotDelete: ({ id }, { headers }) =>
			change("HostedBotDelete", headers, (actor) => board.deleteBot(id, actor)),
		HostedBotRetry: ({ id }, { headers }) =>
			change("HostedBotRetry", headers, (actor) => board.hosted.retry(id, actor)),
		BotChatsMine: (_, { headers }) =>
			read("BotChatsMine", headers, (actor) => board.hosted.chatsOf(actor.for ?? actor.by)),
		BotChats: ({ bot }, { headers }) =>
			read("BotChats", headers, (actor) => board.hosted.chats(bot, actor.for ?? actor.by)),
		BotChatGet: ({ id }, { headers }) =>
			read("BotChatGet", headers, (actor) => board.hosted.readChat(id, actor)),
		BotChatMade: ({ id, asked }, { headers }) =>
			read("BotChatMade", headers, (actor) => board.chatMade(id, asked, actor)),
		BotChatHandoffs: ({ id }, { headers }) =>
			read("BotChatHandoffs", headers, (actor) => {
				board.hosted.readChat(id, actor)
				return board.handoffs.ofChat(id)
			}),
		BotChatStart: ({ chat }, { headers }) =>
			change("BotChatStart", headers, (actor) => {
				personOnly("ChatWithBot", actor)
				if (!hosted) {
					throw refusal("Unavailable", NO_HOST)
				}
				return board.hosted.startChat(chat, actor)
			}),
		BotTasks: ({ bot }, { headers }) =>
			read("BotTasks", headers, (actor) => board.tasks.of(bot, actor.for ?? actor.by)),
		BotTaskAdd: ({ task }, { headers }) =>
			change("BotTaskAdd", headers, (actor) => board.tasks.add(task, actor)),
		BotTaskEdit: ({ id, edit }, { headers }) =>
			change("BotTaskEdit", headers, (actor) => board.tasks.edit(id, edit, actor)),
		BotTaskRun: ({ id }, { headers }) =>
			change("BotTaskRun", headers, (actor) => {
				if (!hosted) {
					throw refusal("Unavailable", NO_HOST)
				}
				return board.tasks.runNow(id, actor)
			}),
		BotTaskRuns: ({ id }, { headers }) =>
			read("BotTaskRuns", headers, (actor) => board.tasks.history(id, actor)),
		BotNotes: ({ bot }, { headers }) =>
			read("BotNotes", headers, (actor) => {
				const person = actor.for ?? actor.by
				const notes = board.botNotes.list(bot, person)
				// its old memory doc held words that are in no note: too long to be one, or not moved yet
				const unmoved =
					board.docs.memoryText(bot).trim() !== "" &&
					!notes.some((each) => each.path === MEMORY_NOTE) &&
					board.botNotes.history(bot, MEMORY_NOTE, actor).length === 0
				return { notes, unmoved }
			}),
		BotNoteGet: ({ bot, path }, { headers }) =>
			read(
				"BotNoteGet",
				headers,
				(actor) => board.botNotes.get(bot, actor.for ?? actor.by, path) ?? null,
			),
		BotNoteHistory: ({ bot, path }, { headers }) =>
			read("BotNoteHistory", headers, (actor) => board.botNotes.history(bot, path, actor)),
		BotNoteSave: ({ bot, path, text, base }, { headers }) =>
			change("BotNoteSave", headers, (actor) => board.botNotes.save(bot, path, text, base, actor)),
		BotNoteDrop: ({ bot, path }, { headers }) =>
			change("BotNoteDrop", headers, (actor) => board.botNotes.drop(bot, path, actor)),
		BotNoteProposals: ({ bot }, { headers }) =>
			read("BotNoteProposals", headers, (actor) => board.noteProposals.of(bot, actor)),
		BotNoteProposalAnswer: ({ id, add }, { headers }) =>
			change("BotNoteProposalAnswer", headers, (actor) =>
				board.noteProposals.answer(id, add, actor),
			),
		SkillList: ({ archived }, { headers }) =>
			read("SkillList", headers, () => board.skills.list(archived)),
		SkillGet: ({ id }, { headers }) =>
			read("SkillGet", headers, () => {
				const skill = board.skills.get(id)
				if (skill === undefined) {
					throw refusal("NotFound")
				}
				return { skill, history: board.history("skill", id) }
			}),
		SkillMake: ({ skill, key }, { headers }) =>
			change("SkillMake", headers, (actor) => board.skills.make(skill, actor, key)),
		SkillEdit: ({ change: edit, key }, { headers }) =>
			change("SkillEdit", headers, (actor) => board.skills.save(edit, actor, key)),
		SkillArchive: ({ id, archived, key }, { headers }) =>
			change("SkillArchive", headers, (actor) => board.skills.archive(id, archived, actor, key)),
		HostedBotSkills: ({ id, was, to, key }, { headers }) =>
			change("HostedBotSkills", headers, (actor) => {
				board.hosted.own(id, actor)
				board.skills.give(id, was, to, actor, key)
				const bot = board.hosted.get(id)
				if (bot === undefined) {
					throw refusal("NotFound")
				}
				return bot
			}),
		BotNoteUndo: ({ bot, seq }, { headers }) =>
			change("BotNoteUndo", headers, (actor) => board.botNotes.undo(bot, seq, actor)),
		BotTemplates: (_, { headers }) =>
			read("BotTemplates", headers, (actor) => {
				const names = new Map(board.people.list().map((each) => [each.email, each.name]))
				return board.hosted.templates(actor.for ?? actor.by).map((template) => ({
					...template,
					byName: names.get(template.by) ?? template.by,
					tasks: board
						.templateParts(template.id, template.by)
						.tasks.map(({ prompt, cron, timezone }) => ({ prompt, cron, timezone })),
					watches: board
						.templateParts(template.id, template.by)
						.watches.map(({ prompt, phrase }) => ({ prompt, phrase })),
				}))
			}),
		BotWatches: ({ bot }, { headers }) =>
			read("BotWatches", headers, (actor) => board.watches.of(bot, actor.for ?? actor.by)),
		BotWatchAdd: ({ watch }, { headers }) =>
			change("BotWatchAdd", headers, (actor) => board.watches.add(watch, actor)),
		BotWatchAddress: ({ id }, { headers }) =>
			Effect.flatMap(newHookSecret, ({ secret, digest }) =>
				change("BotWatchAddress", headers, (actor) => {
					board.watches.makeAddress(id, digest, actor)
					return { path: automationHookPath(id, secret) }
				}),
			),
		BotWatchRunsIn: ({ id, runsIn }, { headers }) =>
			change("BotWatchRunsIn", headers, (actor) => board.watches.runsIn(id, runsIn, actor)),
		BotWatchPause: ({ id, paused }, { headers }) =>
			change("BotWatchPause", headers, (actor) => board.watches.pause(id, paused, actor)),
		BotWatchRemove: ({ id }, { headers }) =>
			change("BotWatchRemove", headers, (actor) => board.watches.remove(id, actor)),
		BotTaskRemove: ({ id }, { headers }) =>
			change("BotTaskRemove", headers, (actor) => board.tasks.remove(id, actor)),
		BotChatEdit: ({ id, field, was, to, key }, { headers }) =>
			change("BotChatEdit", headers, (actor) => board.editChat(id, field, was, to, actor, key)),
		BotChatSeen: ({ id, at }, { headers }) =>
			change("BotChatSeen", headers, (actor) => board.hosted.seen(id, at, actor)),
		BotsMuted: (_, { headers }) =>
			read("BotsMuted", headers, (actor) => board.hosted.muted(actor.for ?? actor.by)),
		BotMute: ({ id, on }, { headers }) =>
			change("BotMute", headers, (actor) => board.hosted.mute(id, on, actor)),
		BotChatRetry: ({ id }, { headers }) =>
			change("BotChatRetry", headers, (actor) => board.hosted.retryChat(id, actor)),

		IssueList: ({ filter, order, group, after, take }, { headers }) =>
			read("IssueList", headers, () =>
				board.issues.list(filter, {
					take,
					...(order === undefined ? {} : { order }),
					...(group === undefined ? {} : { group }),
					...(after === undefined ? {} : { after }),
				}),
			),
		IssuePlace: ({ number, filter, order, group, columns }, { headers }) =>
			read("IssuePlace", headers, () =>
				board.issues.place(number, filter, {
					...(order === undefined ? {} : { order }),
					...(group === undefined ? {} : { group }),
					...(columns === undefined ? {} : { columns }),
				}),
			),
		IssueCounts: ({ filter }, { headers }) =>
			read("IssueCounts", headers, () => board.issues.counts(filter)),
		IssueDelegation: ({ id }, { headers }) =>
			read("IssueDelegation", headers, () => board.delegations.stateOf(id)),
		IssueGet: ({ number }, { headers }) =>
			read("IssueGet", headers, () => {
				const issue = found(board.issues.byNumber(number))
				const original = issue.original === null ? undefined : board.issues.get(issue.original)
				const parent = issue.parent === null ? undefined : board.issues.get(issue.parent)
				return {
					issue,
					history: board.activity("issue", issue.id),
					outside: board.outside("issue", issue.id).filter((field) => field !== "archived"),
					original:
						original === undefined
							? null
							: { id: original.id, number: original.number, title: original.title },
					duplicates: board.issues.duplicatesOf(issue.id),
					parent:
						parent === undefined
							? null
							: { id: parent.id, number: parent.number, title: parent.title },
					subIssues: board.issues.subIssuesOf(issue.id),
					links: board.links.of("issue", issue.id),
					pullRequests: board.pullRequests.fixing(issue.id),
					repeats: board.repeats.of(issue.id),
				}
			}),
		IssueFile: ({ issue, key }, { headers }) =>
			change("IssueFile", headers, (actor) => board.issues.file(issue, actor, key)),
		IssueReorder: ({ id, before }, { headers }) =>
			change("IssueReorder", headers, () => board.issues.reorder(id, before)),
		IssueCopy: ({ from, id, key }, { headers }) =>
			change("IssueCopy", headers, (actor) => board.issues.copy(from, id, actor, key)),
		IssueImport: ({ issue, key }, { headers }) =>
			change("IssueImport", headers, (actor) => {
				personOnly("ImportIssue", actor)
				return board.issues.import(issue, { ...actor, door: "import" }, key)
			}),
		IssueEdit: ({ id, field, was, to, key }, { headers }) =>
			change("IssueEdit", headers, (actor) => board.issues.edit(id, field, was, to, actor, key)),

		ProjectList: ({ filter, after, take }, { headers }) =>
			read("ProjectList", headers, () =>
				board.projects.list(filter, { take, ...(after === undefined ? {} : { after }) }),
			),
		ProjectGet: ({ id }, { headers }) =>
			read("ProjectGet", headers, () => {
				const project = found(board.projects.get(id))
				return {
					project,
					history: board.activity("project", id),
					outside: board.outside("project", id).filter((field) => field !== "archived"),
					links: board.links.of("project", id),
					...(project.repo === null ? {} : { hook: board.hookEvents.of(project.repo) }),
				}
			}),
		ProjectCreate: ({ project, key }, { headers }) =>
			change("ProjectCreate", headers, (actor) => board.projects.create(project, actor, key)),
		ProjectEdit: ({ id, field, was, to, key }, { headers }) =>
			change("ProjectEdit", headers, (actor) =>
				board.projects.edit(id, field, was, to, actor, key),
			),
		IssuePurge: ({ id, key }, { headers }) =>
			change("IssuePurge", headers, (actor) => board.issues.purge(id, actor, key)),
		ProjectPurge: ({ id, key }, { headers }) =>
			change("ProjectPurge", headers, (actor) => board.projects.purge(id, actor, key)),

		DocList: ({ filter }, { headers }) => read("DocList", headers, () => board.docs.list(filter)),
		DocGet: ({ id }, { headers }) =>
			read("DocGet", headers, (actor) => ({
				doc: found(board.docs.get(id)),
				under: underOf(found(board.docs.get(id)).home),
				history: board.activity("doc", id),
				outside: [
					...board.outside("doc", id).filter((field) => field !== "archived" && field !== "body"),
					// a bot's memory is its own words to everyone else, as an untrusted bot's are
					...(board.outside("doc", id).includes("body") || board.docs.bornOutside(id, actor.by)
						? ["body"]
						: []),
				],
				versions: board.docs.versions(id),
			})),
		DocVersionGet: ({ id, digest }, { headers }) =>
			read("DocVersionGet", headers, () => found(board.docs.version(id, digest))),
		DocMentionedIn: ({ id }, { headers }) =>
			read("DocMentionedIn", headers, (actor) => {
				found(board.docs.get(id))
				return board.mentionsOfDoc(id, board.readerOf(actor))
			}),
		DocEdits: ({ id }, { headers }) =>
			read("DocEdits", headers, () => {
				found(board.docs.get(id))
				return board.docs.edits(id)
			}),
		DocCreate: ({ doc, key }, { headers }) =>
			change("DocCreate", headers, (actor) => board.docs.create(doc, actor, key)),
		DocEdit: ({ id, field, was, to, key }, { headers }) =>
			change("DocEdit", headers, (actor) => board.docs.edit(id, field, was, to, actor, key)),
		DocSave: ({ id, was, text, key, back }, { headers }) =>
			change("DocSave", headers, (actor) =>
				board.docs.save(id, was, text, actor, key, back === true),
			),
		DocBodyEdit: ({ id, since, ops, key }, { headers }) =>
			change("DocBodyEdit", headers, (actor) => board.docs.editBody(id, since, ops, actor, key)),
		DocSuggestions: ({ doc }, { headers }) =>
			read("DocSuggestions", headers, () => board.suggestions.forDoc(doc)),
		DocSuggest: ({ id, doc, summary, edits }, { headers }) =>
			change("DocSuggest", headers, (actor) =>
				board.suggestions.suggest({ id, doc, summary, edits }, actor),
			),
		SuggestionWithdraw: ({ suggestion }, { headers }) =>
			change("SuggestionWithdraw", headers, (actor) =>
				board.suggestions.withdraw(suggestion, actor),
			),
		HunkAccept: ({ suggestion, i, force, key }, { headers }) =>
			change("HunkAccept", headers, (actor) =>
				board.suggestions.accept(suggestion, i, force === true, actor, key),
			),
		HunkReject: ({ suggestion, i }, { headers }) =>
			change("HunkReject", headers, (actor) => board.suggestions.reject(suggestion, i, actor)),
		DesignEdit: ({ id, since, ops }, { headers }) =>
			ops.length === 0
				? read("DesignEdit", headers, (actor) => board.designs.edit(id, since, ops, actor))
				: change("DesignEdit", headers, (actor) => board.designs.edit(id, since, ops, actor)),
		DesignPaste: ({ id, home, html, key }, { headers }) =>
			change("DesignPaste", headers, (actor) => board.designs.paste(id, home, html, actor, key)),
		DesignVersions: ({ id }, { headers }) =>
			read("DesignVersions", headers, () => board.designs.history(id)),
		DesignAgentEdits: ({ id }, { headers }) =>
			read("DesignAgentEdits", headers, (actor) =>
				board.designs.agentEdits(id, actor.for ?? actor.by),
			),
		DesignAgentEditsSeen: ({ id, at }, { headers }) =>
			change("DesignAgentEditsSeen", headers, (actor) =>
				board.designs.agentEditsSeen(id, at, actor),
			),
		DesignRestore: ({ id, mark, key }, { headers }) =>
			change("DesignRestore", headers, (actor) => board.designs.restore(id, mark, actor, key)),
		WhiteboardGet: ({ id, since }, { headers }) =>
			read("WhiteboardGet", headers, () => board.whiteboards.read(id, since)),
		WhiteboardChange: ({ id, changes, key }, { headers }) =>
			change("WhiteboardChange", headers, (actor) =>
				board.whiteboards.change(id, changes, actor, key),
			),
		WhiteboardItems: (_, { headers }) =>
			read("WhiteboardItems", headers, () => board.whiteboardItems.list()),
		WhiteboardItemAdd: ({ item }, { headers }) =>
			change("WhiteboardItemAdd", headers, (actor) => board.whiteboardItems.add(item, actor)),
		WhiteboardItemRename: ({ id, name }, { headers }) =>
			change("WhiteboardItemRename", headers, (actor) =>
				board.whiteboardItems.rename(id, name, actor),
			),
		WhiteboardItemArchive: ({ id, archived }, { headers }) =>
			change("WhiteboardItemArchive", headers, (actor) =>
				board.whiteboardItems.archive(id, archived, actor),
			),
		DocPurge: ({ id, key }, { headers }) =>
			change("DocPurge", headers, (actor) => board.docs.purge(id, actor, key)),
		DocDiscard: ({ id, key }, { headers }) =>
			change("DocDiscard", headers, (actor) => board.docs.discard(id, actor, key)),
		TableDiscard: ({ id, key }, { headers }) =>
			change("TableDiscard", headers, (actor) => board.tables.discard(id, actor, key)),

		BackupTake: (_, { headers }) =>
			read("BackupTake", headers, (actor) => {
				personOnly("TakeBackup", actor)
				// a person's own copy: the direct conversations they are not in are left out
				return board.backup(actor.by)
			}),
		// Whoever the gate lets in may fill an empty workspace: there is no member yet to ask.
		BackupRestore: ({ backup }, { headers }) =>
			Effect.andThen(
				signedIn(headers),
				asking(() => board.restore(backup)),
			),
		CodeList: ({ filter, after, take }, { headers }) =>
			read("CodeList", headers, (actor) => {
				const page = board.code.list(
					filter.everyone === true ? null : (actor.for ?? actor.by),
					filter,
					{ take, ...(after === undefined ? {} : { after }) },
					actor.at,
				)
				const others = board.codeTerminals.counts(page.entries.map(({ id }) => id))
				return {
					...page,
					entries: page.entries.map((session) => {
						const otherTerminals = others.get(session.id)
						return {
							...board.code.asksTo(session, actor),
							...(otherTerminals === undefined ? {} : { otherTerminals }),
						}
					}),
				}
			}),
		CodeGet: ({ id }, { headers }) =>
			read("CodeGet", headers, (actor) => {
				const session = found(board.code.get(id))
				const worksOn = session.issue === null ? undefined : board.issues.get(session.issue)
				return {
					session: board.code.asksTo(session, actor),
					history: board.history("code_session", id),
					work: board.code.work(id),
					shown: board.code.shown(id),
					cost: board.costs.of(id),
					terminals: board.codeTerminals.of(id),
					...(session.machine === null ? {} : { carry: board.codeCarry.shown(id, actor) }),
					asked: door.asked(session.askedIn),
					discussed: board.messages.naming(`/code/${id}`, 20, board.readerOf(actor)),
					issue:
						worksOn === undefined
							? null
							: { id: worksOn.id, number: worksOn.number, title: worksOn.title },
					pullRequests: board.pullRequests.ofSession(id),
					waitsForSlot: board.code.waitsForSlot(id, actor.at),
					// what it was sent from its pull request is from outside too
					outside: [
						...board.outside("code_session", id),
						...(board.pullComments.reached(id) ? ["pull_request"] : []),
					],
				}
			}),
		CodeNotes: ({ session }, { headers }) =>
			read("CodeNotes", headers, (actor) => ({
				...board.codeComments.of(session, actor),
				reviews: board.codeReviews.of(session),
			})),
		CodeReviewAsk: ({ session, review, key }, { headers }) =>
			Effect.andThen(
				hosting(headers),
				change("CodeReviewAsk", headers, (actor) =>
					board.codeReviews.ask(session, review, actor, key),
				),
			),
		CodePullComments: ({ session }, { headers }) =>
			read("CodePullComments", headers, (actor) => board.pullComments.of(session, actor.at)),
		CodeCommentAdd: ({ comment, key }, { headers }) =>
			change("CodeCommentAdd", headers, (actor) => board.codeComments.add(comment, actor, key)),
		CodeCommentEdit: ({ id, field, was, to, key }, { headers }) =>
			change("CodeCommentEdit", headers, (actor) =>
				board.codeComments.edit(id, field, was, to, actor, key),
			),
		CodeViewed: ({ session, path, mark }, { headers }) =>
			change("CodeViewed", headers, (actor) =>
				board.codeComments.viewed(session, path, mark, actor),
			),
		CodeReviews: (_, { headers }) =>
			read("CodeReviews", headers, () => ({
				open: board.pullRequests.open(),
				seen: board.pullRequests.told(),
			})),
		CodeStart: ({ session, key, askedIn }, { headers }) =>
			change("CodeStart", headers, (actor) => {
				// started from a message: one that still stands, as the board has it, not as the caller says
				if (askedIn !== undefined) {
					startable(askedIn, actor)
				}
				return board.code.start(session, actor, key, askedIn ?? null)
			}),
		CodeHost: ({ session, key, askedIn }, { headers }) =>
			Effect.andThen(
				hosting(headers),
				change("CodeHost", headers, (actor) => {
					if (askedIn !== undefined) {
						startable(askedIn, actor)
					}
					return board.code.host(session, actor, key, askedIn ?? null)
				}),
			),
		CodeRetry: ({ id, key }, { headers }) =>
			Effect.andThen(
				hosting(headers),
				change("CodeRetry", headers, (actor) => board.code.retry(id, actor, key)),
			),
		CodeTerminal: ({ id }, { headers }) =>
			read("CodeTerminal", headers, (actor) => board.code.terminalOf(id, actor)),
		CodeEdit: ({ id, field, was, to, key }, { headers }) =>
			change("CodeEdit", headers, (actor) => board.code.edit(id, field, was, to, actor, key)),

		Search: ({ text, take, channel }, { headers }) =>
			read("Search", headers, (actor) => board.search(text, take, board.readerOf(actor), channel)),
		Refusals: ({ take }, { headers }) => read("Refusals", headers, () => board.refusals.list(take)),
		BotSet: ({ id, choice, to }, { headers }) =>
			change("BotSet", headers, (actor) => board.bots.set(id, choice, to, actor)),
		Approvals: (_, { headers }) => read("Approvals", headers, (actor) => door.inbox(actor)),
		ApprovalsPast: ({ take }, { headers }) =>
			read("ApprovalsPast", headers, (actor) =>
				board.approvals.list(actor.at, take).filter((approval) => personsOwn(approval, actor)),
			),
		ApprovalAnswer: ({ id, yes }, { headers }) =>
			change("ApprovalAnswer", headers, (actor) => door.answer(id, yes, actor)),
		Sessions: ({ take }, { headers }) => read("Sessions", headers, () => board.sessions.list(take)),
		SessionChanges: ({ bot, day }, { headers }) =>
			read("SessionChanges", headers, () => board.sessions.changes(bot, day)),
		BotTimeline: ({ asked }, { headers }) =>
			read("BotTimeline", headers, (actor) => board.timeline.of(asked, actor)),
		SessionUndo: ({ bot, day, key }, { headers }) =>
			change("SessionUndo", headers, (actor) => board.sessions.undo(bot, day, actor, key)),
		SessionUndoPlan: ({ bot, day }, { headers }) =>
			read("SessionUndoPlan", headers, (actor) => board.sessions.plan(bot, day, actor)),
		SessionReview: ({ bot, day, on }, { headers }) =>
			change("SessionReview", headers, (actor) => board.sessions.review(bot, day, on, actor)),
		Channels: ({ archived }, { headers }) =>
			read("Channels", headers, (actor) =>
				board.channels.list(board.readerOf(actor), archived === true),
			),
		ProjectThreads: (_, { headers }) =>
			read("ProjectThreads", headers, () => board.messages.projectThreads()),
		ChannelGet: ({ id }, { headers }) =>
			read("ChannelGet", headers, (actor) => ({
				channel: board.channels.readableBy(id, board.readerOf(actor)),
				history: board.history("channel", id),
			})),
		DirectStart: ({ direct, key }, { headers }) =>
			change("DirectStart", headers, (actor) => board.channels.start(direct, actor, key)),
		ChannelCreate: ({ channel, key }, { headers }) =>
			change("ChannelCreate", headers, (actor) => board.channels.create(channel, actor, key)),
		// from before every channel was open: refused in words, never made open in its stead
		PrivateChannelCreate: (_, { headers }) =>
			change("PrivateChannelCreate", headers, (actor) => board.channels.refusePrivate(actor)),
		// every channel is open: answered in words, for a page or an agent from before
		ChannelMemberAdd: ({ id, person, key }, { headers }) =>
			change("ChannelMemberAdd", headers, (actor) =>
				board.channels.addMember(id, person, actor, key ?? ""),
			),
		ChannelLeave: ({ id, key }, { headers }) =>
			change("ChannelLeave", headers, (actor) => board.channels.leave(id, actor, key ?? "")),
		Connections: ({ owner }, { headers }) =>
			read("Connections", headers, () => board.connections.list(owner)),
		ConnectionGet: ({ id }, { headers }) =>
			read("ConnectionGet", headers, () => {
				const found = board.connections.get(id)
				if (found === undefined) {
					throw refusal("NotFound", "There's no such connection.")
				}
				return found
			}),
		ConnectionStart: ({ connection, key }, { headers }) =>
			change("ConnectionStart", headers, (actor) =>
				board.connections.start(connection, actor, key),
			),
		ConnectionConfirm: ({ id, was, tools, key }, { headers }) =>
			change("ConnectionConfirm", headers, (actor) =>
				board.connections.confirm(id, was, tools, actor, key),
			),
		ConnectionToolName: ({ id, tool, key }, { headers }) =>
			Effect.flatMap(
				read("ConnectionToolName", headers, (actor) =>
					board.connections.toolToName(id, tool, actor),
				),
				(found) =>
					Effect.flatMap(checkTool(found, tool), (problem) =>
						problem === null
							? change("ConnectionToolName", headers, (actor) =>
									board.connections.nameTool(id, tool, actor, key),
								)
							: Effect.fail(refusal("BadInput", problem)),
					),
			),
		ConnectionBringsOutside: ({ id, was, to, key }, { headers }) =>
			change("ConnectionBringsOutside", headers, (actor) =>
				board.connections.bringsOutside(id, was, to, actor, key),
			),
		ToolPolicySet: ({ connection, tool, was, to, key }, { headers }) =>
			change("ToolPolicySet", headers, (actor) =>
				board.connections.setPolicy(connection, tool, was, to, actor, key),
			),
		ConnectionReconnect: ({ id, key }, { headers }) =>
			change("ConnectionReconnect", headers, (actor) =>
				board.connections.reconnect(id, actor, key),
			),
		StandingList: ({ connection }, { headers }) =>
			read("StandingList", headers, () => board.standing.list(connection)),
		StandingGrant: ({ standing, key }, { headers }) =>
			change("StandingGrant", headers, (actor) => board.standing.grant(standing, actor, key)),
		StandingRevoke: ({ id, key }, { headers }) =>
			change("StandingRevoke", headers, (actor) => board.standing.revoke(id, actor, key)),
		ConnectionDisconnect: ({ id, key }, { headers }) =>
			change("ConnectionDisconnect", headers, (actor) =>
				board.connections.disconnect(id, actor, key),
			),
		ChannelEdit: ({ id, field, was, to, key }, { headers }) =>
			change("ChannelEdit", headers, (actor) =>
				board.channels.edit(id, field, was, to, actor, key),
			),
		Labels: ({ archived }, { headers }) =>
			read("Labels", headers, () => board.labels.list(archived === true)),
		LabelCreate: ({ label, key }, { headers }) =>
			change("LabelCreate", headers, (actor) => board.labels.create(label, actor, key)),
		LabelEdit: ({ id, field, was, to, key }, { headers }) =>
			change("LabelEdit", headers, (actor) => board.labels.edit(id, field, was, to, actor, key)),
		Milestones: ({ project }, { headers }) =>
			read("Milestones", headers, () => board.milestones.of(project ?? null)),
		MilestoneCreate: ({ milestone, key }, { headers }) =>
			change("MilestoneCreate", headers, (actor) => board.milestones.create(milestone, actor, key)),
		MilestoneEdit: ({ id, field, was, to, key }, { headers }) =>
			change("MilestoneEdit", headers, (actor) =>
				board.milestones.edit(id, field, was, to, actor, key),
			),
		ChannelPurge: ({ id, key }, { headers }) =>
			change("ChannelPurge", headers, (actor) => board.channels.purge(id, actor, key)),
		ChannelMute: ({ id, on }, { headers }) =>
			change("ChannelMute", headers, (actor) => board.channels.mute(id, on, actor)),
		ThreadsMine: (_, { headers }) =>
			read("ThreadsMine", headers, (actor) => board.channels.threads(board.readerOf(actor))),
		ThreadReplySeen: ({ top }, { headers }) =>
			change("ThreadReplySeen", headers, (actor) => {
				inReach("message", top, actor)
				return board.channels.threadSeen(top, actor)
			}),
		ProjectChannels: ({ project }, { headers }) =>
			read("ProjectChannels", headers, (actor) =>
				board.channels.of(project, board.readerOf(actor)),
			),
		Stars: (_, { headers }) =>
			read("Stars", headers, (actor) => board.stars.of(actor.for ?? actor.by)),
		Views: (_, { headers }) =>
			read("Views", headers, (actor) => board.views.of(actor.for ?? actor.by)),
		ViewSave: ({ view }, { headers }) =>
			change("ViewSave", headers, (actor) => board.views.save(view, actor)),
		ViewRename: ({ id, name }, { headers }) =>
			change("ViewRename", headers, (actor) => board.views.rename(id, name, actor)),
		ViewDelete: ({ id }, { headers }) =>
			change("ViewDelete", headers, (actor) => board.views.remove(id, actor)),
		ViewShare: ({ id, shared }, { headers }) =>
			change("ViewShare", headers, (actor) => board.views.share(id, shared, actor)),
		ViewEdit: ({ id, field, was, now, key }, { headers }) =>
			change("ViewEdit", headers, (actor) => board.views.change(id, field, was, now, actor, key)),
		ErrorList: ({ state }, { headers }) =>
			read("ErrorList", headers, (actor) => board.errors.list(state, actor.at)),
		ErrorGet: ({ id }, { headers }) =>
			read("ErrorGet", headers, (actor) => {
				const group = board.errors.get(id)
				if (group === undefined) {
					throw refusal("NotFound")
				}
				const issue = group.issue === null ? undefined : board.issues.get(group.issue)
				return {
					group,
					samples: board.errors.samples(id),
					counts: board.errors.counts(id, actor.at).map((each) => ({
						...each,
						deploy: board.deploys.ofVersion(group.source, each.release)?.number ?? null,
					})),
					issue:
						issue === undefined || issue.archived
							? null
							: { number: issue.number, title: issue.title, status: issue.status },
				}
			}),
		DashboardList: ({ archived }, { headers }) =>
			read("DashboardList", headers, () => board.dashboards.list(archived === true)),
		DashboardGet: ({ id }, { headers }) =>
			read("DashboardGet", headers, (actor) => {
				const dashboard = found(board.dashboards.get(id))
				return {
					dashboard,
					charts: board.dashboards.answered(dashboard, actor.at),
					history: board.history("dashboard", id),
				}
			}),
		DashboardCreate: ({ dashboard, key }, { headers }) =>
			change("DashboardCreate", headers, (actor) => board.dashboards.create(dashboard, actor, key)),
		DashboardEdit: ({ id, field, was, to, key }, { headers }) =>
			change("DashboardEdit", headers, (actor) =>
				board.dashboards.edit(id, field, was, to, actor, key),
			),
		AutomationList: ({ archived }, { headers }) =>
			read("AutomationList", headers, () => board.automations.list(archived === true)),
		AutomationGlances: ({ archived }, { headers }) =>
			read("AutomationGlances", headers, (actor) =>
				board.automations.glances(actor.at, archived === true),
			),
		AutomationGet: ({ id }, { headers }) =>
			read("AutomationGet", headers, (actor) => {
				const automation = found(board.automations.get(id))
				const latest = board.automations.version(id, automation.latest)
				return {
					automation,
					versions: board.automations.versions(id).slice(0, 20),
					outward: latest === undefined ? [] : outwardOf(latest.definition),
					policies: board.automations.policies(id),
					history: board.history("automation", id),
					runs: board.automations.runs(id, 20),
					// those that started no run: one that did is among the runs
					triggers: board.automations
						.triggers(id)
						.filter(({ outcome }) => outcome !== "admitted")
						.slice(0, 20),
					queueMatching: board.automations.queueMatching(id, automation.latest, actor.at),
					offWhy: board.automations.offWhy(id),
					remadeAt: board.automations.remadeAt(id),
					runsAs: board.automations.runsAs(automation),
					spentMonth: board.automations.spentMonth(id, actor.at),
				}
			}),
		AutomationCreate: ({ automation, key }, { headers }) =>
			change("AutomationCreate", headers, (actor) =>
				board.automations.create(automation, actor, key),
			),
		AutomationEdit: ({ id, field, was, to, key }, { headers }) =>
			change("AutomationEdit", headers, (actor) =>
				board.automations.edit(id, field, was, to, actor, key),
			),
		AutomationSaveDraft: ({ id, was, definition, key }, { headers }) =>
			change("AutomationSaveDraft", headers, (actor) =>
				board.automations.saveDraft(id, was, definition, actor, key),
			),
		AutomationTurnOn: ({ id, was, digest, policies, key, backlog }, { headers }) =>
			change("AutomationTurnOn", headers, (actor) =>
				board.automations.turnOn(id, was, digest, policies, actor, key, backlog),
			),
		AutomationTurnOff: ({ id, key }, { headers }) =>
			change("AutomationTurnOff", headers, (actor) => board.automations.turnOff(id, actor, key)),
		AutomationsPaused: (_, { headers }) =>
			read("AutomationsPaused", headers, () => board.automations.pausing()),
		AutomationsPause: ({ paused, key }, { headers }) =>
			change("AutomationsPause", headers, (actor) => ({
				paused: board.automations.pause(paused, actor, key),
			})),
		BuiltInRules: (_, { headers }) => read("BuiltInRules", headers, () => board.rules.shown()),
		TriageRules: (_, { headers }) =>
			read("TriageRules", headers, (actor) => board.triage.shown(actor.at)),
		TriageRuleAdd: ({ rule, key }, { headers }) =>
			change("TriageRuleAdd", headers, (actor) => board.triage.add(rule, actor, key)),
		TriageRulesArrange: ({ rules, key }, { headers }) =>
			change("TriageRulesArrange", headers, (actor) => board.triage.arrange(rules, actor, key)),
		TriageRuleRemove: ({ automation, key }, { headers }) =>
			change("TriageRuleRemove", headers, (actor) => board.triage.remove(automation, actor, key)),
		TriageTurns: ({ people, key }, { headers }) =>
			change("TriageTurns", headers, (actor) => board.triage.takeTurns(people, actor, key)),
		BuiltInRuleSet: ({ rule, project, does, key }, { headers }) =>
			change("BuiltInRuleSet", headers, (actor) =>
				board.rules.set(rule, project, does, actor, key),
			),
		StaleRules: (_, { headers }) => read("StaleRules", headers, () => board.stale.shown()),
		StaleRuleCount: ({ rule, project, does }, { headers }) =>
			read("StaleRuleCount", headers, (actor) => board.stale.count(rule, project, does, actor.at)),
		StaleRuleSet: ({ rule, project, does, key }, { headers }) =>
			change("StaleRuleSet", headers, (actor) => board.stale.set(rule, project, does, actor, key)),
		Slas: (_, { headers }) => read("Slas", headers, () => board.slas.shown()),
		SlaKeep: ({ sla, key }, { headers }) =>
			change("SlaKeep", headers, (actor) => board.slas.keep(sla, actor, key)),
		SlaDrop: ({ id, key }, { headers }) =>
			change("SlaDrop", headers, (actor) => board.slas.drop(id, actor, key)),
		AutomationHookMake: ({ id, key, by }, { headers }) =>
			Effect.flatMap(by === "email" ? newMailSecret : newHookSecret, ({ secret, digest }) =>
				change("AutomationHookMake", headers, (actor) => {
					const made = board.automations.makeHook(id, digest, actor, key)
					return {
						path: made && by !== "email" ? automationHookPath(id, secret) : null,
						secret: made && by === "email" ? secret : null,
					}
				}),
			),
		AutomationSecretList: (_, { headers }) =>
			read("AutomationSecretList", headers, (actor) => board.secrets.list(actor)),
		SecretAsks: ({ bot }, { headers }) =>
			read("SecretAsks", headers, (actor) => board.secretAsks.of(bot, actor)),
		SecretAskDecline: ({ id }, { headers }) =>
			change("SecretAskDecline", headers, (actor) => board.secretAsks.declined(id, actor)),
		AutomationSecretRemove: ({ name }, { headers }) =>
			change("AutomationSecretRemove", headers, (actor) => ({
				name: board.secrets.remove(name, actor),
			})),
		AutomationRunRetry: ({ was, key }, { headers }) =>
			change("AutomationRunRetry", headers, (actor) => ({
				run: board.automations.retry(was, actor, key),
			})),
		AutomationRunGet: ({ run }, { headers }) =>
			read("AutomationRunGet", headers, (actor) => board.automations.runRead(run, actor)),
		AutomationRunAgain: ({ was, input, key }, { headers }) =>
			change("AutomationRunAgain", headers, (actor) =>
				board.automations.runAgain(was, actor, key, input),
			),
		AutomationRunList: ({ filter, take, after }, { headers }) =>
			read("AutomationRunList", headers, (actor) =>
				board.automations.runsListed(filter, { take, after }, actor),
			),
		AutomationRunsWaiting: (_, { headers }) =>
			read("AutomationRunsWaiting", headers, (actor) => ({
				count: board.automations.runsWaiting(actor),
			})),
		AutomationRunsListed: (_, { headers }) =>
			read(
				"AutomationRunsListed",
				headers,
				(actor) => board.automations.runsListed({}, { take: RUNS_AT_ONCE }, actor).entries,
			),
		AutomationRunTrace: ({ run: id }, { headers }) =>
			Effect.flatMap(
				read("AutomationRunTrace", headers, (actor) => board.automations.traced(id, actor)),
				(traced) =>
					Effect.map(
						// a run Kira ran itself has its steps in its own table, none on the agent service
						traced.ran !== null || traced.checkfuRun === null
							? Effect.succeed(traced.ran ?? [])
							: stepsOf(traced.checkfuRun),
						(ran) => ({
							steps: withWritten(traced.definition, ran, runInput(traced.run, traced.input)),
							started: startedWith(traced.input),
						}),
					),
			),
		AutomationRunStop: ({ run, key }, { headers }) =>
			change("AutomationRunStop", headers, (actor) => {
				board.automations.stop(run, actor, key)
				return {}
			}),
		IssueRepeat: ({ issue, automation, bot, repeat, key }, { headers }) =>
			change("IssueRepeat", headers, (actor) =>
				board.repeats.start({ issue, automation, bot }, repeat, actor, key),
			),
		AutomationsHere: ({ on, record }, { headers }) =>
			read("AutomationsHere", headers, (actor) => board.automations.onRecord(on, record, actor.at)),
		AutomationRunNow: ({ id, key, dry, version, step, record }, { headers }) =>
			change("AutomationRunNow", headers, (actor) =>
				board.automations.runNow(id, actor, key, {
					...(dry === undefined ? {} : { dry }),
					...(version === undefined ? {} : { version }),
					...(step === undefined ? {} : { step }),
					...(record === undefined ? {} : { record }),
				}),
			),
		QuestionAsk: ({ question }, { headers }) =>
			read("QuestionAsk", headers, (actor) => board.ask(question, actor.at)),
		DeployList: ({ worker }, { headers }) =>
			read("DeployList", headers, () => board.deploys.list(worker)),
		ErrorEdit: ({ id, field, was, to, key }, { headers }) =>
			change("ErrorEdit", headers, (actor) => board.errors.edit(id, field, was, to, actor, key)),
		RowsOpen: (_, { headers }) =>
			read("RowsOpen", headers, (actor) => board.tables.openFor(actor.for ?? actor.by)),
		TableList: ({ project, archived, inDocs }, { headers }) =>
			read("TableList", headers, () =>
				board.tables.list(project, archived === true, inDocs === true),
			),
		TableGet: ({ id }, { headers }) =>
			read("TableGet", headers, () => {
				const found = board.tables.get(id)
				if (found === undefined) {
					throw refusal("NotFound")
				}
				return found
			}),
		TableCreate: ({ table, key }, { headers }) =>
			change("TableCreate", headers, (actor) => board.tables.create(table, actor, key)),
		TableEdit: ({ id, field, was, to, key }, { headers }) =>
			change("TableEdit", headers, (actor) => board.tables.edit(id, field, was, to, actor, key)),
		FieldAdd: ({ table, field, key }, { headers }) =>
			change("FieldAdd", headers, (actor) => board.tables.addField(table, field, actor, key)),
		FieldEdit: ({ table, field, change: what, key }, { headers }) =>
			change("FieldEdit", headers, (actor) =>
				board.tables.editField(table, field, what, actor, key),
			),
		TableViewChange: ({ table, change: what, key }, { headers }) =>
			change("TableViewChange", headers, (actor) =>
				board.tables.changeView(table, what, actor, key),
			),
		RowList: ({ table, after, take, archived }, { headers }) =>
			read("RowList", headers, () =>
				board.tables.rows(table, {
					take,
					...(after === undefined ? {} : { after }),
					...(archived === undefined ? {} : { archived }),
				}),
			),
		RowsMovedSince: ({ table, since }, { headers }) =>
			read("RowsMovedSince", headers, () => board.tables.rowsMoved(table, since)),
		RowCards: ({ ids }, { headers }) => read("RowCards", headers, () => board.tables.cardsOf(ids)),
		RowGet: ({ id }, { headers }) =>
			read("RowGet", headers, () => {
				const row = board.tables.row(id)
				const table = row === undefined ? undefined : board.tables.get(row.table)
				if (row === undefined || table === undefined) {
					throw refusal("NotFound")
				}
				const history = board.history("row", id)
				// its history names what it linked before, too
				const before = history.flatMap((line) =>
					line.field === "cells" ? [cellsOf(line.was), cellsOf(line.now)] : [],
				)
				const links = board.tables.linksIn([row.cells, ...before])
				return { row: { ...row, links }, table, history }
			}),
		RowAdd: ({ row, key }, { headers }) =>
			change("RowAdd", headers, (actor) => board.tables.addRow(row, actor, key)),
		RowCells: ({ id, was, now, key }, { headers }) =>
			change("RowCells", headers, (actor) => board.tables.setCells(id, was, now, actor, key)),
		RowEdit: ({ id, field, was, to, key }, { headers }) =>
			change("RowEdit", headers, (actor) => board.tables.editRow(id, field, was, to, actor, key)),
		StarSet: ({ type, id, on }, { headers }) =>
			change("StarSet", headers, (actor) =>
				on ? board.stars.star(type, id, actor) : board.stars.unstar(type, id, actor),
			),
		Machines: (_, { headers }) =>
			Effect.flatMap(
				read("Machines", headers, (actor) => board.machines.all(actor)),
				(machines) =>
					Effect.map(linesUp(machines.map((each) => each.id)), (up) =>
						machines.map((machine) => ({ ...machine, online: up.has(machine.id) })),
					),
			),
		MachineRename: ({ id, name }, { headers }) =>
			change("MachineRename", headers, (actor) => board.machines.rename(id, name, actor)),
		MachineRevoke: ({ id }, { headers }) =>
			change("MachineRevoke", headers, (actor) => board.machines.revoke(id, actor)),
		NotificationsGet: (_, { headers }) =>
			read("NotificationsGet", headers, (actor) => board.notices.settings(actor.for ?? actor.by)),
		NotificationsSet: (settings, { headers }) =>
			change("NotificationsSet", headers, (actor) => board.notices.setSettings(settings, actor)),
		InboxRead: (_, { headers }) =>
			read("InboxRead", headers, (actor) =>
				board.notices.inbox(actor.for ?? actor.by, board.readerOf(actor)),
			),
		AutomationNoticeMark: ({ id, state }, { headers }) =>
			change("AutomationNoticeMark", headers, (actor) =>
				board.notices.markFromAutomation(id, state, actor),
			),
		NoticeMark: ({ id, state }, { headers }) =>
			change("NoticeMark", headers, (actor) => board.notices.mark(id, state, actor)),
		Following: ({ type, id }, { headers }) =>
			read("Following", headers, (actor) => {
				inReach(type, id, actor)
				return board.notices.following(actor.for ?? actor.by, type, id)
			}),
		ThreadSeen: ({ type, id }, { headers }) =>
			change("ThreadSeen", headers, (actor) => {
				inReach(type, id, actor)
				return board.notices.seen(type, id, actor)
			}),
		FollowSet: ({ type, id, on }, { headers }) =>
			change("FollowSet", headers, (actor) => {
				inReach(type, id, actor)
				return board.notices.follow(type, id, on, actor)
			}),
		LinkSet: ({ link, key }, { headers }) =>
			change("LinkSet", headers, (actor) => board.links.link(link, actor, key)),
		Unlink: ({ link, key }, { headers }) =>
			change("Unlink", headers, (actor) => board.links.unlink(link, actor, key)),
		Attachments: ({ homeType, home }, { headers }) =>
			read("Attachments", headers, (actor) => {
				inReach(homeType, home, actor)
				return board.attachments.of(homeType, home)
			}),
		AttachmentAttach: ({ attachment, key }, { headers }) =>
			change("AttachmentAttach", headers, (actor) =>
				board.attachments.attach(attachment, actor, key),
			),
		AttachmentEdit: ({ id, was, to, key }, { headers }) =>
			change("AttachmentEdit", headers, (actor) => board.attachments.edit(id, was, to, actor, key)),
		Contacts: ({ take }, { headers }) => read("Contacts", headers, () => board.contacts.list(take)),
		ContactMirror: ({ contact, key }, { headers }) =>
			change("ContactMirror", headers, (actor) => board.contacts.mirror(contact, actor, key)),
		ContactEdit: ({ id, was, to, key }, { headers }) =>
			change("ContactEdit", headers, (actor) => board.contacts.edit(id, was, to, actor, key)),
		ContactPurge: ({ id, key }, { headers }) =>
			change("ContactPurge", headers, (actor) => board.contacts.purge(id, actor, key)),
		Files: ({ homeType, home }, { headers }) =>
			read("Files", headers, (actor) => {
				inReach(homeType, home, actor)
				return board.files.of(homeType, home)
			}),
		FileAttach: ({ id, homeType, home, key }, { headers }) =>
			change("FileAttach", headers, (actor) => {
				inReach(homeType, home, actor)
				return board.files.attach(id, homeType, home, actor, key)
			}),
		FileEdit: ({ id, was, to, key }, { headers }) =>
			change("FileEdit", headers, (actor) => {
				const file = board.files.get(id)
				if (file !== undefined && file.homeType !== null && file.home !== null) {
					inReach(file.homeType, file.home, actor)
				}
				return board.files.edit(id, was, to, actor, key)
			}),
		ChannelUnseen: ({ id, message }, { headers }) =>
			change("ChannelUnseen", headers, (actor) => ({
				unread: board.channels.unseenFrom(id, message, actor),
			})),
		ChannelPins: ({ id }, { headers }) =>
			read("ChannelPins", headers, (actor) =>
				board.pins.list(id, board.readerOf(actor)).flatMap((pin) => {
					const said = board.messages.get(pin.message)
					return said === undefined
						? []
						: [
								{
									...pin,
									author: said.author,
									body: said.body,
									said: said.createdAt,
									archived: said.archived,
								},
							]
				}),
			),
		PinSet: ({ message, on, key }, { headers }) =>
			change("PinSet", headers, (actor) => {
				board.pins.set(message, on, actor, key)
				return { pinned: board.pins.pinned(message) }
			}),
		ChannelFiles: ({ id }, { headers }) =>
			read("ChannelFiles", headers, (actor) => {
				inReach("channel", id, actor)
				return board.files.inThread("channel", id).toReversed()
			}),
		Thread: ({ homeType, home }, { headers }) =>
			read("Thread", headers, (actor) => {
				inReach(homeType, home, actor)
				const thread = board.messages.thread(homeType, home)
				const outside = board.outsideAmong(
					"message",
					thread.map((message) => message.id),
				)
				const files = board.files.inThread(homeType, home)
				const emoji = board.emoji.inThread(homeType, home)
				const asked = board.code.askedInThread(homeType, home)
				const pinned = new Set(
					homeType === "channel"
						? board.pins.list(home, board.readerOf(actor)).map((pin) => pin.message)
						: [],
				)
				return thread.map((message) => ({
					...message,
					pinned: pinned.has(message.id),
					sessions: asked.flatMap((each) => (each.message === message.id ? [each.session] : [])),
					outside: outside.has(message.id),
					files: files.filter((file) => file.home === message.id),
					emoji: emoji.flatMap((each) =>
						each.message === message.id ? [{ emoji: each.emoji, members: each.members }] : [],
					),
				}))
			}),
		MessageGet: ({ id }, { headers }) =>
			read("MessageGet", headers, (actor) => ({
				message: (() => {
					inReach("message", id, actor)
					return standingMessage(id)
				})(),
				asked: door.asked(id),
			})),
		MessageImport: ({ message, key }, { headers }) =>
			change("MessageImport", headers, (actor) => {
				personOnly("ImportIssue", actor)
				return board.messages.import(message, { ...actor, door: "import" }, key)
			}),
		EmojiSet: ({ message, emoji, on }, { headers }) =>
			change("EmojiSet", headers, (actor) => {
				inReach("message", message, actor)
				return board.emoji.set(message, emoji, on, actor)
			}),
		MessagePost: ({ message, key }, { headers }) =>
			change("MessagePost", headers, (actor) => board.postMessage(message, actor, key)),
		MessageEdit: ({ id, field, was, to, key }, { headers }) =>
			change("MessageEdit", headers, (actor) =>
				board.messages.edit(id, field, was, to, actor, key),
			),

		GroupUndo: ({ group, key }, { headers }) =>
			change("GroupUndo", headers, (actor) => board.undoGroups.run(group, actor, key)),
		ImportList: (_, { headers }) =>
			read("ImportList", headers, (actor) => {
				personOnly("Import", actor)
				return board.imports.list()
			}),
		ImportConfirm: ({ id, people, ticked }, { headers }) =>
			Effect.tap(
				change("ImportConfirm", headers, (actor) =>
					board.imports.confirm(id, people, ticked, actor),
				),
				() => importMoved(id),
			),
		ImportStop: ({ id }, { headers }) =>
			Effect.tap(
				change("ImportStop", headers, (actor) => board.imports.stop(id, actor)),
				() => importMoved(id),
			),
		GroupChanges: ({ group }, { headers }) =>
			read("GroupChanges", headers, (actor) => board.undoGroups.changes(group, actor)),
		GroupUndoPlan: ({ group }, { headers }) =>
			read("GroupUndoPlan", headers, (actor) => board.undoGroups.plan(group, actor)),
		GoBack: ({ type, id, seq, key }, { headers }) =>
			change("GoBack", headers, (actor) => board.goBack.run(type, id, seq, actor, key)),
		GoBackPlan: ({ type, id, seq }, { headers }) =>
			read("GoBackPlan", headers, (actor) => board.goBack.plan(type, id, seq, actor)),
		Undo: ({ seq, key }, { headers }) =>
			change("Undo", headers, (actor) => board.undo(seq, actor, key)),
		UndoLast: ({ since, inside, key }, { headers }) =>
			change("UndoLast", headers, (actor) => board.undoLast(actor, since, key, inside)),
	})
}

/** The handlers as the layer that serves the Api, made once and given to each group of calls. */
export const served = (build: Effect.Effect<ReturnType<typeof handlers>>) =>
	Layer.unwrap(
		Effect.map(build, (made) =>
			Layer.mergeAll(
				PeopleCalls.toLayer(made),
				AutomationCalls.toLayer(made),
				PageCalls.toLayer(made),
				TalkCalls.toLayer(made),
				WorkCalls.toLayer(made),
			),
		),
	)
