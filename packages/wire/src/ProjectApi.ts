import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { ProjectSecretShown, RepoAccessShown } from "@kira/board/ProjectSecrets"
import { CodeRefused, listOf } from "./CodeApi.ts"

/**
 * What the app asks kira's server about a project's repository access and secrets, declared once:
 * the server answers from this and the app calls through it (UIX-11). A call moves here when its
 * screen does; the paths, methods and bodies are the ones the app has always used. Refused as
 * Code's calls are (`CodeRefused`).
 */

/** What a project's id looks like: one that does not is not this path. */
export const ProjectName = Schema.String.check(Schema.isPattern(/^[0-9A-Za-z_-]{1,100}$/u))

/** The secrets a project has, as a page shows them: sent as `{ secrets }`. A kira built before it says none. */
export const SecretsListed = Schema.Struct({ secrets: listOf(ProjectSecretShown) })

const ProjectSecretsGroup = HttpApiGroup.make("secrets").add(
	/** Whether a project's repository has access, for which address, by whom and when. */
	HttpApiEndpoint.get("repoAccess", "/api/projects/:project/repo-access", {
		params: { project: ProjectName },
		success: RepoAccessShown,
		error: CodeRefused,
	}),
	/** The names of a project's secrets, the hosts each may be sent to, by whom and when. */
	HttpApiEndpoint.get("secrets", "/api/projects/:project/secrets", {
		params: { project: ProjectName },
		success: SecretsListed,
		error: CodeRefused,
	}),
)

/** Everything the app asks kira's server about a project's secrets that is declared here so far. */
export class ProjectApi extends HttpApi.make("kira-project-secrets").add(ProjectSecretsGroup) {}
