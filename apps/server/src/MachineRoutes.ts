import { isBefore } from "@kira/board/Versions"
import {
	CONNECTOR,
	CONNECTOR_OLDEST,
	UPDATE_CONNECTOR,
	versionIn,
} from "@kira/wire/ConnectorInstall"
import type { Board } from "@kira/board/Board"
import { NewRun } from "@kira/board/CodeScriptRuns"
import { isKeptPort, RunLogWant, RunShared } from "@kira/board/RunWords"
import type { RunLogTold, RunShown, RunWanted } from "@kira/board/RunWords"
import { entering, shownAt } from "./Previews.ts"
import type { Grant, PreviewKeys } from "./PreviewKeys.ts"
import { PickAsked, PickWant } from "@kira/board/PickWords"
import type { PickOpened, PickTold } from "@kira/board/PickWords"
import { ownOrigin } from "./RouteCalls.ts"
import { botSystem } from "./CheckfuTools.ts"
import {
	HOSTED_HARNESS,
	SESSION_ENDED,
	SHOWN_MOST,
	shownKey,
	stateIn,
	terminalIn,
} from "@kira/board/CodeSessions"
import type { CodeSession, ForkedFrom, GoesOn } from "@kira/board/CodeSessions"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { NewMachine } from "@kira/board/Machines"
import { repoName } from "@kira/board/Projects"
import { Repo } from "@kira/board/RepoAddress"
import { ArrangeChange } from "@kira/board/MachineArranging"
import { machineServers, toolServersIn } from "@kira/board/ToolServers"
import type { ServerTried } from "@kira/board/ToolServers"
import type { Arranged, StartBranches } from "@kira/board/MachineArranging"
import type { MachineConversations } from "@kira/board/MachineConversations"
import { digestOf, newHookSecret } from "@kira/board/HookSecret"
import { fileQuery, trackedName, holdsSecret, SECRET_HIDDEN } from "@kira/board/MachineWords"
import type { FilePatch } from "@kira/board/MachineWords"
import type { SentWith } from "@kira/board/SentWith"
import { isRefused, refusal } from "@kira/board/Refused"
import type { Refused } from "@kira/board/Refused"
import { trustOf } from "@kira/board/SessionBase"
import type { SessionBase } from "@kira/board/SessionBase"
import { foldersOf, SetupAnswer } from "@kira/board/SetupWords"
import { onGitHub } from "@kira/board/PullRequests"
import { person } from "@kira/board/Values"
import type { Actor } from "@kira/board/Values"
import type {
	ReviewOutcome,
	CommitOutcome,
	MergeOutcome,
	MergeWords,
	NotLanded,
	PullPushOutcome,
	PushOutcome,
} from "@kira/wire/Machine"
import {
	ReviewKey,
	LocalCommit,
	PullWords,
	ACP_SESSIONS,
	RUNS_BOTS,
	MACHINE_CAN_HEADER,
	MACHINE_HEADER,
	MACHINE_NAME_HEADER,
	SAID_MOST,
} from "@kira/wire/Machine"
import {
	Admitted,
	CallingMachine,
	MachineApi,
	MACHINE_BODY_MOST,
	MachineBadInput,
	MachineConflict,
	MachineTooOld,
	MachineNotAllowed,
	MachineNotFound,
	MachineSignedOut,
} from "@kira/wire/MachineApi"
import type {
	FilesTold,
	FilesWant,
	MachineArchiving,
	MachineSession,
	ShellsTold,
	FolderActAsked,
	FolderActTold,
	ShellsWant,
	SessionState,
	TurnTold,
	TurnWant,
} from "@kira/wire/MachineApi"
import { bytes } from "effect/ByteSize"
import * as Clock from "effect/Clock"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import { HttpApiBuilder } from "effect/http-api"
import * as Headers from "effect/http/Headers"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import { causeResponse } from "effect/http/HttpServerError"
import { HttpServerRequest, MaxBodySize } from "effect/http/HttpServerRequest"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { Answered, answerFor, askBoard } from "./Answered.ts"
import { editWaiting, originalText } from "./WaitingChange.ts"
import { attachedAsk } from "./AttachedAsk.ts"
import { sendComments, sendPullComments } from "./CommentSending.ts"
import type { ModeAsked, PatchAsked, SayAsked, StopAsked } from "./Machine.ts"
import { makeMachineWaiting } from "./MachineWaiting.ts"
import { MessagePictures, refusedMessage, UNREAD_MESSAGE } from "./MessagePictures.ts"
import type { pullFromHost } from "./PullFromHost.ts"
import { makePullMerging, personsPress } from "./PullMerging.ts"
import type {
	AgentSetting,
	ArrangeAnswer,
	Arranging,
	BranchesOf,
	ConversationsOf,
	ForgetAnswer,
	LandAnswer,
	Said,
} from "./Relay.ts"
import { PICTURE_KINDS } from "./Relay.ts"
import { answeringFault, recovering } from "./Recover.ts"
import { makeSessionFiles } from "./SessionFileRoutes.ts"
import { makeSessionShells } from "./SessionShellRoutes.ts"
import { makeSessionTurns } from "./SessionTurnRoutes.ts"
import { givenFile } from "./UploadedFiles.ts"
import { onScreen, signedInAs } from "./Callers.ts"

/**
 * What a person's machine, and the gates in front of it, ask of the board.
 *
 * The gates, asked by the server before it hands a line to a machine's
 * object:
 *
 *   shellReach  may this person have a line to a shell or the browser of this session: its owner alone
 *   admit    is this still the machine its sign-in was for
 *
 * The machine's own calls, declared in the wire package's `MachineApi` and
 * answered here. The door forwards them once it has checked the machine's
 * sign-in and named the machine and its owner in the headers:
 *
 *   GET  /machine/sessions   the live sessions on this machine, and its own id → { machine, sessions }
 *   GET  /machine/projects?name=…  the live projects with that name → { projects: [{ id, title }] }
 *   GET  /machine/file?session=…&file=…  the bytes of a file its person gave a session before it began
 *   POST /machine/placed     { session, terminal }: the machine started its terminal
 *   POST /machine/told       { session, state, why? }: how the session's coding agent stands,
 *                            and with "ended" before a terminal, why it could not start
 *   POST /machine/key        { session }: a new key to kira's door for a session its person gave
 *                            kira's tools → { key }; the one before opens nothing
 *   POST /machine/housed     { session, place }: where on the machine it works
 *   POST /machine/offers     { session, options }: what its agent lets its person choose
 *   POST /machine/worked     { session, work }: the files its work changed there, and line counts
 *   POST /machine/run        { session, id, state }: how its run of its project's run script stands
 *   POST /machine/shown      { session, text }: the end of what its terminal showed, as text
 *
 * A machine is connected in kira the first time its sign-in is used: the
 * door names it, its owner and what it called itself, and the board makes
 * its row then. A sign-in that is never used leaves nothing behind.
 *
 * And four routes for a page, answered here because the same gate guards them:
 *
 *   GET /api/code/sessions/:id/shown   what its terminal showed, to whoever may watch it
 *   GET /api/code/machines/:id/setup    how a machine is set up (the folder kept for each project, the
 *                                      model of each tool), read from it now, for its owner alone → Arranged
 *   POST /api/code/machines/:id/setup   { change } changes one thing of it, its owner's alone → Arranged
 *   POST /api/code/machines/:id/uploads/:session   a file (name in x-file-name) for a session that is
 *                                      to begin on that machine, its owner's alone → { name }
 *   GET /api/code/machines/:id/branches?project=…   the branches a session of a project can start from
 *                                      there, read from it now, for its owner alone → StartBranches
 *   GET /api/code/machines/:id/conversations?project=…&agent=…   the conversations its owner had with
 *                                      an agent there, for them alone → MachineConversations
 *   GET /api/code/sessions/:id/patch?path=…   one file its work changed, read from its
 *                                      machine now, for the person whose session and machine
 *                                      it is, and nobody else
 *   POST /api/code/sessions/:id/messages    { text, pictures? } says it to its agent, in its terminal →
 *                                           { outcome }: "sent", or "queued" until it rests;
 *                                           with mode "steer", "steered" when it went into its work
 *                                           with mode "queue", "queued" and its `id`: kira holds it
 *   GET /api/code/sessions/:id/waiting      { waiting }: what waits for its agent, the oldest first
 *   POST /api/code/sessions/:id/waiting/:message/send   sends one kept for its owner to send →
 *                                           { outcome }: "sent", or "queued" until its agent rests
 *   PATCH /api/code/sessions/:id/waiting/:message  edits an unsent instruction
 *   DELETE /api/code/sessions/:id/waiting/:message  takes it back
 *   POST /api/code/sessions/:id/pull-comments  { ids } the same of those on its pull request
 *   POST /api/code/sessions/:id/comments    { ids, settle? } says those comments on its changes to its
 *                                           agent, once it rests: none is held for it
 *   POST /api/code/sessions/:id/option      { option, value }: its agent's model, or what else it lets be
 *                                           set, by its own ids, from now on; the feed says each change
 *   POST /api/code/sessions/:id/mode        { mode }: its agent works in one of its own ways from now on
 *   POST /api/code/sessions/:id/interrupt   stops its agent's turn, as its stop key does
 *   GET, POST, DELETE /api/code/sessions/:id/shells…   the shells in its folder (SessionShellRoutes.ts)
 *   GET /api/code/sessions/:id/run          { script, run, yours }: its project's run script, and how
 *                                           the session's run of it stands; to a member it is shared
 *                                           with, `answers`: the ports kept for it that answer now
 *   POST /api/code/sessions/:id/run         { id } runs it where the session works, its owner's alone
 *   DELETE /api/code/sessions/:id/run/:run  stops that run
 *   GET /api/code/sessions/:id/run/:run/log?after=  RunLogTold: what it wrote from that line on, and
 *                                           where it answers, its owner's alone, from the machine
 *   POST /api/code/sessions/:id/run/:run/shared  { shared } lets members open its app, or no more
 *   GET /api/code/sessions/:id/run/:run/preview?port=&to=&picked=&pick=  sends a browser on to that app, at
 *                                           an address of its own on another domain (Previews.ts)
 *   POST /api/code/sessions/:id/run/:run/pick  { port, away? } → { port, token, origin }: that app once
 *                                           more, at an address of its machine's own computer, with the
 *                                           picker in it; away, `origin` is where kira shows it
 *   POST /api/code/sessions/:id/push        its machine pushes its branch and opens its pull request →
 *                                           { url, left }: where it is, and how many changed files
 *                                           were not committed, so are only on that machine
 *   POST /api/code/sessions/:id/push-to-pull    its machine pushes its work onto the branch of the pull
 *                                           request it started from (its repository's own, never a
 *                                           fork's, never forced) → { left }
 *   GET /api/code/sessions/:id/merge?pull=…      that pull request as the code host says it stands now
 *   POST /api/code/sessions/:id/merge       { pull, head, anyway?, later? } its machine merges it at that commit
 *   POST /api/code/sessions/:id/end         ends its terminal, now or when its machine is back;
 *                                      both its owner's alone, and here only for a session on
 *                                      a machine: one on the host is CodeRoutes'
 *
 * A machine acts as nobody but its owner, and only to say where a session's
 * terminal is and how it stands. It reads no issue or message, and no file but the ones
 * its person gave a session of its own before it began. A changed file its
 * person asks to read is answered on its line and passed to that person's page: no byte of
 * it is kept or logged, but the lines they put a comment on: those stay with it, theirs to read. Of a terminal, only the
 * end of what it showed passes through here, into the workspace's bucket: the board keeps how
 * much, never the text, and nothing of it is logged. It is kept until its session is archived. Of projects it learns an id and a name: the ones its sessions are filed
 * under, and one its person names to it, so it can keep a folder of its own for each.
 */

/** What a gate answers: the thing asked for, or why not, as an HTTP status and a sentence. */
export type Gated<A> =
	| ({ readonly ok: true } & A)
	| { readonly ok: false; readonly status: number; readonly error: string }

const gated = <A>(work: () => A): Gated<A> => {
	try {
		return { ok: true, ...work() }
	} catch (error) {
		const { status, message } = answerFor(error)
		return { ok: false, status, error: message }
	}
}

/** What a machine is told when it is signed in before anyone has started the workspace. */
export const UNCLAIMED = "Sign in to kira once to claim this workspace, then connect again."

/** What the machine called itself when it signed in, as the door passes it on. */
export const nameIn = (headers: Headers.Headers) => {
	const sent = Option.getOrElse(Headers.get(headers, MACHINE_NAME_HEADER), () => "")
	try {
		return decodeURIComponent(sent).trim().slice(0, 80).trim() || "A machine"
	} catch {
		return "A machine"
	}
}

/** The declared refusal for each status a refusal of the board's comes to. */
const REFUSED = {
	400: MachineBadInput,
	401: MachineSignedOut,
	403: MachineNotAllowed,
	404: MachineNotFound,
	409: MachineConflict,
	426: MachineTooOld,
} as const
const isDeclared = (status: number): status is keyof typeof REFUSED => status in REFUSED

/**
 * Asks the board for a machine: a refusal becomes the declared answer with
 * the status it has always had, and a fault of ours stays a fault.
 */
