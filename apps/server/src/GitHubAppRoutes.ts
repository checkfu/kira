import type { Board } from "@kira/board/Board"
import { DOOR_URL_HEADER } from "@kira/board/Handlers"
import { HOOK_EVENTS } from "@kira/board/HookEvents"
import { digestOf, newHookSecret } from "@kira/board/HookSecret"
import {
	GITHUB_HOOK_PATH,
	GITHUB_RETURN_PATH,
	GITHUB_SIGNED_IN_PATH,
} from "@kira/board/ScreensDoor"
import { GitHubAppApi } from "@kira/wire/GitHubAppApi"
import type { GitHubConnection } from "@kira/wire/GitHubAppApi"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { HttpApiBuilder } from "effect/http-api"
import * as Headers from "effect/http/Headers"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import { Answered, askBoard } from "./Answered.ts"
import { memberCalling } from "./Callers.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import type { GitHubAppCalls } from "./GitHubApp.ts"
import type { GitHubPeople } from "./GitHubPeople.ts"
import { publicDoor } from "./HostHook.ts"
import { answeringPageWith } from "./RouteAnswers.ts"
import { orNotOurs, ownOrigin } from "./RouteCalls.ts"

/**
 * Where a member connects GitHub from Settings:
 *
 *   GET    /api/github          the workspace's app, and the repositories it is on
 *   POST   /api/github/begin    the form that shows them, on GitHub, the app to be made
 *   GET    /api/github/return   where GitHub sends them back with a code, which works once
 *   DELETE /api/github          lets go of the app and its key
 *   POST   /api/github/me       the page on GitHub where they sign in as themselves
 *   GET    /api/github/signed-in  where GitHub sends them back from it
 *   DELETE /api/github/me       forgets their own sign-in
 *
 * The app is the workspace's own, so no service of ours stands between it and GitHub. The person comes
 * back to the app's address, where they are signed in, and never to the public door: a code is taken
 * only from the member who left for it, with the word they left with, inside an hour.
 */

const SETTINGS = "/settings/github"
const github = (path: string) => `https://github.com${path}`
const installPage = (slug: string) => github(`/apps/${slug}/installations/new`)

/** What the app asks for: nothing beyond what kira does with a repository. */
const PERMISSIONS = {
	contents: "write",
	pull_requests: "write",
	checks: "read",
	// the older kind of check, which a merge from kira goes by as well
	statuses: "read",
	issues: "read",
	metadata: "read",
}

const answeringPage = answeringPageWith(
	"github: connecting failed",
	"kira couldn't finish connecting GitHub.",
	SETTINGS,
	"Settings",
)

