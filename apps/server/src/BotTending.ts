import { DOOR_SETUP } from "./DoorSetup.ts"
import type { Board as TheBoard } from "@kira/board/Board"
import { digestOf, newHookSecret } from "@kira/board/HookSecret"
import { appliedOf } from "@kira/board/HostedBots"
import type { ChatStart, HostedBotWork, KeyWanted, UnstartedChat } from "@kira/board/HostedBots"
import * as Clock from "effect/Clock"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { isAway } from "./HostAway.ts"
import { keptOpening } from "./HostMessages.ts"
import { forgets } from "./Checkfu.ts"
import { bareSystem } from "./CheckfuTools.ts"
import type { BotOnHost, Checkfu } from "./Checkfu.ts"
import { gatherKept, keptToGive } from "./KeptFiles.ts"
import { agentConnections, digestOfConnections } from "./AgentConnections.ts"
import type { SkillOnHost } from "@kira/board/Skills"
import { skillFile } from "./SkillFile.ts"
import { secretsAmong } from "./MachineSecrets.ts"
import { recovering } from "./Recover.ts"
import { Board, Pulse } from "./Services.ts"
import { leavingWith, signInsOf } from "./ToolCredentials.ts"
import type { KeptCredential, SignIn } from "./ToolCredentials.ts"
import { isServerOf, serverNameOf, WORKSPACE } from "@kira/board/Connections"
import type { Connection } from "@kira/board/Connections"
import type { Listed, Refused } from "./McpTools.ts"

/** How many bots, and chats, one look at the board may ask the host about. */
const BOTS_A_TEND = 5
/** How many keys to find, and to remove: fewer, so ones the host keeps refusing leave room for the bots. */
const KEYS_A_TEND = 2

/** How long what a bot's vault holds is believed, unless the bot's row moved (a key was set or taken). */
const KEYS_KEPT = 60_000
/** A server that did not answer a listing is not asked again for this long. */
const UNREACHED_KEPT = 10 * 60_000
/** A yes to a keyless server is looked at again after this long: one that wants a key now is dropped. */
const KEYLESS_AGAIN = 10 * 60_000
/** The most listings asked of servers at once. */
const LISTED_AT_ONCE = 3
/** What a connection says when its server that needed no key now asks for one. */
const KEY_NOW = "It may need a key now: the server asked for one."
/** What a connection says when no key stands for it on the agent service and its server asks for one. */
const KEY_GONE = "No key stands for this server on the agent service, and it asks for one: add one."

/** How long the host may take to make a bot, or start a chat, before it counts as unreachable. */
const ASK_FOR = Duration.seconds(45)

interface HostFailure {
	readonly _tag: string
	readonly message?: string
	readonly status?: number
	readonly unanswered?: true
}

/** Whether the host was only away: what it was asked for is asked again by itself (BotClocks.ts). */
const wasAway = (error: HostFailure): boolean =>
	error._tag === "TimeoutError" ||
	(error._tag === "CheckfuError" &&
		error.status !== undefined &&
		isAway({ status: error.status, ...(error.unanswered ? { unanswered: true } : {}) }))

/** What the host answered, in words its person can read. */
const failureOf = (error: HostFailure) =>
	wasAway(error)
		? "The agent service isn't answering. kira tries again by itself until it does."
		: error._tag === "CheckfuError"
			? `The agent service answered: ${error.message ?? "an error"}`
			: "The agent service couldn't be reached."

/**
 * What the host answers a request it did nothing of. After any other failure a session may be there
 * all the same: a full workspace (429) keeps it, to be asked for again in the same words.
 */
const REFUSED_WHOLE: ReadonlySet<number> = new Set([400, 403, 404, 413, 422])
const madeNothing = (error: { readonly _tag: string; readonly status?: number }) =>
	error.status !== undefined && REFUSED_WHOLE.has(error.status)

/** What a bot, or a teammate's key to one, says when kira can't tell where its door is. */
const NO_DOOR = `${DOOR_SETUP} Once the local door is reachable, select Try again on the existing bot.`

/** What a side question says where it can't be made from its conversation. */
const NO_ASIDES = "The agent service can't answer a side question yet: it needs a newer release."

/** What a side question says whose conversation the host no longer has. */
const ASIDE_OF_GONE =
	"The agent service no longer has this conversation, so there is nothing to ask on the side."

/** The call a host that gives its agents skills answers. */
const SKILL_ROUTE = "/v1/artifacts/{artifact_id}/skill"
/** What a bot with skills says where the host gives its agents none. */
export const NO_SKILLS =
	"This workspace's agent service is too old to give a bot skills. Turn its skills off and try again, or ask whoever runs the workspace to update it."

/** What its person is told when the host's answer could not be kept: a fault of kira's, not the host's. */
export const UNKEPT = "kira couldn't keep what the agent service answered. Try again."

/**
 * A job that died: the host may have done its part while the board threw on keeping it. That
 * is logged, and kept on the row as a failure, so its person sees it and can try again
 * (the host is asked under the same key, so nothing is made twice). Answers whether the row
 * was settled: when even that could not be kept, nothing more is asked of the host now.
 */
const orRecorded =
	(what: string, fail: (why: string, at: number) => void) =>
	(job: Effect.Effect<void>): Effect.Effect<boolean> =>
		job.pipe(
			Effect.as(true),
			Effect.catchCause((cause) =>
				Effect.gen(function* () {
					yield* Effect.logError(what, cause)
					const at = yield* Clock.currentTimeMillis
					return yield* Effect.sync(() => {
						fail(UNKEPT, at)
						return true
					}).pipe(recovering(`${what}, and that could not be kept either`, false))
				}),
			),
		)