const asked = <A>(work: () => A) =>
	Effect.suspend(() => {
		try {
			return Effect.succeed(work())
		} catch (error) {
			const { status, message } = answerFor(error)
			return isDeclared(status)
				? Effect.fail(new REFUSED[status]({ error: message }))
				: Effect.die(error)
		}
	})

/** What the routes need of the bucket: to keep a text or a file under a key, read it back, and delete it. */
interface ShownBucket<E, R, BodyE> {
	readonly put: (key: string, kept: string | Uint8Array) => Effect.Effect<unknown, E, R>
	readonly get: (
		key: string,
	) => Effect.Effect<{ readonly body: Stream.Stream<Uint8Array, BodyE> } | null, E, R>
	readonly delete: (keys: Array<string>) => Effect.Effect<unknown, E, R>
}
const SHOWN_ROUTE = /^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/shown$/u
const NAMES_ROUTE = /^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/names$/u
const PATCH_ROUTE = /^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/patch$/u

/** Asks a machine's own object for one changed file of a session. */
type AskPatch = (machine: string, session: string, path: string) => Effect.Effect<PatchAsked>

/** What a machine that never answers is taken for: one built before it could be asked. */
export const PATCH_UNANSWERED =
	"Its machine did not answer. Update the connector on that machine to read patches."
/** What is said when the machine's line is not up. */
export const PATCH_OFFLINE =
	"Its machine is not connected right now. Run the kira connector there, then open the file again."

/** What the routes need of a machine's own object to stop and end a session there. */
export interface MachineHand {
	readonly names: (
		machine: string,
		session: string,
		query: string,
	) => Effect.Effect<ReadonlyArray<string>>
	/** The files of a project's repository on the machine whose path holds some letters. */
	readonly folderNames: (
		machine: string,
		of: BranchesOf,
		query: string,
	) => Effect.Effect<ReadonlyArray<string>>
	/** Stops what a session's agent is doing. */
	readonly stop: (machine: string, session: string) => Effect.Effect<StopAsked>
	/** Has a session's agent work in one of its ways. */
	readonly setting: (
		machine: string,
		session: string,
		asked: AgentSetting,
	) => Effect.Effect<ModeAsked>
	/** Says something to a session's agent. */
	readonly say: (
		machine: string,
		session: string,
		said: Said,
		/** a bot's conversation: only a connector that says it runs those is told anything of one */
		toBot?: boolean,
	) => Effect.Effect<SayAsked>
	/** Whether its line is up. */
	readonly online: (machine: string) => Effect.Effect<boolean>
	/** Whether its line is up and its connector is too old to be handed words. */
	readonly outdated: (machine: string) => Effect.Effect<boolean>
	/** Whether its line is up and its connector can run a project's run script. */
	readonly runs: (machine: string) => Effect.Effect<boolean>
	/** Has a deleted session's leftovers removed, and answers what came of it: gone, what stayed, or that it could not be asked. */
	readonly forget: (machine: string, session: string) => Effect.Effect<ForgetAnswer>
	/** Whether its line is up and its connector fetches the files given to a session before it began. */
	readonly takesFiles: (machine: string) => Effect.Effect<boolean>
	readonly commit: (
		machine: string,
		session: string,
		request: LocalCommit,
		/** its agent is still there, at rest: only a connector that commits between turns is asked */
		atRest: boolean,
		/** which of its several repositories, here and in the two below: the first where none is named */
		repo?: string,
	) => Effect.Effect<LandAnswer<CommitOutcome>>
	readonly review: (
		machine: string,
		session: string,
		repo?: string,
	) => Effect.Effect<LandAnswer<ReviewOutcome>>
	readonly push: (
		machine: string,
		session: string,
		fixes: string | null,
		snapshot?: string,
		as?: PullWords,
		repo?: string,
	) => Effect.Effect<LandAnswer<PushOutcome>>
	/** Pushes a session's work onto the branch of the pull request it started from, which is its own repository's. */
	readonly pushTo: (
		machine: string,
		session: string,
		number: number,
		branch: string,
		snapshot?: string,
	) => Effect.Effect<LandAnswer<PullPushOutcome>>
	/** Merges a session's pull request, at that commit alone. */
	readonly merge: (
		machine: string,
		session: string,
		pull: MergeWords,
	) => Effect.Effect<LandAnswer<MergeOutcome>>
	/** Asks about a session's turns, or puts its files back to before one. */
	readonly turns: (
		machine: string,
		session: string,
		want: TurnWant,
	) => Effect.Effect<LandAnswer<TurnTold>>
	/** What a session's run wrote, and where it answers. */
	readonly runLog: (
		machine: string,
		session: string,
		want: RunLogWant,
	) => Effect.Effect<LandAnswer<RunLogTold>>
	/** Shows a session's app on its machine's own computer, with the picker in it. */
	readonly pick: (
		machine: string,
		session: string,
		want: PickWant,
	) => Effect.Effect<LandAnswer<PickTold>>
	/** Reads the files in a session's worktree. */
	readonly files: (
		machine: string,
		session: string,
		want: FilesWant,
	) => Effect.Effect<LandAnswer<FilesTold>>
	/** Does one thing for a bot in a folder of its person's on that computer. */
	readonly folderAct: (
		machine: string,
		asked: FolderActAsked,
	) => Effect.Effect<LandAnswer<FolderActTold>>
	/** Lists the shells in a session's folder, opens one or closes one. */
	readonly shells: (
		machine: string,
		session: string,
		want: ShellsWant,
	) => Effect.Effect<LandAnswer<ShellsTold>>
	/** The branches a session of a project can start from on a machine. */
	readonly branches: (machine: string, of: BranchesOf) => Effect.Effect<LandAnswer<StartBranches>>
	/** The conversations a machine's owner had with an agent there. */
	readonly conversations: (
		machine: string,
		of: ConversationsOf,
	) => Effect.Effect<LandAnswer<MachineConversations>>
	/** Reads or changes how a machine is set up. */
	readonly arrange: (machine: string, asked: Arranging) => Effect.Effect<ArrangeAnswer>
	/** The board has something new for the machine: it looks, if its line is up. */
	readonly poke: (machine: string) => Effect.Effect<void>
}
const ARRANGE_ROUTE = /^\/api\/code\/machines\/(machine_[0-9a-f]{32})\/setup$/u
const CONVERSATIONS_ROUTE = /^\/api\/code\/machines\/(machine_[0-9a-f]{32})\/conversations$/u
const BRANCHES_ROUTE = /^\/api\/code\/machines\/(machine_[0-9a-f]{32})\/branches$/u
const FOLDER_NAMES_ROUTE = /^\/api\/code\/machines\/(machine_[0-9a-f]{32})\/names$/u
const GIVE_ROUTE =
	/^\/api\/code\/machines\/(machine_[0-9a-f]{32})\/uploads\/(code_[0-9a-z]{8,64})$/u
/** Said of a machine whose connector would start a session without its files. */
export const FILES_OUTDATED = `The kira connector on that machine is too old to take files. Run git pull in its clone of kira, restart ${CONNECTOR} run, then start the session again.`
export const FILES_OFFLINE = "That machine is not connected right now, so it can't take files."
const ArrangeRequest = Schema.Struct({ change: ArrangeChange })
const WAITING_ROUTE =
	/^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/waiting(?:\/([0-9a-z_]{1,64})(\/send)?)?$/u
/** A yes is not taken here, whoever says it: the machine goes by what was said there. */
const SETUP_UNREAD =
	"Setup is allowed on the machine itself. Load this page again to see how, or to start without it."
const SETUP_ROUTE = /^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/setup$/u
const RUN_ROUTE =
	/^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/run(?:\/([0-9a-z_]{1,64})(?:\/(log|shared|preview|pick))?)?$/u
const LAND_ROUTE =
	/^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/(commit|review|push|push-to-pull|merge)$/u
const AgentWord = Schema.String.check(Schema.isMaxLength(200))
const readSetting = Schema.decodeUnknownEffect(
	Schema.Union([
		Schema.Struct({ mode: AgentWord }),
		Schema.Struct({ option: AgentWord, value: AgentWord }),
	]),
)
const ACT_ROUTE =
	/^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/(messages|comments|pull-comments|interrupt|mode|option|end)$/u
const SayRequest = Schema.Struct({
	text: Schema.String,
	pictures: Schema.optional(MessagePictures),
	/** into its work now, or once it rests; left out, now if it rests and else once it does */
	mode: Schema.optional(Schema.Literals(["steer", "queue"])),
	/** an answer to a permission ask of an agent that is not in a terminal */
	pick: Schema.optional(
		Schema.Struct({
			ask: Schema.String.check(Schema.isMaxLength(200)),
			option: Schema.NullOr(Schema.String.check(Schema.isMaxLength(200))),
		}),
	),
})
/** What is asked of the messages that wait: to read them, or to send one or take it back. */
type WaitingChange =
	| { readonly _tag: "List" }
	| { readonly _tag: "Send" | "TakeBack" | "Edit"; readonly message: string }
const waitingChange = (
	method: string,
	message: string | undefined,
	isSend: boolean,
): WaitingChange | undefined => {
	if (message === undefined) {
		return method === "GET" ? { _tag: "List" } : undefined
	}
	if (isSend) {
		return method === "POST" ? { _tag: "Send", message } : undefined
	}
	if (method === "PATCH") {
		return { _tag: "Edit", message }
	}
	return method === "DELETE" ? { _tag: "TakeBack", message } : undefined
}
/** What is said when a machine's connector doesn't check which program it types to. */
const UPDATE_TO_SEND = "Update the connector on this machine to send messages from here."

/** What is said when a message names things of kira's and its machine's connector would not tell its agent them. */
const UPDATE_TO_ATTACH =
	"Update the connector on this machine to send what this names from kira, or leave it out. Nothing was sent."

/** Why a message did not reach an agent, in words; null when it did, or is held for it. */
const sayRefused = (asked: SayAsked): string | null => {
	switch (asked._tag) {
		case "Offline": {
			return "Its machine is not connected right now, so this was not sent."
		}
		case "Outdated": {
			return UPDATE_TO_SEND
		}
		case "Unanswered": {
			return "Its machine did not answer, so its agent may have this all the same. Look in the conversation before you send it again."
		}
		case "Answered": {
			switch (asked.outcome) {
				case "sent":
				case "steered":
				case "queued": {
					return null
				}
				case "asks": {
					return "It waits on an answer. Answer in the terminal first."
				}
				case "busy": {
					return "It is at work, so this was not sent. Send it once it rests."
				}
				case "full": {
					return "Too many messages wait for it already. Send this once it has read some."
				}
				case "no_terminal": {
					return asked.why ?? "Its agent is no longer running there."
				}
				case "failed": {
					return "This could not be typed into its terminal. Look there before you send it again."
				}
			}
		}
	}
}

/** Why an answer to an agent's ask was not taken, in words: what is not known is said so. */
const notAnswered = (asked: SayAsked): string =>
	asked._tag === "Unanswered"
		? "Its machine did not say whether it took your answer. Look in the conversation before you answer again."
		: asked._tag === "Answered"
			? asked.outcome === "no_terminal"
				? "Its agent is no longer running there, so this was not answered."
				: "It no longer asks this, so your answer was not used."
			: "Your answer did not reach the machine. It may be offline."

/**
 * Whether what was said to an agent was turned away with nothing of it typed. No answer leaves that
 * unknown, and so does one that could not say whether its words went in.
 */
const turnedAway = (asked: SayAsked): boolean =>
	asked._tag === "Offline" ||
	asked._tag === "Outdated" ||
	(asked._tag === "Answered" && asked.outcome !== "failed")

/** Why a stop did not stop it, in words; null when it did. */
export const stopRefused = (asked: StopAsked): string | null => {
	switch (asked._tag) {
		case "Offline": {
			return "Its machine is not connected right now, so nothing was stopped."
		}
		case "Unanswered": {
			return "Its machine did not answer. Update the connector on that machine to stop it from here."
		}
		case "Answered": {
			switch (asked.outcome) {
				case "stopped":
				case "exited": {
					return null
				}
				case "still_working": {
					return "Its stop key was pressed, and it is still working. Try again, or type in its terminal."
				}
				case "unknown": {
					return "Its stop key was pressed. Its tool doesn't say whether it stopped: look in its terminal."
				}
				case "no_terminal": {
					return "Its terminal is no longer there."
				}
			}
		}
	}
}

/** Why an agent does not work as it was asked to, in words; null when it does. */
const modeRefused = (asked: ModeAsked): string | null => {
	switch (asked._tag) {
		case "Offline":
			return "Its machine is not connected right now, so nothing was changed."
		case "Outdated":
			return `The connector on its machine is too old to change this. ${UPDATE_CONNECTOR}`
		case "Unanswered":
			return "Its machine did not answer. Look again in a moment to see how it works now."
		case "Answered":
			switch (asked.outcome) {
				case "set":
					return null
				case "refused":
					return "The agent said no, and works as it did."
				case "not_running":
					return "Its agent is not running on that machine now."
			}
	}
}

/** What git or gh said of it, after kira's own words. */
const andSaid = (words: string, said: string) => (said === "" ? words : `${words} It said: ${said}`)

