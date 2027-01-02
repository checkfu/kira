import { FilePatch } from "@kira/board/MachineWords"
import { PullNow } from "@kira/board/PullMerge"
import { MergeAsked, PullRead, ReplyAsked, ReviewAsked } from "@kira/wire/PullApi"
import { Effect, Layer, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Query } from "effect/ui"
import { AppCommand } from "./AppCommand.ts"
import { call, readFrom, Unread } from "./CodeRun.ts"
import { problemOf } from "./kira/Client.ts"
import { PullOf, PullsOpen } from "./Kira.ts"

// A pull request as its own page asks the code host for it, through kira's server (PullApi): what it
// changes and how it stands now, and what the reader does to it there as themselves.

/** Which one: its repository's two names and its number, as the page's address has them. */
export const OfPull = Schema.Struct({
	owner: Schema.String,
	name: Schema.String,
	number: Schema.Finite,
})
export type OfPull = typeof OfPull.Type

const at = ({ owner, name, number }: OfPull): string =>
	`/api/pulls/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/${number}`

/** Its description, its files and how it stands. Read again when kira hears that it `changed`. */
export class PullAtHost extends Query.Service<PullAtHost>()("kira/PullAtHost", {
	args: { of: OfPull, changed: Schema.String },
	success: PullRead,
	/** the server's words for why not */
	error: Unread,
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ of }) =>
					readFrom(http, HttpClientRequest.get(at(of)), PullRead),
		),
	)
}

/** One file it changes, at the version its list says (`mark`), with its path: a page holds the last answer until the next. */
export class PullFile extends Query.Service<PullFile>()("kira/PullFile", {
	args: { of: OfPull, path: Schema.String, head: Schema.String, mark: Schema.String },
	success: Schema.Struct({ path: Schema.String, patch: FilePatch }),
	error: Unread,
	staleTime: "5 minutes",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ of, path, head, mark }) =>
					Effect.map(
						readFrom(
							http,
							HttpClientRequest.get(`${at(of)}/file`).pipe(
								HttpClientRequest.setUrlParams({ path, head, mark }),
							),
							FilePatch,
						),
						(patch) => ({ path, patch }),
					),
		),
	)
}

/** How it stands at this moment, read for the question before merging. */
export class LookAtPullNow extends AppCommand.Service<LookAtPullNow>()("kira/LookAtPullNow", {
	mode: "switch",
	args: { of: OfPull },
	success: PullNow,
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ of }) =>
					call(http, HttpClientRequest.get(`${at(of)}/now`), PullNow),
		),
	)
}

/** Sends what a person does there, once: an answer that never came is not a refusal, and is said so. */
const press = (http: HttpClient.HttpClient, path: string, body: Schema.Json) =>
	pressed(http, HttpClientRequest.post(path).pipe(HttpClientRequest.bodyJsonUnsafe(body)))
const pressed = (http: HttpClient.HttpClient, request: HttpClientRequest.HttpClientRequest) =>
	http.execute(request).pipe(
		Effect.mapError(() => "Couldn't reach the workspace. Look on GitHub before you press again."),
		Effect.flatMap((response) =>
			response.status < 300
				? Effect.void
				: Effect.flatMap(problemOf(response), (said) =>
						Effect.fail(said ?? `The server answered ${response.status}.`),
					),
		),
	)

/** Approves it, asks for changes or comments, as the reader, at the commit they read. */
export class ReviewPull extends AppCommand.Service<ReviewPull>()("kira/ReviewPull", {
	args: { of: OfPull, review: ReviewAsked },
	success: Schema.Void,
	error: Schema.String,
	invalidates: () => [PullOf, PullsOpen],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ of, review }) =>
					press(http, `${at(of)}/review`, review),
		),
	)
}

/** Answers a comment on a line, as the reader. */
export class ReplyOnPull extends AppCommand.Service<ReplyOnPull>()("kira/ReplyOnPull", {
	args: { of: OfPull, reply: ReplyAsked },
	success: Schema.Void,
	error: Schema.String,
	invalidates: () => [PullOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ of, reply }) =>
					press(http, `${at(of)}/reply`, reply),
		),
	)
}

/** Merges it as the reader, at the commit they were shown, or has GitHub do so once its checks pass. */
export class MergeAsMe extends AppCommand.Service<MergeAsMe>()("kira/MergeAsMe", {
	args: { of: OfPull, merge: MergeAsked },
	success: Schema.Void,
	error: Schema.String,
	invalidates: () => [PullOf, PullAtHost, PullsOpen],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ of, merge }) =>
					press(http, `${at(of)}/merge`, merge),
		),
	)
}

/** Turns GitHub's auto-merge of it off. */
export class KeepPull extends AppCommand.Service<KeepPull>()("kira/KeepPull", {
	args: { of: OfPull },
	success: Schema.Void,
	error: Schema.String,
	invalidates: () => [PullAtHost],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ of }) =>
					pressed(http, HttpClientRequest.delete(`${at(of)}/merge`)),
		),
	)
}

export const PullLayers = Layer.mergeAll(
	PullAtHost.layer,
	PullFile.layer,
	LookAtPullNow.layer,
	ReviewPull.layer,
	ReplyOnPull.layer,
	MergeAsMe.layer,
	KeepPull.layer,
)
