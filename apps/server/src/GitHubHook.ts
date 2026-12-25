import type { Board } from "@kira/board/Board"
import type { PullRequestSeen } from "@kira/board/PullRequests"
import { HookEvent } from "@kira/board/HookEvents"
import { GITHUB_HOOK_MOST } from "@kira/board/HookSecret"
import type { PullCommentSeen, PullVerdict, PullWriter } from "@kira/board/PullComments"
import { GITHUB_HOOK_PATH } from "@kira/board/ScreensDoor"
import * as Clock from "effect/Clock"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import type { GitHubAppCalls } from "./GitHubApp.ts"
import { answer, headerOf, readDelivery, signedBy } from "./SignedDoor.ts"

/**
 * Where the code host says what happened to a pull request:
 *
 *   POST /api/code/github     a GitHub webhook delivery, signed with the workspace's secret
 *
 * Nothing listens until whoever runs the workspace sets GITHUB_WEBHOOK_SECRET
 * and adds the webhook to the repository: until then it is not found. A
 * delivery is checked against its signature over its bytes as they came,
 * before anything in it is read; only pull requests, what is written on them, and check runs are read. It comes
 * through the signed door every outside sender uses; GitHub's id for each delivery is kept thirty
 * days, so a replay does nothing again.
 */
export { GITHUB_HOOK_PATH }

/** The most a delivery may weigh: the door turns away a heavier one before it gets here. */
export const HOOK_BODY_MOST = GITHUB_HOOK_MOST

/** The least a webhook secret may hold: a shorter one falls to a guess of one delivery's words and signature. */
const HOOK_SECRET_LEAST = 24

/** The workspace's webhook secret, when it was given one. A set but shorter one stops the
 * workspace: every delivery's words are checked against it, and one a guess can meet is worse
 * than none, which says so where the webhook is set up. */
export const hookSecret = Effect.flatMap(
	Config.option(Config.Redacted("GITHUB_WEBHOOK_SECRET")),
	(kept) => {
		const words = Option.map(kept, (value) => Redacted.value(value).trim())
		if (Option.isSome(words) && words.value !== "" && words.value.length < HOOK_SECRET_LEAST) {
			return Effect.die(
				new Error(
					`GITHUB_WEBHOOK_SECRET is shorter than ${HOOK_SECRET_LEAST} characters: set a longer one, or none, which listens for nothing.`,
				),
			)
		}
		return Effect.succeed(Option.filter(kept, (value) => Redacted.value(value).trim() !== ""))
	},
)

/** The parts of a pull request kira reads, in a delivery and in a list alike. */
export const PullSeen = Schema.Struct({
	number: Schema.Int,
	title: Schema.String,
	html_url: Schema.String,
	state: Schema.String,
	merged: Schema.optional(Schema.NullOr(Schema.Boolean)),
	/** when it last changed, by the host's clock: what tells a delivery that comes late */
	updated_at: Schema.optional(Schema.NullOr(Schema.String)),
	body: Schema.optional(Schema.NullOr(Schema.String)),
	/** who opened it: null once their account is gone */
	user: Schema.optional(Schema.NullOr(Schema.Struct({ login: Schema.String }))),
	head: Schema.Struct({
		ref: Schema.String,
		sha: Schema.optional(Schema.String),
		/** where its head is: null once that repository was deleted, as a fork's can be */
		repo: Schema.optional(Schema.NullOr(Schema.Struct({ full_name: Schema.String }))),
	}),
})

/** The parts of a pull_request delivery kira reads. */
const Delivery = Schema.Struct({
	/** what happened to it: opened, edited, ready_for_review, closed and the like */
	action: Schema.optional(Schema.String),
	pull_request: PullSeen,
	repository: Schema.Struct({ full_name: Schema.String }),
})
/** The host's time as the board takes it: a time that can't be read is no time, never a wrong one. */
const toldAt = (said: string | null | undefined): { readonly told?: number } => {
	const at = Date.parse(said ?? "")
	return Number.isFinite(at) ? { told: at } : {}
}