/** What is said where nobody saw how it ended. */
const MAY_BE_LANDED =
	"Its machine did not answer in time, and it may be done all the same. Look on GitHub before you press again."

/** Why a session's work did not land from its machine, in words. */
const notLanded = (why: NotLanded, said: string): string => {
	switch (why) {
		case "no_worktree": {
			return "That machine keeps no branch for this session."
		}
		case "no_remote": {
			return "Its repository has no remote named origin to push to."
		}
		case "default_unknown": {
			return "Its repository doesn't say which branch is its default, so nothing was pushed."
		}
		case "default_branch": {
			return "Its branch is the repository's default branch. kira never pushes that one."
		}
		case "nothing_committed": {
			return "Nothing is committed on its branch, so there is nothing to push. Commit its changes on that machine first."
		}
		case "no_gh": {
			return "The gh command isn't on that machine, so nothing was done. Install it there, or use the commands under Changes."
		}
		case "signed_out": {
			return "gh isn't signed in on that machine, so nothing was done. Run gh auth login there, then press again."
		}
		case "push_failed": {
			return andSaid("git didn't push its branch.", said)
		}
		case "pull_failed": {
			return andSaid("Its branch was pushed, but gh didn't open the pull request.", said)
		}
		case "not_its_pull": {
			return "That machine doesn't find this pull request to be from the session's branch, so it was not merged."
		}
		case "merge_failed": {
			return andSaid("gh didn't merge it.", said)
		}
		case "not_waited": {
			return "GitHub would have merged it with checks still running, so it was not merged."
		}
		case "not_known": {
			return MAY_BE_LANDED
		}
	}
}

/** What a machine refused when asked to push onto a pull request's branch: its words, not the merge's. */
const pushToWords = (why: NotLanded, said: string): string =>
	why === "not_its_pull"
		? "That machine doesn't find this session to have started from that pull request, so nothing was pushed."
		: why === "push_failed"
			? andSaid(
					"git didn't push to that pull request's branch. It never forces: pull what is new there into the session's branch first.",
					said,
				)
			: notLanded(why, said)

const not = (message: string) => Effect.fail(new Answered({ status: 409, message }))
/** What a machine was asked to land came to, or why it did not, as an answer. */
const landed = <Done extends { readonly _tag: string }>(
	asked: LandAnswer<
		Done | { readonly _tag: "Refused"; readonly why: NotLanded; readonly said: string }
	>,
	/** the words for a refusal: those of a push, unless said */
	words: (why: NotLanded, said: string) => string = notLanded,
): Effect.Effect<Done, Answered> => {
	switch (asked._tag) {
		case "Offline": {
			return not("Its machine is not connected right now, so nothing was done.")
		}
		case "Outdated": {
			return not("Update the connector on that machine to do this from here.")
		}
		case "Unanswered": {
			return not(MAY_BE_LANDED)
		}
		case "Answered": {
			const { outcome } = asked
			return "why" in outcome ? not(words(outcome.why, outcome.said)) : Effect.succeed(outcome)
		}
	}
}

/** What a machine's setup was read or changed to, or why its page has no answer. */
const arrangedOf = (asked: ArrangeAnswer): Effect.Effect<Arranged, Answered> => {
	switch (asked._tag) {
		case "Offline": {
			return not("This machine is not connected right now. Run the kira connector there first.")
		}
		case "Outdated": {
			return not("Update the connector on this machine to set it up from here.")
		}
		case "Unanswered": {
			return not(
				"This machine did not answer in time. Load this page again to see how it stands. If it still doesn't answer, update its connector.",
			)
		}
		case "Answered": {
			return Effect.succeed(asked.arranged)
		}
	}
}

/** What checking a bot's program on a machine came to, or why it was not checked. */
export const programTriedOf = (asked: ArrangeAnswer): Effect.Effect<ServerTried, Refused> => {
	switch (asked._tag) {
		case "Offline":
			return Effect.fail(
				refusal(
					"Unavailable",
					"That machine is away. Start the kira connector there, then check again.",
				),
			)
		case "Outdated":
			return Effect.fail(
				refusal(
					// another check says the same until its person updates it
					"NotAllowedHere",
					"The connector on that machine can't run a program for a bot yet. Update it there, then check again.",
				),
			)
		case "Answered":
			if (asked.arranged._tag === "Tried") {
				return Effect.succeed(asked.arranged.result)
			}
			break
		case "Unanswered":
			break
	}
	return Effect.fail(
		refusal("Unavailable", "That machine did not answer in time. Check the program again."),
	)
}

/** What a page is answered for a file: what the machine said, or why it said nothing. */
const patchAnswered = (asked: PatchAsked): FilePatch =>
	asked._tag === "Answered"
		? asked.patch
		: { _tag: "Failed", why: asked._tag === "Offline" ? PATCH_OFFLINE : PATCH_UNANSWERED }
const utf8 = new TextEncoder()

/** A page's route answered: a refusal as its sentence, a fault of ours as one too. */
const answering = <R2>(
	call: { readonly method: string; readonly path: string },
	found: Effect.Effect<HttpServerResponse.HttpServerResponse, Answered, R2>,
	fault: string,
) =>
	found.pipe(
		Effect.catchTag("Answered", (refused) =>
			Effect.succeed(
				HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
			),
		),
		answeringFault("code: a request failed", fault, call),
	)

/** The replies being written on machines, by session and by the event each will become. */
interface Previews {
	readonly set: (session: string, id: string, text: string) => void
	readonly clear: (session: string, id: string) => void
	/** all of a session's: it ended, or was purged */
	readonly forget: (session: string) => void
}