/**
 * Keeps the host in step with the bots that live in kira, read after every change like the runs
 * of coding sessions are. A bot that is new is made on the host, with a fresh key for the door that
 * only the host keeps (the board keeps its digest); a bot whose instructions changed has the host
 * told. A chat whose bot is ready has its run started. What the host answers is kept on the bot or
 * the chat; a refusal waits for its person to try again, so a host that is down is not asked on
 * every change.
 */
export const makeBotTending = (
	checkfu:
		| Pick<
				Checkfu,
				| "makeBot"
				| "workspaceVault"
				| "updateBot"
				| "putSkill"
				| "lacksRoute"
				| "startChat"
				| "askAside"
				| "forks"
				| "makeTeammateKey"
				| "dropVault"
				| "removeKey"
				| "revokeChannel"
				| "makeFolder"
				| "dropFolder"
				| "keptOutputs"
				| "keptFiles"
				| "archiveAgent"
				| "archiveAutomation"
				| "credentials"
				| "modelsBeside"
				| "prices"
		  >
		| undefined,
	later: (work: Effect.Effect<void>) => Effect.Effect<void>,
	lists?: ListsTools,
) =>
	Effect.map(Effect.all([Board, Pulse]), ([board, { tell }]) =>
		tending(board, checkfu, later, tell, lists),
	)

/** The tools a server lists, with its words for each, when it is asked with no key: none (undefined) where it wants one or is down. */
type ListsTools = (
	server: string,
) => Effect.Effect<ReadonlyArray<Listed> | "key" | Refused | undefined>