/** What GitHub says of a pull request on this repository (owner/name), as the board takes it. */
export const seenOf = (repo: string, pull: typeof PullSeen.Type): PullRequestSeen => ({
	repo,
	number: pull.number,
	title: pull.title,
	url: pull.html_url,
	state: pull.merged === true ? "merged" : pull.state === "closed" ? "closed" : "open",
	body: pull.body ?? "",
	branch: pull.head.ref,
	...(pull.user === undefined || pull.user === null ? {} : { author: pull.user.login }),
	...(pull.head.sha === undefined ? {} : { head: pull.head.sha }),
	// its head in another repository, or in one that is gone, is someone else's code; the
	// host not saying where is not saying it is the same
	...(pull.head.repo === undefined
		? {}
		: {
				fork:
					pull.head.repo === null || pull.head.repo.full_name.toLowerCase() !== repo.toLowerCase(),
			}),
	...toldAt(pull.updated_at),
})
const decodeDelivery = Schema.decodeUnknownOption(Schema.fromJsonString(Delivery))

/** The parts of a check_run delivery kira reads. */
const CheckDelivery = Schema.Struct({
	check_run: Schema.Struct({
		name: Schema.String,
		head_sha: Schema.String,
		status: Schema.String,
		conclusion: Schema.optional(Schema.NullOr(Schema.String)),
		html_url: Schema.optional(Schema.NullOr(Schema.String)),
	}),
	repository: Schema.Struct({ full_name: Schema.String }),
})
const decodeCheck = Schema.decodeUnknownOption(Schema.fromJsonString(CheckDelivery))

/** Who wrote it, as the host says: `type` is "Bot" for an app. */
const Writer = Schema.Struct({
	login: Schema.String,
	type: Schema.optional(Schema.String),
})
/** The parts of a comment's delivery kira reads, on a line of the change or on the pull request. */
const Comment = Schema.Struct({
	id: Schema.Int,
	user: Schema.NullOr(Writer),
	body: Schema.optional(Schema.NullOr(Schema.String)),
	html_url: Schema.optional(Schema.NullOr(Schema.String)),
	author_association: Schema.optional(Schema.String),
	path: Schema.optional(Schema.NullOr(Schema.String)),
	/** null once the line it was on changed */
	line: Schema.optional(Schema.NullOr(Schema.Int)),
	/** "LEFT" when its line counts in the file as it was before the change */
	side: Schema.optional(Schema.NullOr(Schema.String)),
})
const Repository = Schema.Struct({ full_name: Schema.String })
/** A repository as an installation names it. */
const Installed = Schema.Struct({ full_name: Schema.String, private: Schema.Boolean })
/** What a delivery about the app itself says: put on repositories, taken off, stopped or removed. */
const decodeInstallation = Schema.decodeUnknownOption(
	Schema.fromJsonString(
		Schema.Struct({
			action: Schema.String,
			installation: Schema.Struct({ id: Schema.Int }),
			repositories: Schema.optional(Schema.Array(Installed)),
			repositories_added: Schema.optional(Schema.Array(Installed)),
			repositories_removed: Schema.optional(
				Schema.Array(Schema.Struct({ full_name: Schema.String })),
			),
		}),
	),
)
const INSTALLATION = new Set(["installation", "installation_repositories"])

/** Which repository any delivery is of. */
const decodeFrom = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.Struct({ repository: Repository })),
)
/** The parts of a ping kira reads: one for a whole organization names no repository, and says nothing here. */
const decodePing = Schema.decodeUnknownOption(
	Schema.fromJsonString(
		Schema.Struct({
			hook: Schema.Struct({ events: Schema.Array(Schema.String) }),
			repository: Repository,
		}),
	),
)
const Opened = Schema.Struct({ number: Schema.Int, user: Schema.optional(Schema.NullOr(Writer)) })
const decodeReview = Schema.decodeUnknownOption(
	Schema.fromJsonString(
		Schema.Struct({
			action: Schema.String,
			review: Schema.Struct({
				...Comment.fields,
				state: Schema.String,
			}),
			pull_request: Opened,
			repository: Repository,
		}),
	),
)
const decodeLineComment = Schema.decodeUnknownOption(
	Schema.fromJsonString(
		Schema.Struct({
			action: Schema.String,
			comment: Comment,
			pull_request: Opened,
			repository: Repository,
		}),
	),
)
const decodeComment = Schema.decodeUnknownOption(
	Schema.fromJsonString(
		Schema.Struct({
			action: Schema.String,
			comment: Comment,
			issue: Schema.Struct({
				...Opened.fields,
				/** there only when the issue is a pull request */
				pull_request: Schema.optional(Schema.Unknown),
			}),
			repository: Repository,
		}),
	),
)

