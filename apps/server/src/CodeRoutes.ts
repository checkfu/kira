import type { Board } from "@kira/board/Board"
import { MessageText, editWaiting, originalText } from "./WaitingChange.ts"
import {
	CodeModel,
	CodePrompt,
	CodeTitle,
	LeewayWhileGoing,
	runIn,
	SESSION_ENDED,
} from "@kira/board/CodeSessions"
import type { CodeSession } from "@kira/board/CodeSessions"
import * as Clock from "effect/Clock"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import { HttpApiBuilder } from "effect/http-api"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { Answered, askBoard } from "./Answered.ts"
import { sentFile } from "./SentFiles.ts"
import { givenFile, typeOfBytes } from "./UploadedFiles.ts"
import { hostSaid, passedOn } from "./Checkfu.ts"
import { SaidName, saidOnce, waitsAs } from "./SaidOnce.ts"
import { sendComments, sendPullComments, turnedAway } from "./CommentSending.ts"
import { isGone } from "./CodeFeedKeeping.ts"
import { stand } from "./CodeRuns.ts"
import { LEEWAY_NOT_SET, moveLeeway, moveModel } from "./CodeLeeway.ts"
import { sendOne } from "./CodeWaitingSend.ts"
import { askToMerge } from "@kira/board/PullMerge"
import { noteOf, SentFiles, withAttached } from "@kira/board/SentWith"
import type { SentWith } from "@kira/board/SentWith"
import { attachedAsk } from "./AttachedAsk.ts"
import { CodeApi } from "@kira/wire/CodeApi"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import type { pullFromHost } from "./PullFromHost.ts"
import { makePullMerging } from "./PullMerging.ts"
import { refusal } from "@kira/board/Refused"
import type { CheckfuError, makeCheckfu, Picture } from "./Checkfu.ts"
import { MessagePictures, refusedMessage, UNREAD_MESSAGE } from "./MessagePictures.ts"
import { answeringFault, recovering } from "./Recover.ts"
import { orNotOurs, partsOf } from "./RouteCalls.ts"
import { changeIn, diffsOf } from "./HostChanges.ts"
import { hostedToolsOf, NO_TOOLS } from "./HostedTools.ts"
import { savedFiles } from "./SavedFiles.ts"
import { skipQuestions } from "./SkippedQuestions.ts"
import { answerForm, shownAsk } from "./FormAsks.ts"
import {
	backWords,
	CANT_UNDO,
	FilesBackRequest,
	FilesBackUndo,
	offered,
	putBackTo,
	STOP_IT_FIRST,
	undoneWords,
	undoOf,
} from "./FilesBack.ts"
import { runGoing, TURN_GOING, workOf } from "./HostWork.ts"
import { memberCalling } from "./Callers.ts"
import { ASK_TOOL, PROPOSE_PLAN_TOOL } from "@kira/board/CodeFeed"
import { FormAnswer } from "@kira/board/ServerForms"
import { cloudOf, CloudEnvironment, CloudText, configOf } from "@kira/board/CloudEnvironment"
import { HELD_AT_LIMIT, LIMIT_STOPPED } from "@kira/board/SpendLimits"
import { filesBackIn } from "@kira/board/FilesBack"
import type { FilesBack, FilesBackDone, FilesBackOffer } from "@kira/board/FilesBack"
import type { FilePatch, SessionWork } from "@kira/board/MachineWords"

/**
 * What Code asks of a run on Checkfu, which is not the board's to answer:
 *
 *   GET  /api/code/models?harness=pi       the models that harness can run → { models }
 *   GET  /api/code/models/backups?model=…  the models that can take over from that one → { models }
 *   GET  /api/code/offers                  what the host's release can answer that an older one can't → { savedFiles }
 *   GET  /api/code/environments            the host's environments → { environments: [{ id, name }] }
 *   GET  /api/code/vaults                  the host's vaults → { vaults: [{ id, name }] }
 *   (the session's feed, GET /api/code/sessions/:id/feed, is carried by the server's Worker: FeedRoutes.ts)
 *   PUT  /api/code/projects/:id/cloud      { cloud, was, key }: sets a project's cloud environment (its lead's), the host's environment made first
 *   POST /api/code/sessions/:id/browser    a link to watch and use its agent's browser, its owner's alone → { url, expiresAt }
 *   POST /api/code/sessions/:id/messages   { text, pictures? }: pictures as for a bot's chat
 *   POST /api/code/sessions/:id/uploads    a file (name in x-file-name) for a session that has not begun: kept on the host for its start → { name, path }
 *   POST /api/code/sessions/:id/comments   { ids, settle? }: sends those comments on its changes to its agent
 *   POST /api/code/sessions/:id/pull-comments  { ids }: sends those comments on its pull request to its agent
 *   GET  /api/code/sessions/:id/merge?pull=…   that pull request as the code host says it stands now → PullNow
 *   POST /api/code/sessions/:id/merge      { pull, head, anyway? }: its owner merges it at that commit, by its agent
 *   GET  /api/code/sessions/:id/models     the models it can go over to, its own among them → { models }
 *   POST /api/code/sessions/:id/model      { model }: its owner has it run on another, from its next turn
 *   POST /api/code/sessions/:id/compact    its owner has its older messages made shorter, between turns
 *   POST /api/code/sessions/:id/leeway     { to }: its owner says how much it may do by itself, from its next turn
 *   POST /api/code/sessions/:id/interrupt
 *   POST /api/code/sessions/:id/end        ends its run on the host, for good
 *   GET  /api/code/sessions/:id/asks       what its turn waits on a yes for → { asks, owner, answerable }
 *   POST /api/code/sessions/:id/asks/:ask  { allow, why? }: its owner's answer to one
 *   GET  /api/code/sessions/:id/fork       whether its owner may fork it on this host → { offered }
 *   POST /api/code/sessions/:id/fork       { id, title, prompt, at, key }: makes a session from the turn that ended at `at`
 *   GET  /api/code/sessions/:id/files-back?turn=…   what putting its files back to before that turn would change → FilesBackOffer
 *   POST /api/code/sessions/:id/files-back  { turn, asked, key }: its owner puts them back → FilesBackDone
 *   POST /api/code/sessions/:id/files-back/undo  { key }: its owner undoes the last time, until a turn has begun since → FilesBackDone
 *   GET  /api/code/sessions/:id/work       what its runs changed in its workspace → SessionWork
 *   GET  /api/code/sessions/:id/attached?path=…   a file its owner sent with a message, to open
 *   GET  /api/code/sessions/:id/work/file?path=…   one file's change over the session → FilePatch
 * A session is its owner's alone: anyone else's is not found. Starting a
 * session and starting it again are commands on the board (see CodeRuns).
 */

