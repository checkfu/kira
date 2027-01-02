import { limitCall } from "./BodyCap.ts"
import { shownKey } from "@kira/board/CodeSessions"
import * as Cloudflare from "@alchemy.run/cloudflare"
import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import { NEWER_DATABASE, stepsDone } from "@kira/board/Sql"
import { MIGRATIONS } from "@kira/board/Tables"
import { digestOf } from "@kira/board/HookSecret"
import {
	ACTOR_HEADER,
	AGENT_HEADER,
	BOT_KEY_HEADER,
	SIGNED_OUT_HEADER,
	callerHeaders,
	handlers,
	served,
} from "@kira/board/Handlers"
import * as Clock from "effect/Clock"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import * as HttpRouter from "effect/http/HttpRouter"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Headers from "effect/http/Headers"
import * as HttpClient from "effect/http/HttpClient"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import { SecureRandom } from "effect/crypto"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { makeWrites } from "./AfterWrites.ts"
import { sqlOf } from "./BoardSql.ts"
import { mayOpen } from "./MayOpen.ts"
import { CONNECT_PATH, makeConnectRoute } from "./ConnectRoute.ts"
import { SCRIPT_BOTS_PATH } from "@kira/board/Connect"
import { makeScriptRoutes } from "./ScriptRoutes.ts"
import { makeMachineTending } from "./MachineTending.ts"
import { keepBookmark, warnOfSize } from "./Recovery.ts"
import { roleLacking } from "./RouteRoles.ts"
import { makeRewindRoute, REWIND_PATH } from "./RewindRoute.ts"
import { togetherIn } from "./Together.ts"
import { writeLarge } from "./LargeObject.ts"
import { SEED_PATH, makeSeedRoute, seedStatus } from "./SeedRoute.ts"
import { STARTING_BACKUP_KEY, startFrom } from "./StartingBackup.ts"
import { NothingDone } from "./Scheduler.ts"
import { TAKE_OUT_PATHS, takeOutRoute } from "./TakeOutRoute.ts"
import { makeFileCopies } from "./FileCopies.ts"
import type { CopyBucket, Restoring } from "./FileCopies.ts"
import { backupClock } from "./BackupClock.ts"
import { readBackupRecord, readGoing } from "./BackupRecord.ts"
import { BACKUP_PATH, backupRoute } from "./BackupRoute.ts"
import { DUMP_PATH, dumpRoute, keysUnder, makeBackupKeeping } from "./DumpRoute.ts"
import * as Alchemy from "alchemy"
import { workspaceRuntime } from "./WorkspaceRuntime.ts"
import { doorMcp } from "./DoorTools.ts"
import { makeLooks } from "./Looks.ts"
import { makeDesignThumbRoute, makeDesignThumbsClock } from "./DesignThumbs.ts"
import { makeCapturePage } from "./CapturePage.ts"
import { browserAsked } from "./LookBrowser.ts"
import { makeLookBrowserHere } from "./LookBrowserHere.ts"
import { withOlderRevisions } from "./McpRevisions.ts"
import { makeFileGate } from "./FileGate.ts"
import type { Decided } from "./FileGate.ts"
import { makeFileRoutes } from "./FileRoutes.ts"
import { makeFontRoutes } from "./FontRoutes.ts"
import { makeSkillImportRoutes } from "./SkillImportRoutes.ts"
import { makePageTitleRoutes } from "./PageTitleRoutes.ts"
import { makeWebPageRoutes, makeWebPages } from "./WebPageRoutes.ts"
import { makeLogoRoutes } from "./LogoRoutes.ts"
import type { JobStore } from "./ImportJob.ts"
import { IMPORT_START_PATH } from "./ImportRoutes.ts"
import { makeImportScheduling } from "./ImportScheduling.ts"
import { uploadBytes } from "./UploadBytes.ts"
import { UploadUnread } from "./WorkspaceExport.ts"
import { Machine } from "./Machine.ts"
import type { PatchAsked, SayAsked, ModeAsked, StopAsked } from "./Machine.ts"
import { makeMachineRoutes, programTriedOf } from "./MachineRoutes.ts"
import type { MachineHand } from "./MachineRoutes.ts"
import { withMachineRuns } from "./BotMachineRuns.ts"
import { usedBy } from "./BotUse.ts"
import { sendNext } from "./CodeWaitingSend.ts"
import { machineRun } from "@kira/board/BotEngine"
import { decodeSeat, freeTab, makeRoom } from "./Room.ts"
import type { Seat, Sitter } from "./Room.ts"
import { ACT_PATH, actKeyOf, makeAutomationAct } from "./AutomationAct.ts"
import { notFound } from "./SignedDoor.ts"
import { AUTOMATION_HOOK_PATH, makeAutomationHook } from "./AutomationHook.ts"
import { makeAutomationKnows, makeAutomationMail } from "./AutomationMail.ts"
import type { Mail } from "./AutomationMail.ts"
import { refusal } from "@kira/board/Refused"
import { VOUCH_KEY, vouchingOf } from "@kira/board/Vouching"
import { askTools, listTools } from "./McpTools.ts"
import { checkTool } from "./ToolCredentials.ts"
import { makeAutomationRunner, stepsOn } from "./AutomationRunner.ts"
import { hostSettings, hostWords, makeCheckfu } from "./Checkfu.ts"
import { makeAutomationSecretRoutes } from "./AutomationSecretRoutes.ts"
import { makeChatAppRoutes } from "./ChatAppRoutes.ts"
import { makeProjectChatAppRoutes } from "./ProjectChatAppRoutes.ts"
import { makeConnectionKeyRoutes } from "./ConnectionKeyRoutes.ts"
import { makeBotGroupRoutes } from "./BotGroupRoutes.ts"
import { makeCatalog, makeCatalogRoutes } from "./CatalogRoutes.ts"
import { noHostAnswer } from "./NoHostRoutes.ts"
import { makeProjectSecretRoutes } from "./ProjectSecretRoutes.ts"
import { makeBotSecretRoutes } from "./BotSecretRoutes.ts"
import { makeModelKeyRoutes } from "./ModelKeyRoutes.ts"
import { makePictureKeyRoutes } from "./PictureKeyRoutes.ts"
import { makeMachineActing } from "./MachineActing.ts"
import { makePictureMaking } from "./PictureMaking.ts"
import { makeGuestGate, makeLinkRoutes } from "./LinkRoutes.ts"
import { makePushRoutes } from "./PushRoutes.ts"
import { makePushTending } from "./PushTending.ts"
import { PREVIEW_DOMAIN_KEY } from "@kira/board/PreviewNames"
import { makePreviewKeys } from "./PreviewKeys.ts"
import type { Grant } from "./PreviewKeys.ts"
import { makeSealing, SEALING_KEY } from "./Sealing.ts"
import { makeBotRoutes } from "./BotRoutes.ts"
import { makeBotTending } from "./BotTending.ts"
import { withLeeway } from "./CodeLeeway.ts"
import { withSessionTools } from "./SessionTools.ts"
import type { CodeFeedItem } from "@kira/board/CodeFeed"
import { makeBotFeedGate } from "./BotFeedGate.ts"
import { makeCodeFeedGate, makeFeedOpening } from "./CodeFeedGate.ts"
import { makeCodeRoutes } from "./CodeRoutes.ts"
import { GITHUB_HOOK_PATH, hookSecret, makeGitHubHook } from "./GitHubHook.ts"
import { pullFromHost } from "./PullFromHost.ts"
import { makePullRoutes } from "./PullRoutes.ts"
import { makeGitHubPeople } from "./GitHubPeople.ts"
import { makeGitHubLends, withLentTokens } from "./GitHubLends.ts"
import { makeGitHubApp } from "./GitHubApp.ts"
import { makeGitHubAppRoutes } from "./GitHubAppRoutes.ts"
import { makeChatAppAdoption } from "./ChatAppAdoption.ts"
import { makeConnectionSignInRoutes } from "./ConnectionSignInRoutes.ts"
import { isHostCall, makeHostCall, makeHostHookScreen } from "./HostHook.ts"
import { makeHostMoved } from "./HostMoved.ts"
import { makeRunTending } from "./RunTending.ts"
import { makeNameTending } from "./NameTending.ts"
import * as Services from "./Services.ts"
import { makeClocksAlarm } from "./ClocksAlarm.ts"
import { makeWorkspaceClocks } from "./WorkspaceClocks.ts"
import { recovering } from "./Recover.ts"

