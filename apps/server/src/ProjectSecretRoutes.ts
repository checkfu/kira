import type { Board } from "@kira/board/Board"
import { emailOf } from "@kira/board/People"
import { GivenRepoAccess, GivenSecret, ProjectSecretName } from "@kira/board/ProjectSecrets"
import type { ProjectSecretShown, RepoAccessShown } from "@kira/board/ProjectSecrets"
import { MOST_VAULTS, repoName, vaultsOf } from "@kira/board/Projects"
import type { Actor } from "@kira/board/Values"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { HttpApiBuilder } from "effect/http-api"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { ProjectApi } from "@kira/wire/ProjectApi"
import { Answered, askBoard } from "./Answered.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import type { CheckfuError, makeCheckfu } from "./Checkfu.ts"
import { covers } from "./Checkfu.ts"
import type { GitHubLends } from "./GitHubLends.ts"
import { answeringFault } from "./Recover.ts"
import { orNotOurs, partsOf } from "./RouteCalls.ts"
import { memberCalling } from "./Callers.ts"

/**
 * Where a person gives a project its repository's access and its secrets, the one time kira sees a
 * value. Each goes straight to the agent service, into the project's own vault, and nowhere else:
 *
 *   GET    /api/projects/:id/repo-access            whether access is set, for which repository, by whom, when
 *   PUT    /api/projects/:id/repo-access { value }  sets it, or gives it a new value; { app: true } has
 *                                                   the workspace's app on GitHub give it
 *   DELETE /api/projects/:id/repo-access            takes it away
 *   GET    /api/projects/:id/secrets                the names, the hosts each may be sent to, by whom, when
 *   PUT    /api/projects/:id/secrets/:name { value, hosts }   sets a secret, or replaces it
 *   DELETE /api/projects/:id/secrets/:name          takes it away
 *
 * Who may change them is the board's rule for a project's vaults (HOST_FIELDS), asked before
 * anything is sent. kira keeps no part of a value, nor of what the service said of a request that
 * carried it (a refusal there can repeat what it was sent): what a page shows of them is read from
 * the service's own credential, a name, hosts, who set it and when.
 */

type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	| "credentials"
	| "findProjectVault"
	| "projectVault"
	| "addRepoAccess"
	| "addProjectSecret"
	| "removeKey"
	| "replaceSecret"
>

/** What the parts of a route's path must look like: one that does not is not this file's. */
const ProjectName = Schema.String.check(Schema.isPattern(/^[0-9A-Za-z_-]{1,100}$/u))
const SecretPart = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_]{1,64}$/u))
const OfProject = Schema.Struct({ project: ProjectName })
const OfSecret = Schema.Struct({ project: ProjectName, name: SecretPart })

const UNREAD =
	"That can't be saved. A value is 8 characters or more with no spaces; a secret is named as a variable is (capitals, digits and underscores) and has at least one exact host to be sent to."

const unkept = (failed: CheckfuError): Answered =>
	new Answered({
		status: 502,
		message:
			failed.status >= 400 && failed.status < 500
				? `The agent service wouldn't keep it (${failed.status}).`
				: `The agent service couldn't be reached (${failed.status}), so nothing was saved: try again.`,
	})

type Answer = Effect.Effect<HttpServerResponse.HttpServerResponse, Answered, HttpServerRequest>

/** What a route answers with: a refusal in its words, any other fault plainly. */
const answering = (answer: Answer) =>
	answer.pipe(
		Effect.catchTag("Answered", (refused) =>
			Effect.succeed(
				HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
			),
		),
		answeringFault("projects: keeping a secret failed", "kira couldn't keep that."),
	)
const ofProject = (answer: (project: string) => Answer) =>
	partsOf(OfProject).pipe(Effect.flatMap(({ project }) => answering(answer(project))))
const ofSecret = (answer: (project: string, name: string) => Answer) =>
	partsOf(OfSecret).pipe(Effect.flatMap(({ project, name }) => answering(answer(project, name))))

const shown = (body: unknown) =>
	HttpServerResponse.jsonUnsafe(body, { headers: { "cache-control": "no-store" } })