export type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	| "models"
	| "credentials"
	| "environments"
	| "vaultsToPick"
	| "follow"
	| "message"
	| "interrupt"
	| "end"
	| "asks"
	| "confirm"
	| "runs"
	| "runDiff"
	| "workspaceFile"
	| "workspaceFolder"
	| "answerPlans"
	| "liveView"
	| "cloudEnvironment"
	| "workspaceSearch"
	| "attach"
	| "attachedFile"
	| "fileBytes"
	| "dropFile"
	| "answerQuestion"
	| "approvePlan"
	| "latest"
	| "allow"
	| "runOn"
	| "compact"
	| "modelsBeside"
	| "turnCosts"
	| "unanswered"
	| "hasRoute"
	| "forks"
	| "restoreFiles"
	| "tellContext"
>

/** The host's read of a session's saved files, as its OpenAPI document names it. */
const SAVED_FILES = "/v1/sessions/{session_id}/workspace/files"

// pictures only once its agent is running: a session's first words go with its start, as text
const MessageRequest = Schema.Struct({
	text: MessageText,
	pictures: Schema.optional(MessagePictures),
	/** files given to the session first (a picture sent is kept as one too), named beside the words */
	attached: Schema.optional(SentFiles),
	/** what the host does with it while the agent works; none, from a page that cannot say: as before */
	mode: Schema.optional(Schema.Literals(["steer", "queue"])),
	said: SaidName,
})
/** What kira says of a picture sent to wait: only words are kept. */
export const PICTURES_CANT_WAIT =
	"A picture can't wait for its turn. Send it with Steer, or once the agent has finished."
/** One thing a session's turn waits on: its id is the host's, as the host's events name it. */
/** What kira says of a session whose turn waits on a yes. */
export const WAITS_ON_A_YES =
	"It waits on a yes first: allow or deny what it asks, then send your message."

/** What kira says of a message the host could only queue: its release does not know how to steer. */
export const WAITED_ITS_TURN =
	"The agent service can't steer a turn yet, so your message waits for its turn to end."

/** What kira says where a fork would begin with none of the turns it was made from. */
const CANT_FORK = "The agent service can't fork a session yet: it needs a newer release."

/** What a page sends to make a session from a turn of another, on the host and on a machine. */
export const ForkRequest = Schema.Struct({
	/** the new session's id, as the page chose it */
	id: Schema.String.check(Schema.isPattern(/^code_[0-9a-z_]{1,190}$/u)),
	title: CodeTitle,
	prompt: CodePrompt,
	/** where in the session's events the turn ended */
	at: Schema.Int.check(Schema.isGreaterThan(0)),
	/** names the fork, so a retry of it is the same fork */
	key: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
})

const cannotDo = ({ why }: { readonly why: string }) => new Answered({ status: 409, message: why })

/** What kira says to someone who writes to a session the host no longer has. */
const GONE_FROM_THE_HOST =
	"The agent service no longer has this session, so your message did not go. Carry on in a new session."

/** What the parts of a Code route's path must look like: one that does not is not Code's path. */
const SessionId = Schema.String.check(Schema.isPattern(/^code_[0-9a-z_]{1,190}$/u))
const WaitingId = Schema.String.check(Schema.isPattern(/^[0-9a-z_]{1,200}$/u))
const ProjectId = Schema.String.check(Schema.isPattern(/^[0-9A-Za-z_-]{1,100}$/u))
const AskId = Schema.String.check(Schema.isPattern(/^[0-9A-Za-z_-]{1,200}$/u))
const OfSession = Schema.Struct({ id: SessionId })
const OfWaiting = Schema.Struct({ id: SessionId, waited: WaitingId })
const OfProject = Schema.Struct({ project: ProjectId })
const OfAsk = Schema.Struct({ id: SessionId, ask: AskId })
/** Nothing of a message arrived: the host turned it away, or it never got that far. */
const notTaken = (failed: Answered | CheckfuError): boolean =>
	failed._tag === "Answered" || turnedAway(failed)

/** Setting a project's cloud environment: the host's environment is made first, then the field is set. */
const CloudRequest = Schema.Struct({
	/** the environment, or null to take it away */
	cloud: Schema.NullOr(CloudEnvironment),
	/** the field as the page read it, to be set only over that: another's change is not written over */
	was: Schema.NullOr(Schema.String),
	/** names the change, so a retry of it is the same change */
	key: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
})
const AnswerRequest = Schema.Struct({
	/** a yes or a no to what a call waits on: left out for the agent's question */
	allow: Schema.optional(Schema.Boolean),
	/** for a no: what the agent is told, in its person's words */
	why: Schema.optional(Schema.String.check(Schema.isMaxLength(2000))),
	/** for the agent's question: the words its person answers with, and the agent is told */
	answer: Schema.optional(Schema.String.check(Schema.isMaxLength(2000))),
	/** for the agent's proposed plan: approve it, approve it with changes (the note), or turn it down */
	decision: Schema.optional(Schema.Literals(["approve", "changes", "reject"])),
	/** for a connected server's form: filled in, declined, or closed */
	form: Schema.optional(FormAnswer),
	note: Schema.optional(Schema.String.check(Schema.isMaxLength(2000))),
})

/** An answer read from the host for one page: kept by no cache. */
const unkept = (body: SessionWork | FilePatch | FilesBackOffer) =>
	HttpServerResponse.jsonUnsafe(body, { headers: { "cache-control": "private, no-store" } })

