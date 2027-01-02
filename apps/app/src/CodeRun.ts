import { BranchReview, PullWords, ReviewKey, Committed, LocalCommit } from "@kira/wire/Machine"
import { failureSaid } from "./CloneFailure.ts"
import { Query, UiHttpApi, UiRpc } from "effect/ui"
import {
	BOT_CARRY_ON_MOST,
	CAP_ERRORS,
	CODE_CARRY_ON_MOST,
	isCarryOn,
	isModelError,
	MODEL_DID_NOT_ANSWER,
	underWayAfter,
} from "@kira/board/CarryOn"
import {
	Clock,
	Data,
	Effect,
	Equal,
	identity,
	Layer,
	Option,
	Ref,
	Result,
	Schema,
	Stream,
} from "effect"
import * as Sse from "effect/encoding/Sse"
import { AsyncResult } from "effect/reactivity"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import type { AgentAsk, CallState, CodeChange, CodeFeedItem } from "@kira/board/CodeFeed"
import {
	ASK_TOOL,
	callStates,
	correctedCalls,
	CodeEvent,
	CodeFeedLine,
	NEVER_BEGUN,
	PLAN_LIMIT,
	RUN_GONE,
	pathIn,
	PLAN_TOOL,
	PROPOSE_PLAN_TOOL,
	questionOf,
	aboutSession,
	withOneOpening,
} from "@kira/board/CodeFeed"
import type { AttachedName } from "@kira/board/Attached"
import { SentFiles } from "@kira/board/SentWith"
import { FORM_TOOL } from "@kira/board/ServerForms"
import type { KiraNote, SentFile } from "@kira/board/SentWith"
import { CodeAsks as AskChoice, titleOfPrompt } from "@kira/board/CodeSessions"
import { CodeEffort, SpendLimit } from "@kira/board/SpendLimits"
import { StartFrom as StartPick } from "@kira/board/StartFrom"
import type { Approval } from "@kira/board/Approvals"
import { TrackedNames, FilePatch } from "@kira/board/MachineWords"
import { CodeApi, CodeNotAllowed, CodeNotFound, HostThing } from "@kira/wire/CodeApi"
import { SecureRandom } from "effect/crypto"
import { AppCommand } from "./AppCommand.ts"
import { plural } from "./Plural.ts"
import { waitToRetry } from "./RetryWait.ts"
import { CodeClient, refusalWords } from "./CodeClient.ts"
import { HttpApiClientError } from "effect/http-api"
import { CodeStarted } from "./Code.ts"
import {
	CodeListed,
	CodeSessions,
	KiraClient,
	TeamCodeSessions,
	Thread,
	ChannelPages,
	ChannelThreadOf,
} from "./Kira.ts"
import { IssueCounts, IssueGet, Issues } from "./kira/Issues.ts"
import { Failure, madeOnce, MAYBE_UPDATING, problemOf, UNREACHED } from "./kira/Client.ts"
import { CodeGet } from "./kira/Code.ts"
import { Commit, Doubt, MergeMethod, PullNow } from "@kira/board/PullMerge"
import { CodeNotesOf, PullCommentsOf } from "./kira/CodeNotes.ts"
import type { ToolCall, ToolCallKind } from "./ui/uicontext/components/ToolCallGroup.ts"
import { stillOpen } from "./StillOpen.ts"

// A session that runs on the agents' host: start it, talk to it, and follow what its agent does.
// Every call goes to kira's server, which passes it on to the host.

/** What a conversation says where what was said before kira opened it ends. */
export const SAID_BEFORE =
	"**Opened in kira here.** Everything above was said before, in the agent's own tool."
/** What a conversation says when its agent was begun again without it. */
export const AGENT_STARTED_OVER =
	"**The agent started over.** Its machine began it again and it doesn't remember the turns above: say again what it needs to know."
/**
 * The models the host can run here, as the server lists them; the first is the default. Made from
 * the server's declared call (`CodeApi`): its answer, its refusals and its path are not written here.
 */
export class CodeModels extends UiHttpApi.QueryService<CodeModels>()("kira/CodeModels", {
	api: CodeApi,
	client: CodeClient,
	group: "models",
	endpoint: "list",
	staleTime: "5 minutes",
}) {}

/** The models that can take over from one when it gives out; from the host's first where none is named. */
export class BackupModels extends UiHttpApi.QueryService<BackupModels>()("kira/BackupModels", {
	api: CodeApi,
	client: CodeClient,
	group: "models",
	endpoint: "backups",
	args: { model: Schema.NullOr(Schema.String) },
	request: ({ model }) => ({ query: model === null ? {} : { model } }),
	staleTime: "5 minutes",
}) {}

export type { HostThing } from "@kira/wire/CodeApi"

/** The host's environments and vaults, as a project picks them. None where no host is set up. */
export class CodeHostSettings extends Query.Service<CodeHostSettings>()("kira/CodeHostSettings", {
	args: {},
	success: Schema.Struct({
		environments: Schema.Array(HostThing),
		vaults: Schema.Array(HostThing),
	}),
	error: Schema.String,
	staleTime: "1 minute",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(CodeClient),
			(client) => () =>
				HttpApiClientError.wrap(
					Effect.all({ environments: client.host.environments(), vaults: client.host.vaults() }),
				).pipe(Effect.mapError(refusalWords)),
		),
	)
}

/** Why a request came to nothing: the words for it, and the status the server refused it with. */
interface Unanswered {
	readonly words: string
	/** null where that was not kira's own refusal: it was not heard, or does not know the address yet */
	readonly status: number | null
	/** no answer came, so what was asked may be done or not */
	readonly lost?: boolean
}

const answerOf = <S extends Schema.Top & { readonly DecodingServices: never }>(
	http: HttpClient.HttpClient,
	request: HttpClientRequest.HttpClientRequest,
	success: S,
) =>
	http.execute(request).pipe(
		Effect.mapError((): Unanswered => ({
			words: UNREACHED,
			status: null,
			lost: true,
		})),
		Effect.flatMap((response) =>
			response.status < 300
				? Effect.mapError(HttpClientResponse.schemaBodyJson(success)(response), (): Unanswered => ({
						words: "The server answered something unexpected.",
						status: null,
					}))
				: Effect.flatMap(problemOf(response), (said) =>
						Effect.fail<Unanswered>({
							words: said ?? `The server answered ${response.status}.`,
							status: said === null || said === MAYBE_UPDATING ? null : response.status,
							// the server ended it part way, or something before it did
							...(said === null && response.status >= 500 ? { lost: true } : {}),
						}),
					),
		),
	)

/** Sends a request a Command makes; a refusal becomes the server's words for it. */
export const call = <S extends Schema.Top & { readonly DecodingServices: never }>(
	http: HttpClient.HttpClient,
	request: HttpClientRequest.HttpClientRequest,
	success: S,
) => Effect.mapError(answerOf(http, request, success), ({ words }) => words)

/** The waits before a message with no answer is sent again, in milliseconds, and how old it may be by then. */
const SENT_AGAIN_AFTER = [500, 1000, 2000, 4000]
const SENT_AGAIN_WITHIN = 20_000

/**
 * Sends a message the server takes once under the name in it: one with no answer goes again by
 * itself for a few seconds, before its person is told it did not go. Not after a longer while, a
 * laptop's sleep say: what it was an answer to may have moved on, so its person sends it.
 * `again` is whether the server does know this one by its name.
 */
export const callAgain = <S extends Schema.Top & { readonly DecodingServices: never }>(
	http: HttpClient.HttpClient,
	request: HttpClientRequest.HttpClientRequest,
	success: S,
	again: boolean,
) =>
	Effect.flatMap(Clock.currentTimeMillis, (since) => {
		const send = (tries: number): Effect.Effect<S["Type"], Unanswered> =>
			answerOf(http, request, success).pipe(
				Effect.catch((error) => {
					const wait = SENT_AGAIN_AFTER[tries]
					return !again || error.lost !== true || wait === undefined
						? Effect.fail(error)
						: Effect.sleep(wait).pipe(
								Effect.andThen(Clock.currentTimeMillis),
								Effect.flatMap((now) =>
									now - since > SENT_AGAIN_WITHIN ? Effect.fail(error) : send(tries + 1),
								),
							)
				}),
			)
		return Effect.mapError(send(0), ({ words }) => words)
	})

/**
 * Why a query's read failed: the server's words, and by its kind whether it is not there for this
 * reader, which takes what they had read off an open page (StillOpen.ts).
 */
export const Unread = Schema.Union([Schema.String, CodeNotAllowed, CodeNotFound])
export type Unread = typeof Unread.Type

/** The words of it, for the page that shows them. */
export const unreadWords = (why: Unread): string => (typeof why === "string" ? why : why.error)

/** Sends a request a query reads with. */
export const readFrom = <S extends Schema.Top & { readonly DecodingServices: never }>(
	http: HttpClient.HttpClient,
	request: HttpClientRequest.HttpClientRequest,
	success: S,
) =>
	Effect.mapError(answerOf(http, request, success), ({ words, status }): Unread => {
		switch (status) {
			case 403: {
				return new CodeNotAllowed({ error: words })
			}
			case 404: {
				return new CodeNotFound({ error: words })
			}
			default: {
				return words
			}
		}
	})

export const HostCodeArgs = Schema.Struct({
	/** the session's id, when the page chose it ahead (files were given to it first); else made here */
	id: Schema.optional(Schema.String),
	prompt: Schema.String,
	project: Schema.NullOr(Schema.String),
	model: Schema.String,
	/** the message it is started from, when it is: that message then shows the session */
	askedIn: Schema.NullOr(Schema.String),
	/** the session it goes on from */
	after: Schema.optionalKey(Schema.String),
	/** the issue it works on, when it is started from one */
	issue: Schema.optionalKey(Schema.String),
	/** what it stops to ask its person before; nothing when left out */
	asks: Schema.optionalKey(AskChoice),
	/** plan first: it reads and proposes a plan, and changes nothing until its person approves it */
	planFirst: Schema.optionalKey(Schema.Boolean),
	/** where it starts from: a branch or a pull request of its project; its base branch when left out */
	base: Schema.optionalKey(StartPick),
	/** Ask: it reads and answers, for the whole session, and starts no work */
	askOnly: Schema.optionalKey(Schema.Boolean),
	/** the most it may spend, in millionths of a dollar, or null for no limit; its project's when left out */
	spendLimit: Schema.optionalKey(Schema.NullOr(SpendLimit)),
	/** how hard its agent thinks, or null for the model's own; its project's when left out */
	effort: Schema.optionalKey(Schema.NullOr(CodeEffort)),
	/** the files given to it first */
	attached: Schema.optionalKey(SentFiles),
	/** the project's tool servers left out of it, by their keys */
	without: Schema.optionalKey(Schema.Array(Schema.String)),
	/** the project's other repositories left out of it, by their addresses */
	withoutRepos: Schema.optionalKey(Schema.Array(Schema.String)),
})