export const makeGitHubAppRoutes = (
	board: Pick<Board, "bots" | "github" | "sealed">,
	calls: GitHubAppCalls,
	people: GitHubPeople,
	/** whether this deployment can seal a secret, and hears a webhook set up by hand */
	has: { readonly sealing: boolean; readonly byHand: boolean },
) => {
	const member = memberCalling(board)
	const door = Effect.map(HttpServerRequest, ({ headers }) =>
		publicDoor(Option.getOrElse(Headers.get(headers, DOOR_URL_HEADER), () => "")),
	)
	/** Why no app can be made here, in words. */
	const cannot = Effect.map(door, (at) =>
		has.sealing
			? at === undefined
				? "GitHub can reach kira only where this workspace has a public address. A local stage has none."
				: null
			: "This deployment has no key to seal secrets with: deploy it again to make one.",
	)

	const shown = Effect.gen(function* () {
		const actor = yield* member
		// asked of GitHub each time it is looked at: an app deleted there says nothing here by itself
		yield* calls.look
		const opens = yield* calls.opens
		const app = board.github.app()
		return {
			app:
				app === undefined
					? null
					: {
							name: app.name,
							page: github(`/apps/${app.slug}`),
							install: installPage(app.slug),
							madeBy: app.madeBy,
							madeAt: app.madeAt,
							lost: app.lostAt !== null || !opens,
							repos: board.github.repos(),
						},
			cannot: yield* cannot,
			you: (yield* people.of(actor.by)) ?? null,
			byHand: has.byHand,
		} satisfies GitHubConnection
	})

	const begin = (organization: string | null) =>
		Effect.gen(function* () {
			const actor = yield* member
			const why = yield* cannot
			const at = yield* door
			if (why !== null || at === undefined) {
				return yield* new Answered({ status: 409, message: why ?? "There is no public address." })
			}
			const origin = ownOrigin(yield* HttpServerRequest)
			if (origin === undefined) {
				return yield* new Answered({
					status: 409,
					message: "Open this workspace by its own address, so GitHub can send you back to it.",
				})
			}
			const { secret, digest } = yield* newHookSecret
			const now = yield* Clock.currentTimeMillis
			yield* askBoard(() => {
				board.github.leave(digest, actor.by, "make", now)
			})
			const where =
				organization === null
					? "/settings/apps/new"
					: `/organizations/${encodeURIComponent(organization)}/settings/apps/new`
			return {
				action: github(`${where}?state=${secret}`),
				manifest: JSON.stringify({
					// a name is one app's in all of GitHub; the person may change it on the page
					name: `kira ${secret.slice(0, 8)}`,
					url: origin,
					hook_attributes: { url: `${at.origin}${GITHUB_HOOK_PATH}`, active: true },
					redirect_url: `${origin}${GITHUB_RETURN_PATH}`,
					callback_urls: [`${origin}${GITHUB_SIGNED_IN_PATH}`],
					setup_url: `${origin}${SETTINGS}`,
					setup_on_update: true,
					public: false,
					default_permissions: PERMISSIONS,
					default_events: Object.keys(HOOK_EVENTS),
				}),
			}
		})

	const forget = Effect.gen(function* () {
		yield* member
		yield* askBoard(() => {
			board.github.forget()
			board.sealed.drop("github_app")
		})
	})

	const signIn = Effect.gen(function* () {
		const actor = yield* member
		const client = yield* calls.client
		const origin = ownOrigin(yield* HttpServerRequest)
		if (client === undefined || origin === undefined) {
			return yield* new Answered({
				status: 409,
				message:
					client === undefined
						? "Connect GitHub first."
						: "Open this workspace by its own address, so GitHub can send you back to it.",
			})
		}
		const { secret, digest } = yield* newHookSecret
		const now = yield* Clock.currentTimeMillis
		yield* askBoard(() => {
			board.github.leave(digest, actor.by, "sign-in", now)
		})
		const asked = new URLSearchParams({
			client_id: client.id,
			redirect_uri: `${origin}${GITHUB_SIGNED_IN_PATH}`,
			state: secret,
		})
		return { to: github(`/login/oauth/authorize?${asked}`) }
	})

	const signedIn = Effect.gen(function* () {
		const actor = yield* member
		const { searchParams } = new URL((yield* HttpServerRequest).url, "http://kira.local")
		const now = yield* Clock.currentTimeMillis
		const digest = yield* digestOf(searchParams.get("state") ?? "")
		const code = searchParams.get("code")
		const theirs = yield* askBoard(() => board.github.back(digest, actor.by, "sign-in", now))
		if (!theirs || code === null) {
			return yield* new Answered({
				status: 400,
				message: theirs
					? "GitHub didn't sign you in, so nothing was kept."
					: "kira isn't waiting for that sign-in any more. Sign in again from Settings.",
			})
		}
		yield* Effect.mapError(
			people.signIn(actor.by, code),
			({ why }) => new Answered({ status: 502, message: `You aren't signed in: ${why}` }),
		)
		return HttpServerResponse.empty({
			status: 302,
			headers: { location: SETTINGS, "cache-control": "no-store" },
		})
	})

	const back = Effect.gen(function* () {
		const actor = yield* member
		const request = yield* HttpServerRequest
		const { searchParams } = new URL(request.url, "http://kira.local")
		const now = yield* Clock.currentTimeMillis
		const digest = yield* digestOf(searchParams.get("state") ?? "")
		const theirs = yield* askBoard(() => board.github.back(digest, actor.by, "make", now))
		if (!theirs) {
			return yield* new Answered({
				status: 400,
				message: "kira isn't waiting for that app any more. Connect GitHub again from Settings.",
			})
		}
		const app = yield* Effect.mapError(
			calls.make(searchParams.get("code") ?? "", actor.by),
			({ why }) =>
				new Answered({
					status: 502,
					message: `The app wasn't kept: ${why} Delete it on GitHub, and connect again from Settings.`,
				}),
		)
		// made, and on no repository yet: the page that picks them is next
		return HttpServerResponse.empty({
			status: 302,
			headers: { location: installPage(app.slug), "cache-control": "no-store" },
		})
	})

	const group = HttpApiBuilder.group(GitHubAppApi, "github", (handlers) =>
		handlers
			.handle("shown", () =>
				Effect.andThen(unkeptAnswer, declared(shown, "github: reading the connection failed")),
			)
			.handle("begin", ({ payload }) =>
				Effect.andThen(
					unkeptAnswer,
					declared(begin(payload.organization), "github: starting to connect failed"),
				),
			)
			.handle("signIn", () =>
				Effect.andThen(unkeptAnswer, declared(signIn, "github: starting a sign-in failed")),
			)
			.handle("signOut", () =>
				declared(
					Effect.flatMap(member, (actor) => people.signOut(actor.by)),
					"github: forgetting a sign-in failed",
				),
			)
			.handle("forget", () => declared(forget, "github: letting go of the app failed")),
	)
	const routes = Layer.mergeAll(
		HttpRouter.add("GET", GITHUB_RETURN_PATH, answeringPage(back)),
		HttpRouter.add("GET", GITHUB_SIGNED_IN_PATH, answeringPage(signedIn)),
		HttpApiBuilder.layer(GitHubAppApi).pipe(
			Layer.provide(group),
			Layer.provide(HttpServer.layerServices),
		),
	)
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}