export const makeMachineRoutes = <E, R, BodyE>(
	board: Board,
	bucket: ShownBucket<E, R, BodyE>,
	/** how a machine is asked for a file; without it no machine is, and every one reads as not connected */
	askPatch: AskPatch = () => Effect.succeed({ _tag: "Offline" }),
	/** how a machine is asked to stop and end; without it every one reads as not connected */
	hand: MachineHand = {
		names: () => Effect.succeed([]),
		folderNames: () => Effect.succeed([]),
		stop: () => Effect.succeed({ _tag: "Offline" }),
		setting: () => Effect.succeed({ _tag: "Offline" }),
		say: () => Effect.succeed({ _tag: "Offline" }),
		forget: () => Effect.succeed({ _tag: "Offline" }),
		online: () => Effect.succeed(false),
		outdated: () => Effect.succeed(false),
		runs: () => Effect.succeed(false),
		takesFiles: () => Effect.succeed(false),
		commit: () => Effect.succeed({ _tag: "Offline" }),
		review: () => Effect.succeed({ _tag: "Offline" }),
		push: () => Effect.succeed({ _tag: "Offline" }),
		pushTo: () => Effect.succeed({ _tag: "Offline" }),
		merge: () => Effect.succeed({ _tag: "Offline" }),
		turns: () => Effect.succeed({ _tag: "Offline" }),
		files: () => Effect.succeed({ _tag: "Offline" }),
		shells: () => Effect.succeed({ _tag: "Offline" }),
		folderAct: () => Effect.succeed({ _tag: "Offline" }),
		runLog: () => Effect.succeed({ _tag: "Offline" }),
		pick: () => Effect.succeed({ _tag: "Offline" }),
		branches: () => Effect.succeed({ _tag: "Offline" }),
		conversations: () => Effect.succeed({ _tag: "Offline" }),
		arrange: () => Effect.succeed({ _tag: "Offline" }),
		poke: () => Effect.void,
	},
	/** runs work behind an answer: typing a message in may take a minute */
	behind: (work: Effect.Effect<void>) => Effect.Effect<void> = () => Effect.void,
	/** a pull request as the code host says it stands now */
	readPull?: typeof pullFromHost,
	/** a reply being written on a machine, for the live page: transient, never stored; unsaid, none is kept */
	previews: Previews = { set: () => {}, clear: () => {}, forget: () => {} },
	/** a connector before this version is refused, and told how to update */
	oldest: string = CONNECTOR_OLDEST,
	/** the domain running apps are shown at from other devices, and what signs who may look; unset, none is */
	shows?: { readonly domain: string; readonly keys: PreviewKeys },
	/** a bot's conversation on a machine came to rest: what waited for it goes, behind the answer */
	botRested: (chat: string) => Effect.Effect<void> = () => Effect.void,
) => {
	const merging = makePullMerging(board, readPull)
	const waiting = makeMachineWaiting(board, hand, behind)
	/**
	 * Tells a machine of every deleted session it is still to forget: as it is in touch, reading its
	 * sessions, or as one is deleted while its line is up. What it answers is kept on the board:
	 * nothing once it says all is gone, and what it says stayed for its person to see. A machine
	 * that could not be reached writes nothing, so it is asked at its next look.
	 */
	const forgetting = (machine: string) =>
		Effect.flatMap(Clock.currentTimeMillis, (now) =>
			Effect.flatMap(
				// its own rows, read by key: a fault here is the workspace's, and dies as one
				Effect.sync(() => board.code.forgetsOn(machine, now)),
				(pending) =>
					Effect.asVoid(
						Effect.forEach(pending, (session) =>
							Effect.flatMap(hand.forget(machine, session), (answer) =>
								Effect.sync(() => {
									switch (answer._tag) {
										case "Forgotten":
											return board.code.forgot(machine, session)
										case "Left":
											return board.code.couldNotForget(machine, session, answer.left, now)
										case "Outdated":
										case "Unanswered":
											return board.code.couldNotForget(machine, session, null, now)
										case "Offline":
											return undefined
									}
								}),
							),
						),
					),
			),
		)

	/**
	 * The machine, if this is still the one its sign-in was for. Connects it
	 * the first time: only for a member, and never again once revoked.
	 */
	const admitted = (machine: string, owner: string, name: string, at: number) => {
		const actor = (() => {
			try {
				const actor = onScreen(board, owner, at)
				board.people.needs("member", actor)
				return actor
			} catch (error) {
				// a machine that is signed in before anyone has started the workspace is told to, not that it is a stranger
				if (isRefused(error) && error.tag === "NotAMember" && board.people.claiming()) {
					throw refusal("NotAMember", UNCLAIMED)
				}
				throw error
			}
		})()
		try {
			board.machines.get(machine, actor)
		} catch (error) {
			if (!isRefused(error) || error.tag !== "NotFound") {
				throw error
			}
			const made = Schema.decodeOption(NewMachine)({ id: machine, name })
			if (Option.isNone(made)) {
				// what the door named is no machine of kira's: refused, as a machine that is not there is
				throw refusal("BadInput")
			}
			board.machines.connect(made.value, actor)
		}
		return board.machines.admit(machine, owner)
	}

	/** Every call is from a machine the door named, admitted before anything is answered. */
	const admitting = Layer.succeed(Admitted, (answering) =>
		Effect.gen(function* () {
			const request = yield* HttpServerRequest
			const at = yield* Clock.currentTimeMillis
			const owner = Option.getOrUndefined(Headers.get(request.headers, ACTOR_HEADER))
			const machine = Option.getOrUndefined(Headers.get(request.headers, MACHINE_HEADER))
			if (owner === undefined || machine === undefined) {
				// the door names both on every call it lets through: without them the fault is ours
				return yield* Effect.die("A machine's call named no machine or no person")
			}
			const { id } = yield* asked(() => admitted(machine, owner, nameIn(request.headers), at)).pipe(
				// a connector asks again after any other refusal, with its agents still at work there
				Effect.mapError((refused) =>
					board.machines.revoked(machine)
						? new MachineSignedOut({ error: "This machine is no longer connected to kira" })
						: refused,
				),
			)
			// what it can do, said on every call: a kira starts an agent session only where it is said
			const can = Option.getOrUndefined(Headers.get(request.headers, MACHINE_CAN_HEADER))
			const said = (can ?? "").split(",")
			const connector = versionIn(said)
			if (can !== undefined) {
				const acp = said.includes(ACP_SESSIONS)
				yield* asked(() => {
					if (board.machines.saidAcpOf(id) !== acp) {
						board.machines.saidAcp(id, acp)
					}
				})
			}
			yield* asked(() => {
				board.machines.saidConnector(id, connector)
				// said on this very call, or not: one that went back to an older connector is given no bot
				board.machines.saidRunsBots(id, said.includes(RUNS_BOTS))
			})
			if (isBefore(connector, oldest)) {
				return yield* new MachineTooOld({
					error: `This connector is too old for this kira. ${UPDATE_CONNECTOR}`,
				})
			}
			return yield* Effect.provideService(answering, CallingMachine, { machine: id, owner, at })
		}),
	)

	/** A project as a machine is told of it: its id, its name and its repository. */
	const projectOf = (id: string | null) => {
		const project = id === null ? undefined : board.projects.get(id)
		return project === undefined
			? null
			: { id: project.id, title: project.title, repo: project.repo }
	}
	/** What these sessions' projects say is done as a worktree is put away: the ones that say anything. */
	const archivingOf = (sessions: ReadonlyArray<string>): ReadonlyArray<MachineArchiving> => {
		const of = new Map<string, Array<string>>()
		for (const session of sessions) {
			const project = board.code.get(session)?.project ?? null
			if (project !== null) {
				of.set(project, [...(of.get(project) ?? []), session])
			}
		}
		return [...of].flatMap(([id, here]) => {
			const project = board.projects.get(id)
			const script = project?.archive_script ?? null
			const deleteBranch = project?.delete_branch === true
			return project === undefined || (script === null && !deleteBranch)
				? []
				: [{ project: { id, title: project.title }, script, deleteBranch, sessions: here }]
		})
	}
	/** The tool servers a project gives sessions on a machine. */
	const serversOf = (
		project: { readonly tool_servers?: string | null | undefined },
		without: ReadonlyArray<string> = [],
	) => machineServers(toolServersIn(project.tool_servers), board.connections.list(), without)
	/** Those a session is given: none for someone else's code, as in the cloud, since they come with secrets. */
	const toolsOf = (session: {
		readonly id: string
		readonly base: SessionBase | null
		readonly project: string | null
	}) => {
		const project =
			session.project === null || trustOf(session.base) === "foreign"
				? undefined
				: board.projects.get(session.project)
		const servers =
			project === undefined ? [] : serversOf(project, board.code.leftOutOf(session.id))
		return servers.length === 0 ? {} : { servers }
	}
	/** Where a session about to start begins: its pick and its project's base branch; nothing to say of the default. */
	const startOf = (session: {
		readonly base: SessionBase | null
		readonly project: string | null
	}) => {
		const project = session.project === null ? undefined : board.projects.get(session.project)
		const baseBranch = project?.base_branch ?? null
		const folders = foldersOf(project?.checkout_paths ?? "")
		return session.base === null && baseBranch === null && folders.length === 0
			? {}
			: {
					start: {
						base: session.base,
						baseBranch,
						...(folders.length === 0 ? {} : { folders }),
					},
				}
	}
	/** Its repositories, where it has several, each with where it begins until its agent has started. */
	const reposIn = (
		session: Pick<CodeSession, "base" | "life" | "project" | "repos">,
	): Pick<MachineSession, "repos"> => {
		const { repos } = session
		if (repos === undefined) {
			return {}
		}
		const starts = terminalIn(session.life) === null
		const folders =
			starts && session.project !== null
				? foldersOf(board.projects.get(session.project)?.checkout_paths ?? "")
				: []
		return {
			repos: repos.map(({ repo, name, base: baseBranch }, at) => ({
				repo,
				name,
				...(starts
					? {
							start:
								at > 0
									? { base: null, baseBranch }
									: {
											// what was picked, and the folders to check out, are the first one's
											base: session.base,
											baseBranch,
											...(folders.length === 0 ? {} : { folders }),
										},
						}
					: {}),
			})),
		}
	}
	/**
	 * Its run, in words a connector of v0.0.2 reads too (RunWords.ts): without these two it reads none
	 * of its sessions. They go once CONNECTOR_OLDEST is past 0.0.0.
	 */
	const runOf = (session: string): RunWanted | null => {
		const run = board.codeScriptRuns.wanted(session)
		return run?.state._tag === "Going"
			? { ...run, state: { ...run.state, terminal: "none", address: null } }
			: run
	}
	/** The files its person gave a session that is about to start; nothing to say of one given none. */
	const filesOf = (session: { readonly id: string; readonly owner: string }) => {
		const given = board.code.heldFiles(session.id, session.owner, "kira")
		return given.length === 0 ? {} : { files: given.map(({ file, name }) => ({ id: file, name })) }
	}
	/** The machine's own agent that runs a session not in a terminal; nothing said when none is named. */
	const agentOf = (session: string) => {
		const agent = board.code.agentOf(session)
		return agent === null ? {} : { agent }
	}
	/** How the agent of a session another one started is to work, told until it has started. */
	const beginsOf = (session: string) => {
		const begins = board.code.beginsAs(session)
		return begins === null ? {} : { begins }
	}
	/** What a session made from a turn of another begins with, told until its agent has started. */
	const forkOf = ({ forked }: { readonly forked: ForkedFrom | null }) =>
		forked === null
			? {}
			: {
					fork: {
						session: forked.session,
						next: board.code.turnAfter(forked.session, forked.at),
						soFar: board.code.soFar(forked.session, forked.at),
					},
				}

	/** The bots' conversations a machine is to run, each as the machine is told of it. */
	const botsOn = (machine: string): ReadonlyArray<MachineSession> =>
		board.botMachines.onMachine(machine).flatMap((chat) => {
			const bot = board.hosted.get(chat.bot)
			const programs = board.botPrograms.givenTo(chat.bot)
			return bot === undefined
				? []
				: [
						{
							id: chat.id,
							title: chat.title,
							harness: "acp" as const,
							agent: chat.agent,
							lastSeq: chat.lastSeq,
							terminal: chat.terminal,
							state: chat.state,
							// what to ask first, only until its agent has begun
							prompt: chat.terminal === null ? chat.prompt : null,
							project: null,
							tools: true as const,
							bot: {
								id: chat.bot,
								about: botSystem(
									{
										name: bot.name,
										person: board.people.get(chat.person)?.name ?? chat.person,
										instructions: bot.instructions,
										toolsOff: bot.toolsOff,
										sites: bot.sites,
										mayManage: bot.mayManage,
										hasFolders: bot.machineFolders.length > 0,
									},
									false,
									[],
									true,
								),
								held: { toolsOff: bot.toolsOff, sites: bot.sites },
								...(programs.length === 0 ? {} : { programs }),
							},
						},
					]
		})

	/** What a session that goes on from another begins with, told until its agent has started. */
	const goesOnOf = ({
		id,
		goesOn,
	}: {
		readonly id: string
		readonly goesOn: GoesOn | null
	}): Pick<MachineSession, "goesOn"> =>
		goesOn === null ? {} : { goesOn: { ...goesOn, told: board.code.toldOf(id) ?? "" } }
	/** The conversation from before kira it opened, and whether it works in its project's own folder. */
	const openedOf = (session: string): Pick<MachineSession, "conversation" | "inPlace"> => {
		const { conversation, inPlace } = board.code.openedIn(session)
		return {
			...(conversation === null ? {} : { conversation }),
			...(inPlace ? { inPlace } : {}),
		}
	}
	/** Its own machine's word only: a session on another machine is not this one's to speak of. */
	const own = (session: string, machine: string) => {
		if (board.code.get(session)?.machine !== machine) {
			throw refusal("NotYours", "That session is not on this machine.")
		}
	}

	/** The same, for what is said of a bot's conversation too, while the bot runs on that machine. */
	const ownOrBot = (session: string, machine: string) => {
		if (board.botMachines.open(session, machine) === undefined) {
			own(session, machine)
		}
	}
	/**
	 * How a bot's agent stands, as its machine says. One over before it began could not start: its
	 * conversation says why, and its person can try again. A word of one that is over here is nothing.
	 */
	const botTold = (
		{
			session,
			state,
			restarted,
		}: {
			readonly session: string
			readonly state: SessionState
			readonly restarted?: boolean | undefined
		},
		machine: string,
		at: number,
	) =>
		asked(() => {
			// what waited while its machine was off is its person's to send, as in a coding session
			if (restarted === true) {
				board.codeWaiting.holdAll(session, "offline")
			}
			if (state === "ended") {
				previews.forget(session)
			}
			const found = board.botMachines.open(session, machine)
			if (found === undefined) {
				return { state: "ended" as const }
			}
			if (found.terminal !== null) {
				board.botMachines.stood(session, state, at)
				board.hosted.stood(session, state === "ended" ? "idle" : state, at)
			} else if (state === "ended") {
				board.hosted.failChat(session, board.botMachines.whyNotStarted(session), at)
			}
			return { state }
		}).pipe(Effect.tap(() => (state === "idle" ? behind(botRested(session)) : Effect.void)))

	const answers = HttpApiBuilder.group(MachineApi, "machine", (handlers) =>
		handlers.handleAll({
			sessions: () =>
				Effect.map(CallingMachine, ({ machine }) => ({
					machine,
					sessions: board.code
						.onMachine(machine)
						.flatMap((session): ReadonlyArray<MachineSession> =>
							// a session on a machine runs one of the machine's tools, never the host's agent
							session.harness === HOSTED_HARNESS
								? []
								: [
										{
											id: session.id,
											title: session.title,
											harness: session.harness,
											...agentOf(session.id),
											...(session.harness === "acp"
												? { lastSeq: board.code.lastSeq(session.id) }
												: {}),
											terminal: terminalIn(session.life),
											state: stateIn(session.life),
											// what to ask first, only until its terminal has started
											prompt: terminalIn(session.life) === null ? session.prompt : null,
											project: projectOf(session.project),
											ending: session.endAskedAt !== null,
											terminals: [],
											run: runOf(session.id),
											...toolsOf(session),
											...openedOf(session.id),
											...(board.codeKeys.given(session.id) ? { tools: true as const } : {}),
											...(board.code.givenBrowser(session.id) ? { browser: true as const } : {}),
											...(terminalIn(session.life) === null
												? { setup: board.codeSetup.wanted(session.id) }
												: {}),
											...(terminalIn(session.life) === null ? startOf(session) : {}),
											...reposIn(session),
											...(terminalIn(session.life) === null ? forkOf(session) : {}),
											...(terminalIn(session.life) === null ? goesOnOf(session) : {}),
											...(terminalIn(session.life) === null ? beginsOf(session.id) : {}),
											...(terminalIn(session.life) === null ? filesOf(session) : {}),
											...(terminalIn(session.life) === null &&
											session.sentWith?.attached !== undefined
												? { attached: session.sentWith.attached }
												: {}),
										},
									],
						)
						.concat(botsOn(machine)),
					archived: board.code.archivedOn(machine),
					archiving: archivingOf([
						...board.code.onMachine(machine).map(({ id }) => id),
						...board.code.archivedOn(machine),
					]),
					servers: board.projects.withToolServers().flatMap((project) => {
						const servers = serversOf(project)
						return servers.length === 0
							? []
							: [{ project: { id: project.id, title: project.title }, servers }]
					}),
					programs: board.botPrograms.onMachine(machine),
				})).pipe(
					// it reads its sessions every so often: one whose agent rests with something still to
					// read is sent it, however the word that it rests was lost
					Effect.tap(({ sessions }) =>
						Effect.forEach(
							sessions,
							({ id, bot }) => (bot === undefined ? waiting.deliver(id) : Effect.void),
							{ discard: true },
						),
					),
					// the machine is in touch: every deleted session it is still to forget is told it now,
					// behind the answer, which waits for none of it
					Effect.tap(() =>
						Effect.flatMap(CallingMachine, ({ machine }) => behind(forgetting(machine))),
					),
				),
			key: ({ payload: { session } }) =>
				Effect.gen(function* () {
					const { machine, at } = yield* CallingMachine
					// 32 random bytes, marked as a bot's key, which the door passes on as it does a bot's
					const key = `kbt_${(yield* newHookSecret).secret}`
					const digest = yield* digestOf(key)
					// the machine's bot, made with its first key: 16 random bytes of another secret
					const bot = `agent_${(yield* newHookSecret).secret.slice(0, 32)}`
					return yield* asked(() => {
						if (board.botMachines.is(session, machine)) {
							// a bot's own key, as it has one on the agent service: it acts as itself, for its person
							board.botMachines.keyed(session, machine, digest)
							return { key }
						}
						own(session, machine)
						board.codeKeys.keyed(session, machine, { digest, bot }, at)
						return { key }
					})
				}),
			setup: ({ payload: { session, state } }) =>
				Effect.gen(function* () {
					const { machine } = yield* CallingMachine
					const at = yield* Clock.currentTimeMillis
					return yield* asked(() => {
						own(session, machine)
						board.codeSetup.told(session, state, at)
						return { session }
					})
				}),
			projects: ({ query }) => {
				const name = (query.name ?? "").trim().toLowerCase()
				return Effect.succeed({
					projects:
						name === ""
							? []
							: board.projects
									.list({ name }, { take: 50 })
									.entries.filter((project) => project.title.trim().toLowerCase() === name)
									.map((project) => ({ id: project.id, title: project.title })),
				})
			},
			placed: ({ payload: { session, terminal } }) =>
				Effect.flatMap(CallingMachine, ({ machine, owner, at }) =>
					asked(() => {
						if (board.botMachines.is(session, machine)) {
							board.botMachines.placed(session, machine, at)
							return { terminal: session }
						}
						own(session, machine)
						return {
							terminal: terminalIn(
								board.code.placed(session, terminal, person(owner, at), `placed:${session}`).life,
							),
						}
					}),
				),
			told: ({ payload: { session, state, why, detail, restarted } }) =>
				Effect.flatMap(CallingMachine, ({ machine, owner, at }) =>
					board.botMachines.is(session, machine)
						? botTold({ session, state, restarted }, machine, at)
						: asked(() => {
								own(session, machine)
								if (restarted === true) {
									board.codeWaiting.holdAll(session, "offline")
								}
								if (state === "ended") {
									previews.forget(session)
								}
								const { life } = board.code.told(
									session,
									state,
									person(owner, at),
									at,
									why,
									"machine",
									detail,
								)
								return { state: stateIn(life) }
							}).pipe(
								Effect.tap(() => waiting.deliver(session)),
								// one that another session started: that one, at rest, goes on from how this one stands
								Effect.tap(() => {
									const lead = board.code.get(session)?.startedBy ?? null
									return lead === null ? Effect.void : waiting.deliver(lead)
								}),
							),
				),
			run: ({ payload: { session, id, state } }) =>
				Effect.flatMap(CallingMachine, ({ machine }) =>
					asked(() => {
						own(session, machine)
						board.codeScriptRuns.told(session, id, state)
						return {}
					}),
				),
			file: ({ query: { session, file } }) =>
				Effect.flatMap(CallingMachine, ({ machine, owner }) =>
					Effect.gen(function* () {
						yield* asked(() => {
							own(session, machine)
							if (
								!board.code.heldFiles(session, owner, "kira").some((held) => held.file === file)
							) {
								throw refusal("NotFound")
							}
						})
						// a bucket that cannot be reached is a fault, and the machine asks again
						const object = yield* bucket
							.get(file)
							.pipe(Effect.catch(() => Effect.die("A session's file could not be read")))
						if (object === null) {
							return yield* asked(() => {
								throw refusal("NotFound")
							})
						}
						return yield* Stream.mkUint8Array(object.body).pipe(
							Effect.catch(() => Effect.die("A session's file could not be read")),
						)
					}),
				),
			housed: ({ payload: { session, place } }) =>
				Effect.flatMap(CallingMachine, ({ machine, owner, at }) =>
					asked(() => {
						own(session, machine)
						return { place: board.code.housed(session, place, person(owner, at)).place }
					}),
				),
			offers: ({ payload: { session, options } }) =>
				Effect.flatMap(CallingMachine, ({ machine, owner, at }) =>
					asked(() => {
						if (board.botMachines.is(session, machine)) {
							// a bot runs as its agent does by itself: there is nothing here to set of it
							return { session }
						}
						own(session, machine)
						board.code.offers(session, options, person(owner, at))
						return { session }
					}),
				),
			worked: ({ payload: { session, work } }) =>
				Effect.flatMap(CallingMachine, ({ machine, owner, at }) =>
					asked(() => {
						own(session, machine)
						return { files: board.code.worked(session, work, person(owner, at)).files.length }
					}),
				),
			said: ({ payload: { session, events } }) =>
				Effect.flatMap(CallingMachine, ({ machine, owner, at }) =>
					asked(() => {
						if (board.botMachines.is(session, machine)) {
							board.botMachines.said(session, machine, events)
						} else {
							own(session, machine)
							board.code.said(session, events, person(owner, at))
						}
						for (const { seq, at: ended, spent, context } of events) {
							if (spent) {
								board.costs.ownPlan(session, seq, Date.parse(ended) || at, spent)
							}
							if (context) {
								board.costs.fills(session, context)
							}
						}
						// what was said is the words themselves now: the reply being written is done
						for (const event of events) {
							previews.clear(session, event.id)
						}
						return {}
					}),
				),
			preview: ({ payload: { session, id, text } }) =>
				Effect.flatMap(CallingMachine, ({ machine }) =>
					asked(() => {
						ownOrBot(session, machine)
						previews.set(session, id, text)
						return {}
					}),
				),
			previewClear: ({ payload: { session, id } }) =>
				Effect.flatMap(CallingMachine, ({ machine }) =>
					asked(() => {
						ownOrBot(session, machine)
						previews.clear(session, id)
						return {}
					}),
				),
			shown: ({ payload: { session, text } }) =>
				Effect.flatMap(CallingMachine, ({ machine, owner, at }) =>
					Effect.gen(function* () {
						const size = utf8.encode(text).byteLength
						// asked before a byte is kept: its own machine's session, still there, and no more than is kept of one
						yield* asked(() => {
							own(session, machine)
							if (size < 1 || size > SHOWN_MOST) {
								throw refusal("BadInput")
							}
						})
						// nothing is kept of one put away. Taken all the same: its machine is closing its
						// terminal, and removes it once what it showed was taken
						if (board.code.get(session)?.archived === true) {
							return { size: 0 }
						}
						// the bytes first: the board says something is kept only once it is. A bucket
						// that cannot be reached is a fault, and the machine sends again
						yield* bucket
							.put(shownKey(session), text)
							.pipe(Effect.catch(() => Effect.die("What a terminal showed could not be kept")))
						return yield* asked(() => ({
							size: board.code.showed(session, size, at, person(owner, at)).size,
						}))
					}),
				),
		}),
	)

	/** What a session's terminal showed, to whoever may watch it: the text, as it was sent. */
	const read = (id: string) =>
		Effect.gen(function* () {
			const email = yield* signedInAs
			const at = yield* Clock.currentTimeMillis
			const { key } = yield* askBoard(() => board.code.shownOf(id, onScreen(board, email, at)))
			const object = yield* Effect.mapError(
				bucket.get(key),
				() => new Answered({ status: 502, message: "What its terminal showed couldn't be read." }),
			)
			if (object === null) {
				return yield* new Answered({ status: 404, message: "What its terminal showed is gone." })
			}
			return HttpServerResponse.stream(object.body, {
				contentType: "text/plain; charset=utf-8",
				headers: {
					// text a program wrote, never a page of ours: no sniffing, no script, never kept by a cache
					"x-content-type-options": "nosniff",
					"content-security-policy": "default-src 'none'; sandbox",
					"cache-control": "private, no-store",
				},
			})
		})

	const names = (id: string) =>
		Effect.gen(function* () {
			const request = yield* HttpServerRequest
			const email = yield* signedInAs
			const at = yield* Clock.currentTimeMillis
			const machine = yield* askBoard(() => board.code.worktreeOf(id, onScreen(board, email, at)))
			const query = new URL(request.url, "http://kira").searchParams.get("query") ?? ""
			const paths = fileQuery(query) ? yield* hand.names(machine, id, query) : []
			return HttpServerResponse.jsonUnsafe(
				{ id, machine, query, paths: paths.filter((path) => trackedName(path, query)) },
				{ headers: { "cache-control": "private, no-store" } },
			)
		})
	/**
	 * One file a session's work changed, for the person whose session and machine it is: read
	 * from the machine now and answered whole. Nothing is kept, and nothing of it is logged.
	 */
	const patch = (id: string) =>
		Effect.gen(function* () {
			const request = yield* HttpServerRequest
			const email = yield* signedInAs
			const path = new URL(request.url, "http://kira").searchParams.get("path") ?? ""
			const at = yield* Clock.currentTimeMillis
			const { machine, file } = yield* askBoard(() =>
				board.code.patchOf(id, path, onScreen(board, email, at)),
			)
			// a secret by its name is never asked for: the machine would not open it either
			const answer: FilePatch =
				holdsSecret(file.path) || (file.from !== undefined && holdsSecret(file.from))
					? { _tag: "Hidden", why: SECRET_HIDDEN }
					: patchAnswered(yield* askPatch(machine, id, file.path))
			return HttpServerResponse.jsonUnsafe(answer, {
				headers: { "cache-control": "private, no-store" },
			})
		})

	/**
	 * How a machine is set up, for its owner: read from the machine now, or one thing of it changed
	 * there. The machine's own files are where it is kept, and nothing of it is logged here.
	 */
	const arrange = (id: string, method: "GET" | "POST") =>
		Effect.gen(function* () {
			yield* personsPress("Only a person sets a machine up from kira.")
			const { request, actor } = yield* asking
			yield* askBoard(() => board.machines.arranged(id, actor()))
			const change =
				method === "GET"
					? null
					: (yield* request.json.pipe(
							Effect.flatMap(Schema.decodeUnknownEffect(ArrangeRequest)),
							Effect.mapError(
								() =>
									new Answered({
										status: 400,
										message: "A folder starts with / or ~/.",
									}),
							),
						)).change
			if (change?._tag === "Defaults") {
				const { project, confirm } = change
				const target = board.projects.get(project)
				if (!target || target.archived) {
					return yield* not("Choose an active project.")
				}
				yield* askBoard(() => board.projects.mayEdit(project, "setup_script", actor()))
				yield* askBoard(() => board.projects.mayEdit(project, "archive_script", actor()))
				yield* askBoard(() => board.projects.mayEdit(project, "run_script", actor()))
				const reply = yield* arrangedOf(
					yield* hand.arrange(id, {
						change: { _tag: "Defaults", project, ...(target.repo ? { repo: target.repo } : {}) },
						title: null,
					}),
				)
				if (reply._tag !== "Defaults" || !reply.source) {
					return yield* not(
						"Map the project to a clone and commit a valid .kira/worktree.json there.",
					)
				}
				if (confirm) {
					const { source } = confirm
					if (
						source.folder !== reply.source.folder ||
						source.revision !== reply.source.revision ||
						source.scripts.setup_script !== reply.source.scripts.setup_script ||
						source.scripts.archive_script !== reply.source.scripts.archive_script ||
						source.scripts.run_script !== reply.source.scripts.run_script
					) {
						return yield* not("The repository changed. Review its scripts again.")
					}
					const key = yield* (yield* SecureRandom.SecureRandom).uuidV4()
					yield* askBoard(() => {
						board.machines.arranged(id, actor())
						if (board.projects.get(project)?.repo !== target.repo) {
							throw refusal("Changed")
						}
						board.projects.importScripts(project, confirm, actor(), key)
					})
				}
				return HttpServerResponse.jsonUnsafe(reply, {
					headers: { "cache-control": "private, no-store" },
				})
			}
			/** What is answered: each bot's folder there with the bot it is of, which the machine doesn't know. */
			const answered = (arranged: Arranged) =>
				HttpServerResponse.jsonUnsafe(
					arranged._tag === "Stands" && arranged.arrangement.botFolders !== undefined
						? {
								...arranged,
								arrangement: {
									...arranged.arrangement,
									botFolders: arranged.arrangement.botFolders.map(({ bot, path }) => ({
										bot,
										path,
										...board.botMachines.folderOf(bot, id, actor().by),
									})),
								},
							}
						: arranged,
					{ headers: { "cache-control": "private, no-store" } },
				)
			if (change?._tag === "DeleteBotFolder") {
				// asked first, as a connector that lists none doesn't know these words
				const stands = yield* arrangedOf(yield* hand.arrange(id, { change: null, title: null }))
				if (stands._tag !== "Stands" || stands.arrangement.botFolders === undefined) {
					return yield* not("Update the connector on this machine to delete a bot's folder there.")
				}
				if (!stands.arrangement.botFolders.some(({ bot }) => bot === change.bot)) {
					return answered(stands)
				}
				if (board.botMachines.folderOf(change.bot, id, actor().by).here === true) {
					return yield* not(
						"This bot is set to run on this machine. Move it on its page first. Nothing was deleted.",
					)
				}
			}
			// the machine is told of no project that is not here; a folder kept for one that went can still go.
			// One for a repository beside a project's first is kept under that one's own address
			const repo =
				change?._tag === "Folder" && Schema.is(Repo)(change.project) ? change.project : null
			const title =
				change?._tag === "Folder" && change.path !== null
					? repo === null
						? (board.projects.get(change.project)?.title ?? null)
						: repoName(repo)
					: null
			if (change?._tag === "Folder" && change.path !== null && title === null) {
				return yield* new Answered({ status: 404, message: "That project isn't here." })
			}
			const arranged = yield* arrangedOf(
				yield* hand.arrange(id, {
					change: change?._tag === "Folder" && repo !== null ? { ...change, repo } : change,
					title,
				}),
			)
			// the one thing of it kira keeps, to refuse a bot on any other tool
			if (arranged._tag === "Stands" && arranged.arrangement.forBots !== undefined) {
				board.botMachines.saidForBots(id, arranged.arrangement.forBots)
			}
			return answered(arranged)
		})

	/** The project a machine's owner asks about there, and what else the address says. */
	const folderAsked = (id: string) =>
		Effect.gen(function* () {
			const { request, actor } = yield* asking
			yield* askBoard(() => board.machines.arranged(id, actor()))
			const params = new URL(request.url, "https://kira.invalid").searchParams
			const project = board.projects.get(params.get("project") ?? "")
			if (project === undefined || project.archived || project.repo === null) {
				return yield* new Answered({
					status: 404,
					message: "That project has no repository here.",
				})
			}
			return { params, of: { project: project.id, repo: project.repo } }
		})

	/**
	 * The branches a session can start from on the asker's own machine, read from its clone now. What
	 * the repository there holds is its owner's to see, so nobody else is told of them.
	 */
	const branches = (id: string) =>
		Effect.gen(function* () {
			yield* personsPress("Only a person picks a branch from kira.")
			const { of } = yield* folderAsked(id)
			const asked = yield* hand.branches(id, of)
			if (asked._tag !== "Answered") {
				return yield* not(
					asked._tag === "Offline"
						? "This machine is not connected right now."
						: asked._tag === "Outdated"
							? "Update the connector on this machine to pick from its branches."
							: "This machine did not answer in time.",
				)
			}
			return HttpServerResponse.jsonUnsafe(asked.outcome, {
				headers: { "cache-control": "private, no-store" },
			})
		})

	/**
	 * The conversations the asker had with one of the agents on their own machine, in a project's folder
	 * there. Their names tell what was said in them, so nobody else is told of them.
	 */
	const conversations = (id: string) =>
		Effect.gen(function* () {
			yield* personsPress("Only a person looks for their conversations from kira.")
			const { of, params } = yield* folderAsked(id)
			const agent = params.get("agent") ?? ""
			if (agent === "" || agent.length > 200) {
				return yield* new Answered({ status: 400, message: "Say which agent." })
			}
			const asked = yield* hand.conversations(id, { ...of, agent })
			if (asked._tag !== "Answered") {
				return yield* not(
					asked._tag === "Offline"
						? "This machine is not connected right now."
						: asked._tag === "Outdated"
							? "Update the connector on this machine to go on from a conversation there."
							: "This machine did not answer in time.",
				)
			}
			return HttpServerResponse.jsonUnsafe(asked.outcome, {
				headers: { "cache-control": "private, no-store" },
			})
		})

	/** The files a person can name in what a session of a project there is to begin with. */
	const folderNames = (id: string) =>
		Effect.gen(function* () {
			yield* personsPress("Only a person names a file from kira.")
			const { of, params } = yield* folderAsked(id)
			const query = params.get("query") ?? ""
			const paths = fileQuery(query) ? yield* hand.folderNames(id, of, query) : []
			return HttpServerResponse.jsonUnsafe(
				{
					id: of.project,
					machine: id,
					query,
					paths: paths.filter((path) => trackedName(path, query)),
				},
				{ headers: { "cache-control": "private, no-store" } },
			)
		})

	/**
	 * A file for a session that is to begin on a person's own machine, for the id the page chose: kept
	 * in kira's bucket until the machine has it. Only where the machine's connector says it fetches
	 * them: an older one would start the session without a word of its files.
	 */
	const give = (machine: string, session: string) =>
		Effect.gen(function* () {
			yield* personsPress("Only a person gives a session files.")
			const { request, actor } = yield* asking
			yield* askBoard(() => board.machines.arranged(machine, actor()))
			if (!(yield* hand.takesFiles(machine))) {
				return yield* new Answered({
					status: 409,
					message: (yield* hand.online(machine)) ? FILES_OUTDATED : FILES_OFFLINE,
				})
			}
			const { name, bytes } = yield* givenFile(request)
			const random = yield* SecureRandom.SecureRandom
			const key = `start/${session}/${yield* random.uuidV4()}`
			// held first: one the board refuses is never kept, and one that was not kept is forgotten
			yield* askBoard(() =>
				board.code.holdFile({ session, file: key, path: name, name, kept: "kira" }, actor()),
			)
			yield* bucket.put(key, bytes).pipe(
				Effect.mapError(() => {
					board.code.forgetHeld(key)
					return new Answered({ status: 502, message: `${name} couldn't be kept. Try again.` })
				}),
			)
			return HttpServerResponse.jsonUnsafe({ name })
		})

	/** Its owner stops or ends a session on their machine. */
	const act = (id: string, action: "interrupt" | "end") =>
		Effect.gen(function* () {
			const email = yield* signedInAs
			const at = yield* Clock.currentTimeMillis
			const { machine, over } = yield* askBoard(() =>
				board.code.steered(id, onScreen(board, email, at)),
			)
			if (over) {
				return HttpServerResponse.empty({ status: 204 })
			}
			if (action === "end") {
				yield* askBoard(() => board.code.askEnd(id, at))
				yield* hand.poke(machine)
				return HttpServerResponse.empty({ status: 204 })
			}
			const asked = yield* hand.stop(machine, id)
			const why = stopRefused(asked)
			if (why !== null) {
				return yield* new Answered({ status: 409, message: why })
			}
			// it rests by its owner's own hand, and they are not told of it. One whose program ended
			// is said to be over by its machine
			if (asked._tag === "Answered" && asked.outcome === "stopped") {
				yield* askBoard(() =>
					board.code.told(id, "idle", person(email, at), at, undefined, "owner"),
				)
			}
			return HttpServerResponse.empty({ status: 204 })
		})

	/**
	 * Its owner changes how its agent is set: one of its own ways of working, its model, or what else it
	 * lets be set. The machine says how it stands after.
	 */
	const setting = (id: string) =>
		Effect.gen(function* () {
			const email = yield* signedInAs
			const at = yield* Clock.currentTimeMillis
			const said = yield* Effect.mapError(
				Effect.flatMap((yield* HttpServerRequest).json, readSetting),
				() => new Answered({ status: 400, message: "Say how it is to work." }),
			)
			const wanted: AgentSetting =
				"mode" in said ? { _tag: "mode", ...said } : { _tag: "option", ...said }
			const { machine, over } = yield* askBoard(() =>
				board.code.steered(id, onScreen(board, email, at)),
			)
			if (over) {
				return yield* new Answered({ status: 409, message: SESSION_ENDED })
			}
			const why = modeRefused(yield* hand.setting(machine, id, wanted))
			if (why !== null) {
				return yield* new Answered({ status: 409, message: why })
			}
			return HttpServerResponse.empty({ status: 204 })
		})

	/** Who asks, and when. */
	const asking = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = yield* signedInAs
		const at = yield* Clock.currentTimeMillis
		return { request, actor: () => onScreen(board, email, at) }
	})

	/** How making its worktree ready goes. */
	const setup = (id: string) =>
		Effect.gen(function* () {
			const { actor } = yield* asking
			const shown = yield* askBoard(() => board.codeSetup.shown(id, actor()))
			return HttpServerResponse.jsonUnsafe(shown, {
				headers: { "cache-control": "private, no-store" },
			})
		})

	/**
	 * For a member a run is shared with: which of the ports kept for it answer, asked of its machine.
	 * Nothing else of what the machine says is passed on: no other port, and no line of its log.
	 */
	const answersOf = (id: string, { run, yours, away }: RunShown, actor: () => Actor) =>
		Effect.gen(function* () {
			if (yours || !away || run?.shared !== true || run.state._tag !== "Going") {
				return undefined
			}
			const { port: first } = run.state
			const machine = yield* askBoard(() =>
				board.codeScriptRuns.viewable(id, run.id, { port: first, picked: false }, actor()),
			)
			const asked = yield* hand.runLog(machine, id, { run: run.id, after: 0, last: 1 })
			return asked._tag === "Answered" && asked.outcome._tag === "Log"
				? asked.outcome.log.ports.flatMap(({ port }) => (isKeptPort(first, port) ? [port] : []))
				: undefined
		}).pipe(
			// it is over by now, or shared no more: its next reading says so
			Effect.orElseSucceed(() => undefined),
		)

	/** Its project's run script, and how the session's run of it stands. */
	const runShown = (id: string) =>
		Effect.gen(function* () {
			const { actor } = yield* asking
			const shown = yield* askBoard(() =>
				board.codeScriptRuns.shown(id, actor(), shows !== undefined),
			)
			const answers = yield* answersOf(id, shown, actor)
			const told =
				answers === undefined || shown.run === null
					? shown
					: { ...shown, run: { ...shown.run, answers } }
			return HttpServerResponse.jsonUnsafe(told, {
				headers: { "cache-control": "private, no-store" },
			})
		})

	/** Its owner runs the project's run script in a session on their machine. */
	const runStarted = (id: string) =>
		Effect.gen(function* () {
			const { request, actor } = yield* asking
			const wanted = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(NewRun)),
				() => new Answered({ status: 400, message: "Say which run to start" }),
			)
			const on = board.code.get(id)?.machine ?? null
			const can = on !== null && (yield* hand.runs(on))
			const at = yield* Clock.currentTimeMillis
			const machine = yield* askBoard(() =>
				board.codeScriptRuns.start(id, wanted.id, actor(), at, can),
			)
			yield* hand.poke(machine)
			return HttpServerResponse.empty({ status: 204 })
		})

	/** Its owner stops a run, now or when its machine is back. */
	const runStopped = (id: string, run: string) =>
		Effect.gen(function* () {
			const { actor } = yield* asking
			const at = yield* Clock.currentTimeMillis
			const machine = yield* askBoard(() => board.codeScriptRuns.stop(id, run, actor(), at))
			yield* hand.poke(machine)
			return HttpServerResponse.empty({ status: 204 })
		})

	/** What its run wrote, for its owner alone: read from its machine now, and kept by nobody here. */
	const runLog = (id: string, run: string) =>
		Effect.gen(function* () {
			const { request, actor } = yield* asking
			const { machine } = yield* askBoard(() => board.code.steered(id, actor()))
			const after = new URL(request.url, "http://kira").searchParams.get("after") ?? "0"
			const want = yield* Effect.mapError(
				Schema.decodeEffect(RunLogWant)({ run, after: Number(after) }),
				() => new Answered({ status: 400, message: "Say which line to read from." }),
			)
			const asked = yield* hand.runLog(machine, id, want)
			switch (asked._tag) {
				case "Offline":
					return yield* not("Its machine is not connected right now.")
				case "Outdated":
					return yield* not("Update the connector on that machine to read what a run writes.")
				case "Unanswered":
					return yield* not("Its machine did not answer in time.")
				case "Answered":
					return HttpServerResponse.jsonUnsafe(asked.outcome, {
						headers: { "cache-control": "private, no-store" },
					})
			}
		})

	/** Its owner lets members open the app it started, or no more. */
	const runShared = (id: string, run: string) =>
		Effect.gen(function* () {
			const { request, actor } = yield* asking
			const { shared } = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(RunShared)),
				() => new Answered({ status: 400, message: "Say whether members may open it." }),
			)
			// what is open already is closed as the machines are next tended (MachineTending.ts)
			yield* askBoard(() => board.codeScriptRuns.share(id, run, shared, actor()))
			return HttpServerResponse.empty({ status: 204 })
		})

	/**
	 * Sends the browser of someone who may look on to the app a run started. The key in that address is
	 * good for a minute, for them and that port alone, and the board is asked again at every use.
	 */
	const runPreviewed = (id: string, run: string) =>
		Effect.gen(function* () {
			const { request, actor } = yield* asking
			if (shows === undefined) {
				return yield* not("This kira shows an app only on the computer it runs on.")
			}
			const asked = new URL(request.url, "http://kira").searchParams
			const port = Number(asked.get("port"))
			const pick = asked.has("pick") ? Number(asked.get("pick")) : undefined
			if (
				![port, pick ?? port].every((each) => Number.isInteger(each) && each > 0 && each < 65_536)
			) {
				return yield* new Answered({ status: 400, message: "That is no port." })
			}
			const picked = asked.get("picked") === "yes"
			const by = yield* askBoard(() => {
				const looker = actor()
				board.codeScriptRuns.viewable(id, run, { port, picked }, looker)
				// only whoever runs it points at something in it, though they share it
				if (pick !== undefined) {
					board.code.steered(id, looker)
				}
				return looker.by
			})
			const location = yield* entering(
				shows.keys,
				shows.domain,
				{ session: id, run, person: by, port, picked, ...(pick === undefined ? {} : { pick }) },
				asked.get("to") ?? "/",
			)
			return HttpServerResponse.empty({
				status: 302,
				headers: {
					location,
					"cache-control": "private, no-store",
					"referrer-policy": "no-referrer",
					// kira's own page frames it, and some browsers judge each step of the way there
					"x-frame-options": "SAMEORIGIN",
					"content-security-policy": "frame-ancestors 'self'",
				},
			})
		})

	/**
	 * Its owner points at something in the app it started: where that is shown on its machine's own
	 * computer with the picker in it, which speaks to the page that asked and to no other. From another
	 * device it is asked for through kira, at the address the app is shown at anyway.
	 */
	const runPicked = (id: string, run: string) =>
		Effect.gen(function* () {
			const { request, actor } = yield* asking
			const { machine, by } = yield* askBoard(() => {
				const owner = actor()
				return { machine: board.code.steered(id, owner).machine, by: owner.by }
			})
			const asked = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(PickAsked)),
				() => new Answered({ status: 400, message: "Say which port to pick on." }),
			)
			if (asked.away && shows === undefined) {
				return yield* not("This kira shows an app only on the computer it runs on.")
			}
			const elsewhere = new Answered({ status: 400, message: "Pick from kira's own page." })
			const to = ownOrigin(request)
			if (to === undefined) {
				return yield* elsewhere
			}
			const want = yield* Effect.mapError(
				Schema.decodeEffect(PickWant)({ run, port: asked.port, to }),
				() => elsewhere,
			)
			const told = yield* hand.pick(machine, id, want)
			switch (told._tag) {
				case "Offline":
					return yield* not("Its machine is not connected right now.")
				case "Outdated":
					return yield* not("Update the connector on that machine to pick from its app.")
				case "Unanswered":
					return yield* not("Its machine did not answer in time.")
				case "Answered": {
					if (told.outcome._tag === "Gone") {
						return yield* not(
							"The app is not running on that port, or another program there has the same one.",
						)
					}
					const { port, token, relayed } = told.outcome
					if (asked.away && !relayed) {
						return yield* not(
							"Update the connector on that machine to pick from another device, or show the app from This computer there.",
						)
					}
					const origin =
						asked.away && shows !== undefined
							? yield* shownAt(shows.keys, shows.domain, {
									session: id,
									person: by,
									port: asked.port,
								})
							: null
					const opened: PickOpened = { _tag: "Picking", port, token, origin }
					return HttpServerResponse.jsonUnsafe(opened, {
						headers: { "cache-control": "private, no-store" },
					})
				}
			}
		})

	const runAsked = (
		id: string,
		run: string | undefined,
		method: string,
		what: string | undefined,
	) => {
		if (run !== undefined && what !== undefined) {
			const asked = `${method} ${what}`
			return asked === "GET log"
				? runLog(id, run)
				: asked === "GET preview"
					? runPreviewed(id, run)
					: asked === "POST shared"
						? runShared(id, run)
						: asked === "POST pick"
							? runPicked(id, run)
							: undefined
		}
		if (run !== undefined) {
			return method === "DELETE" ? runStopped(id, run) : undefined
		}
		if (method === "GET") {
			return runShown(id)
		}
		return method === "POST" ? runStarted(id) : undefined
	}

	/** The machine's owner goes without the setup, or says what to do after it failed. */
	const setupAnswered = (id: string) =>
		Effect.gen(function* () {
			const { request, actor } = yield* asking
			const answer = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(SetupAnswer)),
				() => new Answered({ status: 400, message: SETUP_UNREAD }),
			)
			const { machine } = yield* askBoard(() => board.codeSetup.answer(id, answer, actor()))
			yield* hand.poke(machine)
			return HttpServerResponse.empty({ status: 204 })
		})

	/**
	 * Its owner says something to the agent of a session on their machine. What the agent can't take
	 * yet waits in kira until it can; nothing else of it is kept.
	 */
	const message = (id: string) =>
		Effect.gen(function* () {
			const request = yield* HttpServerRequest
			const email = yield* signedInAs
			const at = yield* Clock.currentTimeMillis
			const { machine, over } = yield* askBoard(() =>
				board.code.steered(
					id,
					onScreen(board, email, at),
					"Its terminal is not open yet. Send this once it is.",
				),
			)
			if (over) {
				return yield* new Answered({ status: 409, message: SESSION_ENDED })
			}
			const {
				text,
				pictures = [],
				mode,
				pick,
			} = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(SayRequest)),
				() => new Answered({ status: 400, message: UNREAD_MESSAGE }),
			)
			// an answer to an ask goes straight on the line: nothing is queued, nothing kept
			if (pick !== undefined) {
				if (pictures.length > 0) {
					return yield* new Answered({
						status: 400,
						message: "Send pictures separately from permission replies.",
					})
				}
				const asked = yield* hand.say(machine, id, {
					text: "",
					mode: "rest",
					pick,
				})
				if (asked._tag === "Answered" && asked.outcome === "sent") {
					return HttpServerResponse.empty({ status: 204 })
				}
				return yield* new Answered({ status: 409, message: notAnswered(asked) })
			}
			const words = text.trim()
			const refused = refusedMessage(words, pictures)
			if (refused !== undefined) {
				return yield* refused
			}
			// what its words name of kira, read for its person now, before anything is done for it
			const read = yield* attachedAsk(board, email, words)
			/** Keeps it: to go as its agent rests, or for its owner to send when its machine is away. */
			const wait = Effect.gen(function* () {
				const up = yield* hand.online(machine)
				const random = yield* SecureRandom.SecureRandom
				const ulid = yield* random.ulid
				const kept = yield* askBoard(() =>
					board.codeWaiting.add(
						{
							id: `waiting_${ulid.toLowerCase()}`,
							session: id,
							text: words,
							held: up ? undefined : "offline",
							read,
						},
						onScreen(board, email, at),
					),
				)
				board.beat()
				// it may have come to rest since its person looked
				yield* waiting.deliver(id)
				return HttpServerResponse.jsonUnsafe({ outcome: "queued", id: kept.id })
			})
			if (mode === "queue" && pictures.length > 0) {
				return yield* new Answered({
					status: 400,
					message: "A message with a picture can't wait. Send it once the agent rests.",
				})
			}
			// what was written first is read first
			const behindOthers = mode === undefined && board.codeWaiting.next(id) !== undefined
			if (mode === "queue" || (behindOthers && pictures.length === 0)) {
				return yield* wait
			}
			if (words.length > SAID_MOST) {
				return yield* new Answered({ status: 400, message: "This is too long to send." })
			}
			const asked = yield* hand.say(machine, id, {
				text: words,
				mode: mode ?? "rest",
				...(read.length === 0 ? {} : { attached: read }),
				...(pick === undefined ? {} : { pick }),
				...(pictures.length === 0
					? {}
					: {
							pictures: pictures.map(({ mediaType, data }) => ({
								kind: PICTURE_KINDS[mediaType],
								data,
							})),
						}),
			})
			if (
				mode === undefined &&
				pictures.length === 0 &&
				(asked._tag === "Offline" || (asked._tag === "Answered" && asked.outcome === "busy"))
			) {
				return yield* wait
			}
			const why =
				pictures.length > 0 && asked._tag === "Outdated"
					? "Update the connector on this machine to send pictures. Nothing was sent."
					: pictures.length > 0 && asked._tag === "Answered" && asked.outcome === "failed"
						? "The agent could not take those pictures. Check that the connector can write to its pictures folder, then retry."
						: asked._tag === "Outdated" && read.length > 0
							? UPDATE_TO_ATTACH
							: sayRefused(asked)
			return why === null
				? HttpServerResponse.jsonUnsafe({
						outcome: asked._tag === "Answered" ? asked.outcome : "sent",
					})
				: yield* new Answered({ status: 409, message: why })
		})

	/** What waits for its agent: read, sent or taken back by its owner alone. */
	const held = (id: string, change: WaitingChange) =>
		Effect.gen(function* () {
			const email = yield* signedInAs
			const at = yield* Clock.currentTimeMillis
			const actor = yield* askBoard(() => onScreen(board, email, at))
			const { machine, over } = yield* askBoard(() => board.code.steered(id, actor))
			if (change._tag === "List") {
				const listed = yield* askBoard(() => board.codeWaiting.list(id, actor))
				const outdated = listed.length > 0 && (yield* hand.outdated(machine))
				return HttpServerResponse.jsonUnsafe(
					{
						waiting: listed.map(({ id: message, text, by, at: written, state, sendingAt }) => ({
							id: message,
							text,
							at: written,
							state,
							sendingAt,
							...(outdated ? { note: UPDATE_TO_SEND } : {}),
							...(by === email ? {} : { from: board.botName(by) ?? "An agent" }),
						})),
					},
					{ headers: { "cache-control": "private, no-store" } },
				)
			}
			const found = yield* askBoard(() => board.codeWaiting.get(change.message, actor))
			if (found.session !== id) {
				return yield* new Answered({
					status: 404,
					message: "That message is not waiting any more.",
				})
			}
			if (change._tag === "TakeBack") {
				const was = yield* originalText
				yield* askBoard(() => board.codeWaiting.remove(found.id, actor, was))
				board.beat()
				return HttpServerResponse.empty({ status: 204 })
			}
			if (over) {
				return yield* new Answered({ status: 409, message: SESSION_ENDED })
			}
			if (change._tag === "Edit") {
				yield* editWaiting(board, actor, id, found.id, email)
				board.beat()
				return HttpServerResponse.empty({ status: 204 })
			}
			const asked = yield* waiting.send(machine, found, "pressed")
			if (asked._tag === "OnItsWay") {
				return yield* new Answered({
					status: 409,
					message: "It is on its way to the agent now.",
				})
			}
			// never sent before, and its agent is not at rest: it goes by itself once it is
			if (
				found.sendingAt === null &&
				asked._tag === "Answered" &&
				(asked.outcome === "busy" || asked.outcome === "asks")
			) {
				yield* askBoard(() => board.codeWaiting.release(found.id, actor))
				board.beat()
				return HttpServerResponse.jsonUnsafe({ outcome: "queued" })
			}
			const why = sayRefused(asked)
			return why === null
				? HttpServerResponse.jsonUnsafe({
						outcome: asked._tag === "Answered" ? asked.outcome : "sent",
					})
				: yield* new Answered({ status: 409, message: why })
		})

	/**
	 * Its owner sends comments on its changes to its agent. Only to one at rest: the machine holds
	 * nothing, so comments it turns away are still unsent. Each batch goes under a name of its own,
	 * which the machine types once.
	 */
	const comments = (id: string, from: "kira" | "pull") =>
		Effect.gen(function* () {
			const { actor } = yield* asking
			const { machine, over } = yield* askBoard(() =>
				board.code.steered(id, actor(), "Its agent has not started yet. Send them once it has."),
			)
			if (over) {
				return yield* new Answered({ status: 409, message: SESSION_ENDED })
			}
			const say = (text: string, name: string, { kira }: SentWith) => {
				const note = kira === undefined ? {} : { kira }
				return Effect.map(
					hand.say(machine, id, { text, mode: "rest", id: name, ...note }),
					(asked) => {
						const why = sayRefused(asked)
						return why === null
							? { _tag: "Taken" as const }
							: {
									_tag: turnedAway(asked) ? ("TurnedAway" as const) : ("NotKnown" as const),
									failed: new Answered({ status: 409, message: why }),
								}
					},
				)
			}
			return yield* from === "kira"
				? sendComments(board, id, say)
				: sendPullComments(board, id, actor(), say)
		})

	/** A session on the caller's own machine that has had a terminal, going or over. */
	const landing = (id: string) =>
		Effect.gen(function* () {
			const { actor } = yield* asking
			const { machine } = yield* askBoard(() => board.code.steered(id, actor()))
			const session = yield* askBoard(() => board.code.get(id))
			return session === undefined
				? yield* new Answered({ status: 404, message: "No such session" })
				: { id, machine, project: session.project, issue: session.issue }
		})

	/** Which of a session's several repositories `?repo=` names; nothing where it names none. */
	const repoNamed = (id: string) =>
		Effect.gen(function* () {
			const repo = new URL((yield* HttpServerRequest).url, "http://kira").searchParams.get("repo")
			const place = board.code.get(id)?.place
			const its = place?._tag === "Worktree" ? (place.repos ?? []) : []
			return repo === null
				? undefined
				: its.some(({ name }) => name === repo)
					? repo
					: yield* new Answered({
							status: 404,
							message: "This session has no repository of that name.",
						})
		})

	const commit = (id: string) =>
		Effect.gen(function* () {
			yield* personsPress("Only a person can commit local files.")
			const { request, actor } = yield* asking
			const wanted = yield* request.json.pipe(
				Effect.flatMap(Schema.decodeUnknownEffect(LocalCommit)),
				Effect.mapError(
					() => new Answered({ status: 400, message: "Select whole files and enter a message." }),
				),
			)
			const { machine } = yield* askBoard(() => board.code.steered(id, actor()))
			const session = board.code.get(id)
			const atRest = session?.life._tag === "Terminal" && session.life.standing === "idle"
			if (session?.place?._tag !== "Worktree" || !(atRest || session.life._tag === "Closed")) {
				return yield* not("Wait until its agent is at rest before committing files.")
			}
			const result = yield* hand.commit(machine, id, wanted, atRest, yield* repoNamed(id))
			switch (result._tag) {
				case "Offline":
					return yield* not("Connect the machine to commit its files.")
				case "Outdated":
					return yield* not(
						atRest
							? "Update the connector on that machine to commit while the session goes on, or end the session first."
							: "Update the connector to commit local files.",
					)
				case "Unanswered":
					return yield* not(
						"Check the local branch before retrying. The commit may have completed.",
					)
				case "Answered":
					return result.outcome._tag === "Committed"
						? HttpServerResponse.jsonUnsafe(result.outcome)
						: yield* not(result.outcome.reason)
			}
		})
	const review = (id: string) =>
		Effect.gen(function* () {
			const { machine } = yield* landing(id)
			yield* personsPress("Only the owner can review this branch.")
			const result = yield* hand.review(machine, id, yield* repoNamed(id))
			if (result._tag === "Unanswered") {
				return yield* not("The machine did not finish reading its worktree. Try again.")
			}
			const shown = yield* landed(result, (why, said) => said || notLanded(why, said))
			return HttpServerResponse.jsonUnsafe(shown, {
				headers: { "cache-control": "private, no-store" },
			})
		})
	const snapshot = Effect.gen(function* () {
		const key = new URL((yield* HttpServerRequest).url, "http://kira").searchParams.get("review")
		if (key === null) {
			return undefined
		}
		return Schema.is(ReviewKey)(key) ? key : yield* not("Review the changes again before pushing.")
	})
	/** What its person says of the pull request; nothing where they left it as it would be. */
	const pullWords = Effect.gen(function* () {
		const said = yield* (yield* HttpServerRequest).text
		return said.trim() === ""
			? undefined
			: yield* Schema.decodeEffect(Schema.fromJsonString(PullWords))(said)
	}).pipe(
		Effect.mapError(
			() =>
				new Answered({
					status: 400,
					message: "Give it a title on one line, of at most 256 characters.",
				}),
		),
	)
	const push = (id: string) =>
		Effect.gen(function* () {
			yield* personsPress("Only a person pushes from kira.")
			const { machine, issue } = yield* landing(id)
			const as = yield* pullWords
			const number = yield* askBoard(() =>
				issue === null ? undefined : board.issues.get(issue)?.number,
			)
			const { url, left } = yield* Effect.flatMap(
				hand.push(
					machine,
					id,
					number === undefined ? null : `${board.settings.prefix()}-${number}`,
					yield* snapshot,
					as,
					yield* repoNamed(id),
				),
				landed,
			)
			return HttpServerResponse.jsonUnsafe({ url: onGitHub(url), left })
		})

	/**
	 * Its owner has its machine push its work onto the branch of the pull request it started from:
	 * one press, one push, never to a branch of kira's choosing. Only a pull request of the
	 * repository itself: one from a fork, or one the host never said was not, is someone else's code.
	 */
	const pushToPull = (id: string) =>
		Effect.gen(function* () {
			yield* personsPress("Only a person pushes from kira.")
			const { machine } = yield* landing(id)
			const session = yield* askBoard(() => board.code.get(id))
			const base = session?.base ?? null
			if (base === null || base.kind !== "pull") {
				return yield* not(
					"This session did not start from a pull request, so there is none to push to.",
				)
			}
			if (trustOf(base) === "foreign") {
				return yield* not(
					"That pull request is from a fork, or kira can't tell: it is someone else's code, so nothing is pushed to it from here.",
				)
			}
			const { left } = yield* Effect.flatMap(
				hand.pushTo(machine, id, base.number, base.branch, yield* snapshot),
				(asked) => landed(asked, pushToWords),
			)
			return HttpServerResponse.jsonUnsafe({ left })
		})

	const mergeLook = (id: string) =>
		Effect.map(merging.look(landing(id)), (now) =>
			HttpServerResponse.jsonUnsafe(now, { headers: { "cache-control": "no-store" } }),
		)

	/** Its owner merges its pull request, at the commit they were shown: its machine runs it. */
	const merge = (id: string) =>
		Effect.gen(function* () {
			const { session, now, method, later } = yield* merging.asked(landing(id))
			const { repo, number, head } = now
			yield* Effect.flatMap(
				hand.merge(session.machine, id, {
					repo,
					number,
					head,
					method,
					...(later ? { later } : {}),
				}),
				landed,
			)
			return HttpServerResponse.empty({ status: 204 })
		})

	const turns = makeSessionTurns({
		board,
		machineOf: (id) =>
			Effect.gen(function* () {
				const { actor } = yield* asking
				return { ...(yield* askBoard(() => board.code.steered(id, actor()))), actor }
			}),
		ask: hand.turns,
		poke: hand.poke,
	})

	/** The machine of a session whose shells and browser this person may use: their own, on their own computer. */
	const shellMachine = (id: string, actor: Actor) => {
		board.people.needs("member", actor)
		return board.code.steered(id, actor, "Its agent has not started yet, so there is no terminal.")
	}

	const sessionFiles = makeSessionFiles({
		machineOf: (id) =>
			Effect.gen(function* () {
				const { actor } = yield* asking
				return yield* askBoard(() =>
					board.code.steered(
						id,
						actor(),
						"Its agent has not started yet, so there are no files to read.",
					),
				)
			}),
		ask: hand.files,
		poke: hand.poke,
	})

	const sessionShells = makeSessionShells({
		machineOf: (id) =>
			Effect.gen(function* () {
				const { actor } = yield* asking
				return yield* askBoard(() => shellMachine(id, actor()))
			}),
		ask: hand.shells,
	})

	const isOnMachine = (session: string) => (board.code.get(session)?.machine ?? null) !== null

	return {
		/**
		 * Answers the routes that speak to, stop and end a session on a machine, or None when the path is
		 * neither or the session is not on one.
		 */
		act: (path: string, method: string) => {
			const [, arrangeOf] = ARRANGE_ROUTE.exec(path) ?? []
			if (arrangeOf !== undefined) {
				const asked =
					method === "GET" ? ("GET" as const) : method === "POST" ? ("POST" as const) : undefined
				return Option.map(Option.fromUndefinedOr(asked), (found) =>
					answering({ method, path }, arrange(arrangeOf, found), "kira couldn't do that."),
				)
			}
			const [, branchesOf] = BRANCHES_ROUTE.exec(path) ?? []
			if (branchesOf !== undefined) {
				return Option.map(
					Option.fromUndefinedOr(method === "GET" ? branches(branchesOf) : undefined),
					(found) => answering({ method, path }, found, "kira couldn't read those branches."),
				)
			}
			const [, conversationsOf] = CONVERSATIONS_ROUTE.exec(path) ?? []
			if (conversationsOf !== undefined) {
				return Option.map(
					Option.fromUndefinedOr(method === "GET" ? conversations(conversationsOf) : undefined),
					(found) => answering({ method, path }, found, "kira couldn't read those conversations."),
				)
			}
			const [, folderNamesOf] = FOLDER_NAMES_ROUTE.exec(path) ?? []
			if (folderNamesOf !== undefined) {
				return Option.map(
					Option.fromUndefinedOr(method === "GET" ? folderNames(folderNamesOf) : undefined),
					(found) => answering({ method, path }, found, "kira couldn't list those files."),
				)
			}
			const [, giveTo, giveOf] = GIVE_ROUTE.exec(path) ?? []
			if (giveTo !== undefined && giveOf !== undefined) {
				return Option.map(
					Option.fromUndefinedOr(method === "POST" ? give(giveTo, giveOf) : undefined),
					(found) => answering({ method, path }, found, "kira couldn't take that file."),
				)
			}
			const [, waitingOf, waitingMessage, send] = WAITING_ROUTE.exec(path) ?? []
			if (waitingOf !== undefined) {
				const change = waitingChange(method, waitingMessage, send !== undefined)
				return Option.map(
					Option.fromUndefinedOr(isOnMachine(waitingOf) ? change : undefined),
					(found) => answering({ method, path }, held(waitingOf, found), "kira couldn't do that."),
				)
			}
			const [, setupOf] = SETUP_ROUTE.exec(path) ?? []
			if (setupOf !== undefined) {
				return Option.map(
					Option.fromUndefinedOr(
						!isOnMachine(setupOf)
							? undefined
							: method === "GET"
								? setup(setupOf)
								: method === "POST"
									? setupAnswered(setupOf)
									: undefined,
					),
					(found) => answering({ method, path }, found, "kira couldn't do that."),
				)
			}
			const [, runOf, run, what] = RUN_ROUTE.exec(path) ?? []
			if (runOf !== undefined) {
				return Option.map(
					Option.fromUndefinedOr(
						isOnMachine(runOf) ? runAsked(runOf, run, method, what) : undefined,
					),
					(found) => answering({ method, path }, found, "kira couldn't do that."),
				)
			}
			const turn = turns(path, method)
			if (turn !== undefined) {
				return Option.map(
					Option.fromUndefinedOr(isOnMachine(turn.session) ? turn.answers : undefined),
					(found) => answering({ method, path }, found, "kira couldn't do that."),
				)
			}
			const files = sessionFiles(path, method)
			if (files !== undefined && isOnMachine(files.session)) {
				return Option.some(answering({ method, path }, files.answers, "kira couldn't do that."))
			}
			const shells = sessionShells(path, method)
			if (shells !== undefined && isOnMachine(shells.session)) {
				return Option.some(answering({ method, path }, shells.answers, "kira couldn't do that."))
			}
			const [, landOf, land] = LAND_ROUTE.exec(path) ?? []
			if (landOf !== undefined) {
				return Option.map(
					Option.fromUndefinedOr(
						!isOnMachine(landOf)
							? undefined
							: land === "commit"
								? method === "POST"
									? commit(landOf)
									: undefined
								: land === "review"
									? method === "GET"
										? review(landOf)
										: undefined
									: method === "POST"
										? land === "push"
											? push(landOf)
											: land === "push-to-pull"
												? pushToPull(landOf)
												: merge(landOf)
										: method === "GET" && land === "merge"
											? mergeLook(landOf)
											: undefined,
					),
					(found) => answering({ method, path }, found, "kira couldn't do that."),
				)
			}
			const [, id = "", action] = ACT_ROUTE.exec(path) ?? []
			const onMachine = method === "POST" && isOnMachine(id)
			return Option.map(
				Option.fromUndefinedOr(
					!onMachine
						? undefined
						: action === "messages"
							? message(id)
							: action === "comments" || action === "pull-comments"
								? comments(id, action === "comments" ? "kira" : "pull")
								: action === "interrupt" || action === "end"
									? act(id, action)
									: action === "mode" || action === "option"
										? setting(id)
										: undefined,
				),
				(found) => answering({ method: "POST", path }, found, "kira couldn't do that."),
			)
		},
		/** Answers the route for one changed file, or None when the path is not it. */
		patch: (path: string, method: string) => {
			const [, session] = NAMES_ROUTE.exec(path) ?? []
			if (session !== undefined && method === "GET") {
				return Option.some(
					answering({ method: "GET", path }, names(session), "kira couldn't list those files."),
				)
			}
			const [, id] = PATCH_ROUTE.exec(path) ?? []
			return Option.map(
				Option.fromUndefinedOr(id === undefined || method !== "GET" ? undefined : patch(id)),
				(found) => answering({ method: "GET", path }, found, "kira couldn't read that."),
			)
		},
		/** Answers the route for what a terminal showed, or None when the path is not it. */
		shown: (path: string, method: string) => {
			const [, id] = SHOWN_ROUTE.exec(path) ?? []
			return Option.map(
				Option.fromUndefinedOr(id === undefined || method !== "GET" ? undefined : read(id)),
				(found) =>
					found.pipe(
						Effect.catchTag("Answered", (refused) =>
							Effect.succeed(
								HttpServerResponse.jsonUnsafe(
									{ error: refused.message },
									{ status: refused.status },
								),
							),
						),
						answeringFault("code: a request failed", "kira couldn't read that.", {
							method: "GET",
							path,
						}),
					),
			)
		},
		resumes: waiting.resumes,
		/**
		 * Deletes what the terminals of archived sessions showed. Runs behind a change; the
		 * board forgets only what was deleted, so a delete that failed is tried at the next.
		 */
		sweepShown: Effect.gen(function* () {
			const gone = board.code.shownGone()
			if (gone.length > 0) {
				yield* bucket.delete(gone.map((each) => each.key))
				board.code.shownSwept(gone.map((each) => each.id))
			}
		}).pipe(
			recovering(
				"code: what archived sessions' terminals showed could not be deleted",
				undefined,
				"Warn",
			),
		),
		/** Which machine a page's lines of this session go to (PageLines.ts), for its owner alone. */
		shellReach: (session: string, email: string, at: number) =>
			gated(() => {
				const { machine, over } = shellMachine(session, onScreen(board, email, at))
				if (over) {
					throw refusal("NotAllowedHere", "This session has ended, and its terminals with it.")
				}
				return { machine }
			}),
		/** Whether the holder of a grant may still look at that port of that run, and on which machine. */
		looks: ({ session, run, port, picked, person }: Grant, at: number) =>
			gated(() => ({
				machine: board.codeScriptRuns.viewable(
					session,
					run,
					{ port, picked },
					onScreen(board, person, at),
				),
			})),
		/** Nobody has started this workspace yet: a machine signed in now is not yet one of kira's to refuse. */
		unclaimed: (): boolean => board.people.claiming(),
		/**
		 * Tells a machine of every deleted session it is still to forget, for the workspace to call as
		 * one is deleted: behind the answer, never holding it. Asked again when the machine is next in
		 * touch if it could not be told then.
		 */
		forgetting,
		/** Whether this is still the machine its sign-in was for. Marks it seen. */
		admit: (machine: string, owner: string, name: string, at: number): boolean => {
			try {
				admitted(machine, owner, name, at)
				board.machines.seen(machine, at)
				return true
			} catch (error) {
				// only a refusal means this sign-in is over; any other fault is the workspace's, and
				// the door must not end a machine's sign-in for it
				if (isRefused(error)) {
					return false
				}
				throw error
			}
		},
		/**
		 * What answers a machine's calls: made once, then given each request
		 * under /machine that reaches the workspace.
		 */
		calls: Effect.map(
			HttpRouter.toHttpEffect(
				HttpApiBuilder.layer(MachineApi).pipe(
					Layer.provide(answers),
					Layer.provide([admitting, HttpServer.layerServices]),
				),
			),
			(handle) =>
				// one that says it is too much is told so in words; any other is cut off where it is
				Effect.flatMap(HttpServerRequest, (request) =>
					Number(Option.getOrElse(Headers.get(request.headers, "content-length"), () => "0")) >
					MACHINE_BODY_MOST
						? Effect.succeed(
								HttpServerResponse.jsonUnsafe(
									{ error: "That call is too big for kira to take." },
									{ status: 413 },
								),
							)
						: Effect.provideService(handle, MaxBodySize, bytes(MACHINE_BODY_MOST)),
				).pipe(
					// every way a call fails is an answer: what could not be read 400, no such call 404, a fault of ours 500
					Effect.catchCause((cause) =>
						Effect.flatMap(causeResponse(cause), ([response]) =>
							response.status < 500
								? Effect.succeed(response)
								: Effect.as(Effect.logError("A machine's call failed", cause), response),
						),
					),
				),
		),
	}
}
