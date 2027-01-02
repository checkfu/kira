import { Commit, Doubt, MergeMethod, PullNow } from "@kira/board/PullMerge"
import { PULL_COMMENT_MOST, PullVerdict } from "@kira/board/PullComments"
import { FilePatch, SessionWork } from "@kira/board/MachineWords"
import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { CodeRefused } from "./CodeApi.ts"

/**
 * What a pull request's own page asks of the code host through the server, declared once: the server
 * answers from this and the page calls through it. Reading goes by the workspace's app; a review, a
 * reply and a merge go by the member's own sign-in there, so the code host has them as that person's.
 */

/** Its repository and its number, as its page's address has them. */
const OfPull = {
	owner: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9-]{1,100}$/u)),
	name: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9._-]{1,100}$/u)),
	number: Schema.FiniteFromString,
}

/** What the code host has of a pull request and kira does not keep: read now, for this answer alone. */
export const PullRead = Schema.Struct({
	now: PullNow,
	/** its description, from outside: whoever opened it wrote it */
	body: Schema.String,
	/** the files it changes; each one's `mark` is the version of it at the head */
	work: SessionWork,
})
export type PullRead = typeof PullRead.Type

/** What a person wrote of it: as long as kira keeps of one. */
const Words = Schema.String.check(Schema.isMaxLength(PULL_COMMENT_MOST))

export const ReviewAsked = Schema.Struct({
	verdict: PullVerdict,
	/** may be empty for an approval alone */
	body: Words,
	/** the commit they read */
	head: Commit,
})
export type ReviewAsked = typeof ReviewAsked.Type

export const ReplyAsked = Schema.Struct({
	/** the comment on a line it answers, by kira's id for it */
	to: Schema.String,
	body: Words,
})
export type ReplyAsked = typeof ReplyAsked.Type

export const MergeAsked = Schema.Struct({
	/** Older pages sent only the commit and checks. */
	into: Schema.optionalKey(Schema.String),
	method: Schema.optionalKey(MergeMethod),
	/** the commit they were shown */
	head: Commit,
	/** how its checks stood when they said to merge it all the same: a yes to that and no worse */
	anyway: Schema.NullOr(Doubt),
	/** to merge once the checks its branch requires pass, and not now */
	later: Schema.optionalKey(Schema.Boolean),
})
export type MergeAsked = typeof MergeAsked.Type

const PullGroup = HttpApiGroup.make("pull").add(
	HttpApiEndpoint.get("read", "/api/pulls/:owner/:name/:number", {
		params: OfPull,
		success: PullRead,
		error: CodeRefused,
	}),
	/** How it stands at this moment, for the question before merging. */
	HttpApiEndpoint.get("now", "/api/pulls/:owner/:name/:number/now", {
		params: OfPull,
		success: PullNow,
		error: CodeRefused,
	}),
	/** One file it changes: its text before, and at the commit the reader was shown. */
	HttpApiEndpoint.get("file", "/api/pulls/:owner/:name/:number/file", {
		params: OfPull,
		query: { path: Schema.String, head: Commit, mark: Schema.String },
		success: FilePatch,
		error: CodeRefused,
	}),
	HttpApiEndpoint.post("review", "/api/pulls/:owner/:name/:number/review", {
		params: OfPull,
		payload: ReviewAsked,
		success: Schema.Void,
		error: CodeRefused,
	}),
	HttpApiEndpoint.post("reply", "/api/pulls/:owner/:name/:number/reply", {
		params: OfPull,
		payload: ReplyAsked,
		success: Schema.Void,
		error: CodeRefused,
	}),
	HttpApiEndpoint.post("merge", "/api/pulls/:owner/:name/:number/merge", {
		params: OfPull,
		payload: MergeAsked,
		success: Schema.Void,
		error: CodeRefused,
	}),
	/** It is not merged by itself any more once its checks pass. */
	HttpApiEndpoint.delete("keep", "/api/pulls/:owner/:name/:number/merge", {
		params: OfPull,
		success: Schema.Void,
		error: CodeRefused,
	}),
)

export class PullApi extends HttpApi.make("kira-pulls").add(PullGroup) {}