/** Start a session on the agents' host: it is recorded as yours, then the server asks the host to run it. */
export class HostCode extends AppCommand.Service<HostCode>()("kira/HostCode", {
	args: HostCodeArgs,
	success: CodeStarted,
	error: Failure,
	invalidates: () => [
		CodeSessions,
		TeamCodeSessions,
		Thread,
		ChannelPages,
		ChannelThreadOf,
		CodeListed,
		IssueGet,
		Issues,
		IssueCounts,
	],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			const random = yield* SecureRandom.SecureRandom
			return ({
				id: chosen,
				prompt,
				project,
				model,
				askedIn,
				after,
				issue,
				asks,
				planFirst,
				base,
				askOnly,
				spendLimit,
				effort,
				attached = [],
				without = [],
				withoutRepos = [],
			}) =>
				Effect.gen(function* () {
					const id = chosen ?? `code_${(yield* random.uuidV4()).replaceAll("-", "")}`
					const key = yield* random.uuidV4()
					const asked = prompt.trim()
					yield* madeOnce(
						UiRpc.wrap(
							client.CodeHost({
								session: {
									id,
									title: titleOfPrompt(asked),
									prompt: asked,
									project,
									model,
									...(after === undefined ? {} : { after }),
									...(issue === undefined ? {} : { issue }),
									...(asks === undefined || asks === "never" ? {} : { asks }),
									...(planFirst === true ? { planFirst: true } : {}),
									...(base === undefined ? {} : { base }),
									...(askOnly === true ? { askOnly: true } : {}),
									...(spendLimit === undefined ? {} : { spendLimit }),
									...(effort === undefined ? {} : { effort }),
									...(attached.length === 0 ? {} : { attached }),
									...(without.length === 0 ? {} : { without }),
									...(withoutRepos.length === 0 ? {} : { withoutRepos }),
								},
								key,
								...(askedIn === null ? {} : { askedIn }),
							}),
						),
					)
					return { id }
				}).pipe(UiRpc.wrap)
		}),
	)
}

/**
 * Send comments on a session's changes to its agent, as one message. One whose arrival is not known
 * is sent again under its own name first, so pressing twice says nothing twice.
 */
export class SendComments extends AppCommand.Service<SendComments>()("kira/SendComments", {
	args: {
		id: Schema.String,
		reviewed: Schema.Record(Schema.String, Schema.String),
		/** instead of sending: what became of those sent without word that they arrived, as their owner saw */
		settle: Schema.optional(Schema.Literals(["arrived", "not_arrived"])),
	},
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	invalidates: () => [CodeNotesOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, reviewed, settle }) =>
					http
						.execute(
							HttpClientRequest.post(`/api/code/sessions/${id}/comments`).pipe(
								HttpClientRequest.bodyJsonUnsafe({
									ids: Object.keys(reviewed),
									reviewed,
									...(settle === undefined ? {} : { settle }),
								}),
							),
						)
						.pipe(
							Effect.mapError(() => "Couldn't reach the workspace. Send them again to be sure."),
							Effect.flatMap((response) =>
								response.status < 300
									? Effect.void
									: Effect.flatMap(problemOf(response), (said) =>
											Effect.fail(said ?? `The server answered ${response.status}.`),
										),
							),
						),
		),
	)
}

/**
 * Send what was written on a session's pull request to its agent. One whose arrival is not known is
 * sent again under its own name, so pressing twice says nothing twice.
 */
export class SendPullComments extends AppCommand.Service<SendPullComments>()(
	"kira/SendPullComments",
	{
		args: {
			id: Schema.String,

			reviewed: Schema.Record(Schema.String, Schema.String),
		},
		success: Schema.Void,
		/** the server's words for why not */
		error: Schema.String,
		invalidates: () => [PullCommentsOf],
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, reviewed }) =>
					http
						.execute(
							HttpClientRequest.post(`/api/code/sessions/${id}/pull-comments`).pipe(
								HttpClientRequest.bodyJsonUnsafe({ ids: Object.keys(reviewed), reviewed }),
							),
						)
						.pipe(
							Effect.mapError(() => "Couldn't reach the workspace. Sending it again is safe."),
							Effect.flatMap((response) =>
								response.status < 300
									? Effect.void
									: Effect.flatMap(problemOf(response), (said) =>
											Effect.fail(said ?? `The server answered ${response.status}.`),
										),
							),
						),
		),
	)
}

/** A session's pull request as the code host says it stands now, read for the question before merging. */
export class LookAtPull extends AppCommand.Service<LookAtPull>()("kira/LookAtPull", {
	mode: "switch",
	args: { id: Schema.String, pull: Schema.String },
	success: PullNow,
	/** the server's words for why not */
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, pull }) =>
					http
						.execute(
							HttpClientRequest.get(
								`/api/code/sessions/${id}/merge?pull=${encodeURIComponent(pull)}`,
							),
						)
						.pipe(
							Effect.mapError(() => UNREACHED),
							Effect.flatMap((response) =>
								response.status < 300
									? Effect.mapError(
											HttpClientResponse.schemaBodyJson(PullNow)(response),
											() => "The server's answer could not be read.",
										)
									: Effect.flatMap(problemOf(response), (said) =>
											Effect.fail(said ?? `The server answered ${response.status}.`),
										),
							),
						),
		),
	)
}

/** One of a session's several repositories, by its folder; null for the only one. */
const InRepo = Schema.NullOr(Schema.String)

/** What one repository's push came to: where the pull request is, and the changed files left uncommitted. */
const Pushed = Schema.Struct({ url: Schema.NullOr(Schema.String), left: Schema.Int })

/** A repository as its person reviewed it. */
export const RepoReviewed = Schema.Struct({ repo: InRepo, snapshot: ReviewKey })
export type RepoReviewed = typeof RepoReviewed.Type

/** One to push: onto the pull request its session started from, or into one of its own. */
export const RepoPush = Schema.Struct({ ...RepoReviewed.fields, onto: Schema.Boolean })
export type RepoPush = typeof RepoPush.Type

/** What each push came to, in their order. */
export const PushedWork = Schema.Struct({
	pushed: Schema.Array(Schema.Struct({ ...Pushed.fields, repo: InRepo, onto: Schema.Boolean })),
	/** why the next one was not pushed, nor any after it */
	failed: Schema.NullOr(Schema.String),
})
export type PushedWork = typeof PushedWork.Type

/** What is reviewed of one repository. */
export const RepoReview = Schema.Struct({ repo: InRepo, review: BranchReview })
export type RepoReview = typeof RepoReview.Type

/** One of several repositories as it was read, or why it could not be: the others are landed all the same. */
export const RepoRead = Schema.Union([
	RepoReview,
	Schema.Struct({ repo: Schema.String, unread: Schema.String }),
])
export type RepoRead = typeof RepoRead.Type

const inRepo =
	(repo: string | null) =>
	(request: HttpClientRequest.HttpClientRequest): HttpClientRequest.HttpClientRequest =>
		repo === null ? request : HttpClientRequest.setUrlParam(request, "repo", repo)
/** Why something failed, with the repository it failed in where the session has several. */
const saidOf = (repo: string | null, why: string) => (repo === null ? why : `In ${repo}: ${why}`)

export class CommitFiles extends AppCommand.Service<CommitFiles>()("kira/CommitFiles", {
	args: { id: Schema.String, repo: InRepo, request: LocalCommit },
	success: Committed,
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, repo, request }) =>
					call(
						http,
						HttpClientRequest.post("/api/code/sessions/" + id + "/commit").pipe(
							inRepo(repo),
							HttpClientRequest.bodyJsonUnsafe(request),
						),
						Committed,
					),
		),
	)
}

/** Read what a session's machine would commit and push, in each of these repositories of it. */
export class ReadBranch extends AppCommand.Service<ReadBranch>()("kira/ReadBranch", {
	args: { id: Schema.String, repos: Schema.Array(InRepo) },
	success: Schema.Array(RepoRead),
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, repos }) =>
					Effect.forEach(
						repos,
						(repo) =>
							call(
								http,
								HttpClientRequest.get("/api/code/sessions/" + id + "/review").pipe(inRepo(repo)),
								BranchReview,
							).pipe(
								Effect.map((review): RepoRead => ({ repo, review })),
								Effect.catch((error) =>
									repo === null
										? Effect.fail(error)
										: Effect.succeed<RepoRead>({ repo, unread: error }),
								),
							),
						{ concurrency: "unbounded" },
					),
		),
	)
}

/**
 * Have a session's machine push its branch: into a pull request of its own, or onto the one it
 * started from, which the server and the machine both check is in its own repository and no fork's.
 * Several repositories go one after another, and stop at the first that can't.
 */
export class PushWork extends AppCommand.Service<PushWork>()("kira/PushWork", {
	args: {
		id: Schema.String,
		pushes: Schema.Array(RepoPush),
		/** its person's words for a new pull request */
		as: Schema.optional(PullWords),
	},
	success: PushedWork,
	/** the server's words for why nothing was pushed */
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.map(Effect.service(HttpClient.HttpClient), (http) => {
			const push = (
				id: string,
				{ repo, snapshot, onto }: RepoPush,
				as: PullWords | undefined,
			): Effect.Effect<typeof Pushed.Type, string> =>
				http
					.execute(
						HttpClientRequest.post(
							`/api/code/sessions/${id}/${onto ? "push-to-pull" : "push"}`,
						).pipe(
							HttpClientRequest.setUrlParam("review", snapshot),
							// the pull request it started from is in its first repository, which is asked for by none
							onto ? identity : inRepo(repo),
							onto || as === undefined ? identity : HttpClientRequest.bodyJsonUnsafe(as),
						),
					)
					.pipe(
						Effect.mapError(
							() => "Couldn't reach the workspace. Look on GitHub before you press again.",
						),
						Effect.flatMap((response) =>
							response.status < 300
								? Effect.mapError(
										HttpClientResponse.schemaBodyJson(
											Schema.Struct({
												...Pushed.fields,
												url: Pushed.fields.url.pipe(
													Schema.withDecodingDefaultKey(Effect.succeed(null)),
												),
											}),
										)(response),
										() => "The server's answer could not be read. Look on GitHub.",
									)
								: Effect.flatMap(problemOf(response), (said) =>
										Effect.fail(said ?? `The server answered ${response.status}.`),
									),
						),
					)
			return ({ id, pushes, as }) =>
				Effect.gen(function* () {
					const pushed: Array<PushedWork["pushed"][number]> = []
					for (const each of pushes) {
						const { repo, onto } = each
						const came = yield* Effect.result(push(id, each, as))
						if (Result.isSuccess(came)) {
							pushed.push({ ...came.success, repo, onto })
							continue
						}
						const failed = saidOf(repo, came.failure)
						return pushed.length === 0 ? yield* Effect.fail(failed) : { pushed, failed }
					}
					return { pushed, failed: null }
				})
		}),
	)
}