const MEMBERS: ReadonlySet<string> = new Set(["OWNER", "MEMBER", "COLLABORATOR"])

const writerOf = (comment: typeof Comment.Type, opened: typeof Opened.Type): PullWriter => {
	const login = comment.user?.login.toLowerCase()
	if (login !== undefined && login === opened.user?.login.toLowerCase()) {
		return "author"
	}
	return comment.user?.type === "Bot" || login?.endsWith("[bot]") === true
		? "bot"
		: MEMBERS.has(comment.author_association ?? "")
			? "member"
			: "other"
}

/** What was done, in the host's words for each of the three; anything else is not read. */
const DID: ReadonlyMap<string, PullCommentSeen["did"]> = new Map([
	["created", "written"],
	["submitted", "written"],
	["edited", "edited"],
	["deleted", "taken_back"],
	["dismissed", "taken_back"],
])
const VERDICTS: ReadonlyMap<string, PullVerdict> = new Map([
	["approved", "approved"],
	["changes_requested", "changes_requested"],
	["commented", "commented"],
])

/** The events that tell of something written on a pull request. */
const WRITTEN = ["pull_request_review", "pull_request_review_comment", "issue_comment"] as const
const isWritten = Schema.is(Schema.Literals(WRITTEN))
const isHookEvent = Schema.is(HookEvent)

/** One comment or review, read from its delivery: none that can be read, or one kira has no use for. */
type Written =
	| { readonly _tag: "Unread" }
	| { readonly _tag: "Unused" }
	| { readonly _tag: "Seen"; readonly seen: PullCommentSeen }

/** What was done to one, as the board is told of it; nothing for a thing done that kira has no use for. */
const seenIn = (
	kind: string,
	action: string,
	comment: typeof Comment.Type,
	opened: typeof Opened.Type,
	repo: string,
	verdict: PullVerdict | null,
): Written => {
	const did = DID.get(action)
	return did === undefined
		? { _tag: "Unused" }
		: {
				_tag: "Seen",
				seen: {
					repo,
					number: opened.number,
					id: `${kind}:${comment.id}`,
					author: comment.user?.login ?? "ghost",
					writer: writerOf(comment, opened),
					verdict,
					body: comment.body ?? "",
					path: comment.path ?? null,
					// a line of the old file is no line of the new one: the file alone is said
					line: comment.side === "LEFT" ? null : (comment.line ?? null),
					url: comment.html_url ?? null,
					did,
				},
			}
}

const writtenIn = (event: (typeof WRITTEN)[number], text: string): Written => {
	switch (event) {
		case "pull_request_review": {
			return Option.match(decodeReview(text), {
				onNone: (): Written => ({ _tag: "Unread" }),
				onSome: ({ action, review, pull_request, repository }) =>
					seenIn(
						"review",
						action,
						review,
						pull_request,
						repository.full_name,
						VERDICTS.get(review.state.toLowerCase()) ?? "commented",
					),
			})
		}
		case "pull_request_review_comment": {
			return Option.match(decodeLineComment(text), {
				onNone: (): Written => ({ _tag: "Unread" }),
				onSome: ({ action, comment, pull_request, repository }) =>
					seenIn("line", action, comment, pull_request, repository.full_name, null),
			})
		}
		case "issue_comment": {
			return Option.match(decodeComment(text), {
				onNone: (): Written => ({ _tag: "Unread" }),
				onSome: ({ action, comment, issue, repository }): Written =>
					issue.pull_request === undefined
						? { _tag: "Unused" }
						: seenIn("comment", action, comment, issue, repository.full_name, null),
			})
		}
	}
}