type Answer = Effect.Effect<
	HttpServerResponse.HttpServerResponse,
	Answered | CheckfuError,
	HttpServerRequest
>

/** Its run, once one is attached: messages and stops wait for it. */
const runOf = (session: CodeSession) => {
	const run = runIn(session.life)
	return run === null
		? Effect.fail(new Answered({ status: 409, message: "The session is still starting" }))
		: Effect.succeed(run)
}

/** Its run, to say something to its agent: not while the session is archived. */
const openRun = (session: CodeSession) =>
	session.archived
		? Effect.fail(
				new Answered({
					status: 409,
					message: "This session is archived. Restore it, then send this.",
				}),
			)
		: runOf(session)

/** The same, for what does not wait: not while it is stopped at its spending limit, when the agent would read none of it. */
const heardRun = (session: CodeSession) =>
	session.limitStop === null
		? openRun(session)
		: Effect.fail(new Answered({ status: 409, message: LIMIT_STOPPED[session.limitStop] }))

/** What a route answers with: a refusal in its words, the host's fault as the host's, any other fault plainly. */
const answering = (answer: Answer) =>
	Effect.flatMap(HttpServerRequest, (request) =>
		answer.pipe(
			Effect.catchTags({
				Answered: (refused) =>
					Effect.succeed(
						HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
					),
				CheckfuError: (failed) => {
					const { status, body } = passedOn(failed)
					return Effect.succeed(HttpServerResponse.jsonUnsafe(body, { status }))
				},
			}),
			answeringFault("code: a request failed", "Code couldn't do that.", {
				method: request.method,
				path: new URL(request.url, "http://localhost").pathname,
			}),
		),
	)

const ofSession = (answer: (id: string) => Answer) =>
	partsOf(OfSession).pipe(Effect.flatMap(({ id }) => answering(answer(id))))
const ofWaiting = (answer: (id: string, waited: string) => Answer) =>
	partsOf(OfWaiting).pipe(Effect.flatMap(({ id, waited }) => answering(answer(id, waited))))
const ofProject = (answer: (project: string) => Answer) =>
	partsOf(OfProject).pipe(Effect.flatMap(({ project }) => answering(answer(project))))
const ofAsk = (answer: (id: string, ask: string) => Answer) =>
	partsOf(OfAsk).pipe(Effect.flatMap(({ id, ask }) => answering(answer(id, ask))))