/** Merge a session's pull request, by its agent or its machine, at the commit its owner was shown. */
export class MergePull extends AppCommand.Service<MergePull>()("kira/MergePull", {
	args: {
		id: Schema.String,
		pull: Schema.String,
		head: Commit,
		into: Schema.String,
		method: MergeMethod,
		/** how its checks stood when its owner said to merge it all the same */
		anyway: Schema.NullOr(Doubt),
		/** to merge once its checks pass, and not now */
		later: Schema.optionalKey(Schema.Literal(true)),
	},
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, ...merge }) =>
					http
						.execute(
							HttpClientRequest.post(`/api/code/sessions/${id}/merge`).pipe(
								HttpClientRequest.bodyJsonUnsafe(merge),
							),
						)
						.pipe(
							Effect.mapError(
								() =>
									"Couldn't reach the workspace. Look at the pull request before you press again.",
							),
							Effect.flatMap((response) =>
								response.status < 300
									? Effect.void
									: Effect.flatMap(problemOf(response), (said) =>
											Effect.fail(said ?? `The server answered ${response.status}.`),
										),
							),
						),
		),
	)
}

/**
 * Answers what an agent that is not in a terminal asks: one of the ways it offered, or null to take
 * the question back. The machine goes by what is said there; the answer is not kept here.
 */
export class PickCodeAsk extends AppCommand.Service<PickCodeAsk>()("kira/PickCodeAsk", {
	args: { id: Schema.String, ask: Schema.String, option: Schema.NullOr(Schema.String) },
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	invalidates: () => [CodeSessions, TeamCodeSessions, CodeGet],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, ask, option }) =>
					http
						.execute(
							HttpClientRequest.post(`/api/code/sessions/${id}/messages`).pipe(
								HttpClientRequest.bodyJsonUnsafe({ text: "", pick: { ask, option } }),
							),
						)
						.pipe(
							Effect.mapError(() => UNREACHED),
							Effect.flatMap((response) =>
								response.status < 300
									? Effect.void
									: Effect.flatMap(problemOf(response), (said) =>
											Effect.fail(said ?? `The server answered ${response.status}.`),
										),
							),
						),
		),
	)
}

/** End a session's run on the host, for good. */
export class EndCode extends AppCommand.Service<EndCode>()("kira/EndCode", {
	args: { id: Schema.String },
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	// the session as its page shows it too: it says so at once, not on the next reload
	invalidates: () => [CodeSessions, TeamCodeSessions, CodeGet],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(http, HttpClientRequest.post(`/api/code/sessions/${id}/end`), Schema.Unknown).pipe(
						Effect.asVoid,
					),
		),
	)
}

export { CodeAsk } from "@kira/wire/CodeApi"

/** How soon what a turn waits on is read again while its card is up and nothing is listed yet. */
const ASKS_AWAITED = "1 second"
/** How often it is read again once something is listed: someone may answer it elsewhere. */
const ASKS_HELD = "5 seconds"

/** What a session's turn waits on a yes for, whose session it is, and whether the reader answers. */
export class CodeAsks extends UiHttpApi.QueryService<CodeAsks>()("kira/CodeAsks", {
	api: CodeApi,
	client: CodeClient,
	group: "session",
	endpoint: "asks",
	args: { id: Schema.String },
	request: ({ id }) => ({ params: { id } }),
	// read afresh whenever the card comes up: what waited a moment ago says nothing of now
	staleTime: 0,
	// Its card is up only while the turn's feed says it asks, and the feed says so a moment before
	// the host lists what it waits on. So while it is watched and nothing is listed, or the read
	// failed, it is read again soon; once something is listed, now and then, for an answer given
	// elsewhere.
	refetchInterval: (result) =>
		AsyncResult.isSuccess(result) && result.value.asks.length > 0 ? ASKS_HELD : ASKS_AWAITED,
}) {}

/** A session's owner allows or denies one thing its turn waits on; a no may say why. */
export class AnswerCodeAsk extends AppCommand.Service<AnswerCodeAsk>()("kira/AnswerCodeAsk", {
	args: {
		id: Schema.String,
		ask: Schema.String,
		allow: Schema.Boolean,
		why: Schema.NullOr(Schema.String),
	},
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	// the session works again: its page, its row and what it waits on say so at once
	invalidates: () => [CodeAsks, CodeSessions, TeamCodeSessions, CodeGet],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, ask, allow, why }) =>
					call(
						http,
						HttpClientRequest.post(`/api/code/sessions/${id}/asks/${encodeURIComponent(ask)}`).pipe(
							HttpClientRequest.bodyJsonUnsafe(why === null ? { allow } : { allow, why }),
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

/**
 * A session's owner answers the plan its agent proposed: approves it, approves it with changes (the
 * note says them), or turns it down (the note may say why). The server gives the session its tools
 * before the agent is told, so a failure leaves the plan waiting.
 */
export class AnswerCodePlan extends AppCommand.Service<AnswerCodePlan>()("kira/AnswerCodePlan", {
	args: {
		id: Schema.String,
		ask: Schema.String,
		decision: Schema.Literals(["approve", "changes", "reject"]),
		note: Schema.NullOr(Schema.String),
	},
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	invalidates: () => [CodeAsks, CodeSessions, TeamCodeSessions, CodeGet],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, ask, decision, note }) =>
					call(
						http,
						HttpClientRequest.post(`/api/code/sessions/${id}/asks/${encodeURIComponent(ask)}`).pipe(
							HttpClientRequest.bodyJsonUnsafe(note === null ? { decision } : { decision, note }),
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

/** A session's owner answers the question its agent asked: the words are the agent's to read. */
export class AnswerCodeQuestion extends AppCommand.Service<AnswerCodeQuestion>()(
	"kira/AnswerCodeQuestion",
	{
		args: { id: Schema.String, ask: Schema.String, answer: Schema.String },
		success: Schema.Void,
		/** the server's words for why not */
		error: Schema.String,
		// the session works again: its page, its row and what it waits on say so at once
		invalidates: () => [CodeAsks, CodeSessions, TeamCodeSessions, CodeGet],
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, ask, answer }) =>
					call(
						http,
						HttpClientRequest.post(`/api/code/sessions/${id}/asks/${encodeURIComponent(ask)}`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ answer }),
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

/**
 * One file a session on a machine changed, read from that machine now for the person whose
 * session and machine it is: its text where the session's branch began, and its text now.
 * Asked for each time it is opened, and kept nowhere.
 */
export class ReadPatch extends AppCommand.Service<ReadPatch>()("kira/ReadPatch", {
	args: {
		id: Schema.String,
		path: Schema.String,
		/** a session on the agents' host: read from what the host saved of its workspace */
		hosted: Schema.optional(Schema.Boolean),
	},
	success: FilePatch,
	/** the server's words for why not */
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, path, hosted }) =>
					Effect.mapError(readPatch(http, id, path, hosted === true), unreadWords),
		),
	)
}

/** What ending a session costs, said before it is done. */
export const END_WORDS =
	"Its agent stops for good, and its workspace on the agent service is thrown away with anything not pushed. What it said stays here to read. This can't be undone."

/** What ending a session on a person's machine keeps, said before it is done: its work stays there. */
const KEPT_THERE =
	"If it changed anything, its own copy of the folder and its branch are kept there. This can't be undone."

/** What ending a session an agent runs on a person's machine costs, said before it is done. */
export const endAgentWords = (machine: string, up: boolean): string =>
	`Its agent stops on ${machine}${up ? "" : ", once that machine is back"}. ${KEPT_THERE}`

/** How long a machine that is connected is given to end a session before its page says it has not. */
const ENDS_WITHIN = 60_000

/** What the page says of a session on a machine that its owner asked to end, until it is over. */
export const endingWords = (on: {
	readonly machine: string
	readonly up: boolean
	readonly askedAt: number
	readonly now: number | null
}): string =>
	on.up
		? on.now !== null && on.now - on.askedAt > ENDS_WITHIN
			? `${on.machine} hasn't ended it yet. Update the kira connector there.`
			: `Ending on ${on.machine}…`
		: `Ends when ${on.machine} is back.`

/** Start a session's run again after a failed start. */
export class RetryCode extends AppCommand.Service<RetryCode>()("kira/RetryCode", {
	args: { id: Schema.String },
	success: Schema.Void,
	error: Failure,
	// the session as its page shows it too: it says so at once, not on the next reload
	invalidates: () => [CodeSessions, TeamCodeSessions, CodeGet],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			const random = yield* SecureRandom.SecureRandom
			return ({ id }: { readonly id: string }) =>
				Effect.flatMap(random.uuidV4(), (key) =>
					UiRpc.wrap(Effect.asVoid(client.CodeRetry({ id, key }))),
				)
		}),
	)
}

/**
 * Whether its owner may fork this session where its agent runs: a host on an older release makes
 * forks that remember none of their turns, so none is offered there.
 */
export class ForkOffered extends UiHttpApi.QueryService<ForkOffered>()("kira/ForkOffered", {
	api: CodeApi,
	client: CodeClient,
	group: "session",
	endpoint: "forkOffered",
	args: { id: Schema.String },
	request: ({ id }) => ({ params: { id } }),
	staleTime: "5 minutes",
}) {}

/** The models a session of theirs can go over to while it goes, its own among them. */
export class SessionModels extends UiHttpApi.QueryService<SessionModels>()("kira/SessionModels", {
	api: CodeApi,
	client: CodeClient,
	group: "session",
	endpoint: "models",
	args: { id: Schema.String },
	request: ({ id }) => ({ params: { id } }),
	staleTime: "5 minutes",
}) {}