/** The pull request something was written on: owner/name, its number, and who opened it. */
interface OnPull {
	readonly repo: string
	readonly number: number
	readonly author: string | null
}

/** One comment or review as the host gives it when asked, under the id its delivery names. */
const writtenOn = (
	kind: "review" | "line" | "comment",
	comment: typeof Comment.Type,
	on: OnPull,
	verdict: PullVerdict | null,
): PullCommentSeen | undefined => {
	const opened = { number: on.number, user: on.author === null ? null : { login: on.author } }
	const written = seenIn(kind, "created", comment, opened, on.repo, verdict)
	return written._tag === "Seen" ? written.seen : undefined
}

const decodeAnswered = Schema.decodeUnknownOption(Comment)
/**
 * What a member just wrote there from kira, as the host answered it: kept at once, under the id its
 * delivery will name, which then adds nothing. None when the answer is not one of these.
 */
export const answeredWith = (
	kind: "review" | "line",
	answer: Schema.Json,
	on: OnPull,
	verdict: PullVerdict | null,
): PullCommentSeen | undefined => {
	const comment = Option.getOrUndefined(decodeAnswered(answer))
	return comment === undefined ? undefined : writtenOn(kind, comment, on, verdict)
}

/** One in a list of what was written, with when: a review says that apart from a comment. */
const Listed = Schema.Struct({
	...Comment.fields,
	state: Schema.optional(Schema.String),
	created_at: Schema.optional(Schema.String),
	submitted_at: Schema.optional(Schema.NullOr(Schema.String)),
})
const decodeListed = Schema.decodeUnknownOption(Listed)

/**
 * What was written before kira was told of such things, as the host lists it, and when. None for one
 * that can't be read, and for a review that was dismissed or was never sent.
 */
export const listedAs = (
	kind: "review" | "line" | "comment",
	listed: Schema.Json,
	on: OnPull,
): { readonly seen: PullCommentSeen; readonly at: number } | undefined => {
	const found = Option.getOrUndefined(decodeListed(listed))
	if (found === undefined) {
		return undefined
	}
	const verdict = kind === "review" ? VERDICTS.get((found.state ?? "").toLowerCase()) : null
	const at = Date.parse(found.submitted_at ?? found.created_at ?? "")
	const seen = verdict === undefined ? undefined : writtenOn(kind, found, on, verdict)
	return seen === undefined || !Number.isFinite(at) ? undefined : { seen, at }
}

export { signedBy }