export const makeCodeRoutes = (
	board: Board,
	checkfu: Checkfu,
	told: Effect.Effect<void> = Effect.void,
	/** a pull request as the code host says it stands now */
	readPull?: typeof pullFromHost,
) => {
	const merging = makePullMerging(board, readPull)
	/** The member calling: the gate named them, and the board knows them. */
	const caller = memberCalling(board)
	const missing = new Answered({ status: 404, message: "No such session" })
	/** The caller's own session: only its owner says more to it, or stops it. */
	const sessionOf = (id: string) =>
		Effect.flatMap(caller, (actor) => {
			const session = board.code.get(id)
			return session === undefined || session.owner !== actor.for
				? Effect.fail(missing)
				: Effect.succeed(session)
		})

	/** The calls `CodeApi` declares: each answers what the contract says, and refuses as it names. */
	const modelsGroup = HttpApiBuilder.group(CodeApi, "models", (handlers) =>
		handlers
			.handle("list", () => declared(Effect.flatMap(caller, () => checkfu.models)))
			.handle("backups", ({ query: { model = null } }) =>
				declared(
					Effect.flatMap(caller, () =>
						Effect.map(checkfu.modelsBeside(model), (models) => {
							const runs = model ?? models[0]
							return models.filter((each) => each !== runs)
						}),
					),
				),
			),
	)
	// what a project may pick, for members: ids and names, read from the host each time; what a
	// page may offer: a screen the host's release can't fill is not shown, and is once it can
	const hostGroup = HttpApiBuilder.group(CodeApi, "host", (handlers) =>
		handlers
			.handle("environments", () => declared(Effect.flatMap(caller, () => checkfu.environments)))
			.handle("vaults", () => declared(Effect.flatMap(caller, () => checkfu.vaultsToPick)))
			.handle("offers", () =>
				declared(
					Effect.flatMap(caller, () =>
						Effect.map(checkfu.hasRoute("GET", SAVED_FILES), (savedFiles) => ({ savedFiles })),
					),
				),
			),
	)
	const savedGroup = HttpApiBuilder.group(CodeApi, "saved", (handlers) =>
		handlers
			.handle("folder", ({ params, query }) =>
				Effect.andThen(
					unkeptAnswer,
					declared(Effect.flatMap(hostRunOf(params.id), (run) => saved.folder(run, query))),
				),
			)
			.handle("file", ({ params, query }) =>
				Effect.andThen(
					unkeptAnswer,
					declared(Effect.flatMap(hostRunOf(params.id), (run) => saved.file(run, query))),
				),
			)
			.handle("search", ({ params, query }) =>
				Effect.andThen(
					unkeptAnswer,
					declared(Effect.flatMap(hostRunOf(params.id), (run) => saved.search(run, query))),
				),
			),
	)
	const sessionGroup = HttpApiBuilder.group(CodeApi, "session", (handlers) =>
		handlers
			.handle("work", ({ params }) => Effect.andThen(unkeptAnswer, declared(workRead(params.id))))
			.handle("waiting", ({ params }) =>
				Effect.andThen(unkeptAnswer, declared(waitingRead(params.id))),
			)
			.handle("asks", ({ params }) => declared(asksRead(params.id)))
			.handle("models", ({ params }) =>
				declared(Effect.flatMap(sessionOf(params.id), ({ model }) => checkfu.modelsBeside(model))),
			)
			.handle("forkOffered", ({ params }) => declared(forkOffered(params.id)))
			.handle("filesBack", ({ params, query }) =>
				Effect.andThen(unkeptAnswer, declared(filesBackOffer(params.id, query.turn))),
			),
	)
	/**
	 * Says something to a session's agent, under a name of its own where it may be sent again: the
	 * host takes one name once. SEEN: while its turn waits on a yes the host takes no message, and
	 * says so in a 409.
	 */
	const say = (
		id: string,
		run: string,
		text: string,
		pictures: ReadonlyArray<Picture> = [],
		once?: string,
		whileRunning?: "steer" | "queue",
		sent?: SentWith,
	) =>
		checkfu.message(run, text, pictures, once, whileRunning, sent).pipe(
			Effect.catchIf(isGone, () =>
				// a sleeping session is written to after the host let it go: it ended there, so it is kept
				// as ended, and its page offers a new session to carry on in
				Effect.gen(function* () {
					const at = yield* Clock.currentTimeMillis
					yield* askBoard(() => board.code.finished(id, at, "failed"))
					yield* told
					return yield* new Answered({ status: 410, message: GONE_FROM_THE_HOST })
				}),
			),
			Effect.mapError((failed) =>
				failed._tag === "Answered"
					? failed
					: hostSaid(failed)._tag === "AwaitsAction"
						? new Answered({ status: 409, message: WAITS_ON_A_YES })
						: failed,
			),
		)
	/**
	 * A link to watch and use the browser a session's agent drives, for its owner only: whoever
	 * holds it can act in that browser, which may be signed in as them. Asked for afresh each time,
	 * never kept, never logged, and never given to the agent.
	 */
	const browser = (id: string): Answer =>
		Effect.gen(function* () {
			const run = yield* Effect.flatMap(sessionOf(id), runOf)
			const view = yield* checkfu.liveView(run)
			return HttpServerResponse.jsonUnsafe(view, { headers: { "cache-control": "no-store" } })
		})
	/**
	 * A project's cloud environment, set by whoever may (the rule is the board's: HOST_FIELDS). The
	 * host's environment is made first and the field set after, in one change with its history; if the
	 * host will not make it, nothing is set and the project keeps its old one. The same settings as
	 * it already has make no new environment. Its script and packages are never logged.
	 */
	const cloud = (project: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* caller
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(CloudRequest)),
				() =>
					new Answered({
						status: 400,
						message: "The cloud environment isn't valid: check each package name and the limits.",
					}),
			)
			const now = yield* askBoard(() => board.projects.get(project))
			if (now === undefined) {
				return yield* new Answered({ status: 404, message: "No such project" })
			}
			// who may, before anything is made on the host for them
			yield* askBoard(() => board.projects.mayEdit(project, "cloud", actor))
			if ((now.cloud ?? null) !== body.was) {
				return yield* new Answered({
					status: 409,
					message: "Someone changed this first. Reload the project and set it again.",
				})
			}
			if (body.cloud === null) {
				yield* askBoard(() =>
					board.projects.edit(project, "cloud", body.was, null, actor, body.key),
				)
				return HttpServerResponse.empty({ status: 204 })
			}
			const kept = cloudOf(now.cloud)
			const stored =
				kept._tag === "Set" &&
				JSON.stringify(configOf(kept.stored.cloud)) === JSON.stringify(configOf(body.cloud))
					? kept.stored
					: yield* checkfu.cloudEnvironment(project, body.cloud).pipe(
							Effect.mapError(
								(error) =>
									new Answered({
										status: 502,
										message:
											error._tag === "MachinesUnread"
												? "The agent service couldn't say whether it sets a machine's size. The project keeps the environment it had: try again in a minute."
												: "The agent service did not make the environment. The project keeps the one it had.",
									}),
							),
						)
			const text = yield* Effect.orDie(Schema.encodeEffect(CloudText)(stored))
			yield* askBoard(() => board.projects.edit(project, "cloud", body.was, text, actor, body.key))
			return HttpServerResponse.empty({ status: 204 })
		})
	const message = (id: string): Answer =>
		Effect.gen(function* () {
			const session = yield* sessionOf(id)
			const run = yield* openRun(session)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(MessageRequest)),
				() => new Answered({ status: 400, message: UNREAD_MESSAGE }),
			)
			const pictures = body.pictures ?? []
			const files = body.attached ?? []
			const refused = refusedMessage(body.text.trim(), pictures)
			if (refused !== undefined) {
				return yield* refused
			}
			// what its words name of kira is read now, before anything is done for the message
			const read = yield* attachedAsk(board, session.owner, body.text)
			// to wait for its turn: kept here while its agent works, and sent when it rests. Its turn
			// at rest, it goes now; waiting on a yes, it is no answer to it, and nothing is kept.
			// Stopped at its spending limit, its agent reads nothing: it waits too, whatever it was sent as.
			if (body.mode === "queue" || session.limitStop !== null) {
				const tag = session.life._tag
				if (tag === "Waiting") {
					return yield* new Answered({ status: 409, message: WAITS_ON_A_YES })
				}
				if (tag === "Working" || tag === "Started" || session.limitStop !== null) {
					if (pictures.length > 0) {
						return yield* new Answered({ status: 400, message: PICTURES_CANT_WAIT })
					}
					const actor = yield* caller
					const waitingId = yield* waitsAs(id, body.said)
					yield* askBoard(() => {
						if (board.codeWaiting.list(id, actor).some((each) => each.id === waitingId)) {
							return
						}
						board.codeWaiting.add(
							{
								id: waitingId,
								session: id,
								text: body.text,
								read,
								...(files.length === 0 ? {} : { attached: files }),
							},
							actor,
						)
					})
					return HttpServerResponse.jsonUnsafe({ queued: waitingId }, { status: 202 })
				}
			}
			if (session.life._tag === "Waiting") {
				yield* skipQuestions(checkfu, run)
			}
			const taken = yield* say(
				id,
				run,
				body.text,
				pictures,
				yield* saidOnce(id, body.said),
				body.mode,
				read.length === 0 && files.length === 0
					? undefined
					: { ...(files.length === 0 ? {} : { files }), ...withAttached({}, read) },
			)
			// a host that could not steer queued it: the page says so
			return taken === "without"
				? HttpServerResponse.jsonUnsafe({ note: WAITED_ITS_TURN })
				: HttpServerResponse.empty({ status: 204 })
		})
	/** Says a batch to a session's agent under its name, and what became of it. */
	const saying =
		(id: string, run: string, whileRunning?: "steer" | "queue") =>
		(text: string, name: string, sent?: SentWith) =>
			Effect.match(say(id, run, text, [], name, whileRunning, sent), {
				onSuccess: () => ({ _tag: "Taken" as const }),
				onFailure: (failed) => ({
					_tag: notTaken(failed) ? ("TurnedAway" as const) : ("NotKnown" as const),
					failed,
				}),
			})
	/**
	 * Its owner sends comments on its changes to its agent. Open pages are told whatever came of it.
	 */
	const comments = (id: string): Answer =>
		Effect.gen(function* () {
			const run = yield* Effect.flatMap(sessionOf(id), heardRun)
			return yield* sendComments(board, id, saying(id, run))
		}).pipe(Effect.ensuring(told))
	/** Its owner sends what was written on its pull request to its agent: it waits its turn there. */
	const pullComments = (id: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* caller
			const run = yield* Effect.flatMap(sessionOf(id), heardRun)
			return yield* sendPullComments(board, id, actor, saying(id, run, "queue"))
		}).pipe(Effect.ensuring(told))
	const mergeLook = (id: string): Answer =>
		Effect.map(merging.look(sessionOf(id)), (now) =>
			HttpServerResponse.jsonUnsafe(now, { headers: { "cache-control": "no-store" } }),
		)
	/** Its owner merges its pull request, at the commit they were shown: its agent is told to. */
	const merge = (id: string): Answer =>
		Effect.gen(function* () {
			const { session, now, method } = yield* merging.asked(sessionOf(id))
			const run = yield* heardRun(session)
			yield* say(id, run, askToMerge(now, method), [], undefined, "queue", {
				kira: noteOf("merge", `Asked to merge pull request #${now.number}`),
			})
			return HttpServerResponse.empty({ status: 204 })
		})
	/** What waits for a session's agent: its owner's to read, oldest first. */
	const waitingRead = (id: string) =>
		Effect.gen(function* () {
			const actor = yield* caller
			const waiting = yield* askBoard(() => board.codeWaiting.list(id, actor))
			const stop = board.spendLimits.stopOf(id)
			const held = stop === null ? undefined : HELD_AT_LIMIT[stop]
			return waiting.map(({ id: waited, text, at, state, sendingAt, sentWith }) => ({
				id: waited,
				text,
				at,
				state,
				sendingAt,
				...(sentWith?.files === undefined ? {} : { files: sentWith.files }),
				...(held === undefined ? {} : { note: held }),
			}))
		})
	const waitingEdit = (id: string, waited: string): Answer =>
		Effect.gen(function* () {
			const session = yield* sessionOf(id)
			const actor = yield* caller
			yield* editWaiting(board, actor, id, waited, session.owner)
			yield* told
			return HttpServerResponse.empty({ status: 204 })
		})

	/** Its owner takes one back. Once it has gone, it is not there to take. */
	const waitingRemove = (id: string, waited: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* caller
			const was = yield* originalText
			yield* askBoard(() => {
				if (board.codeWaiting.get(waited, actor).session !== id) {
					throw refusal("NotFound", "It isn't waiting any more: the agent has it.")
				}
				board.codeWaiting.remove(waited, actor, was)
			})
			return HttpServerResponse.empty({ status: 204 })
		})
	/** Its owner sends one now: one that may have been sent already, sent again under its own name. */
	const waitingSend = (id: string, waited: string): Answer =>
		Effect.gen(function* () {
			const session = yield* sessionOf(id)
			const run = yield* heardRun(session)
			const actor = yield* caller
			yield* askBoard(() => {
				if (board.codeWaiting.get(waited, actor).session !== id) {
					throw refusal("NotFound", "It isn't waiting any more: the agent has it.")
				}
			})
			const sending = yield* sendOne(board, checkfu, waited, run, actor.at)
			yield* told
			switch (sending) {
				case "sent":
					return HttpServerResponse.empty({ status: 204 })
				case "none":
					return yield* new Answered({ status: 409, message: "It is on its way to the agent now." })
				case "refused":
					return yield* new Answered({
						status: 409,
						message: "The agent did not take it. It is still waiting.",
					})
				case "unsure":
					return yield* new Answered({
						status: 502,
						message: "The agent service did not answer, so it may have been sent.",
					})
			}
		})
	/**
	 * Its owner stops its turn. Once the host has taken the stop the session rests, and the board
	 * keeps that now, as its owner's doing: a rest they brought about is not news to them, and the
	 * host saying the same a moment later changes nothing.
	 */
	const interrupt = (id: string): Answer =>
		Effect.gen(function* () {
			yield* checkfu.interrupt(yield* Effect.flatMap(sessionOf(id), runOf))
			const at = yield* Clock.currentTimeMillis
			yield* askBoard(() => stand(board, id, "idle", at, "owner"))
			yield* told
			return HttpServerResponse.empty({ status: 204 })
		})

	/**
	 * Its owner ends the run: the host archives it, and then the board keeps
	 * that it ended. Asked again it answers the same. A run the host has
	 * already put away is ended all the same.
	 */
	const end = (id: string): Answer =>
		Effect.gen(function* () {
			const session = yield* sessionOf(id)
			if (session.life._tag === "Ended") {
				return HttpServerResponse.empty({ status: 204 })
			}
			yield* checkfu.end(yield* runOf(session)).pipe(
				Effect.catchIf(
					(error) => isGone(error) || error.status === 409,
					() => Effect.void,
				),
			)
			const at = yield* Clock.currentTimeMillis
			yield* askBoard(() => board.code.finished(id, at, "stopped"))
			yield* told
			return HttpServerResponse.empty({ status: 204 })
		})

	/**
	 * What a session's turn waits on a yes for, as the host has it now: any member may read it, as
	 * they read its feed; only its owner answers. Nothing while it has no run, or once it ended.
	 */
	const asksRead = (id: string) =>
		Effect.gen(function* () {
			const actor = yield* caller
			const session = board.code.get(id)
			if (session === undefined) {
				return yield* missing
			}
			const run = runIn(session.life)
			const waiting = run === null || session.life._tag === "Ended" ? [] : yield* checkfu.asks(run)
			const asks = waiting.map((ask) => shownAsk(board, ask))
			return { asks, owner: session.owner, answerable: session.owner === actor.for }
		})
	/**
	 * A session on the host, and its run there: any member may read what it changed, as they read
	 * its feed. One on a machine says what it changed from its machine; one with no run yet, nothing.
	 */
	const hostRunOf = (id: string) =>
		Effect.gen(function* () {
			yield* caller
			const session = board.code.get(id)
			if (session === undefined) {
				return yield* missing
			}
			if (session.machine !== null) {
				return yield* new Answered({
					status: 409,
					message: "A session on a machine says what it changed from its machine.",
				})
			}
			return runIn(session.life)
		})
	/** What a hosted session saved: any member may read it, as they read its feed (SavedFiles.ts). */
	const saved = savedFiles(checkfu)
	/**
	 * What a session's runs changed in its workspace, by its edit tool or its commands: each file
	 * once, over the whole session, read from the host now and kept nowhere.
	 */
	const workRead = (id: string) =>
		Effect.gen(function* () {
			const run = yield* hostRunOf(id)
			const diffs = run === null ? [] : yield* diffsOf(checkfu, run, yield* checkfu.runs(run))
			return workOf(diffs)
		})
	/** The run of the caller's own session that has not ended: whose files they may put back. */
	const filesRunOf = (id: string) =>
		Effect.flatMap(sessionOf(id), (session) =>
			session.machine !== null || session.life._tag === "Ended"
				? Effect.fail(new Answered({ status: 409, message: SESSION_ENDED }))
				: runOf(session),
		)
	/** The host's no to putting files back, in words for its person. */
	const restored = (run: string, save: string) =>
		Effect.catchIf(
			checkfu.restoreFiles(run, save),
			(error) => error.status === 409,
			() => Effect.fail(cannotDo({ why: STOP_IT_FIRST })),
		)
	/** Keeps that it was done, then tells the agent: the answer says where the agent could not be told. */
	const filesPutBack = (id: string, run: string, done: FilesBack, words: string, key: string) =>
		Effect.gen(function* () {
			const actor = yield* caller
			yield* askBoard(() => board.code.filesPutBack(id, done, actor, key))
			yield* told
			const heard = yield* checkfu
				.tellContext(run, words, `kira-files-back-${key}`)
				.pipe(
					Effect.as(true),
					recovering("code: an agent could not be told its files were put back", false),
					Effect.annotateLogs({ session: id }),
				)
			return HttpServerResponse.jsonUnsafe({ told: heard } satisfies typeof FilesBackDone.Type)
		})
	const stamp = Effect.map(DateTime.now, DateTime.formatIso)
	/** What putting the session's files back to before one of its turns would change, for its owner. */
	const filesBackOffer = (id: string, turn: number) =>
		Effect.gen(function* () {
			const run = yield* filesRunOf(id)
			return offered(yield* putBackTo(checkfu, run, turn))
		})
	const filesBack = (id: string): Answer =>
		Effect.gen(function* () {
			const run = yield* filesRunOf(id)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(FilesBackRequest)),
				() => new Answered({ status: 400, message: "Say which turn to go back to before." }),
			)
			const put = yield* putBackTo(checkfu, run, body.turn)
			if (put._tag === "Cannot") {
				return yield* cannotDo(put)
			}
			yield* restored(run, put.to)
			return yield* filesPutBack(
				id,
				run,
				{ did: "back", turn: body.turn, after: put.after, run: put.run, was: put.was },
				backWords(body.asked, yield* stamp),
				body.key,
			)
		})
	/** Undoes the last time its files were put back, while no turn has begun since. */
	const filesBackUndo = (id: string): Answer =>
		Effect.gen(function* () {
			const run = yield* filesRunOf(id)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(FilesBackUndo)),
				() => new Answered({ status: 400, message: "Say what to undo." }),
			)
			const last = filesBackIn(board.history("code_session", id)).at(-1)
			const undo = yield* undoOf(checkfu, run, last)
			if (undo._tag === "Cannot" || last === undefined) {
				return yield* cannotDo({ why: CANT_UNDO })
			}
			yield* restored(run, undo.to)
			return yield* filesPutBack(
				id,
				run,
				{ did: "undone", turn: last.turn, after: undo.after, run: last.run, was: null },
				undoneWords(yield* stamp),
				body.key,
			)
		})
	/** One file's change over the whole session: its text before the session, and now. */
	const workFile = (id: string): Answer =>
		Effect.gen(function* () {
			const run = yield* hostRunOf(id)
			const request = yield* HttpServerRequest
			const path = new URL(request.url, "http://kira").searchParams.get("path") ?? ""
			const runs = run === null ? [] : yield* checkfu.runs(run)
			// what a turn still going changes is saved only once it ends
			if (runs.some(runGoing)) {
				return unkept({ _tag: "Failed", why: TURN_GOING })
			}
			const diffs = run === null ? [] : yield* diffsOf(checkfu, run, runs)
			if (run === null || !diffs.some((diff) => diff.files.some((file) => file.path === path))) {
				return yield* new Answered({
					status: 404,
					message: "Its session did not change that file.",
				})
			}
			return unkept(yield* changeIn(checkfu, run, path, diffs))
		})
	/**
	 * Its owner's answer to one thing its turn waits on: yes, and the tool runs; no, and the agent
	 * is told, in their words when they gave any. Either way the turn goes on, and the board keeps
	 * that it works again, as its owner's doing. One its turn no longer waits on is refused.
	 */
	const answer = (id: string, ask: string): Answer =>
		Effect.gen(function* () {
			const session = yield* sessionOf(id)
			const run = yield* runOf(session)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(AnswerRequest)),
				() => new Answered({ status: 400, message: "Say allow or deny" }),
			)
			const waiting = yield* checkfu.asks(run)
			const asked = waiting.find((each) => each.id === ask)
			if (asked === undefined) {
				return yield* new Answered({
					status: 409,
					message: "It is no longer waiting on this: it was answered, or its turn moved on.",
				})
			}
			const { form } = shownAsk(board, asked)
			if (form !== undefined) {
				yield* answerForm(checkfu, run, ask, form, body.form)
			} else if (asked.tool === PROPOSE_PLAN_TOOL) {
				// the agent's plan: approving gives the session its tools first (it is idle on the held call, which
				// the host allows), then the board forgets it was planning, then the call is answered: a step that
				// fails leaves the call open to approve again
				const note = body.note?.trim() ?? ""
				// a session that only answers has no plan to approve: nothing gives it its tools
				if (session.mode === "only_asks") {
					return yield* new Answered({
						status: 409,
						message: "This session only answers questions: it has no plan to approve.",
					})
				}
				if (body.decision === undefined) {
					return yield* new Answered({
						status: 400,
						message: "Approve it, ask for changes, or turn it down.",
					})
				}
				if (body.decision === "reject") {
					// turned down: it plans again with the reading tools alone, whatever it was left with (an
					// approval whose answer did not go leaves it with its tools and no approval), before it is told
					yield* checkfu.allow(run, { mode: "plans_first", asks: session.asks }, NO_TOOLS).pipe(
						Effect.mapError(
							() =>
								new Answered({
									status: 502,
									message:
										"The agent service did not limit it to reading. The plan is still waiting: try again.",
								}),
						),
					)
					const at = yield* Clock.currentTimeMillis
					yield* askBoard(() => board.code.turnDownPlan(id, ask, at))
					yield* checkfu.answerQuestion(
						run,
						ask,
						`Not this${note === "" ? "" : `: ${note}`}. Change nothing; read more if you need to, and propose another plan with propose_plan.`,
					)
				} else {
					if (body.decision === "changes" && note === "") {
						return yield* new Answered({ status: 400, message: "Say what to change." })
					}
					if (session.mode === "plans_first") {
						yield* Effect.flatMap(hostedToolsOf(board, checkfu, session, "works"), (hosted) =>
							checkfu.allow(run, { mode: "works", asks: session.asks }, hosted),
						).pipe(
							Effect.mapError(
								() =>
									new Answered({
										status: 502,
										message:
											"The agent service did not give it its tools. The plan is still waiting: try again.",
									}),
							),
						)
					}
					// kept before the call is answered, so an approval is never without its go-ahead: it goes
					// when this turn ends, as the first words of one with every tool
					const actor = yield* caller
					yield* askBoard(() =>
						board.code.approvePlan(
							id,
							ask,
							body.decision === "approve"
								? "Go ahead with the plan."
								: `Go ahead with the plan, with these changes: ${note}`,
							actor,
						),
					)
					yield* checkfu.approvePlan(
						run,
						ask,
						board.people.get(session.owner)?.name || session.owner,
					)
				}
			} else if (asked.tool === ASK_TOOL) {
				// the agent's question: its answer is the call's result, sent once
				const given = body.answer?.trim() ?? ""
				if (given === "") {
					return yield* new Answered({ status: 400, message: "Say what you answer." })
				}
				yield* checkfu.answerQuestion(run, ask, given)
			} else {
				if (body.allow === undefined) {
					return yield* new Answered({ status: 400, message: "Say allow or deny" })
				}
				const why = body.why?.trim() ?? ""
				yield* checkfu.confirm(run, ask, body.allow, why === "" ? null : why)
			}
			const at = yield* Clock.currentTimeMillis
			yield* askBoard(() => stand(board, id, "working", at, "owner"))
			yield* told
			return HttpServerResponse.empty({ status: 204 })
		})

	/**
	 * How much its agent may do by itself, from its next turn on. At rest the host has it at once; while
	 * a turn runs, or rests on a yes, it is kept until that turn is over.
	 */
	const leeway = (id: string): Answer =>
		Effect.gen(function* () {
			const session = yield* sessionOf(id)
			yield* runOf(session)
			const { to } = yield* Effect.mapError(
				Effect.flatMap(
					(yield* HttpServerRequest).json,
					Schema.decodeUnknownEffect(Schema.Struct({ to: LeewayWhileGoing })),
				),
				() => new Answered({ status: 400, message: "Say how much it may do by itself." }),
			)
			if (session.mode === "only_asks" || session.fromApp || session.life._tag === "Ended") {
				return yield* new Answered({
					status: 409,
					message:
						session.mode === "only_asks"
							? "This session only answers. Start another to have work done."
							: "How much this session may do can't be changed.",
				})
			}
			const moved = yield* moveLeeway(board, checkfu, id, to)
			yield* told
			if (!moved) {
				return yield* new Answered({ status: 502, message: LEEWAY_NOT_SET })
			}
			return HttpServerResponse.empty({ status: 204 })
		})

	/** The model it runs on, from its next turn on, as `leeway` is. */
	const model = (id: string): Answer =>
		Effect.gen(function* () {
			const session = yield* sessionOf(id)
			yield* runOf(session)
			const { model: to } = yield* Effect.mapError(
				Effect.flatMap(
					(yield* HttpServerRequest).json,
					Schema.decodeUnknownEffect(Schema.Struct({ model: CodeModel })),
				),
				() => new Answered({ status: 400, message: "Say which model it is to run on." }),
			)
			if (session.fromApp || session.life._tag === "Ended") {
				return yield* new Answered({
					status: 409,
					message: "This session's model can't be changed.",
				})
			}
			const offered = yield* checkfu.modelsBeside(session.model)
			if (!offered.includes(to)) {
				return yield* new Answered({
					status: 409,
					message: "This session can't change to that model. Start another session to use it.",
				})
			}
			const moved = yield* moveModel(board, checkfu, id, to)
			yield* told
			if (!moved) {
				return yield* new Answered({
					status: 502,
					message:
						"The agent service did not take that model. The session goes on with the one it had.",
				})
			}
			return HttpServerResponse.empty({ status: 204 })
		})

	/** Its older messages made shorter, so more fits. It asks the model, so one at its limit does not. */
	const compact = (id: string): Answer =>
		Effect.gen(function* () {
			const session = yield* sessionOf(id)
			const run = yield* heardRun(session)
			const actor = yield* caller
			if (session.fromApp || session.life._tag === "Ended") {
				return yield* new Answered({
					status: 409,
					message: "This session can't be compacted.",
				})
			}
			const changed = yield* checkfu.compact(run).pipe(
				Effect.catchIf(
					({ status }) => status === 409,
					() =>
						new Answered({
							status: 409,
							message: "Its agent is working. Compact the conversation once this turn is over.",
						}),
				),
			)
			if (!changed) {
				return yield* new Answered({
					status: 409,
					message: "The conversation is still short, so there is nothing to compact yet.",
				})
			}
			yield* askBoard(() => board.code.compacted(id, actor))
			yield* told
			return HttpServerResponse.empty({ status: 204 })
		})

	/**
	 * A file for a session: for one that has begun, given to its run now; for one that has not, its
	 * person's, for the id the page chose. The size and the
	 * type are the server's own reading of the bytes, never the browser's word; the name is cleaned
	 * before it becomes a path. Kept on the host, and held here for the session's start.
	 */
	const upload = (id: string): Answer =>
		Effect.gen(function* () {
			const request = yield* HttpServerRequest
			const actor = yield* caller
			const { name, bytes } = yield* givenFile(request)
			const folder = (yield* Clock.currentTimeMillis).toString(36)
			// a session that has begun takes it now, on its run, where its agent finds it: its owner's alone
			if (board.code.get(id) !== undefined) {
				const run = yield* Effect.flatMap(sessionOf(id), runOf)
				const given = yield* checkfu.attach(run, { name, type: typeOfBytes(bytes), bytes }, folder)
				return HttpServerResponse.jsonUnsafe({ name, path: given.path, size: bytes.length })
			}
			const placed = yield* checkfu.attach(null, { name, type: typeOfBytes(bytes), bytes }, folder)
			// held for its start; one that cannot be held (too many, a person's alone) is not left on the host
			yield* askBoard(() =>
				board.code.holdFile(
					{ session: id, file: placed.file, path: placed.mount, name, kept: "host" },
					actor,
				),
			).pipe(Effect.tapError(() => checkfu.dropFile(placed.file).pipe(Effect.ignoreCause)))
			return HttpServerResponse.jsonUnsafe({ name, path: placed.path, size: bytes.length })
		})

	/** Whether a session may be forked here: its owner's, on a host whose forks remember their turns. */
	const forkOffered = (id: string) =>
		Effect.gen(function* () {
			yield* sessionOf(id)
			return yield* checkfu.forks
		})
	/** Records a fork of the caller's own session: the host makes it when it starts (CodeRuns). */
	const fork = (id: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* caller
			yield* sessionOf(id)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(ForkRequest)),
				() => new Answered({ status: 400, message: "Say what to do from there." }),
			)
			if (!(yield* checkfu.forks)) {
				return yield* new Answered({ status: 409, message: CANT_FORK })
			}
			const made = yield* askBoard(() =>
				board.code.fork(
					{
						id: body.id,
						title: body.title,
						prompt: body.prompt,
						from: { session: id, at: body.at },
					},
					actor,
					body.key,
				),
			)
			yield* told
			return HttpServerResponse.jsonUnsafe({ id: made.id })
		})

	const SESSION = "/api/code/sessions/:id"
	const routes = Layer.mergeAll(
		HttpApiBuilder.layer(CodeApi).pipe(
			Layer.provide([modelsGroup, hostGroup, sessionGroup, savedGroup]),
			Layer.provide(HttpServer.layerServices),
		),
		HttpRouter.add("POST", `${SESSION}/uploads`, ofSession(upload)),
		HttpRouter.add("POST", `${SESSION}/browser`, ofSession(browser)),
		HttpRouter.add("POST", `${SESSION}/messages`, ofSession(message)),
		HttpRouter.add("POST", `${SESSION}/comments`, ofSession(comments)),
		HttpRouter.add("POST", `${SESSION}/pull-comments`, ofSession(pullComments)),
		HttpRouter.add("GET", `${SESSION}/merge`, ofSession(mergeLook)),
		HttpRouter.add("POST", `${SESSION}/merge`, ofSession(merge)),
		HttpRouter.add("POST", `${SESSION}/leeway`, ofSession(leeway)),
		HttpRouter.add("POST", `${SESSION}/model`, ofSession(model)),
		HttpRouter.add("POST", `${SESSION}/compact`, ofSession(compact)),
		HttpRouter.add("POST", `${SESSION}/interrupt`, ofSession(interrupt)),
		HttpRouter.add("POST", `${SESSION}/end`, ofSession(end)),
		HttpRouter.add("PATCH", `${SESSION}/waiting/:waited`, ofWaiting(waitingEdit)),
		HttpRouter.add("DELETE", `${SESSION}/waiting/:waited`, ofWaiting(waitingRemove)),
		HttpRouter.add("POST", `${SESSION}/waiting/:waited/send`, ofWaiting(waitingSend)),
		HttpRouter.add("PUT", "/api/code/projects/:project/cloud", ofProject(cloud)),
		HttpRouter.add(
			"GET",
			`${SESSION}/attached`,
			ofSession((id) =>
				Effect.flatMap(Effect.flatMap(sessionOf(id), runOf), (run) => sentFile(checkfu, run)),
			),
		),
		HttpRouter.add("POST", `${SESSION}/fork`, ofSession(fork)),
		HttpRouter.add("POST", `${SESSION}/files-back`, ofSession(filesBack)),
		HttpRouter.add("POST", `${SESSION}/files-back/undo`, ofSession(filesBackUndo)),
		HttpRouter.add("GET", `${SESSION}/work/file`, ofSession(workFile)),
		HttpRouter.add("POST", `${SESSION}/asks/:ask`, ofAsk(answer)),
	)

	/**
	 * Answers a Code call, or None when its path and method are not one of Code's. The
	 * calls are checked in the order the server's gate wants: the caller is read inside each.
	 */
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}