/** Makes a session of yours from the turn of another that ended at `at`, with what to do from there. */
export class ForkCode extends AppCommand.Service<ForkCode>()("kira/ForkCode", {
	args: { from: Schema.String, at: Schema.Int, prompt: Schema.String },
	success: CodeStarted,
	/** the server's words for why not */
	error: Schema.String,
	// its issue lists the new session too
	invalidates: () => [CodeSessions, TeamCodeSessions, IssueGet],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const random = yield* SecureRandom.SecureRandom
			return ({ from, at, prompt }) =>
				Effect.gen(function* () {
					const id = `code_${(yield* random.uuidV4()).replaceAll("-", "")}`
					const key = yield* random.uuidV4()
					// its id and key stay the same, so one that was made is given back, not made twice
					return yield* callAgain(
						http,
						HttpClientRequest.post(`/api/code/sessions/${from}/fork`).pipe(
							HttpClientRequest.bodyJsonUnsafe({
								id,
								title: titleOfPrompt(prompt),
								prompt: prompt.trim(),
								at,
								key,
							}),
						),
						CodeStarted,
						true,
					)
				})
		}),
	)
}

/**
 * What a session on the agents' host changed in its workspace, by its edit tool or its commands:
 * as the host saved it when each turn ended. `rests` moves on when a turn ended, so it is read
 * again then: how many times its feed has seen it rest, or when the session last changed.
 */
export class HostWork extends UiHttpApi.QueryService<HostWork>()("kira/HostWork", {
	api: CodeApi,
	client: CodeClient,
	group: "session",
	endpoint: "work",
	args: { id: Schema.String, rests: Schema.Int },
	request: ({ id }) => ({ params: { id } }),
	// a session's saved workspace changes only when a turn ends, and that is a new read
	staleTime: "1 minute",
}) {}

const Named = Schema.Struct({
	id: Schema.String,
	machine: Schema.String,
	query: Schema.String,
	paths: TrackedNames,
})
export class SessionNames extends Query.Service<SessionNames>()("kira/SessionNames", {
	args: { id: Schema.String, machine: Schema.String, query: Schema.String },
	success: Named,
	error: Unread,
	staleTime: 0,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, query }) =>
					readFrom(
						http,
						HttpClientRequest.get(`/api/code/sessions/${id}/names`).pipe(
							HttpClientRequest.setUrlParam("query", query),
						),
						Named,
					),
		),
	)
}

/** The files of a project's repository on the reader's own machine whose path holds some letters. */
export class FolderNames extends Query.Service<FolderNames>()("kira/FolderNames", {
	args: { project: Schema.String, machine: Schema.String, query: Schema.String },
	success: Named,
	error: Unread,
	staleTime: 0,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ project, machine, query }) =>
					readFrom(
						http,
						HttpClientRequest.get(`/api/code/machines/${machine}/names`).pipe(
							HttpClientRequest.setUrlParams({ project, query }),
						),
						Named,
					),
		),
	)
}

/** One file's change, from the agents' host or from the session's own machine. */
const readPatch = (
	http: HttpClient.HttpClient,
	id: string,
	path: string,
	hosted: boolean,
	/** as that turn of a session on a machine changed it, and not all its work */
	turn?: number,
) =>
	readFrom(
		http,
		HttpClientRequest.get(
			hosted
				? `/api/code/sessions/${id}/work/file`
				: turn === undefined
					? `/api/code/sessions/${id}/patch`
					: `/api/code/sessions/${id}/turns/${turn}/file`,
		).pipe(HttpClientRequest.setUrlParam("path", path)),
		FilePatch,
	)

/**
 * The file a page of changes is reading, as `ReadPatch` reads it, with its path: a page holds the
 * last answer until the next comes, and has to know whose it is. `changed` is when the session
 * last moved on, and `mark` the version of the file its list says is there, so a file is read again
 * after a turn and whenever it changed.
 */
export class SessionPatch extends Query.Service<SessionPatch>()("kira/SessionPatch", {
	args: {
		id: Schema.String,
		path: Schema.String,
		hosted: Schema.Boolean,
		changed: Schema.Int,
		mark: Schema.optional(Schema.String),
		turn: Schema.optional(Schema.Int),
	},
	success: Schema.Struct({
		path: Schema.String,
		/** the turn whose change it is; none for all the session's work */
		turn: Schema.optional(Schema.Int),
		patch: FilePatch,
	}),
	/** the server's words for why not */
	error: Unread,
	// never shown from before: a machine's worktree moves without telling
	staleTime: 0,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, path, hosted, turn }) =>
					Effect.map(readPatch(http, id, path, hosted, turn), (patch) => ({
						path,
						patch,
						...(turn === undefined ? {} : { turn }),
					})),
		),
	)
}

/**
 * The commands a session is steered with: sending to it, ending it, starting it again. Wired
 * once with the app's other services, so any screen (a session's page, a thread) just uses them.
 */
export const CodeCommands = Layer.mergeAll(
	SendComments.layer,
	SendPullComments.layer,
	LookAtPull.layer,
	MergePull.layer,
	ReadBranch.layer,
	CommitFiles.layer,
	PushWork.layer,
	EndCode.layer,
	AnswerCodeAsk.layer,
	PickCodeAsk.layer,
	AnswerCodeQuestion.layer,
	AnswerCodePlan.layer,
	ReadPatch.layer,
	HostWork.layer.pipe(Layer.provide(CodeClient.layer)),
	SessionNames.layer,
	FolderNames.layer,
	SessionPatch.layer,
	RetryCode.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto)),
	ForkOffered.layer.pipe(Layer.provide(CodeClient.layer)),
	SessionModels.layer.pipe(Layer.provide(CodeClient.layer)),
	ForkCode.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto)),
)

/**
 * What the screen hears from a session: the feed's items, that the feed broke and is being
 * asked for less often (said once, however long it stays broken), that it is back, or that the
 * agents' host no longer has the run, so nothing more will be heard.
 */
export type CodeFeedNews = CodeFeedItem | { readonly _tag: "Broken" | "Mended" | "Gone" }

/**
 * How a feed is read. A session that is going is followed `live`: the server ends each answer
 * after a few minutes, and it is asked again from the last event seen. One that is over is read
 * `whole`, once: nothing more will be said in it.
 */
export type FeedRead = "live" | "whole"

/**
 * Where following a feed stands between asks: about to ask for the first time; asking a second
 * after each answer, as a feed that works is; asking after a wait that doubles, as one that
 * broke is; or read whole, or gone, and not asked again.
 */
export type Asking =
	| { readonly _tag: "Opening" }
	| { readonly _tag: "Steady" }
	| { readonly _tag: "Backing"; readonly wait: number }
	| { readonly _tag: "Read" }

/** How long to wait before the next ask of a feed that works, and of one that just broke. */
const ASK_AGAIN = 1000
/** The longest wait between asks of a feed that stays broken. */
const ASK_AGAIN_MOST = 60_000

/** How long to wait before asking, standing here. */
const waitOf = (asking: Asking): number => {
	switch (asking._tag) {
		case "Opening":
		case "Read": {
			return 0
		}
		case "Steady": {
			return ASK_AGAIN
		}
		case "Backing": {
			return asking.wait
		}
	}
}

/** Where following stands next, and what the screen is told of getting there. */
const stood = (next: Asking, says: "Broken" | "Mended" | "Gone" | null) => ({ next, says })

type Asked = "heard" | "ended" | "broke" | "gone"

/**
 * Where following stands after what an ask did: it said something (`heard`), it ended as the
 * server ends a feed (`ended`), or it broke: the server could not be reached, or said the host
 * would not give the feed; or the host has no such run (`gone`). And what to tell the screen, if
 * anything: a break once, at its first; that it is back, once it is.
 */
export const afterAsk = (read: FeedRead, asking: Asking, asked: Asked) => {
	const broken = asking._tag === "Backing"
	switch (asked) {
		case "broke": {
			return broken
				? stood({ _tag: "Backing", wait: Math.min(asking.wait * 2, ASK_AGAIN_MOST) }, null)
				: stood({ _tag: "Backing", wait: ASK_AGAIN }, "Broken")
		}
		case "gone": {
			return stood({ _tag: "Read" }, "Gone")
		}
		case "heard": {
			return stood({ _tag: "Steady" }, broken ? "Mended" : null)
		}
		case "ended": {
			return stood(
				read === "whole" ? { _tag: "Read" } : { _tag: "Steady" },
				broken ? "Mended" : null,
			)
		}
	}
}

/** The server's word, as a feed's last line, that the host would not give it. */
class FeedBroke extends Data.TaggedError("FeedBroke")<{ readonly status: number }> {}

/** What one stretch of a feed brought, all at once; `over` once it was read whole and is at its end. */
interface FeedSaid {
	readonly news: ReadonlyArray<CodeFeedNews>
	readonly over: boolean
}

/**
 * Follows a feed the server keeps of a run on the agents' host, at its path: stored events first,
 * then live ones, asking again from the last event seen. A coding session's and a chat with a
 * bot's are the same shape. A feed that breaks is asked for again after a wait that doubles, up
 * to a minute, for as long as the page is open: `afterAsk` is the whole rule. What arrived
 * together is told together, so a long conversation opens in a few steps and not one an event.
 */