/** Where files' bytes are kept. It has no public address: only the server and its workspace read it. */
export const Files = Cloudflare.R2.Bucket("Files")

/**
 * Every file's bytes and every backup again, for when the first bucket is lost. Nothing is read from it
 * but to put back what the first no longer has. No deploy deletes it: a release from before it, put back
 * over this one, would try to, and end in an error since the bucket is not empty.
 */
export const Copies = Cloudflare.R2.Bucket("Copies").pipe(Alchemy.RemovalPolicy.retain())

export const RPC_PATH = "/api/rpc"
export const MCP_PATH = "/mcp"
export const LIVE_PATH = "/api/live"
export { CONNECT_PATH } from "./ConnectRoute.ts"
export { SEED_KEY, SEED_LINES_KEY, SEED_PATH } from "./SeedRoute.ts"
/** In the object's key-value store while a restore's files are looked at. */
const RESTORING = "restoring"
/** A request's path. The RPC client asks for its address with a slash on the end. */
export const pathOf = (url: string) =>
	new URL(url, "http://localhost").pathname.replace(/(?<=.)\/$/u, "")

/** Whose key was shown at the door: a bot, its person, and the session whose agent holds it, if one does. */
interface Keyed {
	readonly bot: string
	readonly person: string
	readonly session?: string
	/** the chat it comes from was woken by somebody else than its person */
	readonly bare?: boolean
}

/** The clocks' ring, once the scheduler is made: the scheduled callback that runs it is made first. */
interface Ringing {
	ring?: Effect.Effect<void>
}

/**
 * The workspace: one Durable Object that holds the board in its own SQLite
 * and answers everything about it. One writer at a time, so a command reads,
 * checks and writes with nothing able to come between.
 *
 * Only the server reaches it, after its gate has fixed who is calling in the
 * request's headers. Open pages hold a WebSocket here and are sent the
 * board's pulse whenever it moves; a page that hears a newer pulse than it
 * holds reads its lists again. The sockets sleep with the object.
 */