const tending = (
	board: TheBoard,
	checkfu:
		| Pick<
				Checkfu,
				| "makeBot"
				| "workspaceVault"
				| "updateBot"
				| "putSkill"
				| "lacksRoute"
				| "startChat"
				| "askAside"
				| "forks"
				| "makeTeammateKey"
				| "dropVault"
				| "removeKey"
				| "revokeChannel"
				| "makeFolder"
				| "dropFolder"
				| "keptOutputs"
				| "keptFiles"
				| "archiveAgent"
				| "archiveAutomation"
				| "credentials"
				| "modelsBeside"
				| "prices"
		  >
		| undefined,
	later: (work: Effect.Effect<void>) => Effect.Effect<void>,
	after: Effect.Effect<void>,
	lists?: ListsTools,
) => {
	if (checkfu === undefined) {
		return Effect.void
	}
	const busy = new Set<string>()
	/** Whether a bot's vault holds a secret of its own; one the host no longer has holds none. */
	const holdsOwn = (vault: string) =>
		checkfu.credentials(vault).pipe(
			Effect.timeout(ASK_FOR),
			Effect.map((held) => secretsAmong(held, { kira_key: "bot_secret" }).length > 0),
			Effect.catchIf(
				(error) => error._tag === "CheckfuError" && error.status === 404,
				() => Effect.succeed(false),
			),
		)
	/**
	 * A bot as the host is told of it. That it has no secret is never taken from the board alone: a
	 * workspace that was restored or taken back says what it said then, and its vault is as it is now.
	 * One whose vault can't be read is not told, so what it asks before is never loosened on a guess.
	 */
	const onHost = (work: HostedBotWork) =>
		Effect.map(
			work.secrets || work.vault === null ? Effect.succeed(work.secrets) : holdsOwn(work.vault),
			(secrets) => asTold(work, secrets),
		)
	const asTold = (work: HostedBotWork, secrets: boolean): BotOnHost => ({
		kiraId: work.bot.id,
		name: work.bot.name,
		instructions: work.bot.instructions,
		model: work.bot.model,
		effort: work.bot.effort,
		mode: work.bot.mode,
		toolsOff: work.bot.toolsOff,
		sites: work.bot.sites,
		secrets,
		mayManage: work.bot.mayManage,
		// shared, it works in none of them (MachineActs.ts), and a teammate's chat is told of none
		hasFolders: !work.bot.shared && work.bot.machineFolders.length > 0,
		person: board.people.get(work.bot.owner)?.name ?? work.bot.owner,
		again: work.bot.remadeAt,
	})

	/** Has the host hold a skill as it is now: asked only when its words changed since it last did. */
	const keepSkill = (skill: SkillOnHost) =>
		Effect.gen(function* () {
			const file = skillFile(skill)
			const digest = yield* digestOf(
				skill.files.length === 0 ? file : `${file}\n${JSON.stringify(skill.files)}`,
			)
			if (skill.kept?.held === digest) {
				return skill.kept
			}
			const kept = yield* checkfu.putSkill(
				{ id: skill.id, name: skill.name, file, files: board.skills.filesOf(skill.files) },
				digest,
				skill.kept,
			)
			board.skills.held(skill.id, { ...kept, held: digest })
			return kept
		})

	const tendBot = (work: HostedBotWork): Effect.Effect<boolean> =>
		Effect.gen(function* () {
			const id = work.bot.id
			if (work.agent !== null) {
				const agent = work.agent
				const has = board.skills.given(work.bot.skills)
				// an agent service with no skills would leave them out and say nothing: its person is told
				if (has.length > 0 && (yield* checkfu.lacksRoute("GET", SKILL_ROUTE))) {
					const at = yield* Clock.currentTimeMillis
					board.hosted.failed(id, NO_SKILLS, at)
					return
				}
				yield* Effect.forEach(has, keepSkill).pipe(
					Effect.flatMap((skills) =>
						onHost(work).pipe(
							Effect.flatMap((bot) =>
								checkfu.updateBot(agent, { ...bot, skills }).pipe(Effect.timeout(ASK_FOR)),
							),
							// its mode is also what its apps' tools ask before: no chat starts before they say so
							Effect.andThen(
								board.connections.listForBot(id).some((each) => each.state === "working")
									? tellConnections(work)
									: Effect.void,
							),
							Effect.andThen(Clock.currentTimeMillis),
							Effect.andThen((at) =>
								Effect.sync(() => {
									board.hosted.heard(
										id,
										work.asOf,
										// what a conversation already begun cannot be given: its skills, as the host keeps them, its model, and how hard it thinks
										appliedOf(
											skills.map(({ artifact, version }) => `${artifact}@${version}`),
											work.bot.model,
											work.bot.instructions,
											work.bot.effort,
											work.bot.name,
										),
									)
									board.hosted.tryWaiting("all", at)
								}),
							),
						),
					),
					// the host no longer knows its agent: it lets go of what it held there, and the
					// next look makes it again, as new
					Effect.catchIf(
						(error) => forgets(error, [agent]),
						() =>
							Effect.flatMap(Clock.currentTimeMillis, (at) =>
								Effect.sync(() => board.hosted.hostLost(id, agent, at)),
							),
					),
					// nor a skill of it: that is kept there again at the next look, and the bot told then
					Effect.catchIf(
						(error) =>
							forgets(
								error,
								has.flatMap(({ kept }) => kept?.artifact ?? []),
							),
						() =>
							Effect.sync(() => {
								for (const { id: skill } of has) {
									board.skills.forgotten(skill)
								}
							}),
					),
				)
				return
			}
			if (work.door === null) {
				const at = yield* Clock.currentTimeMillis
				board.hosted.failed(id, NO_DOOR, at)
				return
			}
			// 32 random bytes, marked as a bot's key; the board keeps the digest of the key as sent
			const key = `kbt_${(yield* newHookSecret).secret}`
			const keyDigest = yield* digestOf(key)
			const made = yield* checkfu
				.makeBot(asTold(work, work.secrets), work.door, key)
				.pipe(Effect.timeout(ASK_FOR))
			// asked for again after a restore, the host answers with the vault it made the first time
			const secrets = yield* holdsOwn(made.vault)
			const at = yield* Clock.currentTimeMillis
			board.hosted.made(id, { ...made, keyDigest }, at)
			// the host is back, if it was away: what waited for it goes too
			board.hosted.tryWaiting("all", at)
			if (secrets) {
				board.hosted.holdsSecrets(id, true, at)
			}
		}).pipe(
			Effect.catch((error) =>
				Effect.flatMap(Clock.currentTimeMillis, (at) =>
					Effect.sync(() => board.hosted.failed(work.bot.id, failureOf(error), at, wasAway(error))),
				),
			),
			orRecorded("bots: tending a bot died", (why, at) =>
				board.hosted.failed(work.bot.id, why, at),
			),
			Effect.annotateLogs({ bot: work.bot.id }),
			Effect.withSpan("BotTending.tendBot", { attributes: { "kira.bot": work.bot.id } }),
		)

	/**
	 * A teammate's key to a bot its person shares, made like the bot's own: a fresh key in a vault
	 * of the teammate's on the host, its digest on the board. The host is told the key row's life,
	 * which is nothing of the teammate's address: a key asked for again after the last one went is a
	 * new vault, so dropping the old one never takes the new key with it.
	 */
	const makeKey = (wanted: KeyWanted): Effect.Effect<boolean> =>
		Effect.gen(function* () {
			if (wanted.door === null) {
				const at = yield* Clock.currentTimeMillis
				board.hosted.keyFailed(wanted.bot, wanted.person, NO_DOOR, at)
				return
			}
			const key = `kbt_${(yield* newHookSecret).secret}`
			const keyDigest = yield* digestOf(key)
			const vault = yield* checkfu
				.makeTeammateKey(
					{ kiraId: wanted.bot, name: wanted.name },
					wanted.life,
					wanted.door,
					key,
					wanted.vault,
				)
				.pipe(Effect.timeout(ASK_FOR))
			board.hosted.keyMade(wanted.bot, wanted.person, { vault, keyDigest })
			board.hosted.tryWaiting("all", yield* Clock.currentTimeMillis)
		}).pipe(
			Effect.catch((error) =>
				Effect.flatMap(Clock.currentTimeMillis, (at) =>
					Effect.sync(() =>
						board.hosted.keyFailed(wanted.bot, wanted.person, failureOf(error), at, wasAway(error)),
					),
				),
			),
			orRecorded("bots: a teammate's key to a bot died", (why, at) =>
				board.hosted.keyFailed(wanted.bot, wanted.person, why, at),
			),
			Effect.annotateLogs({ bot: wanted.bot }),
			Effect.withSpan("BotTending.makeKey", { attributes: { "kira.bot": wanted.bot } }),
		)

	/** A vault whose key went with what it stood on: deleted on the host, then let go here. */
	const dropVault = (vault: string): Effect.Effect<boolean> =>
		Effect.suspend(() => checkfu.dropVault(vault)).pipe(
			Effect.timeout(ASK_FOR),
			Effect.andThen(Effect.sync(() => board.hosted.vaultDropped(vault))),
			Effect.as(true),
			// the host down: the vault stays queued, and is asked about at the next change
			Effect.catch((error) =>
				Effect.as(
					Effect.logWarning("bots: a vault could not be dropped", { vault, why: failureOf(error) }),
					false,
				),
			),
		)

	/** A key or a sign-in the board let go of: removed on the host, then let go here. */
	const removeKey = (
		key: ReturnType<TheBoard["hostKeys"]["gone"]>[number],
	): Effect.Effect<boolean> =>
		Effect.suspend(() => checkfu.removeKey(key.vault, key.credential)).pipe(
			Effect.timeout(ASK_FOR),
			Effect.andThen(Effect.sync(() => board.hostKeys.removed(key))),
			Effect.as(true),
			// the host down: the key stays queued, as a vault does
			Effect.catch((error) =>
				Effect.as(
					Effect.logWarning("bots: a key could not be removed", { ...key, why: failureOf(error) }),
					false,
				),
			),
		)

	/** What a disconnected connection leaves in its vault: found there, and let go of. */
	const findLeft = (id: string): Effect.Effect<boolean> =>
		Effect.gen(function* () {
			const connection = board.connections.get(id)
			// a bot off the host has no vault: it went whole, or was never made
			const vault =
				connection?.state !== "disconnected"
					? null
					: connection.owner === WORKSPACE
						? board.settings.workspaceVaultId()
						: (board.hosted.onHost(connection.owner)?.vault ?? null)
			if (connection === undefined || vault === null) {
				board.hostKeys.found(id, [])
				return true
			}
			const held = yield* checkfu.credentials(vault).pipe(
				Effect.timeout(ASK_FOR),
				Effect.catchIf(
					(error) => forgets(error, [vault]),
					() => Effect.succeed([]),
				),
			)
			board.hostKeys.found(
				id,
				leavingWith(held, connection, board.connections.list(connection.owner)).map((each) => ({
					vault,
					credential: each.id,
				})),
			)
			return true
		}).pipe(
			// the host down: the connection stays queued, as a vault does
			Effect.catch((error) =>
				Effect.as(
					Effect.logWarning("bots: a connection's keys could not be looked for", {
						connection: id,
						why: failureOf(error),
					}),
					false,
				),
			),
		)

	/** A chat app link whose person does no work here now: revoked on the host, then let go here. */
	const endLink = (
		channel: string,
		links: { readonly revoked: (id: string, at: number) => void },
	): Effect.Effect<boolean> =>
		Effect.suspend(() => checkfu.revokeChannel(channel)).pipe(
			Effect.timeout(ASK_FOR),
			Effect.andThen(Clock.currentTimeMillis),
			Effect.map((at) => links.revoked(channel, at)),
			Effect.as(true),
			// the host down: the link still stands here, and is asked about at the next change
			Effect.catch((error) =>
				Effect.as(
					Effect.logWarning("bots: a chat app link could not be revoked", {
						channel,
						why: failureOf(error),
					}),
					false,
				),
			),
		)

	/** A bot's folder the board let go: deleted on the host, then let go here. */
	const dropFolder = (folder: string): Effect.Effect<boolean> =>
		Effect.suspend(() => checkfu.dropFolder(folder)).pipe(
			Effect.timeout(ASK_FOR),
			Effect.andThen(Effect.sync(() => board.hosted.folderDropped(folder))),
			Effect.as(true),
			// the host down: the folder stays queued, as a vault does
			Effect.catch((error) =>
				Effect.as(
					Effect.logWarning("bots: a bot's folder could not be dropped", {
						folder,
						why: failureOf(error),
					}),
					false,
				),
			),
		)

	/** The agent of a bot deleted for good: archived on the host, then let go here. */
	const archiveAgent = (agent: string): Effect.Effect<boolean> =>
		Effect.suspend(() => checkfu.archiveAgent(agent)).pipe(
			Effect.timeout(ASK_FOR),
			Effect.andThen(Effect.sync(() => board.hosted.agentArchived(agent))),
			Effect.as(true),
			// the host down: the agent stays queued, as a vault does
			Effect.catch((error) =>
				Effect.as(Effect.logWarning(`bots: archiving an agent: ${failureOf(error)}`), false),
			),
		)

	/** What the host kept for a watch on an app, once the watch is gone. */
	const archiveCopy = (copy: string): Effect.Effect<boolean> =>
		Effect.suspend(() => checkfu.archiveAutomation(copy)).pipe(
			Effect.timeout(ASK_FOR),
			Effect.andThen(Effect.sync(() => board.watches.copyDropped(copy))),
			Effect.as(true),
			Effect.catch((error) =>
				Effect.as(Effect.logWarning(`bots: archiving a watch's copy: ${failureOf(error)}`), false),
			),
		)

	/**
	 * What each bot's agent last held of its connections, as a value to tell a change by, of that agent
	 * alone: one made anew holds none of what the one before it was told. Kept here, not stored: after
	 * a restart the agents of bots that have connections are told again, once, and so is one whose last
	 * connection went while nobody told it (`holdsApps`).
	 */
	const pushed = new Map<string, string>()
	/** Whether a bot's agent may hold connections: told of some here, or before a restart, as the board keeps it. */
	const holdsApps = (bot: string) => pushed.has(bot) || board.hosted.appsHeld(bot).length > 0
	/**
	 * What the host held for a bot's connections, read a minute ago at most, unless its row moved since:
	 * its own vault for its own, the workspace's for those of the workspace it takes.
	 */
	interface Vaults {
		readonly own: ReadonlyArray<KeptCredential>
		readonly workspace: ReadonlyArray<KeptCredential>
	}
	const held = new Map<
		string,
		{ readonly asOf: number; readonly at: number; readonly in: Vaults }
	>()
	const EMPTY: Vaults = { own: [], workspace: [] }
	const vaultsWith = (vault: string) =>
		Effect.gen(function* () {
			const shared = board.settings.workspaceVaultId()
			return {
				own: yield* checkfu.credentials(vault),
				workspace: shared === null ? [] : yield* checkfu.credentials(shared),
			}
		}).pipe(Effect.timeout(ASK_FOR))
	const signInsIn = (
		servers: ReadonlyArray<{ readonly name: string }>,
		connections: ReadonlyArray<Connection>,
		vaults: Vaults,
	): ReadonlyArray<SignIn> =>
		signInsOf(board, servers, connections, (owner) =>
			owner === WORKSPACE ? vaults.workspace : vaults.own,
		)

	/**
	 * Servers that answered, with no key, with a tool a person confirmed: by connection id, the address
	 * it was said of. A yes is kept until the connection's address changes, so a server that is down
	 * at a look takes nothing away, and is not asked at every look.
	 */
	const keyless = new Map<string, { readonly server: string; readonly at: number }>()
	/** A server that would not list its tools when connected, kept a minute so it is not asked at every look. */
	const notListed = new Map<string, { readonly server: string; readonly until: number }>()
	/** A no (wants a key, is down, or lists none of what was confirmed), kept a minute so it is not asked at every look. */
	const notKeyless = new Map<
		string,
		{ readonly server: string; readonly confirmed: string; readonly until: number }
	>()

	/** What a server being checked said when asked for its tools with no key: whether its card says more now. */
	const heardOf = (
		connection: Connection,
		said: Effect.Success<ReturnType<ListsTools>>,
		now: number,
	): boolean => {
		if (said !== undefined && said !== "key" && "refused" in said) {
			// the server answered and said no: said as it was, not left to run out of time
			board.connections.refused(
				connection.id,
				`The server refused the check: it answered ${said.refused} when kira asked for its tools. Check its address, then check again.`,
				now,
			)
			notListed.delete(connection.id)
			return true
		}
		if (said === undefined || said === "key" || said.length === 0) {
			notListed.set(connection.id, {
				server: connection.server,
				until: now + (said === undefined ? UNREACHED_KEPT : KEYS_KEPT),
			})
			return false
		}
		notListed.delete(connection.id)
		board.connections.listed(connection.id, said, now)
		return true
	}
	/** Whether a server being checked said a moment ago that it won't list its tools. */
	const saidNo = (connection: Connection, now: number) => {
		const no = notListed.get(connection.id)
		return no !== undefined && no.server === connection.server && now < no.until
	}

	/**
	 * Asks the workspace's servers that no bot takes yet for their tools, as a bot's look does for its own:
	 * else one just connected waits out its check with nobody to ask it. One with a key was asked with it
	 * when it was given (`listSignedIn`).
	 */
	const tendUnlisted = Effect.gen(function* () {
		const now = yield* Clock.currentTimeMillis
		const waiting = board.connections.unlisted().filter((each) => !saidNo(each, now))
		if (lists === undefined || waiting.length === 0) {
			return false
		}
		const vault = board.settings.workspaceVaultId()
		const workspace =
			vault === null ? [] : yield* checkfu.credentials(vault).pipe(Effect.timeout(ASK_FOR))
		const asked = waiting.filter(
			(each) =>
				signInsIn([{ name: serverNameOf(each) }], [each], { own: [], workspace }).length === 0,
		)
		const said = yield* Effect.forEach(asked, (each) => lists(each.server), {
			concurrency: LISTED_AT_ONCE,
		})
		if (asked.map((each, index) => heardOf(each, said[index], now)).includes(true)) {
			yield* after
		}
		return false
	}).pipe(Effect.orElseSucceed(() => false))

	/**
	 * Keeps a bot's agent holding the connections the board has for it: each working one that has a
	 * key on the host, or whose server itself lists a confirmed tool with no key asked for (one that
	 * does neither is left off, and its card says it needs a key), with the tools a person confirmed
	 * and their policies. Asked about the host's keys only for a bot that has a
	 * working connection. Answers whether the agent was told.
	 */
	const tellConnections = (work: HostedBotWork) =>
		Effect.gen(function* () {
			const id = work.bot.id
			if (work.agent === null || work.vault === null || work.door === null) {
				return false
			}
			const agent = work.agent
			const door = work.door
			const all = board.connections.listForBot(id)
			const working = all.filter((each) => each.state === "working")
			// being checked with nothing found yet: a server that needs no key can list its tools itself
			const checking = all.filter((each) => each.state === "checking" && each.foundDigest === null)
			const now = yield* Clock.currentTimeMillis
			const known = held.get(id)
			const vaults =
				working.length === 0 && checking.length === 0
					? EMPTY
					: known !== undefined && known.asOf === work.asOf && now - known.at < KEYS_KEPT
						? known.in
						: yield* vaultsWith(work.vault).pipe(
								Effect.tap((read) =>
									Effect.sync(() => held.set(id, { asOf: work.asOf, at: now, in: read })),
								),
							)
			const keyed = (connection: Connection) =>
				signInsIn([{ name: serverNameOf(connection) }], [connection], vaults).length > 0
			const keyedIds = new Set(working.filter(keyed).map((connection) => connection.id))
			// a server that needs no key has none to find: it is held when it says so itself, and what it lists
			// while it is being checked is held for its person to confirm, none on. One with a key is the
			// agent service's to check, which lists nothing, so a name is typed
			if (lists !== undefined) {
				type Ask = { readonly connection: (typeof all)[number]; readonly again: boolean }
				const asks: Array<Ask> = []
				const confirmedOf = (connection: (typeof all)[number]) =>
					connection.tools.filter((tool) => tool.policy !== "off").map((tool) => tool.name)
				for (const connection of working) {
					if (keyedIds.has(connection.id)) {
						continue
					}
					const yes = keyless.get(connection.id)
					if (yes !== undefined && yes.server === connection.server) {
						keyedIds.add(connection.id)
						// a yes is looked at again now and then: a server that now wants a key is not held
						if (now - yes.at >= KEYLESS_AGAIN) {
							asks.push({ connection, again: true })
						}
						continue
					}
					const no = notKeyless.get(connection.id)
					if (
						no !== undefined &&
						no.server === connection.server &&
						no.confirmed === confirmedOf(connection).join(",") &&
						now < no.until
					) {
						continue
					}
					asks.push({ connection, again: false })
				}
				for (const connection of checking) {
					if (keyed(connection)) {
						continue
					}
					if (saidNo(connection, now)) {
						continue
					}
					asks.push({ connection, again: false })
				}
				// at most three at a time: a server that does not answer takes its whole time
				const heldApps = board.hosted.appsHeld(id)
				const answers = yield* Effect.forEach(asks, (ask) => lists(ask.connection.server), {
					concurrency: LISTED_AT_ONCE,
				})
				let heard = false
				asks.forEach(({ connection, again }, index) => {
					const said = answers[index]
					if (connection.state === "checking") {
						heard = heardOf(connection, said, now) || heard
						return
					}
					// a server that answered and said no is none that could be asked, outside its check
					const answer =
						said === undefined || said === "key" ? said : "refused" in said ? undefined : said
					const until = now + (answer === undefined ? UNREACHED_KEPT : KEYS_KEPT)
					if (again) {
						if (answer === "key") {
							// it asks for a key now: not held on an old yes, and its card says so
							keyless.delete(connection.id)
							keyedIds.delete(connection.id)
							board.connections.broke(connection.id, KEY_NOW, now)
							heard = true
						} else {
							keyless.set(connection.id, { server: connection.server, at: now })
						}
						return
					}
					const confirmed = confirmedOf(connection)
					if (answer === "key") {
						// no key stands for it on the host and the server asks for one: it is not working, and
						// its card says why, rather than Working with nothing handed over
						board.connections.broke(connection.id, KEY_GONE, now)
						heard = true
						return
					}
					const isHeld =
						answer === undefined
							? // down as this server looks for the first time: its agent keeps what it was given
								heldApps.some((name) => isServerOf(connection, name))
							: confirmed.some((name) => answer.some((tool) => tool.name === name))
					if (isHeld) {
						keyless.set(connection.id, { server: connection.server, at: now })
						notKeyless.delete(connection.id)
						keyedIds.add(connection.id)
					} else {
						notKeyless.set(connection.id, {
							server: connection.server,
							confirmed: confirmed.join(","),
							until,
						})
					}
				})
				if (heard) {
					yield* after
				}
			}
			const wanted = agentConnections(working, keyedIds, work.bot.mode)
			const signIns = signInsIn(wanted, working, vaults)
			const heldAs = (value: string) => `${agent} ${value}`
			const digest = heldAs(digestOfConnections(wanted, signIns))
			const last =
				pushed.get(id) ?? (holdsApps(id) ? undefined : heldAs(digestOfConnections([], [])))
			if (last === digest) {
				return false
			}
			const bot = yield* onHost(work)
			yield* checkfu
				.updateBot(agent, bot, { door, connections: wanted, signIns })
				.pipe(Effect.timeout(ASK_FOR))
			pushed.set(id, digest)
			// its conversations hold what they began with: what the agent now holds is theirs to be told
			board.hosted.toolsHeld(
				id,
				wanted.flatMap((app) => app.tools.map((tool) => `mcp__${app.name}__${tool.name}`)),
			)
			return true
		})

	const tendConnections = (work: HostedBotWork): Effect.Effect<boolean> =>
		tellConnections(work).pipe(
			// a host that is down is asked again at the next change: its bot is not failed for it
			Effect.catch((error) =>
				Effect.as(
					Effect.logWarning("bots: a bot's connections could not be told to the host", {
						bot: work.bot.id,
						why: failureOf(error),
					}),
					false,
				),
			),
			Effect.catchCause((cause) =>
				Effect.as(
					Effect.logError("bots: telling a bot its connections died", { bot: work.bot.id }, cause),
					false,
				),
			),
			Effect.withSpan("BotTending.tendConnections", { attributes: { "kira.bot": work.bot.id } }),
		)

	/**
	 * Somewhere for a bot to keep files for its person, made as their first conversation starts. A
	 * host with no such folders, or that will not make one, is no reason not to talk: it starts without.
	 */
	const newFolder = (chat: UnstartedChat["chat"]) =>
		Effect.gen(function* () {
			if (yield* checkfu.lacksRoute("POST", "/v1/memory_stores")) {
				return null
			}
			const made = yield* checkfu.makeFolder(`kira-folder-${chat.id}`)
			const at = yield* Clock.currentTimeMillis
			return board.hosted.folderMade(chat.bot, chat.person, made, at)
		}).pipe(
			Effect.catchIf(
				(error) => error.status >= 400 && error.status < 500,
				(error) =>
					Effect.as(
						Effect.logWarning("bots: a bot's folder could not be made", { why: failureOf(error) }),
						null,
					),
			),
		)

	/**
	 * The folder a bot keeps files in for its person, while the host still has it. A host emptied since
	 * may start a conversation on one it doesn't know, so it is asked: else the bot keeps nothing from
	 * then on, and its page says for good that its files are gone.
	 */
	const folderStill = (chat: UnstartedChat["chat"]) => {
		const folder = board.hosted.folderOf(chat.bot, chat.person)
		return folder === null
			? Effect.succeed(null)
			: checkfu.keptFiles(folder).pipe(
					Effect.timeout(ASK_FOR),
					Effect.as(folder),
					Effect.catch((error) =>
						Effect.sync(() => {
							if (!forgets(error, [folder])) {
								return folder
							}
							board.hosted.folderLost(folder)
							return null
						}),
					),
				)
	}

	/**
	 * Which credentials sign in the apps its bot's agent holds now, for a conversation about to start:
	 * only those the agent was told of, by the names it was told, as the host refuses one for a server
	 * it does not have.
	 */
	const signInsNow = (bot: string, vault: string) => {
		const told = board.hosted.appsHeld(bot).map((name) => ({ name }))
		const working = board.connections.listForBot(bot).filter((each) => each.state === "working")
		return told.length === 0 || working.length === 0
			? Effect.succeed([])
			: Effect.map(vaultsWith(vault), (vaults) => signInsIn(told, working, vaults))
	}

	/**
	 * Why a chat can't run on the model asked for it alone; null when it can, or none was asked for.
	 * Its bot's agent holds one provider's key, so another provider's model would be refused or paid by
	 * somebody else; and what a model with no price costs could not be held to its bot's limit.
	 */
	const cannotRunOn = ({ chat, model, ownModel }: UnstartedChat) =>
		Effect.gen(function* () {
			if (ownModel === null) {
				return null
			}
			if (!(yield* checkfu.modelsBeside(model)).includes(ownModel)) {
				return `This bot can't run on ${ownModel}: the agent service doesn't list it, or it is another provider's. Pick another model for this step.`
			}
			const at = yield* Clock.currentTimeMillis
			return board.botBudgets.standing(chat.bot, at)._tag !== "None" &&
				typeof (yield* checkfu.prices).get(ownModel) !== "number"
				? `This bot has a monthly limit, and ${ownModel} has no known price to hold to it. Pick another model for this step.`
				: null
		}).pipe(Effect.timeout(ASK_FOR))

	/**
	 * What a bot is told in a teammate's conversation, or one that somebody else woke. Its agent's own
	 * words are for its person's: they tell it of notes and tasks, and name the tools of their apps.
	 */
	const toldInPlace = (id: string, person: string): { readonly system?: string } => {
		const bot = board.hosted.get(id)
		const nameOf = (email: string) => board.people.get(email)?.name || email
		return bot === undefined
			? {}
			: {
					system: bareSystem({
						name: bot.name,
						instructions: bot.instructions,
						toolsOff: bot.toolsOff,
						sites: bot.sites,
						owner: nameOf(bot.owner),
						person: bot.owner === person ? null : nameOf(person),
					}),
				}
	}

	/**
	 * What a conversation's own session starts with: what its bot keeps and knows for its person now. One
	 * that somebody else woke is told and given none of that, and holds the door alone.
	 */
	const startOf = ({
		chat,
		files,
		first,
		agent,
		vault,
		mode,
		toolsOff,
		pagesHeld,
		teammate,
		bare,
		door,
		ownModel,
	}: UnstartedChat) =>
		Effect.gen(function* () {
			const alone = teammate || bare
			const kept = bare ? [] : yield* gatherKept(board, checkfu, chat.bot, chat.person)
			const folder = bare ? null : ((yield* folderStill(chat)) ?? (yield* newFolder(chat)))
			const start: ChatStart = {
				agent,
				vault,
				title: chat.title,
				folder,
				files: [...files, ...keptToGive(kept, files.length)],
				recalled: board.botRecall.toTell(chat.id, first, yield* Clock.currentTimeMillis),
				teammate:
					alone && door !== null
						? { door, mode, toolsOff, pagesHeld, ...toldInPlace(chat.bot, chat.person) }
						: null,
				signIns: alone ? [] : yield* signInsNow(chat.bot, vault),
				model: ownModel,
			}
			board.hosted.starting(chat.id, start)
			return start
		})

	/**
	 * Starts a conversation's own session. It is asked for once: the same attempt again, in the same
	 * words, is the same session.
	 */
	const freshSession = (waiting: UnstartedChat) =>
		Effect.gen(function* () {
			const { chat, first, sentWith } = waiting
			const { recalled, teammate, model, ...start } = waiting.starting ?? (yield* startOf(waiting))
			board.botAsks.going(chat.id, yield* Clock.currentTimeMillis)
			const run = yield* checkfu.startChat({
				...start,
				kiraId: chat.id,
				attempt: `kira-chat-${chat.id}`,
				text: first,
				...(recalled.length === 0 ? {} : { notes: [{ _tag: "Recalled", notes: recalled }] }),
				...(sentWith === null ? {} : keptOpening(sentWith)),
				...(teammate === null ? {} : { teammate }),
				...(model === null ? {} : { model }),
			})
			return { run, after: 0, recalled }
		}).pipe(
			Effect.tapError((error) =>
				Effect.sync(() => {
					if (madeNothing(error)) {
						board.hosted.startRefused(waiting.chat.id)
					}
				}),
			),
		)

	const startChat = (waiting: UnstartedChat): Effect.Effect<boolean> => {
		const { chat, starting } = waiting
		const folder =
			starting === null
				? waiting.bare
					? null
					: board.hosted.folderOf(chat.bot, chat.person)
				: starting.folder
		/** The file a bot keeps that the host says it no longer has. */
		const missing = (error: Parameters<typeof forgets>[0]) =>
			(starting?.files ?? board.hosted.keptOf(chat.bot, chat.person)).find(({ file }) =>
				forgets(error, [file]),
			)?.file
		return Effect.gen(function* () {
			// such a session holds the door alone: with no door known it is not started on the bot's
			// agent, which may hold its owner's connections
			if ((waiting.teammate || waiting.bare) && waiting.door === null) {
				const at = yield* Clock.currentTimeMillis
				board.hosted.failChat(chat.id, NO_DOOR, at)
				return
			}
			const { from } = waiting
			const unfit = starting === null ? yield* cannotRunOn(waiting) : null
			if (unfit !== null) {
				const at = yield* Clock.currentTimeMillis
				board.hosted.failChat(chat.id, unfit, at)
				return
			}
			if (chat.asideOf !== null && (from === null || !(yield* checkfu.forks))) {
				const at = yield* Clock.currentTimeMillis
				board.hosted.failChat(chat.id, NO_ASIDES, at)
				return
			}
			const { run, after, recalled } = yield* (
				from === null
					? freshSession(waiting)
					: // a side question goes on from a conversation that was told its notes already
						Effect.map(
							checkfu.askAside({
								kiraId: chat.id,
								attempt: `kira-chat-${chat.id}`,
								from,
								title: chat.title,
								text: waiting.first,
								toolsOff: waiting.toolsOff,
								pagesHeld: waiting.pagesHeld,
							}),
							(made) => ({ ...made, recalled: [] }),
						)
			).pipe(Effect.timeout(ASK_FOR))
			const at = yield* Clock.currentTimeMillis
			board.hosted.attach(chat.id, run, at, after)
			board.botRecall.told(chat.id, recalled, at)
			board.hosted.tryWaiting("all", at)
		}).pipe(
			// the host no longer knows its bot's agent or vault: the bot is made again, and the chat
			// waits for it, unfailed. Forgotten again soon after, the bot fails and says so
			Effect.catchIf(
				(error) => forgets(error, [waiting.agent, waiting.vault]),
				() =>
					Effect.flatMap(Clock.currentTimeMillis, (at) =>
						Effect.sync(() => {
							board.hosted.hostLost(chat.bot, waiting.agent, at)
						}),
					),
			),
			Effect.catchIf(
				(error) => waiting.from !== null && forgets(error, [waiting.from]),
				() =>
					Effect.flatMap(Clock.currentTimeMillis, (at) =>
						Effect.sync(() => board.hosted.failChat(chat.id, ASIDE_OF_GONE, at)),
					),
			),
			// nor those it had when the conversation was first asked for: it is asked for anew, with those it has
			Effect.catchIf(
				(error) => starting !== null && forgets(error, [starting.agent, starting.vault]),
				() => Effect.void,
			),
			// nor a folder it had: the conversation waits, and has a new one made. One made just now
			// and not known is the host's fault, and said as that
			Effect.catchIf(
				(error) => folder !== null && forgets(error, [folder]),
				() => Effect.sync(() => board.hosted.folderLost(folder ?? "")),
			),
			// nor a file it kept: it starts without that one
			Effect.catchIf(
				(error) => missing(error) !== undefined,
				(error) => Effect.sync(() => board.hosted.keptGone(missing(error) ?? "", 0)),
			),
			Effect.catch((error) =>
				Effect.flatMap(Clock.currentTimeMillis, (at) =>
					Effect.sync(() => board.hosted.failChat(chat.id, failureOf(error), at, wasAway(error))),
				),
			),
			orRecorded("bots: starting a chat died", (why, at) =>
				board.hosted.failChat(chat.id, why, at),
			),
			Effect.annotateLogs({ conversation: chat.id }),
			Effect.withSpan("BotTending.startChat", {
				attributes: { "kira.conversation": chat.id },
			}),
		)
	}

	/** The workspace's vault at its own door: made once the workspace says where its door is. */
	const tendWorkspaceVault = Effect.gen(function* () {
		const door = board.settings.doorUrl()
		if (door === null || board.settings.workspaceVaultId() !== null) {
			return
		}
		const key = `kwv_${(yield* newHookSecret).secret}`
		const vault = yield* checkfu.workspaceVault(door, key).pipe(Effect.timeout(ASK_FOR))
		board.settings.sayWorkspaceVaultId(vault)
		return true
	}).pipe(Effect.orElseSucceed(() => false))

	const tend: Effect.Effect<void> = Effect.gen(function* () {
		const now = yield* Clock.currentTimeMillis
		board.hosted.foldersLeft(now)
		board.signInsLeft(now)
		const jobs = [
			["workspace:vault", tendWorkspaceVault] as const,
			...(board.connections.unlisted().length === 0
				? []
				: [["workspace:unlisted", tendUnlisted] as const]),
			...board.hosted.work().map((work) => [`bot:${work.bot.id}`, tendBot(work)] as const),
			...board.hosted
				.unstarted(BOTS_A_TEND)
				.map((waiting) => [`chat:${waiting.chat.id}`, startChat(waiting)] as const),
			...board.hosted
				.keysWanted(BOTS_A_TEND)
				.map((wanted) => [`key:${wanted.bot}:${wanted.person}`, makeKey(wanted)] as const),
			...board.hosted
				.vaultsGone(BOTS_A_TEND)
				.map((vault) => [`vault:${vault}`, dropVault(vault)] as const),
			...board.hostKeys
				.disconnected(KEYS_A_TEND)
				.map((id) => [`left:${id}`, findLeft(id)] as const),
			...board.hostKeys
				.gone(KEYS_A_TEND)
				.map((key) => [`host-key:${key.vault}:${key.credential}`, removeKey(key)] as const),
			...[board.chatChannels, board.projectChat].flatMap((links) =>
				links
					.over(BOTS_A_TEND)
					.map((channel) => [`link:${channel}`, endLink(channel, links)] as const),
			),
			...board.hosted
				.foldersGone(BOTS_A_TEND)
				.map((folder) => [`folder:${folder}`, dropFolder(folder)] as const),
			...board.hosted
				.agentsGone(BOTS_A_TEND)
				.map((agent) => [`agent:${agent}`, archiveAgent(agent)] as const),
			...board.watches
				.copiesGone(BOTS_A_TEND)
				.map((copy) => [`watch:${copy}`, archiveCopy(copy)] as const),
			// bots with connections (one being checked may be listed by its server), or whose agent may hold some: the rest have nothing to keep in step
			...board.hosted
				.onTheHost()
				.filter(
					(work) =>
						holdsApps(work.bot.id) ||
						board.connections
							.listForBot(work.bot.id)
							.some((each) => each.state === "working" || each.state === "checking"),
				)
				.map((work) => [`apps:${work.bot.id}`, tendConnections(work)] as const),
		]
			.filter(([key]) => !busy.has(key))
			.slice(0, Math.max(0, BOTS_A_TEND - busy.size))
		for (const [key, job] of jobs) {
			busy.add(key)
			yield* later(
				job.pipe(
					Effect.ensuring(Effect.sync(() => busy.delete(key))),
					// a bot made is chats that can start: look again, with nothing else changed. Not
					// after a job whose row could not be settled: it would be asked again at once.
					Effect.flatMap((settled) =>
						settled
							? Effect.andThen(
									after,
									Effect.suspend(() => tend),
								)
							: Effect.void,
					),
				),
			)
		}
	})
	return tend
}