export const feedSaid = (
	client: HttpClient.HttpClient,
	path: string,
	read: FeedRead,
	/** the last event already heard of it: 0 for none */
	heardTo: number,
): Stream.Stream<FeedSaid> => {
	const http = client.pipe(HttpClient.filterStatusOk)
	return Stream.unwrap(
		Effect.gen(function* () {
			const after = yield* Ref.make(heardTo)
			const asking = yield* Ref.make<Asking>({ _tag: "Opening" })
			/** Where following stands after this, and what the screen is told of it. */
			const said = (asked: Asked) =>
				Ref.modify(asking, (from) => {
					const { next, says } = afterAsk(read, from, asked)
					const news: ReadonlyArray<CodeFeedNews> = says === null ? [] : [{ _tag: says }]
					return [{ news, over: next._tag === "Read" }, next] as const
				})
			/** What the feed held before the server's word that the host would not give more, and that word. */
			const heard = (lines: ReadonlyArray<CodeFeedLine>) =>
				Effect.gen(function* () {
					const items = lines.filter((line) => line._tag !== "Broke")
					const broke = lines.find((line) => line._tag === "Broke")
					if (items.length > 0) {
						yield* Ref.update(after, (seen) =>
							items.reduce(
								(most, item) => (item._tag === "Event" ? Math.max(most, item.event.seq) : most),
								seen,
							),
						)
					}
					const { news } = items.length === 0 ? { news: [] } : yield* said("heard")
					return { told: { news: [...news, ...items], over: false }, broke }
				})
			const ask = Stream.unwrap(
				Effect.gen(function* () {
					const now = yield* Ref.get(asking)
					yield* now._tag === "Backing" ? waitToRetry(now.wait) : Effect.sleep(waitOf(now))
					const from = yield* Ref.get(after)
					const response = yield* http.get(path, { urlParams: { after: String(from) } })
					return response.stream.pipe(
						Stream.decodeText,
						Stream.pipeThroughChannel(Sse.decodeDataSchema(CodeFeedLine)),
						Stream.chunks,
						Stream.mapEffect((lines) => heard(lines.map(({ data }) => data))),
						Stream.flatMap(({ told, broke }) =>
							broke === undefined
								? Stream.succeed(told)
								: Stream.concat(
										Stream.succeed(told),
										Stream.fail(new FeedBroke({ status: broke.status })),
									),
						),
					)
				}),
			).pipe(
				Stream.concat(Stream.fromEffect(said("ended"))),
				// a failure only: caught as a cause, the page closing would read as a break too
				Stream.catch((error) =>
					Stream.fromEffect(
						said(error._tag === "FeedBroke" && error.status === RUN_GONE ? "gone" : "broke"),
					),
				),
			)
			return ask.pipe(
				Stream.forever,
				// read whole, a feed is not asked for again: each ask ends by saying how it went,
				// if only with nothing to tell, so this is looked at after every one
				Stream.takeUntil(({ over }) => over),
			)
		}),
	)
}

/** All a page has heard of a feed: what it draws is read from this, and nothing of it is the page's own. */
export const FeedHeard = Schema.Struct({
	/** what was said, oldest first, each once */
	events: Schema.Array(CodeEvent),
	/** the reply so far, while the agent writes it */
	preview: Schema.NullOr(
		Schema.Struct({
			id: Schema.String,
			text: Schema.String,
			/** what it thinks, not what it says */
			thinking: Schema.optionalKey(Schema.Literal(true)),
		}),
	),
	/** it is broken, and asked for again: what came since is not here */
	lost: Schema.Boolean,
	/** the agents' host no longer has the run: this is all there will be */
	gone: Schema.Boolean,
})
export type FeedHeard = typeof FeedHeard.Type

/** A feed nothing has been heard of yet. */
export const NOTHING_HEARD: FeedHeard = { events: [], preview: null, lost: false, gone: false }

/** What a page has heard of the feed it asks for: nothing, until it has said something. */
export const heardIn = (feed: AsyncResult.AsyncResult<FeedHeard, unknown>): FeedHeard =>
	Option.getOrElse(stillOpen(feed), () => NOTHING_HEARD)

/** What a page has heard once these are told too: the very same where they say nothing new. */
export const heardAlso = (from: FeedHeard, news: ReadonlyArray<CodeFeedNews>): FeedHeard => {
	const added: Array<CodeEvent> = []
	const seen = new Set(from.events.map((event) => event.seq))
	let { preview, lost, gone } = from
	for (const item of news) {
		switch (item._tag) {
			case "Event": {
				// asked again from where it broke, a feed can say an event twice
				if (!seen.has(item.event.seq)) {
					seen.add(item.event.seq)
					// the service keeps that it thought, not the words: those heard as they came stay
					added.push(
						item.event.type === "agent.thinking" &&
							item.event.text.trim() === "" &&
							preview?.id === item.event.id
							? { ...item.event, text: preview.text }
							: item.event,
					)
				}
				preview = preview?.id === item.event.id ? null : preview
				lost = false
				break
			}
			case "Preview": {
				const { _tag, ...writing } = item
				preview = writing
				break
			}
			case "Broken": {
				lost = true
				break
			}
			case "Mended": {
				lost = false
				break
			}
			case "Gone": {
				lost = false
				gone = true
				break
			}
		}
	}
	return added.length === 0 && preview === from.preview && lost === from.lost && gone === from.gone
		? from
		: { events: added.length === 0 ? from.events : [...from.events, ...added], preview, lost, gone }
}

/**
 * A feed as all that was heard of it, told again as it grows: what was heard of it already, and
 * each stretch as it comes. One that is over is told at its end too, if only to say it was read.
 */
export const feedHeard = (
	client: HttpClient.HttpClient,
	path: string,
	read: FeedRead,
	already: FeedHeard = NOTHING_HEARD,
): Stream.Stream<FeedHeard> => {
	// whether it is broken or gone is for this read to say
	const start: FeedHeard = { ...already, lost: false, gone: false }
	const told = feedSaid(
		client,
		path,
		read,
		already.events.reduce((most, event) => Math.max(most, event.seq), 0),
	).pipe(
		Stream.mapAccum(
			() => start,
			(from, { news, over }) => {
				const heard = heardAlso(from, news)
				return [heard, heard !== from || over ? [heard] : []] as const
			},
		),
	)
	return start.events.length === 0 ? told : Stream.concat(Stream.succeed(start), told)
}

/**
 * What a session's page has heard of its feed, read as its session stands (`feedPlan`): followed
 * while its run goes, read to its end once that is over, and not asked for (`none`) where there is
 * nothing more to hear. It goes from one to the other while its page is open, so each goes on from
 * what the other heard: a conversation on the page stays there when its run ends, though the host
 * can't be reached to read the rest. Kept out of history: it is read again, never brought back old.
 */
export class CodeFeedOf extends Query.StreamService<CodeFeedOf>()("kira/CodeFeedOf", {
	args: { id: Schema.String, read: Schema.Literals(["live", "whole", "none"]) },
	success: FeedHeard,
	// a feed has no end to wait for: only an open page follows it
	server: false,
	// it stays open this long after its page is left, so going back and forth reads it once
	idleTimeToLive: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(client) =>
				({ id, read }) =>
					read === "none"
						? // what was heard before stays on the page: there is nothing to say over it
							Stream.never
						: Stream.unwrap(
								Effect.map(
									CodeFeedOf.peek({ id, read: read === "live" ? "whole" : "live" }),
									(before) =>
										feedHeard(client, `/api/code/sessions/${id}/feed`, read, heardIn(before)),
								),
							),
		),
	)
}

/** What the agent did with one message: its replies and its tool calls, in order. */
type TurnItem =
	| { readonly _tag: "Text"; readonly id: string; readonly body: string }
	/** what an agent thought, kept apart from what it said: drawn as one quiet line */
	| { readonly _tag: "Thinking"; readonly id: string; readonly body: string }
	| { readonly _tag: "Tools"; readonly id: string; readonly calls: ReadonlyArray<ToolCall> }
	/** what an agent that is not in a terminal asks about one of its calls, and where the answer stands */
	| {
			readonly _tag: "Approval"
			readonly id: string
			/** the call it is about, by the id of the row in the group above */
			readonly call: string
			readonly title: string
			/** all that a yes would run, as the ask says it */
			readonly input: string
			/** the call as everybody reads it: what looks like a secret is hidden */
			readonly said: string
			readonly ask: AgentAsk
			/** what a yes would change in files, as the ask itself says it, and how many more are not here */
			readonly changes: ReadonlyArray<CodeChange>
			readonly moreChanges: number
			readonly standing: ApprovalStanding
	  }

/** Where an approval stands: asked and waiting, answered either way, or never answered as its turn ended. */
export type ApprovalStanding = "Waiting" | "Allowed" | "Denied" | "Unanswered"

export interface Turn {
	readonly id: string
	readonly prompt: string
	/** set when kira wrote the message by itself, not the person: `prompt` is then its words */
	readonly kira?: KiraNote
	/** the files its person sent with it */
	readonly files?: ReadonlyArray<SentFile>
	/** it thought, and the words are not here: the agent service did not keep them */
	readonly thought?: true
	/** how many pictures it was sent that were not kept, so none can be shown */
	readonly pictures?: number
	/** what kira read for the message and sent with it: what named each, and its title */
	readonly attached?: ReadonlyArray<AttachedName>
	/** what kira read for the first message that the agent was not sent: its connector is from before it could */
	readonly notAttached?: ReadonlyArray<AttachedName>
	/** on the first turn: what kira told the agent of its session as it began */
	readonly about?: string
	readonly startedAt: string
	readonly endedAt: string | null
	/** where in the session's events the message that began it is */
	readonly saidSeq: number
	/** where in the session's events it ended, at rest: what a fork is made from; null until it has */
	readonly endSeq: number | null
	readonly lastAt: string
	/**
	 * `asked`: it rests on a yes its person can give (the host waits for a tool to be allowed).
	 * `unanswered`: it rested on such a yes, none came, and it was stopped (or its run ended)
	 * while it waited: its work ended when it asked, so its `endedAt` is when it asked.
	 * Where nobody can give one, such a turn is `stopped`.
	 */
	readonly state: "running" | "done" | "stopped" | "failed" | "asked" | "unanswered"
	readonly items: ReadonlyArray<TurnItem>
	readonly tokens: number
	/** how long it rested on a yes that then came, in ms: not time it worked */
	readonly waited: number
	/** it ended at the service's limit, which is no failure while kira carries it on: what is said of it */
	readonly capped?: string
	/** it stopped at a spending limit, which its person can put right: the page says where */
	readonly limit?: true
	/** it stopped as its person's plan had nothing left, and when that can be used again */
	readonly planResets?: number
	/** the model did not answer: what a person is told of it, and the service's own words behind that */
	readonly failure?: { readonly said: string; readonly raw: string }
	/** what it last rested on a yes for, by the tool it stopped to ask about, when the host named one */
	readonly restsOn?: string
	/** its session is over and nothing told how it ended: it may have gone on where it ran */
	readonly cutOff?: true
	/** its words waited as the session was ended or put away: the agent never read them */
	readonly neverBegun?: true
}

/**
 * How long a turn worked, in ms: up to now for one at work, as one long command says nothing for
 * minutes. The time it rested on its person's yes is theirs, not its.
 */
export const workedFor = (
	turn: Pick<Turn, "startedAt" | "endedAt" | "lastAt" | "waited">,
	now: number | null,
): number => {
	const until = Math.max(Date.parse(turn.endedAt ?? turn.lastAt), now ?? 0)
	const worked = until - Date.parse(turn.startedAt) - turn.waited
	return Number.isNaN(worked) ? 0 : Math.max(0, worked)
}

/**
 * A turn's state as its footer says it. One that rested on a yes that never came stopped, and its
 * words say what for. One that rests on a yes now did not stop: it waits, its card under the
 * conversation, so its footer says only how long it went, as a finished turn's does ("Stopped
 * after 7s" over an Allow card read as if the bot had given up).
 */
