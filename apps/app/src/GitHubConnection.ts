import { AppForm, GitHubConnection } from "@kira/wire/GitHubAppApi"
import { Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Query } from "effect/ui"
import { AppCommand } from "./AppCommand.ts"
import { call, readFrom, Unread } from "./CodeRun.ts"

// The workspace's own app on GitHub, as Settings reads it, starts it and lets go of it.

/** The app, and the repositories it is on: asked of GitHub each time. */
export class GitHubConnectionOf extends Query.Service<GitHubConnectionOf>()(
	"kira/GitHubConnectionOf",
	{ success: GitHubConnection, error: Unread, staleTime: "5 seconds" },
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) => () => readFrom(http, HttpClientRequest.get("/api/github"), GitHubConnection),
		),
	)
}

/** Takes the person to GitHub with the app to be made. GitHub reads it only from a form their browser sends. */
export class LeaveForGitHub extends AppCommand.Service<LeaveForGitHub>()("kira/LeaveForGitHub", {
	args: { organization: Schema.NullOr(Schema.String) },
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ organization }) =>
					Effect.gen(function* () {
						const { action, manifest } = yield* call(
							http,
							HttpClientRequest.post("/api/github/begin").pipe(
								HttpClientRequest.bodyJsonUnsafe({ organization }),
							),
							AppForm,
						)
						yield* Effect.sync(() => {
							const form = document.createElement("form")
							form.method = "post"
							form.action = action
							const field = document.createElement("input")
							field.type = "hidden"
							field.name = "manifest"
							field.value = manifest
							form.append(field)
							document.body.append(form)
							form.submit()
							form.remove()
						})
					}),
		),
	)
}

/** Takes the person to GitHub to sign in there as themselves. */
export class SignInToGitHub extends AppCommand.Service<SignInToGitHub>()("kira/SignInToGitHub", {
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) => () =>
				Effect.flatMap(
					call(
						http,
						HttpClientRequest.post("/api/github/me"),
						Schema.Struct({ to: Schema.String }),
					),
					({ to }) =>
						Effect.sync(() => {
							location.assign(to)
						}),
				),
		),
	)
}

/** Forgets the person's own sign-in to GitHub. */
export class SignOutOfGitHub extends AppCommand.Service<SignOutOfGitHub>()("kira/SignOutOfGitHub", {
	error: Schema.String,
	success: Schema.Unknown,
	invalidates: () => [GitHubConnectionOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) => () => call(http, HttpClientRequest.delete("/api/github/me"), Schema.Unknown),
		),
	)
}

/** Lets go of the app and its key here. On GitHub it stays until its owner deletes it. */
export class ForgetGitHub extends AppCommand.Service<ForgetGitHub>()("kira/ForgetGitHub", {
	error: Schema.String,
	success: Schema.Unknown,
	invalidates: () => [GitHubConnectionOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) => () => call(http, HttpClientRequest.delete("/api/github"), Schema.Unknown),
		),
	)
}
