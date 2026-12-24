import { Effect, Schema, Semaphore } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import type { Html } from "effect/ui/html"
import { Leeway, LEEWAY_WORDS, LeewayWhileGoing } from "@kira/board/CodeSessions"
import type { AgentOptions } from "@kira/board/MachineWords"
import { AppCommand } from "./AppCommand.ts"
import { call } from "./CodeRun.ts"
import { Kept } from "./Kept.ts"
import type { KeptValue } from "./Kept.ts"
import { CodeGet, CodeSessions, TeamCodeSessions } from "./Kira.ts"
import { outliving } from "./kira/Outliving.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"

// How much a session on the host may do by itself: one choice of four, made as it starts and changed
// from its page. The last one a person started with is where their next start stands, in this browser.

const LEEWAY: KeptValue<Leeway, Leeway> = {
	key: "code-leeway",
	where: "browser",
	as: Leeway,
	otherwise: "works",
}

/** Reads what this person last started a session with, or doing the work when they never chose. */
export class ReadLeeway extends AppCommand.Service<ReadLeeway>()("code/ReadLeeway", {
	args: {},
	success: Leeway,
}) {
	static readonly layer = this.toLayer(
		Effect.map(Effect.service(Kept), (kept) => () => kept.read(LEEWAY)),
	)
}

/** Keeps it for this person's next start. */
export class KeepLeeway extends AppCommand.Service<KeepLeeway>()("code/KeepLeeway", {
	args: { leeway: Leeway },
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(kept) =>
				({ leeway }) =>
					kept.keep(LEEWAY, leeway),
		),
	)
}

/**
 * Picks on their way, one at a time in the order they were made: sent side by side, an earlier one
 * could land last, and the session would do more than its person last allowed. Each goes on though
 * its page is left. A pick shows at once, so picking what stood before it is a pick as well.
 */
export const picked = Effect.map(
	Effect.all([Effect.service(HttpClient.HttpClient), Semaphore.make(1)]),
	([http, line]) =>
		(path: string, body: unknown) =>
			outliving(
				line.withPermits(1)(
					call(
						http,
						HttpClientRequest.post(path).pipe(HttpClientRequest.bodyJsonUnsafe(body)),
						Schema.Unknown,
					),
				),
				Effect.void,
			).pipe(Effect.asVoid),
)

/** A session's owner says how much it may do by itself, from its next turn on. */
export class MoveLeeway extends AppCommand.Service<MoveLeeway>()("kira/MoveLeeway", {
	args: { id: Schema.String, to: LeewayWhileGoing },
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	optimistic: ({ id, to }) => [
		CodeGet.patch({ id }, (held) => ({ ...held, session: { ...held.session, nextLeeway: to } })),
	],
	invalidates: () => [CodeSessions, TeamCodeSessions, CodeGet],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			picked,
			(send) =>
				({ id, to }) =>
					send(`/api/code/sessions/${id}/leeway`, { to }),
		),
	)
}

/** The owner of a session on their machine picks one of its agent's own ways of working. */
export class PickAgentMode extends AppCommand.Service<PickAgentMode>()("kira/PickAgentMode", {
	args: { id: Schema.String, mode: Schema.String },
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	optimistic: ({ id, mode }) => [
		CodeGet.patch({ id }, (held) => {
			const options = held.agentOptions
			const modes = options?.modes ?? undefined
			return options === undefined || options === null || modes === undefined
				? held
				: { ...held, agentOptions: { ...options, modes: { ...modes, current: mode } } }
		}),
	],
	invalidates: () => [CodeGet],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			picked,
			(send) =>
				({ id, mode }) =>
					send(`/api/code/sessions/${id}/mode`, { mode }),
		),
	)
}

const TITLE = "What it may do by itself"

interface Way {
	readonly value: string
	readonly label: string
	readonly description?: string
}

/** One choice of how a session works, as a menu whose button says what is picked. */
const WayMenu = <M>(
	h: Html.H<M>,
	options: {
		readonly label: string
		readonly value: string
		readonly ways: ReadonlyArray<Way>
		readonly disabled?: boolean
		readonly onPick: (value: string) => M | undefined
	},
) =>
	Menu(h, {
		key: "leeway",
		props: {
			label: options.label,
			title: TITLE,
			emphasis: "ghost",
			size: "sm",
			closeOnPick: true,
			disabled: options.disabled === true,
			entries: [
				{
					_tag: "Radio",
					group: "leeway",
					label: TITLE,
					value: options.value,
					options: options.ways,
				},
			],
		},
		onEmit: only({ RequestedPickRadio: ({ value }) => options.onPick(value) }),
	})

/** How much a session on the host may do by itself. */
export const LeewayMenu = <M, A extends Leeway>(
	h: Html.H<M>,
	options: {
		readonly value: A
		/** what can be picked, in the order it is shown */
		readonly offers: ReadonlyArray<A>
		/** it was picked while a turn runs, so it holds once that one is over */
		readonly later: boolean
		readonly onPick: (leeway: A) => M
	},
) =>
	WayMenu(h, {
		label: `${LEEWAY_WORDS[options.value].label}${options.later ? ", after this turn" : ""}`,
		value: options.value,
		ways: options.offers.map((value) => ({
			value,
			label: LEEWAY_WORDS[value].label,
			description: LEEWAY_WORDS[value].means,
		})),
		onPick: (value) => {
			const picked = options.offers.find((each) => each === value)
			return picked === undefined ? undefined : options.onPick(picked)
		},
	})

/** How an agent on a machine works: its own ways, by its own names. */
export const AgentModeMenu = <M>(
	h: Html.H<M>,
	options: {
		readonly modes: NonNullable<AgentOptions["modes"]>
		/** its machine is away, so nothing can be changed there */
		readonly away: boolean
		readonly onPick: (mode: string) => M
	},
) => {
	const { current, offered } = options.modes
	return WayMenu(h, {
		label: offered.find((each) => each.id === current)?.name ?? current,
		value: current,
		disabled: options.away,
		ways: offered.map(({ id, name, description }) => ({
			value: id,
			label: name,
			...(description === undefined ? {} : { description }),
		})),
		onPick: options.onPick,
	})
}