export class Workspace extends Cloudflare.DurableObject<Workspace>()(
	"Workspace",
	Effect.map(
		Effect.all([
			Effect.service(Cloudflare.DurableObjectState),
			Cloudflare.R2.ReadWriteBucket(Files).pipe(
				Effect.provide(Cloudflare.R2.ReadWriteBucketBinding),
			),
			Cloudflare.R2.ReadWriteBucket(Copies).pipe(
				Effect.provide(Cloudflare.R2.ReadWriteBucketBinding),
			),
			// where imports from the tracker read; unset, this workspace imports none
			Effect.orDie(Config.option(Config.String("TRACKER_API_URL"))),
			Machine,
			// the agents' host and its key; unset, hosted coding sessions are refused in words
			Effect.orDie(hostSettings),
			// the code host's webhook secret; unset, nothing listens for pull requests
			Effect.orDie(hookSecret),
			// whom the deployment vouches for; unset or unreadable, no one new is let in
			Effect.orDie(Config.option(Config.String(VOUCH_KEY))),
			// a local run's starting backup; a deployment has none
			Effect.orDie(Config.option(Config.String(STARTING_BACKUP_KEY))),
			// what seals the secrets the workspace keeps; unset, it keeps none, and says so where one is needed
			Effect.orDie(Config.option(Config.Redacted(SEALING_KEY))),
			// the domain running apps are shown at from other devices; unset, none is
			Effect.orDie(Config.option(Config.String(PREVIEW_DOMAIN_KEY))),
			// a browser to draw designs with nobody there; unless it is asked for, none is bound
			Effect.flatMap(Effect.orDie(browserAsked), (wanted) =>
				wanted
					? Effect.asSome(
							Cloudflare.Browser("BROWSER").pipe(Effect.provide(Cloudflare.Workers.BrowserBinding)),
						)
					: Effect.succeedNone,
			),
		]),
		([
			state,
			bucket,
			second,
			trackerUrl,
			machines,
			host,
			secret,
			vouch,
			starting,
			sealingKey,
			previewDomain,
			browser,
		]) =>
			Effect.gen(function* () {
				const hostChecked = Option.isSome(host) ? yield* makeCheckfu(host.value) : undefined
				// a row the board had to leave out of an answer goes to the log, said by its id
				const say = Effect.runForkWith(yield* Effect.context<never>())
				// what reads a file's bytes for the door runs where the bucket is
				const runtime = yield* workspaceRuntime
				/**
				 * Work that goes on behind an answer, in the caller's own context: the object stays alive
				 * until it settles and its spans and logs go with the call's. It is given only the runtime
				 * the object's own state asks for, never the context captured at init, which would put the
				 * instance's tracer in place of the event's. Work that dies is logged, as there is nobody to tell.
				 * (`say`, below, stays a plain callback: the board's logging is synchronous by design.)
				 */
				const behind = (what: string) => (work: Effect.Effect<void>) =>
					state
						.waitUntil(work.pipe(recovering(what, undefined)))
						.pipe(Effect.provideContext(runtime))
				const writes = makeWrites()
				const sql = sqlOf(state.raw.storage, writes.wrote)
				const storage = state.raw.storage
				/** The database taken back to a moment its deployer names in the bucket; `restart` ends the object. */
				const rewindingWith = (restart: Effect.Effect<void>, wake: Effect.Effect<void>) =>
					makeRewindRoute(
						{
							get: (key) => bucket.get(key),
							put: (key, text) => Effect.asVoid(bucket.put(key, text)),
							delete: (key) => Effect.asVoid(bucket.delete(key)),
						},
						{
							current: () => storage.getCurrentBookmark(),
							at: (time) => storage.getBookmarkForTime(time),
							next: (bookmark) => storage.onNextSessionRestoreBookmark(bookmark),
							restart,
						},
						wake,
					)
				const startAgain = Effect.sync(() => {
					state.raw.abort("rewind: the workspace starts again at its bookmark")
				})
				// a database a newer version ran on does not open (`migrate` refuses it), so nothing would
				// be left to answer a rewind: one asked for is done here, before the refusal
				if (stepsDone(sql) > MIGRATIONS.length) {
					yield* Effect.logError(`upgrade: ${NEWER_DATABASE}`)
					yield* rewindingWith(startAgain, Effect.void)
				}
				// before the board is put together, which runs the migrations it has still to run
				yield* keepBookmark(
					{ from: stepsDone(sql), to: MIGRATIONS.length },
					{
						current: () => state.raw.storage.getCurrentBookmark(),
						put: (key, text) => Effect.asVoid(bucket.put(key, text)),
					},
				)
				const bytes = () => state.raw.storage.sql.databaseSize
				yield* warnOfSize(bytes())
				/** a reply being written on a machine, by session and then by the event it will become: transient */
				const previews = new Map<string, Map<string, string>>()
				const backupRecord = yield* readBackupRecord({
					get: Effect.map(
						Effect.promise(() => storage.get("backups")),
						readGoing,
					),
					put: (going) =>
						Effect.promise(async () => {
							await storage.put("backups", going)
							await storage.sync()
						}),
				})
				const board = makeBoard(
					sql,
					(line) => {
						say(Effect.logError(line))
					},
					{
						agentService: hostChecked !== undefined,
						bytes,
						backedUp: () => backupRecord.now().last,
					},
				)
				// a local run's stage: the backup it was started with goes in before anyone asks
				yield* startFrom(board, Option.getOrUndefined(starting))
				// a bot's task from before schedules were automations becomes one, once (KIR-771). Should one
				// not, they all stay tasks, and the workspace opens
				const openedAt = yield* Clock.currentTimeMillis
				yield* Effect.sync(() => board.movedTasks(openedAt)).pipe(
					recovering("the bots' old tasks could not be moved", 0),
				)
				const sealing = makeSealing(board, Option.getOrUndefined(sealingKey))
				const previewKeys = makePreviewKeys(Option.getOrUndefined(sealingKey))
				const gitHubApp = makeGitHubApp(board, sealing)
				const readPull = (repo: string, number: number) =>
					pullFromHost(repo, number, gitHubApp.readToken("pull_requests"))
				const lends = makeGitHubLends(board, gitHubApp, hostChecked)
				// a bot's agent changed, and what its sessions already going hold of it, are kept level here
				const sessionTools =
					hostChecked === undefined
						? undefined
						: withSessionTools(board, withLeeway(board, withLentTokens(hostChecked, lends.freshen)))
				// how a person's machine is asked for something, by the machine's own object
				const hand: MachineHand = {
					names: (machine, session, query) =>
						machines
							.getByName(machine)
							.names(session, query)
							.pipe(Effect.orElseSucceed(() => [])),
					folderNames: (machine, of, query) =>
						machines
							.getByName(machine)
							.folderNames(of, query)
							.pipe(Effect.orElseSucceed(() => [])),
					stop: (machine, session) =>
						machines
							.getByName(machine)
							.stop(session)
							.pipe(Effect.orElseSucceed((): StopAsked => ({ _tag: "Offline" }))),
					// it may have been set before the way back failed
					setting: (machine, session, asked) =>
						machines
							.getByName(machine)
							.setting(session, asked)
							.pipe(Effect.orElseSucceed((): ModeAsked => ({ _tag: "Unanswered" }))),
					// one that failed on the way may have reached the machine: never read as not handed over
					say: (machine, session, said, toBot) =>
						machines
							.getByName(machine)
							.say(session, said, toBot)
							.pipe(Effect.orElseSucceed((): SayAsked => ({ _tag: "Unanswered" }))),
					// as with words: one that failed on the way may have been done
					commit: (machine, session, request, atRest, repo) =>
						machines
							.getByName(machine)
							.commit(session, request, atRest, repo)
							.pipe(Effect.orElseSucceed(() => ({ _tag: "Unanswered" }) as const)),
					review: (machine, session, repo) =>
						machines
							.getByName(machine)
							.review(session, repo)
							.pipe(Effect.orElseSucceed(() => ({ _tag: "Unanswered" }) as const)),
					push: (machine, session, fixes, snapshot, as, repo) =>
						machines
							.getByName(machine)
							.push(session, fixes, snapshot, as, repo)
							.pipe(Effect.orElseSucceed(() => ({ _tag: "Unanswered" }) as const)),
					pushTo: (machine, session, number, branch, snapshot) =>
						machines
							.getByName(machine)
							.pushTo(session, number, branch, snapshot)
							.pipe(Effect.orElseSucceed(() => ({ _tag: "Unanswered" }) as const)),
					turns: (machine, session, want) =>
						machines
							.getByName(machine)
							.turns(session, want)
							.pipe(Effect.orElseSucceed(() => ({ _tag: "Unanswered" }) as const)),
					files: (machine, session, want) =>
						machines
							.getByName(machine)
							.files(session, want)
							.pipe(Effect.orElseSucceed(() => ({ _tag: "Unanswered" }) as const)),
					// one that failed on the way may have been opened: the page asks for it again by its id
					shells: (machine, session, want) =>
						machines
							.getByName(machine)
							.shells(session, want)
							.pipe(Effect.orElseSucceed(() => ({ _tag: "Unanswered" }) as const)),
					// one that failed on the way may have been done
					folderAct: (machine, asked) =>
						machines
							.getByName(machine)
							.folderAct(asked)
							.pipe(Effect.orElseSucceed(() => ({ _tag: "Unanswered" }) as const)),
					// one that could not be told looks by itself, or when it is back
					pick: (machine, session, want) =>
						machines
							.getByName(machine)
							.pick(session, want)
							.pipe(Effect.orElseSucceed(() => ({ _tag: "Unanswered" }) as const)),
					runLog: (machine, session, want) =>
						machines
							.getByName(machine)
							.runLog(session, want)
							.pipe(Effect.orElseSucceed(() => ({ _tag: "Unanswered" }) as const)),
					merge: (machine, session, pull) =>
						machines
							.getByName(machine)
							.merge(session, pull)
							.pipe(Effect.orElseSucceed(() => ({ _tag: "Unanswered" }) as const)),
					branches: (machine, of) =>
						machines
							.getByName(machine)
							.branches(of)
							.pipe(Effect.orElseSucceed(() => ({ _tag: "Unanswered" }) as const)),
					conversations: (machine, of) =>
						machines
							.getByName(machine)
							.conversations(of)
							.pipe(Effect.orElseSucceed(() => ({ _tag: "Unanswered" }) as const)),
					// one that failed on the way may have been changed
					arrange: (machine, asked) =>
						machines
							.getByName(machine)
							.arrange(asked)
							.pipe(Effect.orElseSucceed(() => ({ _tag: "Unanswered" }) as const)),
					online: (machine) =>
						machines
							.getByName(machine)
							.online()
							.pipe(Effect.orElseSucceed(() => false)),
					outdated: (machine) =>
						machines
							.getByName(machine)
							.outdated()
							.pipe(Effect.orElseSucceed(() => false)),
					runs: (machine) =>
						machines
							.getByName(machine)
							.runs()
							.pipe(Effect.orElseSucceed(() => false)),
					forget: (machine, session) =>
						machines
							.getByName(machine)
							.forget(session)
							.pipe(Effect.orElseSucceed(() => ({ _tag: "Offline" }) as const)),
					takesFiles: (machine) =>
						machines
							.getByName(machine)
							.takesFiles()
							.pipe(Effect.orElseSucceed(() => false)),
					// one that could not be told looks by itself, or when it is back
					poke: (machine) =>
						machines
							.getByName(machine)
							.poke()
							.pipe(recovering("machines: a machine could not be told to look", undefined, "Warn")),
				}
				// a bot's conversation on its person's machine is answered there, and any other by the service
				const checkfu =
					sessionTools === undefined ? undefined : withMachineRuns(board, sessionTools.host, hand)
				const fileGate = makeFileGate(board, (keys) => Effect.asVoid(bucket.delete(keys)))
				// the server's Worker carries files' bytes itself; a Worker from before it did still asks here
				const files = makeFileRoutes(fileGate, {
					put: (key, bytes, how) => bucket.put(key, bytes, how),
					get: (key, part) => bucket.get(key, part),
				})
				const gate = makeMachineRoutes(
					board,
					{
						put: (key, kept) => bucket.put(key, kept),
						get: (key) => bucket.get(key),
						delete: (keys) => bucket.delete(keys),
					},
					// asked of the machine's own object; one that cannot be reached is not up
					(machine, session, path) =>
						machines
							.getByName(machine)
							.patch(session, path)
							.pipe(Effect.orElseSucceed((): PatchAsked => ({ _tag: "Offline" }))),
					hand,
					(work) =>
						behind("machines: sending what waits behind an answer died")(
							Effect.andThen(
								work,
								Effect.suspend(() => tell),
							),
						),
					readPull,
					{
						set: (session, id, text) => {
							const of = previews.get(session) ?? new Map<string, string>()
							of.set(id, text)
							previews.set(session, of)
						},
						clear: (session, id) => {
							previews.get(session)?.delete(id)
						},
						forget: (session) => {
							previews.delete(session)
						},
					},
					undefined,
					previewKeys === undefined || Option.isNone(previewDomain) || previewDomain.value === ""
						? undefined
						: { domain: previewDomain.value, keys: previewKeys },
					(chat) =>
						checkfu === undefined
							? Effect.void
							: Effect.flatMap(Clock.currentTimeMillis, (at) =>
									Effect.andThen(
										usedBy(checkfu, board, chat, machineRun(chat)),
										Effect.asVoid(sendNext(board, checkfu, chat, machineRun(chat), at)),
									),
								),
				)
				const code =
					checkfu === undefined
						? undefined
						: yield* makeCodeRoutes(
								board,
								checkfu,
								Effect.suspend(() => tell),
								readPull,
							)
				// what the server's Worker asks of a session's feed before and as it carries it
				const codeFeed =
					checkfu === undefined
						? undefined
						: makeCodeFeedGate(
								board,
								checkfu,
								Effect.suspend(() => tell),
							)
				// a session on a machine has its feed from the board, with or without a host
				const openingOfFeed = makeFeedOpening(board)
				const botFeed =
					checkfu === undefined
						? undefined
						: makeBotFeedGate(
								board,
								checkfu,
								// a chat that came to wait may hold a call to review: its clock is due at once
								Effect.suspend(() => Effect.andThen(tell, scheduler.wake)),
							)
				/** The bytes kept in the bucket under a key; null where there are none, or it can't be read. */
				const bytesKept = (blob: string) =>
					Effect.flatMap(bucket.get(blob), (found) =>
						found === null ? Effect.succeed(null) : Stream.mkUint8Array(found.body),
					).pipe(
						Effect.orElseSucceed(() => null),
						Effect.provideContext(runtime),
					)
				/** Keeps bytes in the bucket under a key: whether they are there. */
				const keepBytes = (key: string, bytes: Uint8Array, kind: string) =>
					bucket.put(key, bytes, { httpMetadata: { contentType: kind } }).pipe(
						Effect.as(true),
						Effect.orElseSucceed(() => false),
						Effect.provideContext(runtime),
					)
				// the pictures bots ask for, which kira has made itself with the workspace's own key
				const pictures = makePictureMaking(
					board,
					sealing,
					keepBytes,
					behind("workspace: making a bot's picture behind an answer died"),
					Effect.suspend(() => tell),
				)
				// and what bots do in their person's folders, which that person's computer is asked for
				const machineActs = makeMachineActing(
					board,
					hand,
					behind("workspace: asking a computer for a bot's act behind an answer died"),
					Effect.suspend(() => tell),
				)
				// chats with bots that live in kira: their runs are on the same host
				const botChats =
					checkfu === undefined
						? undefined
						: yield* makeBotRoutes(
								board,
								checkfu,
								Effect.suspend(() => tell),
								bytesKept,
							)
				// the servers an app's own address names are asked from here, and a redirect is not followed
				const web = yield* Effect.service(HttpClient.HttpClient).pipe(
					Effect.provide(FetchHttpClient.layer),
					Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
				)
				// where a person gives a bot of theirs its own secrets, which go on to the bot's vault
				const botSecrets = makeBotSecretRoutes(board, checkfu)
				const botSecretRoutes = yield* botSecrets.calls
				// where a person gives an automation's secret, or what a bot asked for, which goes on to the agent service
				const secretRoutes = yield* makeAutomationSecretRoutes(
					board,
					checkfu,
					web,
					botSecrets.keepFor,
				)
				// where a person gives a connection its key, which goes on to the bot's own vault
				const keyRoutes = yield* makeConnectionKeyRoutes(board, checkfu, web).calls
				// where a member links their private conversation in the team's chat app to a bot
				const chatAppRoutes = yield* makeChatAppRoutes(board, checkfu)
				// where a person signs in to an app with an account, at the app's own page, for a connection
				const signInRoutes = yield* makeConnectionSignInRoutes(board, checkfu, web)
				const projectChatApp = yield* makeProjectChatAppRoutes(board, checkfu)
				// where a person gives a project its repository's access and its secrets, which go on to its vault
				const projectSecretRoutes = yield* makeProjectSecretRoutes(board, checkfu, lends)
				// where a member keeps the model keys that pay for hosted sessions and bots
				const modelKeyRoutes = yield* makeModelKeyRoutes(board, checkfu)
				// and the key for the pictures bots make, which kira asks for itself
				const pictureKeyRoutes = yield* makePictureKeyRoutes(board, sealing)
				// a person's press to hear from the agent service as sessions move, and its signed calls
				const hostHookScreen = yield* makeHostHookScreen(board, checkfu)
				const hostMoved = makeHostMoved()
				const hostCall = makeHostCall(
					board,
					checkfu,
					makeChatAppAdoption(board, checkfu),
					sessionTools?.ended,
					hostMoved.said,
				)
				// the apps a bot can be connected to: the agent service's own list, kept an hour
				const catalog = makeCatalog(checkfu)
				const catalogRoutes = yield* makeCatalogRoutes(board, catalog)
				// a person's group conversations with several of their own bots
				const groupRoutes = yield* makeBotGroupRoutes(
					board,
					checkfu,
					Effect.suspend(() => tell),
					behind("workspace: reading what a pick cost behind an answer died"),
				)
				// what the code host says of pull requests: signed, or nothing is read
				const hook = makeGitHubHook(board, secret, gitHubApp)
				const gitHubPeople = makeGitHubPeople(board, sealing, gitHubApp)
				// a pull request's own page: read by the app, and reviewed and merged as whoever presses
				const pullRoutes = yield* makePullRoutes(
					board,
					gitHubPeople,
					gitHubApp.readToken("pull_requests"),
					gitHubApp.readToken("contents"),
				)
				const gitHubRoutes = yield* makeGitHubAppRoutes(board, gitHubApp, gitHubPeople, {
					sealing: sealing !== undefined,
					byHand: Option.isSome(secret),
				})
				// an automation's own address: its secret is its only gate
				const automationHook = makeAutomationHook(board)
				// an automation's email address: the same, by way of the mail worker
				const automationMail = makeAutomationMail(board)
				const automationKnows = makeAutomationKnows(board)
				// an automation's act steps reach the door here, proved by a key made from the host's
				const actKey = Option.isSome(host)
					? yield* actKeyOf(Redacted.value(host.value.key))
					: undefined
				const automationAct = actKey === undefined ? undefined : makeAutomationAct(board, actKey)
				// Who is calling reaches the handlers under names made up here, so nothing a
				// caller puts in an RPC message can pass for the gate's word.
				const names = callerHeaders(yield* (yield* SecureRandom.SecureRandom).ulid)
				const trusted = (headers: Headers.Headers) =>
					[
						[ACTOR_HEADER, names.actor],
						[AGENT_HEADER, names.bot],
					].reduce(
						(kept, [from, to]) =>
							Option.match(Headers.get(headers, from ?? ""), {
								onNone: () => kept,
								onSome: (value) => Headers.set(kept, to ?? "", value),
							}),
						headers,
					)
				// Who is here: each open page's seat is on its own socket, and nowhere else.
				type Socket = ReturnType<typeof state.raw.getWebSockets>[number]
				const seatOf = (socket: Socket): Seat | undefined =>
					Option.getOrUndefined(decodeSeat(socket.deserializeAttachment()))
				const sitterOf = (socket: Socket): Sitter | undefined => {
					const seat = seatOf(socket)
					return seat === undefined
						? undefined
						: {
								seat,
								sit: (next) => socket.serializeAttachment(next),
								send: (text) => socket.send(text),
								close: () => socket.close(4403, "No longer a member"),
							}
				}
				const room = makeRoom({
					sitters: () => state.raw.getWebSockets().flatMap((socket) => sitterOf(socket) ?? []),
					mayRead: (person, id) => mayOpen(board, person, id),
					removed: (person) => !board.people.member(person),
					now: Date.now,
				})
				// an agent's look at a design is drawn by a page that has it open
				const still = Option.isNone(browser)
					? undefined
					: makeLookBrowserHere(browser.value, board, bucket, runtime)
				const looks = makeLooks(board, room.ask, still)
				const webReads = makeWebPages()
				const lookCalls = yield* looks.calls
				const fonts = yield* makeFontRoutes(board)
				const logos = yield* makeLogoRoutes(board)
				const pageTitles = yield* makePageTitleRoutes(board)
				const webPages = yield* makeWebPageRoutes(board, webReads)
				const skillImports = yield* makeSkillImportRoutes(board)
				const thumbRoute = yield* makeDesignThumbRoute(board)
				/** Tells every open page the pulse, if it moved since they were last told. */
				const tell = Effect.sync(() => {
					// what changed may be who may read what: a seat on a record is held only while it may
					// be, and a removed person's pages close; asked after every call, since removing
					// someone need not move the pulse
					room.checked()
					// a thread that changed, or a doc, design or whiteboard that was edited: the pages
					// seated on it read it again now, not at the paced pulse
					for (const home of board.toNudge()) {
						room.nudge(home)
					}
					// a bot at work on a design: the pages on it show where
					for (const said of board.toShow()) {
						room.tell(said.here, JSON.stringify(said))
					}
					const moved = board.moved()
					if (moved === null) {
						return
					}
					const said = JSON.stringify(moved)
					for (const socket of state.raw.getWebSockets()) {
						try {
							socket.send(said)
							// a page from before it was said what a change left hears the number alone
							socket.send(String(moved.pulse))
						} catch {
							// A page that has gone is told nothing; its socket closes on its own.
						}
					}
				})
				// an import job's own storage: the object's key-value store, never a table a backup reads
				const jobStore: JobStore = {
					get: (key) => Effect.promise(() => state.raw.storage.get(key)),
					put: (key, value) => Effect.promise(() => state.raw.storage.put(key, value)),
					delete: (key) => Effect.asVoid(Effect.promise(() => state.raw.storage.delete(key))),
				}
				const { imports, nudge } = yield* makeImportScheduling(
					board,
					jobStore,
					trackerUrl,
					tell,
					uploadBytes(bucket, runtime),
					(blob, bytes, contentType) =>
						bucket.put(blob, bytes, { httpMetadata: { contentType } }).pipe(
							Effect.asVoid,
							Effect.mapError(() => new UploadUnread({})),
							Effect.provideContext(runtime),
						),
					gitHubApp.readToken("issues"),
				)
				// the clocks ride on one scheduled callback, as an import's steps do, so the library
				// alone sets the object's alarm; the scheduler is made further down
				const ringing: Ringing = {}
				const clocksRing = yield* Alchemy.makeCallback("workspace-clocks", () =>
					Effect.suspend(() => ringing.ring ?? Effect.void),
				)
				const clocksAlarm = yield* makeClocksAlarm(clocksRing, runtime)
				const machineTending = yield* makeMachineTending(machines, gate).pipe(
					Effect.provideService(Services.Board, board),
				)
				/** After a change: pages hear the pulse, machines hear of sessions that wait for them. */
				// hosted sessions that wait for a run have one asked for, behind the answer; none without a host
				const tendRuns = yield* makeRunTending(
					checkfu,
					// work that dies behind an answer has nobody to tell: it is logged, at least
					behind("workspace: starting a run behind an answer died"),
				).pipe(
					Effect.provide([
						Layer.succeed(Services.Board, board),
						Layer.succeed(Services.Pulse, { tell }),
					]),
				)
				const tendNames = makeNameTending(
					board,
					checkfu,
					behind("workspace: naming a session behind an answer died"),
					Effect.suspend(() => tell),
				)
				// automations' runs on the agent service: sent, started and followed while any is going
				const runner = yield* makeAutomationRunner(actKey).pipe(
					Effect.provide([
						Layer.succeed(Services.Board, board),
						Layer.succeed(Services.HostMoved, hostMoved.moved),
						checkfu === undefined ? Layer.empty : Layer.succeed(Services.Host, checkfu),
					]),
				)
				// bots that live in kira are made on the host, and their chats' runs started, the same way
				const tendBots = yield* makeBotTending(
					checkfu,
					behind("workspace: tending a bot behind an answer died"),
					(server) => listTools(web, server),
				).pipe(
					Effect.provide([
						Layer.succeed(Services.Board, board),
						Layer.succeed(Services.Pulse, { tell }),
					]),
				)
				const pushes = makePushTending(
					board,
					sealing,
					web,
					room.inFront,
					behind("workspace: telling a device behind an answer died"),
				)
				const pushRoutes = yield* makePushRoutes(board, pushes.keys)
				const linkRoutes = yield* makeLinkRoutes(board)
				const guestGate = makeGuestGate(board)
				const settle = Effect.andThen(
					Effect.andThen(tell, pushes.tend),
					Effect.andThen(
						machineTending.tend,
						Effect.andThen(
							tendRuns,
							Effect.andThen(
								tendBots,
								Effect.andThen(pictures.tend, Effect.andThen(machineActs.tend, tendNames)),
							),
						),
					),
				)
				const keepBackup = makeBackupKeeping(
					board,
					{
						write: (key, next) =>
							writeLarge(
								{
									put: (at, bytes) => bucket.put(at, bytes),
									createMultipartUpload: (at) => bucket.createMultipartUpload(at),
								},
								key,
								next,
							),
						list: (prefix) => keysUnder((options) => bucket.list(options), prefix),
						delete: (keys) => Effect.asVoid(bucket.delete([...keys])),
						second: {
							list: (prefix) => keysUnder((options) => second.list(options), prefix),
							delete: (keys) => Effect.asVoid(second.delete([...keys])),
							copy: (key, contentLength) =>
								Effect.flatMap(bucket.get(key), (left) =>
									left === null
										? Effect.succeed(false)
										: Effect.as(second.put(key, left.body, { contentLength }), true),
								),
						},
					},
					backupRecord,
				).pipe(Effect.provideContext(runtime))
				const bucketOf = (kept: Cloudflare.R2.ReadWriteBucketClient) => ({
					head: (key: string) => kept.head(key).pipe(Effect.provideContext(runtime)),
					get: (key: string) => kept.get(key).pipe(Effect.provideContext(runtime)),
					put: ((key, bytes, how) =>
						kept
							.put(key, bytes, how)
							.pipe(
								Effect.provideContext(runtime),
							)) satisfies CopyBucket<Cloudflare.R2.R2Error>["put"],
				})
				const fileCopies = makeFileCopies(board, bucketOf(bucket), bucketOf(second), {
					going: Effect.promise(() => storage.get<Restoring>(RESTORING)),
					together: togetherIn(storage),
					write: (key, text) =>
						bucket.put(key, text).pipe(
							Effect.asVoid,
							Effect.mapError(
								() =>
									new NothingDone({ why: "what came of a restore's files could not be written" }),
							),
							Effect.provideContext(runtime),
						),
					next: (pending) =>
						pending === undefined
							? Effect.asVoid(Effect.promise(() => storage.delete(RESTORING)))
							: Effect.promise(() => storage.put(RESTORING, pending)),
				})
				// everything that runs on time, on the one alarm
				const thumbs = makeDesignThumbsClock(
					board,
					looks,
					{ open: room.isOpen, alone: Option.isSome(browser) },
					behind("workspace: drawing a design's picture behind a ring died"),
					Effect.suspend(() => Effect.andThen(tell, scheduler.wake)),
				)
				const { scheduler } = yield* makeWorkspaceClocks({
					thumbs,
					storage,
					runner,
					erase: (key) =>
						bucket.delete(key).pipe(
							Effect.provideContext(runtime),
							Effect.as(true),
							Effect.orElseSucceed(() => false),
						),
					pushes: pushes.clock,
					gitHub: [gitHubApp.clock, lends.clock],
					pictures: pictures.clock,
					machines: machineTending.clock,
					machineActs: machineActs.clock,
					resumes: gate.resumes,
					backups: backupClock(board, backupRecord, keepBackup, tell),
					files: fileCopies.clock,
					settle,
					later: behind("workspace: learning from a conversation behind a ring died"),
					alarm: clocksAlarm,
				}).pipe(
					Effect.provide([
						Layer.succeed(Services.Board, board),
						Layer.succeed(Services.Pulse, { tell }),
						Layer.succeed(Services.HostMoved, hostMoved.moved),
						checkfu === undefined ? Layer.empty : Layer.succeed(Services.Host, checkfu),
					]),
				)
				ringing.ring = scheduler.ring
				/** After a change: pages and machines hear of it, and the alarm moves for a schedule turned on. */
				const settled = Effect.andThen(settle, scheduler.wake)
				/**
				 * After a call that may have only read. A purge leaves bytes behind, and so does archiving
				 * a session whose terminal's last words were kept: they are deleted with the rest.
				 */
				const settledIfWritten = writes.after(
					Effect.andThen(settled, Effect.andThen(fileGate.sweep, gate.sweepShown)),
				)
				// a defect answers its own call only: by default it ends the whole protocol, and
				// every read in flight on the page fails with it
				const rpc = yield* RpcServer.toHttpEffect(Api, { disableFatalDefects: true }).pipe(
					Effect.provide([
						served(
							Effect.sync(() =>
								handlers(board, names, {
									vouching: vouchingOf(Option.getOrUndefined(vouch)),
									importMoved: nudge,
									purged: (id, machine) => {
										previews.delete(id)
										// what its terminal showed was kept in the bucket under its own key: the row that
										// named it is gone, so nothing would sweep it later
										const shown = bucket.delete([shownKey(id)]).pipe(Effect.ignore)
										// its machine is told behind the answer, which waits for none of it: the board
										// keeps what it is to forget, so one that is away now hears of it when it is back
										const told =
											machine === null
												? Effect.void
												: behind("workspace: telling a machine of a deleted session died")(
														gate.forgetting(machine),
													)
										return Effect.andThen(shown, told).pipe(Effect.provideContext(runtime))
									},
									linesUp: (ids) =>
										// asked of each machine's own object, which alone knows; one that cannot answer is not up
										Effect.map(
											Effect.forEach(
												ids,
												(id) =>
													machines
														.getByName(id)
														.online()
														.pipe(Effect.orElseSucceed(() => false)),
												{ concurrency: 8 },
											),
											(up) => new Set(ids.filter((_, at) => up[at] === true)),
										),
									hosted: checkfu !== undefined,
									tracker: Option.exists(trackerUrl, (url) => URL.canParse(url)),
									botMachine: {
										attempt: (machine, { id, server }) =>
											Effect.flatMap(
												hand.arrange(machine, {
													change: { _tag: "TestProgram", id, server },
													title: null,
												}),
												programTriedOf,
											),
										look: hand.poke,
									},
									goingOn: {
										takesUp: (machine) =>
											machines
												.getByName(machine)
												.goesOn()
												.pipe(Effect.orElseSucceed(() => false)),
										opens: (machine) =>
											machines
												.getByName(machine)
												.opensConversations()
												.pipe(Effect.orElseSucceed(() => false)),
										saidIn: (run) =>
											checkfu === undefined
												? Effect.fail(
														refusal("NotAllowedHere", "This workspace has no agent service."),
													)
												: Effect.mapError(checkfu.wordsSaid(run, null), (error) =>
														refusal("Unavailable", hostWords(error)),
													),
									},
									stepsOf: (checkfuRun) =>
										checkfu === undefined
											? Effect.fail(
													refusal("NotAllowedHere", "This workspace has no agent service."),
												)
											: stepsOn(checkfu)(checkfuRun),
									checkTool: (connection, tool) =>
										checkfu === undefined
											? Effect.succeed("Tools can't be checked here: there is no agent service.")
											: checkTool(board, checkfu, connection, tool, (server) =>
													askTools(web, server),
												),
									testStep: (graph, step, samples) =>
										checkfu === undefined
											? Effect.fail(
													refusal("NotAllowedHere", "This workspace has no agent service."),
												)
											: Effect.mapError(checkfu.testStep(graph, step, samples), (error) =>
													refusal("Unavailable", hostWords(error)),
												),
									catalogActions: (entry) =>
										checkfu === undefined
											? Effect.fail(
													refusal("NotAllowedHere", "This workspace has no agent service."),
												)
											: Effect.mapError(checkfu.catalogActions(entry), (error) =>
													refusal("Unavailable", hostWords(error)),
												),
								}),
							),
						),
						RpcSerialization.layerNdjson,
					]),
				)
				const door = yield* HttpRouter.toHttpEffect(
					doorMcp(
						board,
						names,
						checkfu !== undefined,
						checkfu === undefined ? undefined : { ...checkfu, stepsOf: stepsOn(checkfu), catalog },
						// a picture that can't be read is left out: the issue's words still answer
						bytesKept,
						looks,
						keepBytes,
						still === undefined ? undefined : makeCapturePage(webReads, still),
						hand,
						pictures,
						machineActs,
					),
				).pipe(Effect.orDie)
				const machineCalls = yield* gate.calls.pipe(Effect.orDie)
				const connect = makeConnectRoute(board)
				const scripts = yield* makeScriptRoutes(board, checkfu)
				const seed = makeSeedRoute(
					board,
					{
						get: (key) => bucket.get(key),
						delete: (keys) => Effect.asVoid(bucket.delete(keys)),
						together: togetherIn(storage),
						restoring: (state) => Effect.promise(() => storage.put(RESTORING, state)),
					},
					scheduler.wake,
				)
				const rewind = rewindingWith(
					// its answer goes first: ending the object ends every request it holds
					behind("rewind: the workspace could not be started again")(
						Effect.andThen(Effect.sleep("1 second"), startAgain),
					),
					scheduler.wake,
				)
				/** A page's socket is gone: its seat is given up, and those it sat with are told. */
				const gone = (socket: Cloudflare.WebSocket) =>
					Effect.sync(() => {
						const sitter = sitterOf(socket.ws)
						if (sitter !== undefined) {
							room.left(sitter)
						}
					})
				return {
					fetch: Effect.gen(function* () {
						const request = yield* HttpServerRequest
						const path = pathOf(request.url)
						const lacking = yield* roleLacking(board, request.method, path)
						if (Option.isSome(lacking)) {
							return lacking.value
						}
						if (path === DUMP_PATH && request.method === "POST") {
							return yield* dumpRoute(keepBackup)
						}
						if (path === BACKUP_PATH && request.method === "GET") {
							return yield* backupRoute(board)
						}
						const takenOut = TAKE_OUT_PATHS.get(path)
						if (takenOut !== undefined && request.method === "GET") {
							return yield* takeOutRoute(board, bucketOf(bucket), takenOut)
						}
						if (path === REWIND_PATH && request.method === "POST") {
							return yield* rewind
						}
						if (path === SEED_PATH && request.method === "HEAD") {
							return yield* seedStatus(board)
						}
						if (path === SEED_PATH && request.method === "POST") {
							return yield* Effect.ensuring(seed, tell)
						}
						if (path === LIVE_PATH) {
							if (Option.getOrUndefined(Headers.get(request.headers, "upgrade")) !== "websocket") {
								return HttpServerResponse.text("Expected a WebSocket", { status: 426 })
							}
							// who the gate said this is, kept on the socket: a page is never asked who it is
							const person = Option.getOrUndefined(Headers.get(request.headers, ACTOR_HEADER))
							// before the upgrade: a socket taken and then refused would stay open with no page
							if (person === undefined || !board.people.member(person)) {
								return HttpServerResponse.text("Join the workspace first", { status: 403 })
							}
							const [response, socket] = yield* Cloudflare.upgrade()
							const tab = freeTab(
								state.raw.getWebSockets().flatMap((each) => seatOf(each)?.tab ?? []),
							)
							socket.ws.serializeAttachment({ person, here: null, tab } satisfies Seat)
							yield* socket.send(String(board.pulse()))
							return response
						}
						if (path === MCP_PATH) {
							// The bot is read again on every call, never the token alone. One whose
							// sign-in has ended is answered 401, not a tool error, so its app signs in
							// again or stops; the door's worker ends its grant. Paused is not that.
							// A bot that lives in kira comes with its key, which the door passed on unread: its
							// digest names the bot and the person it acts for. A key that names none is refused
							// plainly; there is no grant for the door to end.
							const key = Option.getOrUndefined(Headers.get(request.headers, BOT_KEY_HEADER))
							// a session its person gave kira's tools on their machine comes the same way, with its own,
							// and so does a script on a key its person made
							const digest = key === undefined ? undefined : yield* digestOf(key)
							const keyed: Keyed | undefined =
								digest === undefined
									? undefined
									: (board.hosted.byKey(digest) ??
										board.botMachines.byKey(digest) ??
										board.codeKeys.byKey(digest) ??
										board.scriptKeys.byKey(digest))
							if (key !== undefined && keyed === undefined) {
								return HttpServerResponse.text("That key opens nothing here.", { status: 401 })
							}
							const headers =
								keyed === undefined
									? request.headers
									: Headers.setAll(Headers.remove(request.headers, BOT_KEY_HEADER), {
											[ACTOR_HEADER]: keyed.person,
											[AGENT_HEADER]: keyed.bot,
										})
							const person = Option.getOrUndefined(Headers.get(headers, ACTOR_HEADER))
							const bot = Option.getOrUndefined(Headers.get(headers, AGENT_HEADER))
							if (person === undefined || bot === undefined || !board.bots.signedIn(person, bot)) {
								return HttpServerResponse.text("This app's sign-in has ended.", {
									status: 401,
									headers: { [SIGNED_OUT_HEADER]: "agent" },
								})
							}
							return yield* Effect.ensuring(withOlderRevisions(Effect.scoped(door)), settled).pipe(
								Effect.provideService(
									HttpServerRequest,
									request.modify({
										headers: Headers.setAll(trusted(headers), {
											...(keyed?.session === undefined ? {} : { [names.code]: keyed.session }),
											...(keyed?.bare === true ? { [names.bare]: "1" } : {}),
										}),
									}),
								),
							)
						}
						if (path === SCRIPT_BOTS_PATH || path.startsWith(`${SCRIPT_BOTS_PATH}/`)) {
							return Option.getOrElse(yield* Effect.ensuring(scripts, settled), () =>
								HttpServerResponse.jsonUnsafe({ error: "Not found" }, { status: 404 }),
							)
						}
						if (path === CONNECT_PATH && request.method === "POST") {
							return yield* connect
						}
						if (path === IMPORT_START_PATH && request.method === "POST") {
							return yield* Effect.ensuring(imports, tell)
						}
						if (path.startsWith("/machine/")) {
							return yield* Effect.ensuring(machineCalls, settled)
						}
						if (path === GITHUB_HOOK_PATH) {
							// the agent service calls here too, signed its own way: told apart by its headers
							// a session the host says moved may be what a clock was waiting for: the alarm moves to now
							// a pull request may start an automation or a bot's watch with no page open to settle it
							return yield* isHostCall(request)
								? Effect.ensuring(
										Effect.tap(hostCall, () => scheduler.wake),
										tell,
									)
								: Effect.ensuring(hook, settled)
						}
						if (path.startsWith(AUTOMATION_HOOK_PATH)) {
							return yield* Effect.ensuring(automationHook(path), settled)
						}
						if (path.startsWith(ACT_PATH)) {
							return automationAct === undefined
								? notFound()
								: yield* Effect.ensuring(automationAct(path), settled)
						}
						// what a session's terminal on a machine showed: kept with or without a host
						const shown = gate.shown(path, request.method)
						if (Option.isSome(shown)) {
							return yield* shown.value
						}
						// one file a session's work changed, read from its machine for its person
						const patched = gate.patch(path, request.method)
						if (Option.isSome(patched)) {
							return yield* patched.value
						}
						// a session on a machine, spoken to, stopped or ended by its owner; open pages are told
						const acted = gate.act(path, request.method)
						if (Option.isSome(acted)) {
							return yield* Effect.ensuring(acted.value, settled)
						}
						const chatted = botChats === undefined ? Option.none() : yield* botChats
						if (Option.isSome(chatted)) {
							return chatted.value
						}
						// open pages are told only of a secret that was kept
						const keptSecret = yield* Effect.tap(secretRoutes, (kept) =>
							Option.isSome(kept) ? settled : Effect.void,
						)
						if (Option.isSome(keptSecret)) {
							return keptSecret.value
						}
						const keyed = yield* keyRoutes
						if (Option.isSome(keyed)) {
							yield* settledIfWritten
							return keyed.value
						}
						const signedIn = yield* signInRoutes
						if (Option.isSome(signedIn)) {
							yield* settledIfWritten
							return signedIn.value
						}
						const chatApp = yield* chatAppRoutes
						if (Option.isSome(chatApp)) {
							return chatApp.value
						}
						const projectApp = yield* projectChatApp
						if (Option.isSome(projectApp)) {
							return projectApp.value
						}
						const grouped = yield* groupRoutes
						if (Option.isSome(grouped)) {
							return grouped.value
						}
						const catalogued = yield* catalogRoutes
						if (Option.isSome(catalogued)) {
							return catalogued.value
						}
						const heardOf = yield* hostHookScreen
						if (Option.isSome(heardOf)) {
							return heardOf.value
						}
						const projectKept = yield* projectSecretRoutes
						if (Option.isSome(projectKept)) {
							return projectKept.value
						}
						// a bot given its first secret, or relieved of its last, is told what to ask before
						const botKept = yield* Effect.tap(botSecretRoutes, (kept) =>
							Option.isSome(kept) && request.method !== "GET" ? settled : Effect.void,
						)
						if (Option.isSome(botKept)) {
							return botKept.value
						}
						const pushed = yield* pushRoutes
						if (Option.isSome(pushed)) {
							return pushed.value
						}
						const onGitHub = yield* gitHubRoutes
						if (Option.isSome(onGitHub)) {
							// a repository found just now has pull requests to be read
							yield* scheduler.wake
							return onGitHub.value
						}
						const pulled = yield* pullRoutes
						if (Option.isSome(pulled)) {
							yield* settledIfWritten
							return pulled.value
						}
						const linked = yield* linkRoutes
						if (Option.isSome(linked)) {
							// a link made just now may be the first to end
							if (request.method !== "GET") {
								yield* scheduler.wake
							}
							return linked.value
						}
						const modelKeyed = yield* modelKeyRoutes
						if (Option.isSome(modelKeyed)) {
							return modelKeyed.value
						}
						const pictureKeyed = yield* pictureKeyRoutes
						if (Option.isSome(pictureKeyed)) {
							return pictureKeyed.value
						}
						const coded = code === undefined ? Option.none() : yield* code
						if (Option.isSome(coded)) {
							// what it changed may be due sooner than the alarm rings: a go-ahead that waits for a rest
							if (request.method !== "GET") {
								yield* scheduler.wake
							}
							return coded.value
						}
						// with no host there are no models: answered as none, so a screen can tell a
						// workspace that has no host from a host that could not be reached
						if (code === undefined && path === "/api/code/models" && request.method === "GET") {
							return HttpServerResponse.jsonUnsafe({ models: [] })
						}
						// any other call of Code that needs one is answered as there being none, not as a 404
						const noHost = code === undefined ? noHostAnswer(path) : undefined
						if (noHost !== undefined) {
							return noHost
						}
						const seen = yield* lookCalls
						if (Option.isSome(seen)) {
							return seen.value
						}
						const lettered = yield* fonts
						if (Option.isSome(lettered)) {
							return lettered.value
						}
						const drawn = yield* logos
						if (Option.isSome(drawn)) {
							return drawn.value
						}
						const skills = yield* skillImports
						if (Option.isSome(skills)) {
							yield* settledIfWritten
							return skills.value
						}
						const titled = yield* pageTitles
						if (Option.isSome(titled)) {
							return titled.value
						}
						const webbed = yield* webPages
						if (Option.isSome(webbed)) {
							return webbed.value
						}
						const pictured = yield* thumbRoute
						if (Option.isSome(pictured)) {
							return pictured.value
						}
						const filed = files.route(path, request.method)
						if (Option.isSome(filed)) {
							return yield* filed.value
						}
						if (path === RPC_PATH) {
							return yield* Effect.ensuring(rpc, settledIfWritten).pipe(
								Effect.provideService(
									HttpServerRequest,
									request.modify({ headers: trusted(request.headers) }),
								),
							)
						}
						return HttpServerResponse.text("Not Found", { status: 404 })
					}).pipe(limitCall),
					/** An email the mail worker read: taken by the automation whose address it is, or sent back. */
					mailed: (mail: Mail) => Effect.ensuring(automationMail(mail), settled),
					knows: (to: string) => automationKnows(to),
					/** The object's alarm rang, after the scheduled callbacks ran: one set before the clocks rode on them seeds their ring. */
					alarm: () => scheduler.seed,
					/** The server's gates, asked before it hands a line to a machine's object. */
					shellReach: (session: string, email: string) =>
						Effect.map(Clock.currentTimeMillis, (at) => gate.shellReach(session, email, at)),
					/** Whether someone shown a running app may still look: see Previews.ts. */
					looks: (grant: Grant) =>
						Effect.map(Clock.currentTimeMillis, (at) => gate.looks(grant, at)),
					/** What the server's Worker asks of a file before it carries its bytes: see FileGate.ts. */
					fileReading: fileGate.reading,
					fileWriting: fileGate.writing,
					fileArrived: fileGate.arrived,
					/** What someone with a public link is shown: see LinkRoutes.ts. */
					guestPage: guestGate.page,
					guestMark: guestGate.mark,
					guestFile: guestGate.file,
					/** What the server's Worker asks of a session's feed before it carries it: see CodeFeedGate.ts. */
					feedOpening: openingOfFeed,
					/** The replies being written on a machine in a session, for the live page; not stored. */
					previewsOf: (id: string) =>
						Effect.sync(() =>
							[...(previews.get(id) ?? [])].map(([event, text]) => ({ id: event, text })),
						),
					/**
					 * What a session on a machine said after a place, for the live page to follow. `own`: for its
					 * person. A Worker from before this asks for nobody's, so it carries nothing that is theirs.
					 */
					eventsOf: (id: string, after: number, own?: boolean) =>
						Effect.sync(() => board.code.eventsOf(id, after, own)),
					feedSaw: (id: string, item: CodeFeedItem) =>
						codeFeed === undefined
							? Effect.void
							: Effect.andThen(codeFeed.saw(id, item), tendNames),
					feedGone: (id: string) => (codeFeed === undefined ? Effect.void : codeFeed.gone(id)),
					botFeedOpening: (id: string, caller: string) =>
						botFeed === undefined
							? Effect.succeed<Decided<{ readonly run: string | null }>>({
									ok: true,
									value: { run: null },
								})
							: botFeed.opening(id, caller),
					botFeedSaw: (id: string, item: CodeFeedItem) =>
						botFeed === undefined ? Effect.void : botFeed.saw(id, item),
					admitMachine: (machine: string, owner: string, name: string) =>
						Effect.map(Clock.currentTimeMillis, (at) =>
							gate.admit(machine, owner, name, at)
								? ("admitted" as const)
								: gate.unclaimed()
									? ("unclaimed" as const)
									: ("ended" as const),
						),
					/**
					 * A machine's line came up: a reading, so a beat, and open pages are told. A workspace that
					 * has only now started has its machines still to look at.
					 */
					lineOpened: () =>
						Effect.andThen(Effect.andThen(Effect.sync(board.beat), tell), scheduler.wake),
					// A page says only where it is; anything else is dropped unread.
					webSocketMessage: (socket: Cloudflare.WebSocket, message: string | ArrayBuffer) =>
						Effect.suspend(() => {
							const sitter = sitterOf(socket.ws)
							if (sitter === undefined) {
								return Effect.void
							}
							room.said(sitter, message)
							// what came in front of its person need not stand on their other devices
							const tended =
								sitterOf(socket.ws)?.seat.front === sitter.seat.front ? Effect.void : pushes.tend
							// a design just opened can be drawn now, when its small picture waited for a page
							const here = sitterOf(socket.ws)?.seat.here ?? null
							return here !== null && here !== sitter.seat.here && here.startsWith("doc_")
								? Effect.andThen(tended, scheduler.wake)
								: tended
						}),
					webSocketClose: (socket: Cloudflare.WebSocket, code: number, reason: string) =>
						gone(socket).pipe(
							Effect.andThen(
								Effect.try({
									try: () => socket.ws.close(code, reason),
									catch: () => undefined,
								}),
							),
							Effect.ignore,
						),
					// a socket that drops with no goodbye (a page unloading, a lost network) has left too
					webSocketError: (socket: Cloudflare.WebSocket) => gone(socket),
				}
			}).pipe(Effect.provide([SecureRandom.layerWebCrypto, Cloudflare.DurableObjectCallbacks])),
	),
) {}

/**
 * The name of the one workspace's object. A new name is a new, empty database: this one
 * began when tasks became issues, and was filled from a backup of the one before.
 */
const WORKSPACE = "kira"

/** The one workspace this server holds. */
export const workspace = Effect.map(Workspace, (objects) => () => objects.getByName(WORKSPACE))