/** `checkfu`: undefined where this workspace has no agent service, which is where a value would go. */
export const makeProjectSecretRoutes = (
	board: Board,
	checkfu: Checkfu | undefined,
	/** tokens of the workspace's app on GitHub */
	lends: Pick<GitHubLends, "tokenFor">,
) => {
	const host =
		checkfu === undefined
			? Effect.fail(
					new Answered({
						status: 409,
						message: "Secrets are kept on the agent service, and this workspace has none set up.",
					}),
				)
			: Effect.succeed(checkfu)

	/** The member calling, on a screen: no bot comes this way. */
	const actorOf = memberCalling(board)

	/** Who set a value, as a name: never an address. */
	const nameOf = (actor: Actor) =>
		board.people.list().find((each) => each.email === emailOf(actor.by))?.name ?? "A teammate"

	const projectOf = (id: string) =>
		askBoard(() => board.projects.get(id)).pipe(
			Effect.filterOrFail(
				(project) => project !== undefined,
				() => new Answered({ status: 404, message: "No such project" }),
			),
		)

	/** The project's own vault's credentials as the service holds them now (none when it has no vault yet). */
	const held = (project: string) =>
		Effect.gen(function* () {
			const service = yield* host
			const vault = yield* Effect.mapError(service.findProjectVault(project), unkept)
			if (vault === undefined) {
				return { vault: undefined, credentials: [] }
			}
			return { vault, credentials: yield* Effect.mapError(service.credentials(vault), unkept) }
		})

	const repoState = (project: string, repo: string | null) =>
		Effect.gen(function* () {
			const { credentials } = yield* held(project)
			const access = credentials.filter((each) => each.metadata?.["kira_key"] === "repository")
			const current =
				repo === null
					? undefined
					: access.find(
							(each) => each.auth.scope !== undefined && covers(each.auth.scope.targets, repo),
						)
			const canApp =
				repo !== null && board.github.installationOf(repoName(repo)) !== undefined
					? { canApp: true }
					: {}
			const set = (each: (typeof access)[number]) => ({
				by: each.metadata?.["kira_set_by"] ?? null,
				at: each.created_at ?? null,
			})
			if (current !== undefined && repo !== null) {
				return {
					credential: current,
					stale: [],
					shown: {
						_tag: "Set",
						...canApp,
						...(board.github.lent(project)?.credential === current.id ? { byApp: true } : {}),
						repo,
						...set(current),
					} as const,
				}
			}
			const [old] = access
			return {
				credential: undefined,
				stale: access,
				shown:
					old === undefined
						? ({ _tag: "None", ...canApp } as const)
						: ({
								_tag: "ForAnother",
								...canApp,
								was: old.auth.scope?.targets[0] ?? "another address",
								...set(old),
							} as const),
			} satisfies { credential: undefined; stale: typeof access; shown: RepoAccessShown }
		})

	const secretsState = (
		project: string,
	): Effect.Effect<ReadonlyArray<ProjectSecretShown>, Answered> =>
		Effect.map(held(project), ({ credentials }) =>
			credentials
				.filter((each) => each.metadata?.["kira_key"] === "project_secret")
				.map((each) => ({
					name: each.auth.name ?? each.display_name ?? "",
					hosts: each.auth.allowed_hosts ?? [],
					by: each.metadata?.["kira_set_by"] ?? null,
					at: each.created_at ?? null,
				}))
				.toSorted((a, b) => a.name.localeCompare(b.name)),
		)

	/** The project's vault, made when it has none, and listed among the project's own vaults. */
	const vaultFor = (project: string, actor: Actor) =>
		Effect.gen(function* () {
			const service = yield* host
			const now = yield* projectOf(project)
			const listed = vaultsOf(now.vaults)
			// nothing is made on the service if the project could not list it
			if (listed.length >= MOST_VAULTS) {
				const known = yield* Effect.mapError(service.findProjectVault(project), unkept)
				if (known === undefined || !listed.includes(known)) {
					return yield* new Answered({
						status: 409,
						message: `A project lists at most ${MOST_VAULTS} vaults: take one away first.`,
					})
				}
			}
			const vault = yield* Effect.mapError(service.projectVault(project), unkept)
			if (!listed.includes(vault)) {
				const to = [...listed, vault].join(" ")
				yield* askBoard(() =>
					board.projects.edit(
						project,
						"vaults",
						now.vaults,
						to,
						actor,
						`project-vault:${project}:${vault}`,
					),
				)
			}
			return vault
		})

	const appToken = (repo: string) =>
		Effect.mapError(
			lends.tokenFor(repo),
			({ why }) => new Answered({ status: 502, message: `${why} Nothing was changed.` }),
		)

	const repoRead = (project: string) =>
		Effect.gen(function* () {
			yield* actorOf
			const now = yield* projectOf(project)
			return (yield* repoState(project, now.repo)).shown
		})

	const giveRepo = (project: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(GivenRepoAccess)),
				() => new Answered({ status: 400, message: UNREAD }),
			)
			const now = yield* projectOf(project)
			if (now.repo === null) {
				return yield* new Answered({
					status: 409,
					message: "This project has no repository: set its address first.",
				})
			}
			// who may, before anything is sent to the service
			yield* askBoard(() => board.projects.mayEdit(project, "vaults", actor))
			const service = yield* host
			const given = "app" in body ? yield* appToken(now.repo) : undefined
			const value = "app" in body ? given?.token : body.value
			if (value === undefined) {
				return yield* new Answered({
					status: 409,
					message:
						"The workspace's app isn't on this repository. Choose the repository in Settings, GitHub.",
				})
			}
			/** Notes what the app gave, to be kept fresh, or that a pasted token took its place. */
			const noted = (credential: string) => {
				if (given === undefined) {
					board.github.unlend(project)
				} else if (now.repo !== null) {
					board.github.lend({ project, repo: now.repo, vault, credential, until: given.until })
				}
			}
			const vault = yield* vaultFor(project, actor)
			const state = yield* repoState(project, now.repo)
			if (state.credential !== undefined && state.credential.auth.type === "static_secret") {
				const replaced = yield* Effect.mapError(
					service.replaceSecret({ vault, credential: state.credential.id }, value),
					unkept,
				)
				if (replaced) {
					noted(state.credential.id)
					return shown((yield* repoState(project, now.repo)).shown)
				}
			}
			const added = yield* Effect.mapError(
				service.addRepoAccess(vault, { repo: now.repo, project, by: nameOf(actor) }, value),
				unkept,
			)
			noted(added)
			// what was for another address does not stay beside it
			yield* Effect.forEach(
				state.stale,
				(each) => Effect.mapError(service.removeKey(vault, each.id), unkept),
				{
					discard: true,
				},
			)
			return shown((yield* repoState(project, now.repo)).shown)
		})

	const removeRepo = (project: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const now = yield* projectOf(project)
			yield* askBoard(() => board.projects.mayEdit(project, "vaults", actor))
			const service = yield* host
			board.github.unlend(project)
			const { vault, credentials } = yield* held(project)
			if (vault !== undefined) {
				yield* Effect.forEach(
					credentials.filter((each) => each.metadata?.["kira_key"] === "repository"),
					(each) => Effect.mapError(service.removeKey(vault, each.id), unkept),
					{ discard: true },
				)
			}
			return shown((yield* repoState(project, now.repo)).shown)
		})

	const secretsRead = (project: string) =>
		Effect.gen(function* () {
			yield* actorOf
			yield* projectOf(project)
			return { secrets: yield* secretsState(project) }
		})

	const giveSecret = (project: string, name: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(GivenSecret)),
				() => new Answered({ status: 400, message: UNREAD }),
			)
			if (!Schema.is(ProjectSecretName)(name)) {
				return yield* new Answered({ status: 400, message: UNREAD })
			}
			yield* projectOf(project)
			yield* askBoard(() => board.projects.mayEdit(project, "vaults", actor))
			const service = yield* host
			const { value } = body
			const vault = yield* vaultFor(project, actor)
			const { credentials } = yield* held(project)
			const same = credentials.filter(
				(each) => each.metadata?.["kira_key"] === "project_secret" && each.auth.name === name,
			)
			const [only] = same
			const sameHosts =
				only !== undefined &&
				JSON.stringify([...(only.auth.allowed_hosts ?? [])].toSorted()) ===
					JSON.stringify([...body.hosts].toSorted())
			if (only !== undefined && sameHosts) {
				const replaced = yield* Effect.mapError(
					service.replaceSecret({ vault, credential: only.id }, value),
					unkept,
				)
				if (replaced) {
					return shown({ secrets: yield* secretsState(project) })
				}
			}
			// new hosts, or one the service no longer knows: made anew first, the old one taken away after
			yield* Effect.mapError(
				service.addProjectSecret(
					vault,
					{ name, hosts: body.hosts, project, by: nameOf(actor) },
					value,
				),
				unkept,
			)
			yield* Effect.forEach(
				same,
				(each) => Effect.mapError(service.removeKey(vault, each.id), unkept),
				{
					discard: true,
				},
			)
			return shown({ secrets: yield* secretsState(project) })
		})

	const removeSecret = (project: string, name: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			yield* projectOf(project)
			yield* askBoard(() => board.projects.mayEdit(project, "vaults", actor))
			const service = yield* host
			const { vault, credentials } = yield* held(project)
			if (vault !== undefined) {
				yield* Effect.forEach(
					credentials.filter(
						(each) => each.metadata?.["kira_key"] === "project_secret" && each.auth.name === name,
					),
					(each) => Effect.mapError(service.removeKey(vault, each.id), unkept),
					{ discard: true },
				)
			}
			return shown({ secrets: yield* secretsState(project) })
		})

	const secretsGroup = HttpApiBuilder.group(ProjectApi, "secrets", (handlers) =>
		handlers
			.handle("repoAccess", ({ params }) =>
				Effect.andThen(
					unkeptAnswer,
					declared(repoRead(params.project), "projects: keeping a secret failed"),
				),
			)
			.handle("secrets", ({ params }) =>
				Effect.andThen(
					unkeptAnswer,
					declared(secretsRead(params.project), "projects: keeping a secret failed"),
				),
			),
	)

	const ROOT = "/api/projects/:project"
	const routes = Layer.mergeAll(
		HttpApiBuilder.layer(ProjectApi).pipe(
			Layer.provide(secretsGroup),
			Layer.provide(HttpServer.layerServices),
		),
		HttpRouter.add("PUT", `${ROOT}/repo-access`, ofProject(giveRepo)),
		HttpRouter.add("DELETE", `${ROOT}/repo-access`, ofProject(removeRepo)),
		HttpRouter.add("PUT", `${ROOT}/secrets/:name`, ofSecret(giveSecret)),
		HttpRouter.add("DELETE", `${ROOT}/secrets/:name`, ofSecret(removeSecret)),
	)

	/** Answers a project secret's call, or None when it is not one. */
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}
