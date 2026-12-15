import type { Board } from "@kira/board/Board"
import { cloudOf } from "@kira/board/CloudEnvironment"
import { digestOf } from "@kira/board/Docs"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { emailOf } from "@kira/board/People"
import { vaultsOf } from "@kira/board/Projects"
import { SecretValue } from "@kira/board/SecretRefs"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { HttpApiBuilder } from "effect/http-api"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { ProjectChatAppApi } from "@kira/wire/ChatAppApi"
import { Answered, askBoard } from "./Answered.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import { signingOf } from "./ChatAppRoutes.ts"
import type { CheckfuError, makeCheckfu } from "./Checkfu.ts"
import { answeringFault } from "./Recover.ts"
import { orNotOurs, partsOf } from "./RouteCalls.ts"

/**
 * Where a member links their own private conversation in their team's chat app to a project's coding
 * sessions, the one time Kira sees the app's token and signing secret:
 *
 *   GET    /api/projects/:id/chat-app                    their link, if they have one
 *   POST   /api/projects/:id/chat-app { app, application, team, space, token, signing }   links it
 *   DELETE /api/projects/:id/chat-app                    takes it away
 *
 * One channel on the agent service for each linked member, bound to the project's code agent, its
 * environment, repository and vaults, and the member's own vault (which holds the app's token). A
 * session the channel starts is that member's: Kira takes it up because the channel is its own and
 * standing (ChatAppAdoption.ts). The service never says who wrote in a shared conversation, so none is
 * linked. The token goes to the member's vault and the signing secret to the service: neither is kept
 * here, in a row, an answer or a log line, nor what the service said of a request that carried them.
 */

type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	| "addCatalogCredential"
	| "removeKey"
	| "bindProjectChannel"
	| "revokeChannel"
	| "channelConversations"
	| "catalogEntry"
	| "memberVault"
	| "models"
>

const Id = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/u))
const Given = Schema.Struct({
	app: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_-]{0,79}$/u)),
	application: Id,
	team: Id,
	/** their own private conversation with the app's bot */
	space: Id,
	token: SecretValue,
	/** read by `signingOf`, which says what is wrong with one */
	signing: Schema.String,
})

const UNREAD =
	"That isn't a link. Give the chat app, the app's ID, the workspace's ID, your own private conversation's ID, the bot's token and the app's signing secret."

const unkept = (failed: CheckfuError): Answered =>
	new Answered({
		status: 502,
		message:
			failed.status >= 400 && failed.status < 500
				? `The agent service wouldn't link it (${failed.status}).`
				: `The agent service couldn't be reached (${failed.status}), so nothing was linked: try again.`,
	})

type Answer = Effect.Effect<HttpServerResponse.HttpServerResponse, Answered, HttpServerRequest>

const shown = (body: unknown, status = 200) =>
	HttpServerResponse.jsonUnsafe(body, { status, headers: { "cache-control": "no-store" } })

/** What the part of a route's path must look like: a path that does not is not this file's. */
const OfProject = Schema.Struct({
	id: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,200}$/u)),
})

/** What a route answers with: a refusal in its words, any other fault plainly. */
const answering = (answer: Answer) =>
	answer.pipe(
		Effect.catchTag("Answered", (refused) =>
			Effect.succeed(
				HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
			),
		),
		answeringFault("chat app: linking failed", "Kira couldn't link that."),
	)
const ofProject = (answer: (id: string) => Answer) =>
	partsOf(OfProject).pipe(Effect.flatMap(({ id }) => answering(answer(id))))

