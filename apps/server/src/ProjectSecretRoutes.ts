import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { emailOf } from "@kira/board/People"
import { GivenRepoAccess, GivenSecret, ProjectSecretName } from "@kira/board/ProjectSecrets"
import type { ProjectSecretShown, RepoAccessShown } from "@kira/board/ProjectSecrets"
import { MOST_VAULTS, vaultsOf } from "@kira/board/Projects"
import type { Actor } from "@kira/board/Values"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { Answered, askBoard } from "./Answered.ts"
import type { CheckfuError, makeCheckfu } from "./Checkfu.ts"
import { covers } from "./Checkfu.ts"
import { answeringFault } from "./Recover.ts"

/**
 * Where a person gives a project its repository's access and its secrets, the one time Kira sees a
 * value. Each goes straight to the agent service, into the project's own vault, and nowhere else:
 *
 *   GET    /api/projects/:id/repo-access            whether access is set, for which repository, by whom, when
 *   PUT    /api/projects/:id/repo-access { value }  sets it, or gives it a new value
 *   DELETE /api/projects/:id/repo-access            takes it away
 *   GET    /api/projects/:id/secrets                the names, the hosts each may be sent to, by whom, when
 *   PUT    /api/projects/:id/secrets/:name { value, hosts }   sets a secret, or replaces it
 *   DELETE /api/projects/:id/secrets/:name          takes it away
 *
 * Who may change them is the board's rule for a project's vaults (HOST_FIELDS), asked before
 * anything is sent. Kira keeps no part of a value, nor of what the service said of a request that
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

const PROJECT = "[0-9A-Za-z_-]{1,100}"
const REPO_ROUTE = new RegExp(`^/api/projects/(${PROJECT})/repo-access$`, "u")
const SECRETS_ROUTE = new RegExp(`^/api/projects/(${PROJECT})/secrets$`, "u")
const SECRET_ROUTE = new RegExp(`^/api/projects/(${PROJECT})/secrets/([A-Za-z0-9_]{1,64})$`, "u")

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

const shown = (body: unknown) =>
	HttpServerResponse.jsonUnsafe(body, { headers: { "cache-control": "no-store" } })

/** `checkfu`: undefined where this workspace has no agent service, which is where a value would go. */
export const makeProjectSecretRoutes = (board: Board, checkfu: Checkfu | undefined) => {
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
	const actorOf = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = yield* Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Answered({ status: 401, message: "Signed out" }),
		)
		const at = yield* Clock.currentTimeMillis
		return yield* askBoard(() => board.bots.admit(email, null, "screen", at))
	})

	/** Who set a value, as a name: never an address. */
	const nameOf = (actor: Actor) =>
		board.people.list().find((each) => each.email === emailOf(actor.by))?.name ?? "A teammate"

	const projectOf = (id: string) =>
		Effect.flatMap(
			askBoard(() => board.projects.get(id)),
			(project) =>
				project === undefined
					? Effect.fail(new Answered({ status: 404, message: "No such project" }))
					: Effect.succeed(project),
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
			const set = (each: (typeof access)[number]) => ({
				by: each.metadata?.["kira_set_by"] ?? null,
				at: each.created_at ?? null,
			})
			if (current !== undefined && repo !== null) {
				return {
					credential: current,
					stale: [],
					shown: { _tag: "Set", repo, ...set(current) } as const,
				}
			}
			const [old] = access
			return {
				credential: undefined,
				stale: access,
				shown:
					old === undefined
						? ({ _tag: "None" } as const)
						: ({
								_tag: "ForAnother",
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
					return yield* Effect.fail(
						new Answered({
							status: 409,
							message: `A project lists at most ${MOST_VAULTS} vaults: take one away first.`,
						}),
					)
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

	const readRepo = (project: string): Answer =>
		Effect.gen(function* () {
			yield* actorOf
			const now = yield* projectOf(project)
			return shown((yield* repoState(project, now.repo)).shown)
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
				return yield* Effect.fail(
					new Answered({
						status: 409,
						message: "This project has no repository: set its address first.",
					}),
				)
			}
			// who may, before anything is sent to the service
			yield* askBoard(() => board.projects.mayEdit(project, "vaults", actor))
			const service = yield* host
			const value = Redacted.make(body.value)
			const vault = yield* vaultFor(project, actor)
			const state = yield* repoState(project, now.repo)
			if (state.credential !== undefined && state.credential.auth.type === "static_secret") {
				const replaced = yield* Effect.mapError(
					service.replaceSecret({ vault, credential: state.credential.id }, value),
					unkept,
				)
				if (replaced) {
					return shown((yield* repoState(project, now.repo)).shown)
				}
			}
			yield* Effect.mapError(
				service.addRepoAccess(vault, { repo: now.repo, project, by: nameOf(actor) }, value),
				unkept,
			)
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

	const readSecrets = (project: string): Answer =>
		Effect.gen(function* () {
			yield* actorOf
			yield* projectOf(project)
			return shown({ secrets: yield* secretsState(project) })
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
				return yield* Effect.fail(new Answered({ status: 400, message: UNREAD }))
			}
			yield* projectOf(project)
			yield* askBoard(() => board.projects.mayEdit(project, "vaults", actor))
			const service = yield* host
			const value = Redacted.make(body.value)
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

	const route = (path: string, method: string): Answer | undefined => {
		const [, repo] = REPO_ROUTE.exec(path) ?? []
		if (repo !== undefined) {
			return method === "GET"
				? readRepo(repo)
				: method === "PUT"
					? giveRepo(repo)
					: method === "DELETE"
						? removeRepo(repo)
						: undefined
		}
		const [, listed] = SECRETS_ROUTE.exec(path) ?? []
		if (listed !== undefined) {
			return method === "GET" ? readSecrets(listed) : undefined
		}
		const [, project, name] = SECRET_ROUTE.exec(path) ?? []
		if (project !== undefined && name !== undefined) {
			return method === "PUT"
				? giveSecret(project, name)
				: method === "DELETE"
					? removeSecret(project, name)
					: undefined
		}
		return undefined
	}

	/** Answers a project secret's route, or None when the path is not one. */
	return (path: string, method: string) =>
		Option.map(Option.fromUndefinedOr(route(path, method)), (answer) =>
			answer.pipe(
				Effect.catchTag("Answered", (refused) =>
					Effect.succeed(
						HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
					),
				),
				answeringFault("projects: keeping a secret failed", "Kira couldn't keep that."),
			),
		)
}