export const footerState = ({
	state,
	neverBegun,
}: Pick<Turn, "state" | "neverBegun">): "running" | "done" | "stopped" | "failed" | "notBegun" =>
	neverBegun === true
		? "notBegun"
		: state === "unanswered"
			? "stopped"
			: state === "asked"
				? "done"
				: state

/** The words a tool call reads with: what it is, by its name first and Checkfu's category second. */
/** The kinds of call whose target is one file's path. */
const FILE_KINDS: ReadonlySet<ToolCallKind> = new Set(["read", "edit", "create", "delete"])

/** The agent service's tool that runs a script of the agent's, in which its other tools are called. */
const CODE_TOOL = /^codemode$/iu
/** The most of a script a command shows. */
const CODE_SHOWN = 4000
const readCode = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.Struct({ code: Schema.String })),
)
/** The script a code call carries, from its input as the feed has it; null when it holds none. */
const codeOf = (text: string): string | null => {
	const read = readCode(text)
	return read._tag === "Some" && read.value.code.trim() !== "" ? read.value.code : null
}

/** What a call titled in words did ("Edit src/terminal.ts"), by the kind its agent says: the words may name any file. */
const kindOfTitled = (title: string, kind: string | null): ToolCallKind | undefined => {
	switch (kind) {
		case "read":
		case "search":
			return kind
		case "write":
			return /^(?:delete|remove)\s/u.test(title)
				? "delete"
				: /^(?:write|create)\s/u.test(title)
					? "create"
					: "edit"
		case "execute":
			return "run"
		case "web":
			return "fetch"
		default:
			return undefined
	}
}

const kindOf = (name: string | null, kind: string | null): ToolCallKind => {
	const n = (name ?? "").trim().toLowerCase()
	const titled = /\s/u.test(n) ? kindOfTitled(n, kind) : undefined
	if (titled !== undefined) {
		return titled
	}
	if (/bash|shell|exec|run|terminal|command/u.test(n)) {
		return "run"
	}
	if (/web_search|grep|glob|search|find/u.test(n)) {
		return "search"
	}
	if (/fetch|web/u.test(n)) {
		return "fetch"
	}
	if (/edit|patch|replace/u.test(n)) {
		return "edit"
	}
	if (/write|create/u.test(n)) {
		return "create"
	}
	if (/read|view|cat|open/u.test(n)) {
		return "read"
	}
	if (/^ls$|list/u.test(n)) {
		return "list"
	}
	switch (kind) {
		case "read":
			return "read"
		case "search":
			return "search"
		case "write":
			return "edit"
		case "execute":
			return "run"
		case "web":
			return "fetch"
		default:
			return "other"
	}
}

/**
 * A session's first message without the project brief kira put in front of it, as sessions from
 * before ABOUT_SESSION were sent it (withOneOpening leaves the others' out). Only the first
 * carries one, and only where the page does not hold what was asked (it does for a session: see
 * CodeSessionPage): there the end of the brief is the last rule in the text.
 */
const promptOf = (text: string) => {
	const at = text.lastIndexOf(BRIEF_END)
	return at === -1 ? text : text.slice(at + BRIEF_END.length)
}
const BRIEF_END = "\n\n---\n\n"

/**
 * How a turn ended, by the host's own name for why it stopped, and what the turn says of it
 * where "done" would hide that the work did not finish. Those names are a closed set, read
 * exactly; one kira has not met (a newer host's) ends the turn as done, never as a failure it
 * did not say.
 */
const STOPPED: ReadonlyMap<
	string,
	{ readonly state: Turn["state"]; readonly says: string | null; readonly limit?: true }
> = new Map([
	["end_turn", { state: "done", says: null }],
	["interrupted", { state: "stopped", says: null }],
	// an agent on a computer, stopped by its person
	["cancelled", { state: "stopped", says: null }],
	["retries_exhausted", { state: "failed", says: null }],
	[
		"budget_reached",
		{
			state: "stopped",
			says: "**It stopped at its spending limit.** Nothing it did is lost, and it can carry on once the limit is raised.",
			limit: true,
		},
	],
	[
		"budget_unavailable",
		{
			state: "stopped",
			says: "**It stopped: a request had no price, so its spending limit can't be checked.** Nothing it did is lost, and it can carry on once the limit is removed.",
			limit: true,
		},
	],
	[
		"refusal",
		{ state: "done", says: "**The model declined to go on with this.** Ask another way." },
	],
])
const DONE = { state: "done", says: null } as const
const stopOf = (reason: string) => STOPPED.get(reason) ?? DONE

/**
 * What a session's turns are drawn for: a coding session's page, or a bot's chat (its own, or a
 * group's). Either way a yes it stops to ask for is its person's to give, under the conversation.
 */
type TurnsFor = "a coding session" | "a bot's chat"

/** A tool's name, not the words of a call. */
const TOOL_NAME = /^\w[\w .:/-]{0,39}$/u

/**
 * What a turn that stopped to ask for a yes says in its place: what it wanted the yes for, when
 * the host named it. Where its person gives the yes it says only that it stopped to ask, while it
 * rests on it: the way to answer is under the conversation, and once it is answered the call's
 * own line says how it went.
 */
const askedWords = (tool: string | undefined) => {
	// an agent on a person's machine may name its call by the whole command: the card shows that, and
	// it is never set here as markdown
	const what = tool !== undefined && TOOL_NAME.test(tool) ? ` (to use ${tool})` : ""
	// what it asks is not always a tool to allow: a question, a plan, or a server's form
	return tool === ASK_TOOL
		? "**It has a question for you.**"
		: tool === PROPOSE_PLAN_TOOL
			? "**It proposes a plan.**"
			: tool === FORM_TOOL
				? "**A connected server asks for a few details.**"
				: `**It stopped to ask for approval**${what}.`
}

/**
 * What kira's door answers a command it holds for a person's approval: `{refused: "NeedsApproval",
 * reason}`. The call ended, but the command has not run: it runs once someone approves it.
 */
const isHeldAnswer = Schema.is(Schema.Struct({ refused: Schema.Literal("NeedsApproval") }))
const readAnswer = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))

/**
 * Whether a call's result says kira held its command for approval: the answer itself, or one line
 * of a batch's (act_many answers a line each). Not a mention inside another answer: describe
 * lists every refusal a call can get, NeedsApproval among them, and holds nothing.
 */
const isHeld = (went: CallState) =>
	(went._tag === "Failed" || went._tag === "Succeeded") &&
	// read only where the word is: a long conversation has thousands of results, each looked at
	// again for every word of a reply
	went.result.text.includes("NeedsApproval") &&
	Option.match(readAnswer(went.result.text), {
		onNone: () => false,
		onSome: (said) => (Array.isArray(said) ? said.some(isHeldAnswer) : isHeldAnswer(said)),
	})

const readRefusal = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.Struct({ refused: Schema.String, reason: Schema.String })),
)

/** What a failed call's result says to a person: where it is kira's own refusal, the reason it gives. */
const refusalSaid = (text: string) =>
	// parsed only where it can be one, for a long conversation has thousands of results
	text.startsWith('{"refused":')
		? Option.match(readRefusal(text), { onNone: () => text, onSome: ({ reason }) => reason })
		: text

