import { AgentId } from "@kira/board/Agents"
import type { Agent } from "@kira/board/Agents"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Agents, DisconnectAgent, failureText, GetMe, People, peopleOf, SetAgent } from "./Kira.ts"
import { text } from "./text.stylex.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { Avatar } from "./ui/uicontext/components/Glyph.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { Switch } from "./ui/uicontext/components/Switch.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// The apps a person has connected as agents: each with who it acts for and when it was
// connected, and its person's choices about it. Pause refuses its calls and keeps its
// sign-in; disconnect ends it. Only its person changes any of them, and never an agent.

const ConnectedAgentsMessage = UiSchema.TaggedEnum({
	ClickedDisconnect: { agentId: Schema.String },
	CanceledDisconnect: {},
	ConfirmedDisconnect: {},
	ClickedChoice: {
		agentId: Schema.String,
		choice: Schema.Literals(["paused", "mayWrite", "trusted", "mayStartCode"]),
		to: Schema.Boolean,
	},
	Settled: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 12 },
	card: {
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		backgroundColor: color.panel,
	},
	agent: {
		display: "flex",
		flexDirection: "column",
		gap: 10,
		boxSizing: "border-box",
		paddingBlock: 12,
		paddingInline: 14,
		borderBlockStartWidth: { default: 1, ":first-child": 0 },
		borderBlockStartStyle: "solid",
		borderBlockStartColor: color.line,
	},
	head: { display: "flex", alignItems: "center", gap: 12, minWidth: 0 },
	switches: { display: "flex", flexWrap: "wrap", columnGap: 24, rowGap: 6, paddingInlineStart: 36 },
	note: { fontSize: text.base, color: color.muted, paddingInlineStart: 36 },
	words: { flexGrow: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 },
	label: { fontSize: text.base, fontWeight: 500, color: color.fg },
	hint: {
		fontSize: text.base,
		color: color.muted,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	empty: { margin: 0, padding: 16, fontSize: text.base, color: color.muted, lineHeight: 1.5 },
})

const day = (at: number) => new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" })

/** A person's connected agents, with pause, write, trust and disconnect for each. */
export const ConnectedAgents = Html.component({
	name: "ConnectedAgents",
	reads: { locale: localeSource },
	model: Schema.Struct({
		/** the agent Disconnect was pressed for, until it is confirmed */
		disconnecting: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: ConnectedAgentsMessage,
	queries: {
		agents: { query: Agents, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ disconnecting: null, error: null }),
	update: ($, message) => {
		const settled = Command.match({
			onSuccess: () => ConnectedAgentsMessage.Settled({ reason: null }),
			onFailure: (failure: Parameters<typeof failureText>[0]) =>
				ConnectedAgentsMessage.Settled({ reason: failureText(failure) }),
		})
		return ConnectedAgentsMessage.match(message, {
			ClickedDisconnect: ({ agentId }) => $.evolve({ disconnecting: agentId, error: null }),
			CanceledDisconnect: () => $.evolve({ disconnecting: null }),
			ConfirmedDisconnect: () =>
				$.model.disconnecting === null
					? $.model
					: $.evolve({ disconnecting: null }).run(
							DisconnectAgent.make({ id: $.model.disconnecting }).pipe(settled),
						),
			ClickedChoice: ({ agentId, choice, to }) =>
				$.evolve({ error: null }).run(
					SetAgent.make({ id: AgentId.make(agentId), choice, to }).pipe(settled),
				),
			Settled: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	view: (h, model) => {
		const people = peopleOf(h.queries.people)
		const nameOf = (email: string) => people.find((p) => p.email === email)?.name ?? email
		const agents: ReadonlyArray<Agent> = Option.getOrElse(
			AsyncResult.value(h.queries.agents),
			() => [],
		).filter((agent) => agent.connected)
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email
		const choice = (
			agent: Agent,
			which: "paused" | "mayWrite" | "trusted" | "mayStartCode",
			label: string,
		) =>
			Switch(h, {
				key: `${agent.id}:${which}`,
				size: "sm",
				checked: agent[which],
				label,
				onToggle: (to) =>
					ConnectedAgentsMessage.ClickedChoice({ agentId: agent.id, choice: which, to }),
			})
		return h.div.attrs(sx(styles.root)).children(
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
			h.div.attrs(sx(styles.card)).children(
				agents.length === 0
					? h.p
							.attrs(sx(styles.empty))
							.children(
								"No agents yet. Add Kira's MCP server to your agent (Settings has its address); its first call opens a page to sign in and allow it.",
							)
					: agents.map((agent) =>
							h.div
								.key(agent.id)
								.attrs({ role: "group", "aria-label": agent.client, ...sx(styles.agent) })
								.children(
									h.div.attrs(sx(styles.head)).children(
										Avatar(h, { id: agent.id, name: agent.client, agent: true }, 24),
										h.div
											.attrs(sx(styles.words))
											.children(
												h.span.attrs(sx(styles.label)).children(agent.client),
												h.span
													.attrs(sx(styles.hint))
													.children(
														`Acts for ${nameOf(agent.owner)} · connected ${day(agent.connectedAt)}${agent.paused ? " · paused: its calls are refused" : ""}`,
													),
											),
										Button(h, { size: "sm", emphasis: "outline" })
											.on("click", ConnectedAgentsMessage.ClickedDisconnect({ agentId: agent.id }))
											.children("Disconnect"),
									),
									h.div.attrs(sx(styles.switches)).children(
										choice(agent, "paused", "Pause"),
										choice(agent, "mayWrite", "Let it change things"),
										choice(agent, "trusted", "Trust"),
										// it starts your own coding tool on your machine: yours alone to allow
										agent.owner === me &&
											choice(agent, "mayStartCode", "Start coding sessions without asking"),
									),
									// a start still waits while the agent is untrusted: say so, or the switch looks broken
									agent.owner === me &&
										agent.mayStartCode &&
										!agent.trusted &&
										h.p
											.attrs(sx(styles.note))
											.children(
												"A start still waits for your yes while this agent isn't trusted, and past ten starts in a day.",
											),
								),
						),
			),
			ConfirmDialog(h, {
				key: "disconnect-agent",
				open: model.disconnecting !== null,
				title: `Disconnect ${agents.find((agent) => agent.id === model.disconnecting)?.client ?? "this agent"}?`,
				description:
					"It can't call Kira again until it is connected anew, and the tasks delegated to it are left without a delegate. Each change can be put back from history.",
				confirmLabel: "Disconnect",
				onCancel: ConnectedAgentsMessage.CanceledDisconnect(),
				onConfirm: ConnectedAgentsMessage.ConfirmedDisconnect(),
			}),
		)
	},
})