export const makeProjectChatAppRoutes = (board: Board, checkfu: Checkfu | undefined) => {
	const actorOf = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = yield* Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Answered({ status: 401, message: "Signed out" }),
		)
		const at = yield* Clock.currentTimeMillis
		return yield* askBoard(() => board.bots.admit(email, null, "screen", at))
	})

	const host =
		checkfu === undefined
			? Effect.fail(
					new Answered({
						status: 409,
						message:
							"A chat app is linked on the agent service, and this workspace has none set up.",
					}),
				)
			: Effect.succeed(checkfu)

	const projectOf = (id: string) => {
		const project = board.projects.get(id)
		return project === undefined || project.archived
			? Effect.fail(new Answered({ status: 404, message: "There is no such project." }))
			: Effect.succeed(project)
	}

	/** Where the member's link stands, said for the page: shared conversations are never linked. */
	const linkOf = (project: string, person: string) => {
		const link = board.projectChat.of(project, person)
		return {
			link:
				link === undefined
					? null
					: { type: link.type, space: link.space, path: link.path, at: link.createdAt },
			conversations: [] as ReadonlyArray<{ readonly at: string }>,
			groups: false,
		}
	}

	const linkRead = (id: string) =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			yield* projectOf(id)
			const link = board.projectChat.of(id, actor.by)
			const said =
				link === undefined || checkfu === undefined
					? []
					: yield* checkfu.channelConversations(link.id).pipe(
							Effect.map((all) => all.map((each) => ({ at: each.last_activity_at }))),
							Effect.orElseSucceed(() => []),
						)
			return { ...linkOf(id, actor.by), conversations: said }
		})

	const projectGroup = HttpApiBuilder.group(ProjectChatAppApi, "projectChatApp", (handlers) =>
		handlers.handle("project", ({ params }) =>
			Effect.andThen(unkeptAnswer, declared(linkRead(params.id), "chat app: linking failed")),
		),
	)

	const give = (id: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const service = yield* host
			const project = yield* projectOf(id)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(Given)),
				() => new Answered({ status: 400, message: UNREAD }),
			)
			const signing = yield* signingOf(body.signing)
			if (board.projectChat.of(id, actor.by) !== undefined) {
				return yield* new Answered({
					status: 409,
					message: "You have a chat app linked to this project: take it away first.",
				})
			}
			// a setting that cannot be read is no guess to run on
			const cloud = cloudOf(project.cloud)
			if (cloud._tag === "Unreadable") {
				return yield* new Answered({
					status: 409,
					message:
						"This project's cloud settings can't be read, so no session could start on them.",
				})
			}
			const entry = yield* Effect.mapError(service.catalogEntry(body.app), unkept)
			const credential = entry.kinds.includes("channel")
				? entry.api?.credentials.find((each) => each.checkable)
				: undefined
			if (credential === undefined) {
				return yield* new Answered({
					status: 409,
					message: "The agent service can't link that app from here.",
				})
			}
			const model = (yield* Effect.mapError(service.models, unkept))[0]
			if (model === undefined) {
				return yield* new Answered({
					status: 409,
					message: "The agent service lists no model to run on.",
				})
			}
			const name = board.people.list().find((each) => each.email === emailOf(actor.by))?.name
			// the member's own vault for this project: the app's token goes there and nowhere else's
			const vault = yield* Effect.mapError(
				service.memberVault(id, digestOf(emailOf(actor.by))),
				unkept,
			)
			const pressedAt = yield* Clock.currentTimeMillis
			const kept = yield* Effect.mapError(
				service.addCatalogCredential(
					vault,
					{
						service: body.app,
						credential: credential.id,
						by: name ?? "A member",
						attempt: `kira-chat-app-token-${vault}-${pressedAt}`,
					},
					Redacted.make(body.token),
				),
				unkept,
			)
			const bound = yield* Effect.mapError(
				service.bindProjectChannel({
					type: body.app,
					project: id,
					repo: project.repo ?? null,
					environment: project.environment ?? (cloud._tag === "Set" ? cloud.stored.env : null),
					vaults: vaultsOf(project.vaults ?? null),
					model,
					vault,
					credential: kept,
					space: body.space,
					application: body.application,
					team: body.team,
					signing,
				}),
				// the project's agent can't be made on the host: said, with nothing bound
				(failed) =>
					failed._tag === "CheckfuError"
						? unkept(failed)
						: new Answered({
								status: 409,
								message:
									"The agent service can't make this project's agent, so nothing was linked.",
							}),
			).pipe(
				// nothing is left holding a token that links nothing
				Effect.tapError(() => Effect.ignore(service.removeKey(vault, kept))),
			)
			const at = yield* Clock.currentTimeMillis
			yield* askBoard(() =>
				board.projectChat.made(
					{
						id: bound.id,
						project: id,
						person: actor.by,
						type: body.app,
						space: body.space,
						path: bound.path,
						agent: bound.agent,
						application: body.application,
						team: body.team,
					},
					at,
				),
			).pipe(
				// the board refused it (the project holds the most links, or the member pressed twice): the
				// channel just made on the service is let go, with the token it holds, so none is left that
				// nothing of Kira's names
				Effect.tapError(() =>
					Effect.andThen(
						Effect.ignore(service.revokeChannel(bound.id)),
						Effect.ignore(service.removeKey(vault, kept)),
					),
				),
			)
			return shown(linkOf(id, actor.by), 201)
		})

	const remove = (id: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const service = yield* host
			const link = board.projectChat.of(id, actor.by)
			if (link !== undefined) {
				yield* Effect.mapError(service.revokeChannel(link.id), unkept)
				yield* askBoard(() => board.projectChat.revoked(link.id, actor.at))
			}
			return shown(linkOf(id, actor.by))
		})

	const routes = Layer.mergeAll(
		HttpApiBuilder.layer(ProjectChatAppApi).pipe(
			Layer.provide(projectGroup),
			Layer.provide(HttpServer.layerServices),
		),
		HttpRouter.add("POST", "/api/projects/:id/chat-app", ofProject(give)),
		HttpRouter.add("DELETE", "/api/projects/:id/chat-app", ofProject(remove)),
	)

	/** Answers a project's chat app route, or None when the path is not one. */
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}
