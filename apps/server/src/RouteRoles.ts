import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import type { Role } from "@kira/board/People"
import { person } from "@kira/board/Values"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { askBoard } from "./Answered.ts"

/**
 * What each of the server's own routes needs of the person calling, read in front of them all
 * (Workspace.ts). `open` is a call no signed-in person makes: a hook, a machine, an app at the door
 * or a guest, each let in its own way. A `:part` is any one step of the path, a closing `*` the rest.
 *
 * A route missing here fails closed for writing: it takes a member unless it is a GET. The test
 * beside it (RouteRoles.test.ts) reads every route there is and fails for one that isn't listed.
 */
export const ROUTE_ROLES = {
	// each call in it passes the board's own gate (Gate.ts), by its name
	"POST /api/rpc": "viewer",
	"GET /api/live": "viewer",
	"GET /api/backup": "viewer",
	// what they may read, as files
	"GET /api/export": "viewer",
	"GET /api/export/docs": "viewer",
	// the deployment's, asked with nobody signed in: a backup kept in the bucket only its owner reads,
	// and what is done only when that owner left a request there
	"POST /api/dump": "open",
	"POST /api/rewind": "open",
	"GET /api/seed": "open",
	"POST /api/seed": "open",
	"POST /api/imports/start": "admin",

	"GET /api/files/:id": "viewer",
	"GET /api/files/:id/pdf": "viewer",
	"PUT /api/files/:id": "member",
	"GET /api/design-thumbs/:design": "viewer",
	"GET /api/fonts/google": "viewer",
	"GET /api/fonts/google/*": "viewer",
	"GET /api/fonts/google-file/*": "viewer",
	"GET /api/logo/*": "viewer",
	"GET /api/logo-gate": "viewer",
	"POST /api/page-title": "member",
	"POST /api/web-page": "member",
	"POST /api/web-picture": "member",
	"POST /api/skills/import": "member",
	"GET /api/looks/:id": "viewer",
	// the page asked for a picture answers, whoever has it open: nothing of theirs is written
	"PUT /api/looks/:id": "viewer",
	"DELETE /api/looks/:id": "viewer",

	"GET /api/links": "viewer",
	"GET /api/links/hides": "member",
	"POST /api/links": "member",
	"POST /api/links/:id/refresh": "member",
	"DELETE /api/links/:id": "member",
	"PUT /api/links": "admin",

	// notices on one's own devices
	"GET /api/push": "viewer",
	"PUT /api/push/devices": "viewer",
	"DELETE /api/push/devices/:id": "viewer",

	"GET /api/github": "viewer",
	"POST /api/github/begin": "admin",
	"DELETE /api/github": "admin",
	"GET /api/github/return": "admin",
	"POST /api/github/me": "member",
	"DELETE /api/github/me": "viewer",
	"GET /api/github/signed-in": "member",

	// a pull request's own page: what is written goes by the caller's own sign-in to GitHub
	"GET /api/pulls/:owner/:name/:number": "viewer",
	"GET /api/pulls/:owner/:name/:number/now": "viewer",
	"GET /api/pulls/:owner/:name/:number/file": "viewer",
	"POST /api/pulls/:owner/:name/:number/review": "member",
	"POST /api/pulls/:owner/:name/:number/reply": "member",
	"POST /api/pulls/:owner/:name/:number/merge": "member",
	"DELETE /api/pulls/:owner/:name/:number/merge": "member",

	"GET /api/models/keys": "viewer",
	"PUT /api/models/keys/:provider": "admin",
	"DELETE /api/models/keys/:provider/:id": "admin",
	"GET /api/pictures/key": "viewer",
	"PUT /api/pictures/key": "admin",
	"DELETE /api/pictures/key": "admin",

	// the workspace's own connection is an admin's: said where the connection is read
	"GET /api/connections/:id/key": "viewer",
	"POST /api/connections/:id/key": "member",
	"DELETE /api/connections/:id/key": "member",
	"GET /api/connections/:id/sign-in": "viewer",
	"POST /api/connections/:id/sign-in": "member",
	"GET /api/connections/oauth/callback": "member",
	"GET /api/catalog": "viewer",
	"GET /api/catalog/*": "viewer",

	"POST /api/automations/secrets": "member",
	"POST /api/automations/secrets/asked/:id": "member",
	"POST /api/automations/secrets/for/:automation": "member",
	"POST /api/automations/secrets/:name": "member",

	"GET /api/chat-apps": "viewer",
	"GET /api/bots/:bot/chat-app": "viewer",
	"POST /api/bots/:bot/chat-app": "admin",
	// one's own link, which nobody else can end
	"DELETE /api/bots/:bot/chat-app": "member",
	// only its person's: said where the bot is read
	"GET /api/bots/:bot/secrets": "viewer",
	"PUT /api/bots/:bot/secrets/:name": "member",
	"DELETE /api/bots/:bot/secrets/:name": "member",
	"GET /api/projects/:id/chat-app": "viewer",
	"POST /api/projects/:id/chat-app": "admin",
	"DELETE /api/projects/:id/chat-app": "member",
	"GET /api/projects/:project/repo-access": "viewer",
	"PUT /api/projects/:project/repo-access": "member",
	"DELETE /api/projects/:project/repo-access": "member",
	"GET /api/projects/:project/secrets": "viewer",
	"PUT /api/projects/:project/secrets/:name": "member",
	"DELETE /api/projects/:project/secrets/:name": "member",

	"GET /api/bots/groups": "viewer",
	"POST /api/bots/groups": "member",
	"GET /api/bots/groups/:id": "viewer",
	"PUT /api/bots/groups/:id": "member",
	"POST /api/bots/groups/:id/passes/:seq/take": "member",
	"POST /api/bots/groups/:id/passes/:seq/decline": "member",
	"DELETE /api/bots/groups/:id/waiting/:seq": "member",
	"POST /api/bots/groups/:id/messages": "member",
	"POST /api/bots/groups/:id/unheard/:seq": "member",
	"POST /api/bots/groups/:id/members": "member",
	"DELETE /api/bots/groups/:id/members/:bot": "member",

	"POST /api/bots/:agent/retire": "member",
	"GET /api/bots/library": "viewer",
	"GET /api/bots/:bot/kept": "viewer",
	"GET /api/bots/:agent/kept/:file": "viewer",
	"DELETE /api/bots/:agent/kept/:file": "member",
	"GET /api/bots/chats/:id/waiting": "viewer",
	"GET /api/bots/chats/:id/asks": "viewer",
	"GET /api/bots/chats/:id/files": "viewer",
	"GET /api/bots/chats/:id/files/:file": "viewer",
	"GET /api/bots/chats/:id/attached": "viewer",
	"GET /api/bots/chats/:id/library": "viewer",
	"GET /api/bots/chats/:id/saved": "viewer",
	"GET /api/bots/chats/:id/saved/content": "viewer",
	"GET /api/bots/chats/:id/saved/search": "viewer",
	"GET /api/bots/chats/:id/feed": "viewer",
	"DELETE /api/bots/chats/:id/waiting/:waited": "member",
	"POST /api/bots/chats/:id/waiting/:waited/send": "member",
	"POST /api/bots/chats/:id/asks/:ask": "member",
	"POST /api/bots/chats/:id/asks-dropped": "member",
	"POST /api/bots/chats/:id/messages": "member",
	"POST /api/bots/chats/:id/files": "member",
	"POST /api/bots/chats/:id/live": "member",
	"POST /api/bots/chats/:id/interrupt": "member",

	"GET /api/code/models": "viewer",
	"GET /api/code/models/backups": "viewer",
	"GET /api/code/environments": "viewer",
	"GET /api/code/vaults": "viewer",
	"GET /api/code/offers": "viewer",
	// where the agent service calls back: the workspace's own setting
	"GET /api/code/host-hook": "viewer",
	"POST /api/code/host-hook": "admin",
	"PUT /api/code/host-hook": "admin",
	"PATCH /api/code/host-hook": "admin",
	"DELETE /api/code/host-hook": "admin",
	"PUT /api/code/projects/:project/cloud": "member",
	"GET /api/code/machines/:machine/setup": "viewer",
	"GET /api/code/machines/:machine/branches": "viewer",
	"GET /api/code/machines/:machine/conversations": "viewer",
	"GET /api/code/machines/:machine/names": "viewer",
	"POST /api/code/machines/:machine/setup": "member",
	"POST /api/code/machines/:machine/uploads/:session": "member",

	// a terminal is a shell on someone's computer, though it is listed and opened with a GET
	"GET /api/code/sessions/:id/shells": "member",
	"GET /api/code/sessions/:id/shells/:shell/line": "member",
	"GET /api/code/sessions/:id/browser/line": "member",
	"GET /api/code/sessions/:id/work": "viewer",
	"GET /api/code/sessions/:id/work/file": "viewer",
	"GET /api/code/sessions/:id/waiting": "viewer",
	"GET /api/code/sessions/:id/asks": "viewer",
	"GET /api/code/sessions/:id/models": "viewer",
	"GET /api/code/sessions/:id/fork": "viewer",
	"GET /api/code/sessions/:id/files-back": "viewer",
	"GET /api/code/sessions/:id/files": "viewer",
	"GET /api/code/sessions/:id/files/content": "viewer",
	"GET /api/code/sessions/:id/files/search": "viewer",
	"GET /api/code/sessions/:id/feed": "viewer",
	"GET /api/code/sessions/:id/shown": "viewer",
	"GET /api/code/sessions/:id/names": "viewer",
	"GET /api/code/sessions/:id/patch": "viewer",
	"GET /api/code/sessions/:id/turns": "viewer",
	"GET /api/code/sessions/:id/turns/:turn": "viewer",
	"GET /api/code/sessions/:id/turns/:turn/file": "viewer",
	"GET /api/code/sessions/:id/run": "viewer",
	"GET /api/code/sessions/:id/run/:run/log": "viewer",
	"GET /api/code/sessions/:id/run/:run/preview": "member",
	"GET /api/code/sessions/:id/setup": "viewer",
	"GET /api/code/sessions/:id/merge": "viewer",
	"GET /api/code/sessions/:id/review": "viewer",
	"GET /api/code/sessions/:id/attached": "viewer",
	"POST /api/code/sessions/:id/uploads": "member",
	"POST /api/code/sessions/:id/browser": "member",
	"POST /api/code/sessions/:id/messages": "member",
	"POST /api/code/sessions/:id/comments": "member",
	"POST /api/code/sessions/:id/pull-comments": "member",
	"POST /api/code/sessions/:id/merge": "member",
	"POST /api/code/sessions/:id/leeway": "member",
	"POST /api/code/sessions/:id/model": "member",
	"POST /api/code/sessions/:id/interrupt": "member",
	"POST /api/code/sessions/:id/end": "member",
	"POST /api/code/sessions/:id/waiting/:waited/send": "member",
	"POST /api/code/sessions/:id/fork": "member",
	"POST /api/code/sessions/:id/compact": "member",
	"POST /api/code/sessions/:id/files-back": "member",
	"POST /api/code/sessions/:id/files-back/undo": "member",
	"POST /api/code/sessions/:id/files/content": "member",
	"POST /api/code/sessions/:id/asks/:ask": "member",
	"POST /api/code/sessions/:id/shells": "member",
	"POST /api/code/sessions/:id/setup": "member",
	"POST /api/code/sessions/:id/run": "member",
	"POST /api/code/sessions/:id/run/:run/shared": "member",
	"POST /api/code/sessions/:id/run/:run/pick": "member",
	"POST /api/code/sessions/:id/carry": "member",
	"POST /api/code/sessions/:id/commit": "member",
	"POST /api/code/sessions/:id/push": "member",
	"POST /api/code/sessions/:id/push-to-pull": "member",
	"POST /api/code/sessions/:id/mode": "member",
	"POST /api/code/sessions/:id/option": "member",
	"PATCH /api/code/sessions/:id/waiting/:waited": "member",
	"DELETE /api/code/sessions/:id/waiting/:waited": "member",
	"DELETE /api/code/sessions/:id/shells/:shell": "member",
	"DELETE /api/code/sessions/:id/run/:run": "member",

	// an app at the door: its person's role is read by the door's own gate, on each call
	"GET /mcp": "viewer",
	"POST /mcp": "viewer",
	"DELETE /mcp": "viewer",
	"POST /door/connect": "member",
	// the same, for a person's script on its key: read by the door's own gate on each call
	"GET /door/bots": "viewer",
	"POST /door/bots/:bot/messages": "member",
	"POST /door/bots/chats/:id/messages": "member",
	"GET /door/bots/chats/:id": "viewer",
	"GET /machine/*": "open",
	"POST /machine/*": "open",
	"POST /api/code/github": "open",
	"POST /api/hooks/automation/*": "open",
	"POST /api/automation/act/*": "open",
} satisfies Readonly<Record<string, Role | "open">>

