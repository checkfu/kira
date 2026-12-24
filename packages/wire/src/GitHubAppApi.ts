import { Effect, Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { GitHubRepo } from "@kira/board/GitHubApps"
import { CodeRefused, listOf } from "./CodeApi.ts"

/**
 * What Settings asks about the workspace's own app on GitHub, declared once: the server answers from
 * this and the page calls through it. No answer holds its key, its webhook's secret or a token.
 */

/** The app as Settings shows it. */
const AppShown = Schema.Struct({
	name: Schema.String,
	/** its page on GitHub, where its owner changes or deletes it */
	page: Schema.String,
	/** where its owner picks the repositories it is on */
	install: Schema.String,
	madeBy: Schema.String,
	madeAt: Schema.Int,
	/** GitHub says there is no such app any more, or this deployment can no longer open its key */
	lost: Schema.Boolean,
	repos: listOf(
		Schema.Struct({
			...GitHubRepo.fields,
			/** a standing project is on it: pull requests on one with none are not kept */
			used: Schema.Boolean,
		}),
	),
})

export const GitHubConnection = Schema.Struct({
	app: Schema.NullOr(AppShown),
	/** why none can be made here, in words; null when one can */
	cannot: Schema.NullOr(Schema.String),
	/** the member's own name on GitHub, once they signed in there as themselves */
	you: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** a webhook set up by hand, with its secret in the deployment's settings, is heard too */
	byHand: Schema.Boolean,
})
export type GitHubConnection = typeof GitHubConnection.Type

/** An organization's name as GitHub allows one. */
export const Organization = Schema.String.check(
	Schema.isPattern(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/u),
)

/** The form a person's browser sends GitHub, which shows them the app to be made. */
export const AppForm = Schema.Struct({ action: Schema.String, manifest: Schema.String })

const GitHubGroup = HttpApiGroup.make("github")
	.add(
		HttpApiEndpoint.get("shown", "/api/github", { success: GitHubConnection, error: CodeRefused }),
	)
	.add(
		HttpApiEndpoint.post("begin", "/api/github/begin", {
			/** the organization the app is made in; null for the person's own account */
			payload: Schema.Struct({ organization: Schema.NullOr(Organization) }),
			success: AppForm,
			error: CodeRefused,
		}),
	)
	.add(
		/** Where the member signs in to GitHub as themselves. */
		HttpApiEndpoint.post("signIn", "/api/github/me", {
			success: Schema.Struct({ to: Schema.String }),
			error: CodeRefused,
		}),
	)
	.add(
		HttpApiEndpoint.delete("signOut", "/api/github/me", {
			success: Schema.Void,
			error: CodeRefused,
		}),
	)
	.add(
		/** Lets go of the app and its key. What is on GitHub is its owner's to delete. */
		HttpApiEndpoint.delete("forget", "/api/github", { success: Schema.Void, error: CodeRefused }),
	)

export class GitHubAppApi extends HttpApi.make("kira-github").add(GitHubGroup) {}
