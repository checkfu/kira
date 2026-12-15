import { isOver } from "@kira/board/CodeSessions"
import type { CodeSessionListed } from "@kira/board/CodeSessions"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { codeSessionsOf } from "./Code.ts"
import { SHOWN, standingOf } from "./CodeRows.ts"
import { SendCode } from "./CodeRun.ts"
import {
	CodeGet,
	EditCode,
	failureText,
	GetMe,
	liveProjectsOf,
	Projects,
	TeamCodeSessions,
} from "./Kira.ts"
import { OpenTab } from "./OpenTab.ts"
import { CODE_ACTS, CodeAct, onPageActAsked } from "./PageActs.ts"
import { AppRoute } from "./routes.ts"
import { pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

// Code's keys, on every page of Code: the next session, the one that needs you, and what to do with
// the one that is open. The rows are PageActs.ts's. It draws nothing.

/**
 * The reader's own sessions in the order the sidebar lists them: the live ones in no project, then
 * by project, then those that ended and wait for a look.
 */
export const inSidebarOrder = (
	sessions: ReadonlyArray<CodeSessionListed>,
	projects: ReadonlyArray<{ readonly id: string }>,
	me: string | undefined,
): ReadonlyArray<CodeSessionListed> => {
	const mine = sessions.filter((session) => session.owner === me && !session.archived)
	const live = mine.filter((session) => !isOver(session.life))
	return [
		...live.filter((session) => !projects.some((project) => project.id === session.project)),
		...projects.flatMap((project) => live.filter((session) => session.project === project.id)),
		...mine.filter((session) => isOver(session.life) && !session.reviewed),
	]
}

/** The one `by` places after the open one, round at the ends; the first, or the last, with none open. */
export const stepped = <A extends { readonly id: string }>(
	list: ReadonlyArray<A>,
	open: string | null,
	by: 1 | -1,
): A | undefined => {
	const at = list.findIndex((each) => each.id === open)
	return at === -1 ? list.at(by === 1 ? 0 : -1) : list[(at + by + list.length) % list.length]
}

/** The next one after the open one that `wanted` picks, the open one itself last of all. */
export const nextWanted = <A extends { readonly id: string }>(
	list: ReadonlyArray<A>,
	open: string | null,
	wanted: (each: A) => boolean,
): A | undefined => {
	const at = list.findIndex((each) => each.id === open)
	return [...list.slice(at + 1), ...list.slice(0, at + 1)].find(wanted)
}

const CodeKeysMessage = UiSchema.TaggedEnum({
	Pressed: { act: CodeAct },
	/** chosen in Search, where an act that comes to nothing says so */
	Asked: { act: CodeAct },
	Navigated: {},
	/** what an act came to: nothing to say, its words once done, or why it was not */
	Settled: { done: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
})

const CodeKeysShown = Html.component({
	name: "CodeKeys",
	model: Schema.Struct({}),
	/** the session whose page, or whose changes, is open */
	props: Schema.Struct({ session: Schema.NullOr(Schema.String) }),
	message: CodeKeysMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		sessions: { query: TeamCodeSessions, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		open: {
			query: CodeGet,
			args: ({ props }) => (props.session === null ? undefined : { id: props.session }),
		},
	},
}).make({
	init: () => ({}),
	subscriptions: () => [
		pageKeys(
			CODE_ACTS.map(({ id, press }) => ({
				...press,
				message: CodeKeysMessage.Pressed({ act: id }),
			})),
		),
		onPageActAsked((asked) =>
			asked._tag === "Code" ? CodeKeysMessage.Asked({ act: asked.act }) : undefined,
		),
	],
	update: ($, message) => {
		const go = (route: typeof AppRoute.Type) =>
			$.run(Router.push(AppRoute, route).pipe(Command.as(CodeKeysMessage.Navigated())))
		const opens = (session: CodeSessionListed | undefined, none: string) =>
			session === undefined
				? says(none)
				: session.id === $.props.session
					? $.model
					: go(AppRoute.CodeSession({ params: { id: session.id } }))
		const says = (title: string, variant: "neutral" | "danger" = "neutral") =>
			$.send(ToastProvider, showToast({ id: "code:key", title, variant }))
		const me = Option.getOrUndefined(AsyncResult.value($.queries.me))?.email
		const listed = () =>
			inSidebarOrder(codeSessionsOf($.queries.sessions), liveProjectsOf($.queries.projects), me)
		const edit = (id: string, field: "reviewed" | "archived", to: boolean, done: string) =>
			$.run(
				EditCode.make({ id, field, was: !to, to }).pipe(
					Command.match({
						onSuccess: () => CodeKeysMessage.Settled({ done, reason: null }),
						onFailure: (failure) =>
							CodeKeysMessage.Settled({ done: null, reason: failureText(failure) }),
					}),
				),
			)
		/** one of the acts on the open session, which is there; its owner alone changes it */
		const onOpen = (act: "stop" | "reviewed" | "changes" | "pull" | "archive", asked: boolean) => {
			const detail = Option.getOrUndefined(AsyncResult.value($.queries.open))
			if (detail === undefined) {
				return $.model
			}
			const { session, pullRequests } = detail
			if (act === "changes") {
				return go(AppRoute.CodeChanges({ params: { id: session.id } }))
			}
			if (act === "pull") {
				const [pull] = pullRequests
				return pull === undefined
					? says("This session has no pull request.")
					: $.run(Command.asNoop(OpenTab.make({ href: pull.url })))
			}
			const status = SHOWN[standingOf(session)].status
			if (act === "stop") {
				return session.owner === me && (status === "running" || status === "waiting")
					? $.run(
							SendCode.make({ id: session.id, text: null }).pipe(
								Command.match({
									onSuccess: () => CodeKeysMessage.Settled({ done: null, reason: null }),
									onFailure: (reason: string) => CodeKeysMessage.Settled({ done: null, reason }),
								}),
							),
						)
					: // Escape twice says nothing where there is nothing to stop: it is pressed for other things too
						asked
						? says("Nothing of yours is running here.")
						: $.model
			}
			if (session.owner !== me) {
				return says("Only its owner can change this session.")
			}
			if (act === "archive") {
				return session.archived
					? says("This session is archived.")
					: edit(session.id, "archived", true, "Session archived")
			}
			return isOver(session.life)
				? edit(
						session.id,
						"reviewed",
						!session.reviewed,
						session.reviewed ? "Not reviewed" : "Marked reviewed",
					)
				: says("A session is reviewed once it has ended.")
		}
		const does = (act: CodeAct, asked: boolean) => {
			switch (act) {
				case "new":
					return go(AppRoute.Code())
				case "next":
					return opens(stepped(listed(), $.props.session, 1), "You have no sessions.")
				case "previous":
					return opens(stepped(listed(), $.props.session, -1), "You have no sessions.")
				case "needs":
					return opens(
						nextWanted(
							listed(),
							$.props.session,
							(session) => SHOWN[standingOf(session)].status === "waiting",
						),
						"No session needs you.",
					)
				default:
					return onOpen(act, asked)
			}
		}
		return CodeKeysMessage.match(message, {
			Pressed: ({ act }) => does(act, false),
			Asked: ({ act }) => does(act, true),
			Navigated: () => $.model,
			Settled: ({ done, reason }) =>
				reason !== null ? says(reason, "danger") : done !== null ? says(done) : $.model,
		})
	},
	view: (h) => h.span.attrs({ hidden: "" }),
})

/** Code's keys, with what opens a pull request beside the page. */
export const CodeKeys = CodeKeysShown.pipe(Component.provide(OpenTab.layer))