const patterns = Object.entries(ROUTE_ROLES).map(([route, role]) => {
	const [method = "", path = ""] = route.split(" ")
	const steps = path.split("/")
	const rest = steps.at(-1) === "*"
	return { method, steps: rest ? steps.slice(0, -1) : steps, rest, role }
})

/** What a route needs, or nothing for one that isn't listed. The first that fits is the one. */
export const listedRole = (method: string, path: string): Role | "open" | undefined => {
	const steps = path.split("/")
	const asked = method === "HEAD" ? "GET" : method
	return patterns.find(
		(each) =>
			each.method === asked &&
			(each.rest ? steps.length > each.steps.length : steps.length === each.steps.length) &&
			each.steps.every((step, at) => step.startsWith(":") || step === steps[at]),
	)?.role
}

/** What a route needs: one nobody listed takes a member, unless it only reads. */
export const routeRole = (method: string, path: string): Role | "open" =>
	listedRole(method, path) ?? (method === "GET" || method === "HEAD" ? "viewer" : "member")

/**
 * The refusal of a member whose role is less than the route needs, or nothing. Someone who is no
 * member is each route's own to refuse, as before.
 */
export const roleLacking = (board: Pick<Board, "people">, method: string, path: string) =>
	Effect.gen(function* () {
		const needs = routeRole(method, path)
		const request = yield* HttpServerRequest
		const email = Option.getOrUndefined(Headers.get(request.headers, ACTOR_HEADER))
		if (needs === "open" || email === undefined || !board.people.member(email)) {
			return Option.none()
		}
		const at = yield* Clock.currentTimeMillis
		return yield* askBoard(() => board.people.needs(needs, person(email, at))).pipe(
			Effect.match({
				onSuccess: () => Option.none(),
				onFailure: ({ status, message }) =>
					Option.some(HttpServerResponse.jsonUnsafe({ error: message }, { status })),
			}),
		)
	})
