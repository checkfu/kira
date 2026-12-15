import { Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Subscription, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html, HtmlHead } from "effect/ui/html"
import type { CodeSessionListed } from "@kira/board/CodeSessions"
import { SHOWN, standingOf } from "./CodeRows.ts"
import { CodeListed, NotifySettingsOf, PlaySessionSound } from "./Kira.ts"
import type { WorkspaceStatus } from "./ui/uicontext/components/WorkspaceList.ts"

// The browser's tab says how the reader's own coding sessions stand, whatever page is open: one
// mark in its title and on its icon while any needs them, another while any works. A sound, once
// they turn it on, says when one comes to rest or asks.

/** The newest of the reader's own sessions the tab looks at: one page, read again as the lists are. */
const LOOKED_AT = 100

/** What the tab says: a session needs its reader, else one works, else nothing. */
export type TabMark = "needs_you" | "working" | "none"

/** The mark a session's row carries: how it stands, as every list says it. */
const statusOf = (session: CodeSessionListed) => SHOWN[standingOf(session)].status

/** What the tab says of these sessions, all the reader's own. */
export const markOf = (sessions: ReadonlyArray<CodeSessionListed>): TabMark => {
	const statuses = new Set(sessions.map(statusOf))
	return statuses.has("waiting") ? "needs_you" : statuses.has("running") ? "working" : "none"
}

/**
 * What a row's mark calls its reader for: to answer, or because the session came to rest. A session
 * that rests, then sleeps or ends, calls once. One its person stopped does not call them.
 */
const callOf = (status: WorkspaceStatus): "asks" | "rests" | null => {
	switch (status) {
		case "waiting": {
			return "asks"
		}
		case "rested":
		case "done":
		case "failed": {
			return "rests"
		}
		default: {
			return null
		}
	}
}

/** Every session that calls its reader now, with what for. */
export const callsOf = (sessions: ReadonlyArray<CodeSessionListed>): ReadonlyArray<string> =>
	sessions.flatMap((session) => {
		const call = callOf(statusOf(session))
		return call === null ? [] : [`${session.id}:${call}`]
	})

const TITLE_MARKS = { needs_you: "● ", working: "○ ", none: "" } as const

/** The icon's corner: a filled amber dot for what needs the reader, a blue ring for work going on. */
const CORNERS = {
	needs_you: '<circle cx="24" cy="8" r="7" fill="#f59e0b" stroke="#fff" stroke-width="2"/>',
	working: '<circle cx="24" cy="8" r="5" fill="#fff" stroke="#2563eb" stroke-width="4"/>',
	none: "",
} as const

/** The tab's icon with its mark. Its colors are its own: a tab strip is not in the app's theme. */
export const tabIcon = (mark: TabMark): string =>
	`data:image/svg+xml,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#18181b"/><path d="M11 8v16M21 8 11.5 17M15 14l6.5 10" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>${CORNERS[mark]}</svg>`,
	)}`

const SessionsMarkMessage = UiSchema.TaggedEnum({
	/** which sessions call the reader, each time that changes */
	Called: { calls: Schema.Array(Schema.String) },
	Played: {},
})

const MarkOwner = Html.component({
	name: "SessionsMark",
	model: Schema.Struct({
		/** what called the reader when last looked; null until the sessions first load */
		heard: Schema.NullOr(Schema.Array(Schema.String)),
	}),
	message: SessionsMarkMessage,
	queries: {
		sessions: { query: CodeListed, args: () => ({ filter: {}, take: LOOKED_AT }) },
		notify: { query: NotifySettingsOf, args: () => ({}) },
	},
}).make({
	init: () => ({ heard: null }),
	update: ($, message) =>
		SessionsMarkMessage.match(message, {
			Called: ({ calls }) => {
				const { heard } = $.model
				const next = $.evolve({ heard: calls })
				const on = Option.getOrUndefined(AsyncResult.value($.queries.notify))?.sound === true
				// what already called when the tab opened is not news
				return on && heard !== null && calls.some((call) => !heard.includes(call))
					? next.run(PlaySessionSound.make({}).pipe(Command.as(SessionsMarkMessage.Played())))
					: next
			},
			Played: () => $.model,
		}),
	subscriptions: ($) => {
		const sessions = Option.getOrUndefined(AsyncResult.value($.queries.sessions))?.entries
		return [
			sessions !== undefined &&
				Subscription.make("session-calls", callsOf(sessions).join(" "), (calls: string) =>
					Stream.make(SessionsMarkMessage.Called({ calls: calls === "" ? [] : calls.split(" ") })),
				),
		]
	},
	head: ({ queries }) => {
		const mark = markOf(Option.getOrUndefined(AsyncResult.value(queries.sessions))?.entries ?? [])
		return [
			Head.titleTemplate((title) => `${TITLE_MARKS[mark]}${title}`),
			HtmlHead.link({ rel: "icon", type: "image/svg+xml", href: tabIcon(mark), key: "icon" }),
		]
	},
	parts: () => null,
})

/** Marks the tab for everything inside it. It draws nothing of its own. */
export const SessionsMark = <M, C extends View.Content<M, unknown>>(
	h: Html.H<M>,
	options: { readonly key?: string; readonly view: () => C },
) =>
	MarkOwner(h, {
		...(options.key === undefined ? {} : { key: options.key }),
		view: () => options.view(),
	})