/** The approval a held call waits on, as the door names it in its answer: "(approval <id>…". */
const APPROVAL_NAMED = /\(approval ([\w-]+)/u

/** Each held call's approval, by the call's id. */
const heldFor = (events: ReadonlyArray<CodeEvent>): ReadonlyMap<string, string> => {
	const stateOf = callStates(events)
	return new Map(
		events.flatMap((event): ReadonlyArray<readonly [string, string]> => {
			if (event.type !== "agent.tool_use" && event.type !== "agent.mcp_tool_use") {
				return []
			}
			const went = stateOf(event)
			const id =
				(went._tag === "Failed" || went._tag === "Succeeded") && isHeld(went)
					? APPROVAL_NAMED.exec(went.result.text)?.[1]
					: undefined
			return id === undefined ? [] : [[event.id, id]]
		}),
	)
}

/**
 * A held call as its approval stands now: it waits while that does; approved, it is as the command
 * ran; denied, it says so; let go of unanswered, it did not run. An approval not read since it was
 * asked is taken to wait.
 */
const asAnswered = (call: ToolCall, approval: Approval | undefined): ToolCall => {
	if (call.status !== "held" || approval === undefined) {
		return call
	}
	const output = approval.result === null ? {} : { output: approval.result }
	switch (approval.state) {
		case "asked":
			return call
		case "used":
			return { ...call, status: "succeeded", ...output }
		case "failed":
			return { ...call, status: "failed", ...output }
		case "denied":
			return { ...call, status: "refused" }
		case "expired":
		case "withdrawn":
			return { ...call, status: "skipped" }
	}
}

/**
 * Turns whose held calls say what became of their approvals: `approvals` as the board lists them
 * (any state), each held call matched to its own by the id the door's answer names.
 */
export const withAnswers = (
	turns: ReadonlyArray<Turn>,
	events: ReadonlyArray<CodeEvent>,
	approvals: ReadonlyArray<Approval>,
): ReadonlyArray<Turn> => {
	const held = heldFor(events)
	const byId = new Map(approvals.map((approval) => [approval.id, approval]))
	return turns.map((turn) => ({
		...turn,
		items: turn.items.map((item) =>
			item._tag === "Tools"
				? {
						...item,
						calls: item.calls.map((call) => {
							const id = held.get(call.id)
							return asAnswered(call, id === undefined ? undefined : byId.get(id))
						}),
					}
				: item,
		),
	}))
}

/**
 * How a call went, as its row says it: one that waits on its session's ask has not run, and one
 * its person denied never did, which is not a failure. One kira's door held for approval has not
 * run either: it is held, past its turn, until someone answers. A denial's reason is under it.
 */
const callWent = (
	went: CallState,
	call: CodeEvent,
): Pick<ToolCall, "status" | "duration" | "output"> => {
	switch (went._tag) {
		case "Waiting":
			return { status: "waiting" }
		case "Running":
			return { status: "running" }
		case "Denied":
			return { status: "refused", ...(went.why === "" ? {} : { output: went.why }) }
		case "Failed":
		case "Succeeded": {
			if (isHeld(went)) {
				return { status: "held" }
			}
			const text = went._tag === "Failed" ? refusalSaid(went.result.text) : went.result.text
			return {
				status: went._tag === "Failed" ? "failed" : "succeeded",
				duration: Math.max(0, Date.parse(went.result.at) - Date.parse(call.at)),
				output: text.length > 4000 ? `${text.slice(0, 3999)}…` : text,
			}
		}
	}
}

/** How much earlier than the host's clock a line of history may be and still be its message's. */
const SAID_SKEW = 5000

/**
 * Which turns a bot asked for, by its id: each time history says a bot said
 * something to the session, the first turn after it that is not the first one
 * and not another's. History holds who and when, never the text, so the
 * text is the host's, matched to the line by time.
 */
export const saidBy = (
	turns: ReadonlyArray<Pick<Turn, "id" | "startedAt" | "kira">>,
	history: ReadonlyArray<{ readonly field: string; readonly by: string; readonly at: number }>,
): ReadonlyMap<string, string> => {
	const said = new Map<string, string>()
	for (const line of history
		.filter((each) => each.field === "said")
		.toSorted((a, b) => a.at - b.at)) {
		const turn = turns
			.slice(1)
			// one kira wrote by itself was said by nobody
			.find(
				(each) =>
					each.kira === undefined &&
					!said.has(each.id) &&
					Date.parse(each.startedAt) >= line.at - SAID_SKEW,
			)
		if (turn !== undefined) {
			said.set(turn.id, line.by)
		}
	}
	return said
}

const isCarriedOn = (turn: { readonly prompt: string; readonly kira?: KiraNote }) =>
	isCarryOn({ text: turn.prompt, kira: turn.kira })

/**
 * What is said of a turn that ended at the service's limit: which, and that it went on, once it has. Or
 * that it did not again, after the turns it went on by itself (`after`) were all it takes.
 */
const cappedWords = (kind: string | null, wentOn: boolean, after: number) =>
	`Reached the service's ${kind === "tool_limit" ? "limit of 64 steps" : "time limit"}${wentOn ? ", so it went on in a new turn" : after > 0 ? `, after it went on by itself ${plural(after, "time")}` : ""}.`

/** A call that started a helper, as the helper's row: what it was started for, and what it did. */
const asHelper = (
	{ label: _label, ...call }: ToolCall,
	{ title, steps }: { readonly title: string; readonly steps: ReadonlyArray<ToolCall> },
): ToolCall => ({ ...call, kind: "helper", target: title || call.target, steps })

/**
 * A call of a turn that is not at work. One that never answered stopped with the last turn; one that
 * still waits on a yes was asked about and never ran. While its turn rests on a yes, both go on: one
 * allowed runs beside those that still wait.
 */
const restedCall = (call: ToolCall, turn: Pick<Turn, "state">, last: boolean): ToolCall => ({
	...call,
	...(call.status === "running" && last && turn.state !== "asked"
		? { status: "stopped" as const }
		: call.status === "waiting" && turn.state !== "asked"
			? { status: "skipped" as const }
			: {}),
	...(call.steps === undefined
		? {}
		: { steps: call.steps.map((step) => restedCall(step, turn, last)) }),
})

/** The helpers at work now, by what each was started for. */
export const helpersAtWork = (turns: ReadonlyArray<Pick<Turn, "items">>): ReadonlyArray<string> =>
	(turns.at(-1)?.items ?? []).flatMap((item) =>
		item._tag === "Tools"
			? item.calls.flatMap((call) =>
					call.kind === "helper" && call.status === "running" ? [call.target] : [],
				)
			: [],
	)

/** What is said of them above the message box. */
export const helpersWords = (helpers: ReadonlyArray<string>): string =>
	`${plural(helpers.length, "helper", "helpers")} at work: ${helpers.join(", ")}. Stop ends the whole turn.`

/** The first yes in a turn that nobody has given yet, by its ask; null when it waits on none. */
export const firstWaiting = ({ items }: Pick<Turn, "items">): string | null =>
	items.flatMap((item) =>
		item._tag === "Approval" && item.standing === "Waiting" ? [item.ask.id] : [],
	)[0] ?? null

/** A session's events, as turns: each message the person sent and what the agent did with it. */
export const turnsOf = (
	events: ReadonlyArray<CodeEvent>,
	preview: FeedHeard["preview"],
	/** where the repository is cloned on the host: a file's path under it is shown from its top */
	root?: string,
	/** what the turns are drawn for: a coding session or a bot's chat */
	kind: TurnsFor = "a bot's chat",
	/** its session is over: nothing is at work in it, whatever the host last said */
	over = false,
): ReadonlyArray<Turn> => {
	const turns: Array<{
		id: string
		prompt: string
		kira?: KiraNote
		files?: ReadonlyArray<SentFile>
		pictures?: number
		attached?: ReadonlyArray<AttachedName>
		about?: string
		startedAt: string
		endedAt: string | null
		saidSeq: number
		endSeq: number | null
		lastAt: string
		state: Turn["state"]
		items: Array<
			| { _tag: "Text"; id: string; body: string }
			| { _tag: "Thinking"; id: string; body: string }
			| { _tag: "Tools"; id: string; calls: Array<ToolCall> }
			| Extract<TurnItem, { readonly _tag: "Approval" }>
		>
		tokens: number
		waited: number
		capped?: string
		planResets?: number
		failure?: { readonly said: string; readonly raw: string }
		limit?: true
		restsOn?: string
		thought?: true
		cutOff?: true
		neverBegun?: true
	}> = []
	/** the error that ended each turn at the service's limit, by the turn's id */
	const caps = new Map<string, CodeEvent>()
	/** the turns their person stopped, by id */
	const stopped = new Set<string>()
	/** the turns that rest on a yes, or were stopped for it, by id: one that goes on working no longer does */
	const asked = new Set<string>()
	/** the lines that say a turn stopped to ask, by the id of the event that said so */
	const saidAsked = new Set<string>()
	/** the event that first said each call, by the call's id */
	const firstSaid = new Map<string | null, CodeEvent>()
	/** the files each call is shown to change: one it changes twice, or tells again, has its row already */
	const changedBy = new Set<string>()
	/** what each call's helper did, by the call's id: nothing for a call that started none */
	const rows = new Map<
		string,
		{ readonly id: string; readonly title: string; readonly steps: Array<ToolCall> }
	>()
	/** the tool each turn's agent called last, by the turn's id */
	const called = new Map<string, string>()
	const stateOf = callStates(events)
	const correctedBy = correctedCalls(events)
	const opened = withOneOpening(events)
	// left out of the opening there: shown with the first turn. Untouched, it is a turn of its own
	const about = opened === events ? null : aboutSession(events)
	/** whether a turn is under way, as told so far */
	let stands = false
	for (const event of opened) {
		if (event.type === "user.message") {
			stands = true
			const kira = event.kira ?? null
			turns.push({
				id: event.id,
				// a later message is the person's own words whole: a rule they wrote is theirs
				prompt: turns.length === 0 && kira === null ? promptOf(event.text) : event.text,
				...(kira === null ? {} : { kira }),
				...(event.files === undefined ? {} : { files: event.files }),
				...(event.pictures === undefined ? {} : { pictures: event.pictures }),
				...(event.attached === undefined ? {} : { attached: event.attached }),
				...(turns.length === 0 && about !== null ? { about } : {}),
				startedAt: event.at,
				endedAt: null,
				saidSeq: event.seq,
				endSeq: null,
				lastAt: event.at,
				state: "running",
				items: [],
				tokens: 0,
				waited: 0,
			})
			continue
		}
		const turn = turns.at(-1)
		if (turn === undefined) {
			continue
		}
		const underWay = stands
		stands = underWayAfter(event.type, event.text) ?? stands
		// told once more that it rests, after a Stop that came too late: how it ended stands
		if (event.type === "session.status_idle" && !underWay) {
			turn.tokens += event.tokens
			continue
		}
		turn.lastAt = event.at || turn.lastAt
		switch (event.type) {
			case "session.status_running":
				// it rested from when it stopped to ask until now: that was its person's time
				if (asked.has(turn.id) && turn.endedAt !== null) {
					const rested = Date.parse(event.at) - Date.parse(turn.endedAt)
					turn.waited += Number.isNaN(rested) ? 0 : Math.max(0, rested)
				}
				turn.state = "running"
				turn.endedAt = null
				turn.endSeq = null
				// answered by its person, so it goes on: it no longer says it stopped to ask
				if (asked.delete(turn.id)) {
					turn.items = turn.items.filter((item) => !saidAsked.has(item.id))
				}
				break
			// its person pressed Stop: however the host says the turn ended, it was stopped
			case "user.interrupt":
				if (underWay) {
					stopped.add(turn.id)
				}
				break
			case "session.status_idle": {
				// It rests on a yes: the host waits for its person to allow a tool, under the
				// conversation. The turn is not at work: it asked, and says what for.
				if (event.text === "requires_action") {
					asked.add(turn.id)
					turn.state = "asked"
					turn.endedAt = event.at
					const tool = called.get(turn.id)
					if (tool !== undefined) {
						turn.restsOn = tool
					}
					// said once, however many it asks for
					turn.items = turn.items.filter((item) => !saidAsked.has(item.id))
					saidAsked.add(event.id)
					turn.items.push({ _tag: "Text", id: event.id, body: askedWords(tool) })
					break
				}
				turn.endSeq = event.seq
				const stop = stopOf(event.text)
				const ended = stop.state
				if (stop.says !== null) {
					turn.items.push({ _tag: "Text", id: event.id, body: stop.says })
				}
				if ("limit" in stop) {
					turn.limit = true
				}
				turn.tokens += event.tokens
				// it rested on its person's yes and none came: it was stopped where it waited. Its work
				// ended when it asked; the wait since was its person's, not time it worked.
				if (turn.state === "asked") {
					turn.state = "unanswered"
					break
				}
				turn.state =
					turn.state === "failed"
						? "failed"
						: ended === "done" && (stopped.has(turn.id) || asked.has(turn.id))
							? "stopped"
							: ended
				turn.endedAt = event.at
				break
			}
			case "session.status_terminated": {
				// over with its run: one at work was stopped; one resting on a yes, none came
				turn.state =
					turn.state === "running" ? "stopped" : turn.state === "asked" ? "unanswered" : turn.state
				turn.endedAt = turn.endedAt ?? event.at
				// an agent that died says why it did, with what its person can do: said in its turn
				if (event.isError && event.text.trim() !== "") {
					turn.items.push({
						_tag: "Text",
						id: event.id,
						body: `**It stopped before it finished.** ${event.text}`,
					})
				}
				break
			}
			case "session.servers_left_out":
				turn.items.push({
					_tag: "Text",
					id: event.id,
					body: `This project's tool servers it works without:\n${event.text
						.split("\n")
						.map((line) => `- ${line}`)
						.join("\n")}`,
				})
				break
			case "session.from_before":
				turn.items.push({ _tag: "Text", id: event.id, body: SAID_BEFORE })
				break
			case "session.started_over":
				// its machine began the agent again without the conversation: said, so nobody takes it to remember
				turn.items.push({ _tag: "Text", id: event.id, body: AGENT_STARTED_OVER })
				// what it stopped at is forgotten with the rest: there is nothing to go on from
				delete turn.planResets
				break
			case "session.error":
				if (event.kind !== null && CAP_ERRORS.has(event.kind)) {
					caps.set(turn.id, event)
				} else {
					caps.delete(turn.id)
				}
				if (isModelError(event.kind)) {
					// the model did not answer: said in plain words, the service's own behind them
					turn.failure = { said: MODEL_DID_NOT_ANSWER, raw: failureSaid(event.text) }
					break
				}
				if (event.kind === NEVER_BEGUN) {
					turn.neverBegun = true
				}
				// in a coding session its page offers to go on then (PlanResets.ts)
				if (
					event.kind === PLAN_LIMIT &&
					typeof event.resets === "number" &&
					kind === "a coding session"
				) {
					turn.planResets = event.resets
				}
				turn.items.push({
					_tag: "Text",
					id: event.id,
					body:
						event.kind === NEVER_BEGUN
							? event.text
							: event.kind === PLAN_LIMIT
								? `**The agent's plan has nothing left for now.** ${event.text}${turn.planResets === undefined ? " Send your message again once it has." : ""}`
								: `**Something went wrong.** ${failureSaid(event.text)}`,
				})
				break
			case "agent.message":
				if (event.text.trim() !== "") {
					turn.items.push({ _tag: "Text", id: event.id, body: event.text })
				}
				break
			case "agent.thinking":
				if (event.text.trim() === "") {
					turn.thought = true
				} else {
					turn.items.push({ _tag: "Thinking", id: event.id, body: event.text })
				}
				break
			case "agent.tool_use":
			case "agent.mcp_tool_use":
			case "agent.custom_tool_use": {
				if (event.tool !== null) {
					called.set(turn.id, event.tool)
				}
				const went = stateOf(event)
				const isAsk = event.ask !== undefined && event.ask !== null
				if (event.toolId !== null && event.change !== undefined && event.change !== null) {
					const file = `${event.toolId}\n${event.change.path}`
					if (changedBy.has(file)) {
						break
					}
					changedBy.add(file)
				}
				if (event.toolId !== null && !firstSaid.has(event.toolId)) {
					firstSaid.set(event.toolId, event)
				}
				// the code tool runs commands inside a script of its own: the script is the command it ran
				const code = event.tool !== null && CODE_TOOL.test(event.tool) ? codeOf(event.text) : null
				const kind = code === null ? kindOf(event.tool, event.kind) : "run"
				// a file it read or wrote, from the repository's top; a command stays as it ran
				const corrected = correctedBy.get(event.id)
				const acted = corrected ?? event.change?.path ?? event.text
				const asked = event.tool === ASK_TOOL ? questionOf(event.text) : undefined
				const target =
					asked !== undefined ? "" : (code ?? (FILE_KINDS.has(kind) ? pathIn(acted, root) : acted))
				const most = code === null ? 400 : CODE_SHOWN
				const call: ToolCall = {
					id: event.id,
					kind,
					target: target.length > most ? `${target.slice(0, most - 1)}…` : target,
					...callWent(went, event),
					...(kind === "other" &&
					event.tool !== null &&
					went._tag !== "Waiting" &&
					went._tag !== "Denied"
						? {
								label:
									event.tool === PLAN_TOOL
										? "Updated its plan"
										: event.tool === FORM_TOOL
											? "A connected server asked for details"
											: asked !== undefined
												? `Asked you: ${asked.question}`
												: `Called ${event.tool}`,
							}
						: {}),
					...(event.background === true ? { note: "In the background" } : {}),
					...(corrected === undefined ? {} : { note: "Changed before it was sent" }),
				}
				// a helper's call goes under the call that started the helper, not among the agent's own
				const helped = event.parent === undefined ? undefined : rows.get(event.parent)
				const last = turn.items.at(-1)
				// an agent on a machine says a call, then asks about it: one call, that now waits, shown as
				// the ask says it, for that is what a yes allows. An ask that holds only the call's name
				// (a connector of before) stands beside what was said first, which it does not repeat
				const first = isAsk ? firstSaid.get(event.toolId) : undefined
				const same = event.text === first?.text || event.text !== event.tool
				// several asked about at once were all said before the first ask, in the group above it
				const said = same
					? turn.items.flatMap((item) =>
							item._tag === "Tools" && item.calls.some(({ id }) => id === first?.id)
								? [item.calls]
								: [],
						)[0]
					: undefined
				const calls = helped?.steps ?? said ?? (last?._tag === "Tools" ? last.calls : [])
				const at = same ? calls.findIndex(({ id }) => id === first?.id) : -1
				const asksAbout = calls[at]
				if (asksAbout !== undefined) {
					calls[at] = { ...call, id: asksAbout.id }
				} else if (helped !== undefined || last?._tag === "Tools") {
					calls.push(call)
				} else {
					calls.push(call)
					turn.items.push({ _tag: "Tools", id: event.id, calls })
				}
				if (event.toolId !== null && !rows.has(event.toolId)) {
					// one level is enough to follow: what a helper's own helper does is told with it
					rows.set(event.toolId, helped ?? { id: call.id, title: event.tool ?? "", steps: [] })
				}
				// an agent that is not in a terminal asked: its ways to answer go under the call
				if (isAsk) {
					turn.items.push({
						_tag: "Approval",
						id: `${event.id}:ask`,
						call: asksAbout?.id ?? call.id,
						title: event.ask?.whole?.title ?? event.tool ?? "",
						input: event.ask?.whole?.input ?? event.text,
						said: event.tool ?? "",
						ask: event.ask,
						changes: event.ask?.whole?.changes ?? [],
						moreChanges: event.ask?.whole?.moreChanges ?? 0,
						standing:
							went._tag === "Waiting" ? "Waiting" : went._tag === "Denied" ? "Denied" : "Allowed",
					})
				}
				break
			}
		}
	}
	const helpers = new Map(
		[...rows.values()].flatMap((helper) =>
			helper.steps.length > 0 ? [[helper.id, helper] as const] : [],
		),
	)
	if (helpers.size > 0) {
		for (const turn of turns) {
			for (const item of turn.items) {
				if (item._tag === "Tools") {
					item.calls = item.calls.map((call) => {
						const helper = helpers.get(call.id)
						return helper === undefined ? call : asHelper(call, helper)
					})
				}
			}
		}
	}
	const cutOff = over ? turns.at(-1) : undefined
	if (cutOff?.state === "running") {
		cutOff.state = "stopped"
		cutOff.cutOff = true
		cutOff.endedAt = cutOff.lastAt
	} else if (cutOff?.state === "asked") {
		cutOff.state = "unanswered"
	}
	// given one yes of several, an agent goes on writing while its turn still rests on the others
	const last = turns.at(-1)
	if (
		last !== undefined &&
		preview !== null &&
		preview.text !== "" &&
		(last.state === "running" || last.state === "asked")
	) {
		last.items.push({
			_tag: preview.thinking === true ? "Thinking" : "Text",
			id: preview.id,
			body: preview.text,
		})
	}
	const most = kind === "a coding session" ? CODE_CARRY_ON_MOST : BOT_CARRY_ON_MOST
	/** how many turns in a row kira has carried on, up to the one looked at */
	let carried = 0
	for (const [index, turn] of turns.entries()) {
		carried = isCarriedOn(turn) ? carried + 1 : 0
		const next = turns[index + 1]
		const wentOn = next !== undefined && isCarriedOn(next)
		// a backup did this turn again: there is nothing left to try
		if (turn.failure !== undefined && next?.kira?.kind === "backup") {
			turn.failure = { ...turn.failure, said: "The model service didn't answer." }
		}
		const cap = caps.get(turn.id)
		if (cap !== undefined && turn.state === "failed") {
			turn.items = turn.items.filter((item) => item.id !== cap.id)
			turn.capped = cappedWords(cap.kind, wentOn, carried < most ? 0 : carried)
			// carried on as often as it is, it needs its person: then it did fail
			if (wentOn || carried < most) {
				turn.state = "done"
			}
		}
		if (turn.state === "running") {
			continue
		}
		// What it asks is last while it rests, after all it said since: a page leaves the last item
		// out and says it in its own words.
		if (turn.state === "asked") {
			turn.items = [
				...turn.items.filter((item) => !saidAsked.has(item.id)),
				...turn.items.filter((item) => saidAsked.has(item.id)),
			]
		}
		// A call that never answered stopped with its turn. One that still waits on a yes waits
		// only while its turn rests on it: once the turn is over, it was asked about and never ran.
		for (const [at, item] of turn.items.entries()) {
			if (item._tag === "Approval" && item.standing === "Waiting" && turn.state !== "asked") {
				turn.items[at] = { ...item, standing: "Unanswered" }
			}
			if (item._tag === "Tools") {
				item.calls = item.calls.map((call) => restedCall(call, turn, turn === turns.at(-1)))
			}
		}
	}
	return turns
}

/**
 * Keeps the turns a page draws the very same objects for as long as nothing in them changed, from
 * one drawing to the next. A turn is drawn again only when it is another object (`h.lazy`), so a
 * reply coming in word by word redraws its own turn and not the thousand before it.
 */
export const turnKeeper = <T extends { readonly id: string }>() => {
	/** what was last drawn of each feed, by its first event: that stays one object as a feed grows */
	const drawn = new WeakMap<CodeEvent, ReadonlyMap<string, T>>()
	return (events: ReadonlyArray<CodeEvent>, turns: ReadonlyArray<T>): ReadonlyArray<T> => {
		const [first] = events
		if (first === undefined) {
			return turns
		}
		const before = drawn.get(first)
		const kept = turns.map((turn) => {
			const was = before?.get(turn.id)
			return was !== undefined && Equal.equals(was, turn) ? was : turn
		})
		drawn.set(first, new Map(kept.map((turn) => [turn.id, turn])))
		return kept
	}
}

/** Whether the agent is working now: the last turn hasn't ended. */
export const isWorking = (turns: ReadonlyArray<Turn>) => turns.at(-1)?.state === "running"
