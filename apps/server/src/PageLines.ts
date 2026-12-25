import { ACTOR_HEADER, AGENT_HEADER } from "@kira/board/Handlers"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import type { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { holderHeaders } from "./LineHolder.ts"
import { onItsLine } from "./OnItsLine.ts"
import type { Leave, ReachLine } from "./OnItsLine.ts"
import { openHeaders, LINE_HEADER, PAGE_LINE, SESSION_HEADER, SHELL_HEADER } from "./Machine.ts"
import { PERSONS_SHELL } from "./SessionShellRoutes.ts"

/**
 * A page's lines to a session's machine: to a shell in its folder (SessionShellRoutes.ts), and to the
 * browser its agent drives there, which its owner watches and may take over. They are matched by hand,
 * not by HttpRouter (SRV-7): each is a socket the entry hands straight on to the machine's own object
 * once the board has said the caller may reach it, and never an HTTP answer built in the workspace,
 * which is all a router's routes are.
 */
const SHELL_ROUTE =
	/^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/shells\/(shell_[0-9a-z]{16,40})\/line$/u
const BROWSER_ROUTE = /^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/browser\/line$/u

const PERSONS_BROWSER = "Only a person watches a browser, on their own page of kira."

export interface PageLine {
	/** whose owner alone may have it */
	readonly session: string
	/** said to an app signed in as them, which may not */
	readonly persons: string
	/** what its machine's object is asked with, in place of anything the caller sent by these names */
	readonly headers: Readonly<Record<string, string>>
	/** it is opened on the machine's data line, which has to be up first */
	readonly onData: boolean
}

/** The line a path is of; undefined for any other path. */
export const pageLineOf = (path: string): PageLine | undefined => {
	const [, ofShell, shell] = SHELL_ROUTE.exec(path) ?? []
	if (ofShell !== undefined && shell !== undefined) {
		return {
			session: ofShell,
			persons: PERSONS_SHELL,
			headers: { [LINE_HEADER]: PAGE_LINE, [SESSION_HEADER]: ofShell, [SHELL_HEADER]: shell },
			onData: false,
		}
	}
	const [, session] = BROWSER_ROUTE.exec(path) ?? []
	return session === undefined
		? undefined
		: {
				session,
				persons: PERSONS_BROWSER,
				headers: openHeaders({ _tag: "Browser", session }),
				onData: true,
			}
}

const refused = (status: number, error: string) =>
	HttpServerResponse.jsonUnsafe({ error }, { status })

export const makePageLines =
	(
		/** whether this person may, and on which machine: a session's owner, on their own */
		may: (session: string, caller: string) => Effect.Effect<Leave>,
		reach: ReachLine,
		handOn: (
			machine: string,
			headers: PageLine["headers"],
			request: HttpServerRequest,
		) => Effect.Effect<HttpServerResponse.HttpServerResponse>,
	) =>
	({ session, persons, headers, onData }: PageLine, request: HttpServerRequest) =>
		Effect.gen(function* () {
			const caller = Option.getOrUndefined(Headers.get(request.headers, ACTOR_HEADER))
			if (caller === undefined) {
				return refused(401, "Signed out")
			}
			if (Option.isSome(Headers.get(request.headers, AGENT_HEADER))) {
				return refused(403, persons)
			}
			const theirs = may(session, caller)
			const leave = yield* onData ? onItsLine(theirs, reach) : theirs
			return leave.ok
				? yield* handOn(
						leave.machine,
						{ ...headers, ...holderHeaders({ _tag: "Owner", session, person: caller }) },
						request,
					)
				: refused(leave.status, leave.error)
		})