export const makeGitHubHook = (
	board: Board,
	/** from the deployment's settings, for a webhook set up by hand */
	secret: Option.Option<Redacted.Redacted>,
	/** the workspace's own app's */
	own: Pick<GitHubAppCalls, "hookSecret" | "look"> = {
		hookSecret: Effect.undefined,
		look: Effect.void,
	},
	told: Effect.Effect<void> = Effect.void,
) => {
	return Effect.gen(function* () {
		const app = yield* own.hookSecret
		const byHand = Option.match(secret, { onNone: () => "", onSome: Redacted.value }).trim()
		// no app, and nobody set a secret, or set a blank one: nothing listens here
		if (app === undefined && byHand === "") {
			return answer(404, "Not Found")
		}
		const read = yield* readDelivery(HOOK_BODY_MOST)
		if ("refused" in read) {
			return read.refused
		}
		const { body, request } = read
		const header = (name: string) => headerOf(request, name)
		const signature = header("x-hub-signature-256")
		const signs = (words: string | undefined) =>
			words === undefined || words === "" || signature === undefined
				? Effect.succeed(false)
				: signedBy(words, body, signature)
		const fromApp = yield* signs(app)
		if (!fromApp && !(yield* signs(byHand))) {
			yield* Effect.logWarning("Code: a GitHub delivery with no good signature was dropped")
			return answer(401, "Bad signature")
		}
		// signed: only now is anything in it read
		const event = header("x-github-event")
		const delivery = header("x-github-delivery")
		const before = delivery !== undefined && board.deliveries.taken("github", delivery)
		if (event === "ping") {
			// sent as the webhook is made, with its events. One sent again tells of them as they were then
			const made = before ? Option.none() : decodePing(new TextDecoder().decode(body))
			if (Option.isSome(made)) {
				board.hookEvents.listed(made.value.repository.full_name, made.value.hook.events)
				if (delivery !== undefined) {
					board.deliveries.keep("github", delivery, yield* Clock.currentTimeMillis)
				}
				yield* told
			}
			return answer(200, "pong")
		}
		const installs = fromApp && event !== undefined && INSTALLATION.has(event)
		if (before && (installs || isHookEvent(event))) {
			return answer(202, "Taken before")
		}
		if (installs) {
			const given = decodeInstallation(new TextDecoder().decode(body))
			if (Option.isNone(given)) {
				return answer(400, "Not an installation")
			}
			const { action, installation, repositories, repositories_added, repositories_removed } =
				given.value
			if (action === "deleted" || action === "suspend") {
				board.github.uninstalled(installation.id)
			} else {
				board.github.removed((repositories_removed ?? []).map((repo) => repo.full_name))
				board.github.added(
					installation.id,
					[...(repositories ?? []), ...(repositories_added ?? [])].map((repo) => ({
						name: repo.full_name,
						private: repo.private,
					})),
				)
				if (action === "unsuspend") {
					// it names no repository: GitHub is asked for them
					yield* own.look
				}
			}
			if (delivery !== undefined) {
				board.deliveries.keep("github", delivery, yield* Clock.currentTimeMillis)
			}
			yield* told
			return answer(202, "Read")
		}
		if (!isHookEvent(event)) {
			return answer(202, "Not read")
		}
		const from = decodeFrom(new TextDecoder().decode(body))
		if (Option.isSome(from)) {
			board.hookEvents.came(from.value.repository.full_name, event)
		}
		if (isWritten(event)) {
			// kept for its session's page, and told to no agent: its owner sends what they choose
			const written = writtenIn(event, new TextDecoder().decode(body))
			if (written._tag === "Unread") {
				return answer(400, "Not a comment on a pull request")
			}
			const at = yield* Clock.currentTimeMillis
			const kept = written._tag === "Seen" && board.pullComments.heard(written.seen, at)
			if (delivery !== undefined) {
				board.deliveries.keep("github", delivery, at)
			}
			yield* told
			return HttpServerResponse.jsonUnsafe({ kept }, { status: 202 })
		}
		if (event === "check_run") {
			const check = decodeCheck(new TextDecoder().decode(body))
			if (Option.isNone(check)) {
				return answer(400, "Not a check run")
			}
			const run = check.value.check_run
			const kept = board.pullRequests.checked(
				{
					repo: check.value.repository.full_name,
					sha: run.head_sha,
					name: run.name,
					status: run.status,
					conclusion: run.conclusion ?? null,
					url: run.html_url ?? null,
				},
				yield* Clock.currentTimeMillis,
			)
			if (delivery !== undefined) {
				board.deliveries.keep("github", delivery, yield* Clock.currentTimeMillis)
			}
			yield* told
			return HttpServerResponse.jsonUnsafe({ kept }, { status: 202 })
		}
		const parsed = decodeDelivery(new TextDecoder().decode(body))
		if (Option.isNone(parsed)) {
			return answer(400, "Not a pull request")
		}
		const pull = parsed.value.pull_request
		const at = yield* Clock.currentTimeMillis
		const moved = board.pullRequests.seen(
			{
				...seenOf(parsed.value.repository.full_name, pull),
				ready: parsed.value.action === "ready_for_review",
			},
			at,
		)
		if (delivery !== undefined) {
			board.deliveries.keep("github", delivery, at)
		}
		yield* told
		return HttpServerResponse.jsonUnsafe({ moved: moved.length }, { status: 202 })
	})
}
