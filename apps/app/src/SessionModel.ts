import { Effect, Schema } from "effect"
import type { Html } from "effect/ui/html"
import type { AgentOption } from "@kira/board/MachineWords"
import type { SettingChanged, settingsIn } from "@kira/board/SettingChanged"
import { AppCommand } from "./AppCommand.ts"
import { modelChoices, modelLabel } from "./Code.ts"
import type { Turn } from "./CodeRun.ts"
import { CodeGet, CodeSessions, TeamCodeSessions } from "./Kira.ts"
import { picked } from "./SessionLeeway.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"

// The model a session runs on, and how hard it thinks, changed while it goes. On the host kira knows
// the models; on a person's machine the agent says what can be set, by its own names.

/** A session's owner has it run on another model, from its next turn on. */
export class MoveModel extends AppCommand.Service<MoveModel>()("kira/MoveModel", {
	args: { id: Schema.String, model: Schema.String },
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	optimistic: ({ id, model }) => [
		CodeGet.patch({ id }, (held) => ({
			...held,
			session: { ...held.session, nextModel: model === held.session.model ? null : model },
		})),
	],
	invalidates: () => [CodeSessions, TeamCodeSessions, CodeGet],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			picked,
			(send) =>
				({ id, model }) =>
					send(`/api/code/sessions/${id}/model`, { model }),
		),
	)
}

/** The owner of a session on their machine sets one of the things its agent lets them. */
export class PickAgentOption extends AppCommand.Service<PickAgentOption>()("kira/PickAgentOption", {
	args: { id: Schema.String, option: Schema.String, value: Schema.String },
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	optimistic: ({ id, option, value }) => [
		CodeGet.patch({ id }, (held) => {
			const said = held.agentOptions
			return said === undefined || said === null
				? held
				: {
						...held,
						agentOptions: {
							...said,
							options: said.options.map((each) =>
								each.id === option ? { ...each, current: value } : each,
							),
						},
					}
		}),
	],
	invalidates: () => [CodeGet],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			picked,
			(send) =>
				({ id, option, value }) =>
					send(`/api/code/sessions/${id}/option`, { option, value }),
		),
	)
}

/** A session's owner has the older messages of one on the host made shorter. */
export class CompactSession extends AppCommand.Service<CompactSession>()("kira/CompactSession", {
	args: { id: Schema.String },
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	invalidates: () => [CodeGet],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			picked,
			(send) =>
				({ id }) =>
					send(`/api/code/sessions/${id}/compact`, {}),
		),
	)
}

/** What a model picked now goes on from: the host gives it the conversation, and not the agent's calls. */
const READS_ON = "A new model reads the messages, not what was run"

/** The model a session on the host runs on. How hard it thinks is said there, and stays as it started. */
export const ModelMenu = <M>(
	h: Html.H<M>,
	options: {
		readonly model: string
		readonly models: ReadonlyArray<string>
		/** it was picked while a turn runs, so it holds once that one is over */
		readonly later: boolean
		readonly effort: string | null
		readonly onPick: (model: string) => M
	},
) =>
	Menu(h, {
		key: "model",
		props: {
			label: `${modelLabel(options.model)}${options.later ? ", after this turn" : ""}`,
			title: "The model it runs on",
			emphasis: "ghost",
			size: "sm",
			closeOnPick: true,
			entries: [
				{
					_tag: "Radio",
					group: "model",
					label: "Model",
					value: options.model,
					options: modelChoices(options.models).map(({ id, name }) => ({ value: id, label: name })),
				},
				{ _tag: "Separator" },
				{ _tag: "Label", label: READS_ON },
				...(options.effort === null
					? []
					: [{ _tag: "Label" as const, label: `Effort: ${options.effort}, set when it started` }]),
			],
		},
		onEmit: only({ RequestedPickRadio: ({ value }) => options.onPick(value) }),
	})

/** How an option stands, in the agent's words. */
const standsAt = ({ choices, current }: AgentOption) =>
	choices.find((each) => each.id === current)?.name ?? current

/** What an agent on a machine lets its person set: its model and how hard it thinks, by its own names. */
export const AgentOptionsMenu = <M>(
	h: Html.H<M>,
	said: {
		readonly options: ReadonlyArray<AgentOption>
		/** its machine is away, so nothing can be changed there */
		readonly away: boolean
		readonly onPick: (option: string, value: string) => M
	},
) => {
	const main = said.options.filter(({ kind }) => kind !== "other")
	return (
		said.options.some(({ choices }) => choices.length > 1) &&
		Menu(h, {
			key: "agent-options",
			props: {
				label: main.length === 0 ? "Options" : main.map(standsAt).join(" · "),
				title: "Its model, and what else it lets you set",
				emphasis: "ghost",
				size: "sm",
				closeOnPick: true,
				disabled: said.away,
				entries: said.options.map((option) => ({
					_tag: "Radio" as const,
					group: option.id,
					label: option.name,
					value: option.current,
					options: option.choices.map(({ id, name, description }) => ({
						value: id,
						label: name,
						...(description === undefined ? {} : { description }),
					})),
				})),
			},
			onEmit: only({ RequestedPickRadio: ({ group, value }) => said.onPick(group, value) }),
		})
	)
}

/** One change, as the conversation says it. */
export const settingWords = (set: SettingChanged): string => {
	switch (set._tag) {
		case "Model":
			return `Model changed to ${modelLabel(set.model)}. It has read the messages above, not what was run.`
		case "ModelRefused":
			return `The agent service did not take ${modelLabel(set.model)}, so the session goes on with the model it had.`
		case "Option":
			return `${set.name} changed to ${set.to}.`
		case "Compacted":
			return "Conversation compacted. The agent now reads a summary of the older messages above."
	}
}

type Line = ReturnType<typeof settingsIn>[number]
type Timed = Pick<Turn, "id" | "startedAt" | "endedAt">

/** Whether a turn was over at `at`. */
const overBy = ({ endedAt }: Pick<Turn, "endedAt">, at: number) =>
	endedAt !== null && Date.parse(endedAt) <= at

/**
 * The turn each change shows under. The host takes a model only between turns, so it goes after the
 * last one that was over; an agent on a machine is set in the middle of one too.
 */
export const settingsUnder = (
	turns: ReadonlyArray<Timed>,
	lines: ReadonlyArray<Line>,
): ReadonlyMap<string, ReadonlyArray<Line>> => {
	const under = new Map<string, ReadonlyArray<Line>>()
	for (const line of lines) {
		const turn = turns.findLast((each) =>
			line.set._tag === "Option" ? Date.parse(each.startedAt) <= line.at : overBy(each, line.at),
		)
		if (turn !== undefined) {
			under.set(turn.id, [...(under.get(turn.id) ?? []), line])
		}
	}
	return under
}

/** The model a turn on the host ran on: the session's `now`, unless it was moved to that after the turn. */
export const modelsOfTurns =
	(lines: ReadonlyArray<Line>) =>
	(turn: Pick<Turn, "endedAt">, now: string | null): string | null => {
		for (const { set, at } of lines) {
			if (set._tag === "Model" && overBy(turn, at)) {
				return set.from
			}
		}
		return now
	}
