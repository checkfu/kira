import { lookingOf, lookingSource, lookingWords } from "./Looking.ts"
import { ago } from "./Dates.ts"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { SentFiles } from "@kira/board/SentWith"
import type { SentFile } from "@kira/board/SentWith"
import * as stylex from "@stylexjs/stylex"
import { Effect, Layer, Option, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { AsyncResult } from "effect/reactivity"
import { ArrangeChange, Arranged } from "@kira/board/MachineArranging"
import {
	Leeway,
	pushesTo,
	runIn,
	secretsFrom,
	SENT_TO_HOST,
	startsWith,
} from "@kira/board/CodeSessions"
import type { CodeSession } from "@kira/board/CodeSessions"
import { askedIn, filesNamed, folderNamed, localNames, wordsNamed } from "./CodeNames.ts"
import { FolderOf, FoundIn } from "./SavedFiles.ts"
import { repoName, vaultsOf, workRoot } from "@kira/board/Projects"
import { fileQuery } from "@kira/board/MachineWords"
import { HELPERS_MOST } from "@kira/board/CodeStarts"
import { CodeEffort } from "@kira/board/SpendLimits"
import { modelLabel, StartCode } from "./Code.ts"
import { ConversationPicker } from "./ConversationPicker.ts"
import { StartFromPicker } from "./StartFromPicker.ts"
import { startFromOf } from "./StartFromText.ts"
import type { StartFromRead } from "./StartFromText.ts"
import { CodeModels, FolderNames, HostCode } from "./CodeRun.ts"
import { KeepLeeway, LeewayMenu, ReadLeeway } from "./SessionLeeway.ts"
import { hasAgentService, ModelKeysOf } from "./ModelKeys.ts"
import { ConnectMachineLink } from "./CodeConnect.ts"
import { AppRoute, codeMachinesHref } from "./routes.ts"
import { HoldForNewSession, NotGiven } from "./CodeStartFiles.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import {
	CodeProjects,
	CodeSessions,
	ConnectionsOf,
	failureText,
	GetMe,
	liveProjectsOf,
	Machines,
	ProjectGet,
	PullsToStart,
} from "./Kira.ts"
import { reposOf } from "@kira/board/ProjectRepos"
import { hostedUse } from "@kira/board/ProjectTools"
import { notOnMachines, serverKey, toolServersIn } from "@kira/board/ToolServers"
import { UPDATE_CONNECTOR } from "@kira/wire/ConnectorInstall"
import { appNameOf } from "@kira/board/Connections"
import type { Connection } from "@kira/board/Connections"
import type { Failure } from "./kira/Client.ts"
import { FAULTS, isPath, PATH_WORDS, cloneFolder } from "./MachineFolder.ts"
import { ArrangeMachine, MachineSetupOf } from "./MachineSetup.ts"

import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Composer } from "./ui/uicontext/components/Composer.ts"
import { KeepDraft, keptDraftLayer } from "./ui/uicontext/components/KeptDraft.ts"
import { keptAs } from "./Drafts.ts"
import { AgentPicker } from "./ui/uicontext/components/AgentPicker.ts"
import { Checkbox } from "./ui/uicontext/components/Checkbox.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

/** What a session on the agent service costs, said beside what it shares: no price, only whose key. */
const SPENDS = "Each session spends model time on this workspace's key."

/** Said wherever something waits on the agents' host and its read failed: one is set up, and did not answer. */
export const HOST_UNREACHED = "The agent service could not be reached"

/** How long a page says its bot or automation was made again on its host. */
export const REMADE_SAID_FOR = 7 * 24 * 60 * 60 * 1000

/**
 * What a bot's or an automation's page says once its host no longer knew it (a host replaced) and
 * kira made it there again, as it does by itself.
 */
export const remadeWords = (at: number, now: number | null): string => {
	const when = ago(at, now)
	// said for its person, who never set up a host: what happened to theirs, and what it means
	return `kira set it up again${when === "" ? "" : ` ${when}`}, because the agent service was replaced. What it did before is still listed here, but a conversation from before may no longer open.`
}

// Starting a session: what to ask, in which project, and where it runs: on the agents' host,
// on a model the workspace's keys can run, or on a machine of your own with a coding tool signed
// in there. With no host set up and no machine online, this says what to do: connect a machine,
// or set up the host.

/** The "Runs on" choice that is no machine. */
const HOST = "host"

type Mine = { readonly id: string; readonly name: string; readonly online: boolean }

/**
 * Where a person said a session runs: nowhere yet (the host when there is one, else their first
 * machine online), the agents' host, or one machine of theirs. One fact: a machine picked is never
 * also the host.
 */
const Where = Schema.Union([
	Schema.TaggedStruct("Unpicked", {}),
	Schema.TaggedStruct("Host", {}),
	Schema.TaggedStruct("Machine", { id: Schema.String }),
])
type Where = typeof Where.Type

/** The machine a session starts on: the one picked while it is online, or your first online one. */
const machineOf = (mine: ReadonlyArray<Mine>, where: Where) =>
	(where._tag === "Machine"
		? mine.find((machine) => machine.online && machine.id === where.id)
		: undefined) ?? mine.find((machine) => machine.online)

/**
 * What a start carries of what it runs on: an agent session of the machine's, with the name its
 * person knows it by, kept on the session from then on.
 */
const agentOf = (runs: Runs, offered: Offered) =>
	({
		agent: runs.id,
		agentName:
			offered._tag === "Agents"
				? (offered.agents.find((each) => each.id === runs.id)?.name ?? runs.id)
				: runs.id,
	}) as const

/** An agent a machine runs, as it keeps it. */
interface OfferedAgent {
	readonly id: string
	readonly name: string
}

/**
 * What a machine offers to start a session on: the agents it keeps. Nothing else: a session on a
 * machine is an agent's, in the chat, and never a tool in a terminal. Until it has told of any it
 * offers none, and says why: its setup is still being read, or it keeps no agent (an older connector).
 */
type Offered =
	| { readonly _tag: "Agents"; readonly agents: ReadonlyArray<OfferedAgent> }
	| { readonly _tag: "None"; readonly why: "reading" | "no_agents" }

export const offeredOn = (setup: AsyncResult.AsyncResult<Arranged, unknown>): Offered => {
	const arranged = Option.getOrUndefined(stillOpen(setup))
	return arranged?._tag === "Stands" && arranged.arrangement.agents.length > 0
		? { _tag: "Agents", agents: arranged.arrangement.agents }
		: {
				_tag: "None",
				// until it has answered; a refusal or an answer with no agent is a machine that offers none
				why: arranged === undefined && !AsyncResult.isFailure(setup) ? "reading" : "no_agents",
			}
}

/** Whether a session on the machine can be given a browser there. */
const givesBrowser = (setup: AsyncResult.AsyncResult<Arranged, unknown>): boolean => {
	const arranged = Option.getOrUndefined(stillOpen(setup))
	return arranged?._tag === "Stands" && arranged.arrangement.browser === true
}

/** What is said when a machine has no agent to start a session on, and what to do about it. */
const noAgentWords = (machine: string, why: "reading" | "no_agents"): string =>
	why === "reading"
		? `Still reading how ${machine} is set up. Try again in a moment.`
		: `${machine} offers no agent to run this: its connector needs an update. ${UPDATE_CONNECTOR}`

/** What a session on a machine starts on: an agent of the machine's, by its id. */
const Runs = Schema.TaggedStruct("Agent", { id: Schema.String })
type Runs = typeof Runs.Type

/** What the picker starts out on: none named, so the machine's first. */
const STARTS_ON: Runs = { _tag: "Agent", id: "" }

/** What a session starts on: the pick where it is offered, or the machine's first agent. */
export const runsOf = (picked: Runs, offered: Offered): Runs => {
	if (offered._tag !== "Agents") {
		return picked
	}
	const chosen = offered.agents.find((each) => each.id === picked.id) ?? offered.agents[0]
	return chosen === undefined ? picked : { _tag: "Agent", id: chosen.id }
}

/** An agent in the picker is told from the host and from a tool by this, so no name can be taken for one. */
const AGENT_PREFIX = "agent:"

/** The picker's agents, the one it names, and its model line, for the agents a machine offers. */
const choicesOf = (offered: Extract<Offered, { _tag: "Agents" }>, runs: Runs) => {
	const name = offered.agents.find((each) => each.id === runs.id)?.name ?? runs.id
	const id = `${AGENT_PREFIX}${runs.id}`
	return {
		agents: offered.agents.map((each) => ({ id: `${AGENT_PREFIX}${each.id}`, name: each.name })),
		models: [{ id, name }],
		harness: id,
	}
}

const styles = stylex.create({
	// its pickers go to a second line where there is no room for them, as on a phone: never under Send
	where: {
		alignItems: "center",
		display: "inline-flex",
		gap: 2,
	},
	tools: {
		display: "inline-flex",
		flexWrap: "wrap",
		// in a narrow box the choices have the whole line, over the clip, the microphone and Send
		flexBasis: { default: "auto", "@container composer (max-width: 420px)": "100%" },
		order: { default: 0, "@container composer (max-width: 420px)": -1 },
		alignItems: "center",
		gap: space.xs,
		minWidth: 0,
	},
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	whyNot: { fontSize: font.sm, color: color.muted, marginInlineStart: space.sm },
	nowhere: { display: "flex", flexDirection: "column", gap: space.md, alignItems: "flex-start" },
	// asked of a workspace's repository on a machine: one question, its two ways, and where
	folderAsk: { display: "flex", flexDirection: "column", gap: space.xs, alignItems: "flex-start" },
	servers: { display: "flex", flexDirection: "column", gap: space.xs, marginBlockStart: space.sm },
	folderPath: { width: "100%", maxInlineSize: 420 },
	shared: { marginBlockStart: space.sm, paddingInline: space.sm, fontSize: font.meta },
	// the line to know is the handle of the rest, so nothing moves from under the pointer as it opens
	sentSummary: {
		cursor: "pointer",
		listStyleType: "none",
		"::-webkit-details-marker": { display: "none" },
	},
	sentMore: {
		whiteSpace: "nowrap",
		textDecorationLine: "underline",
		textUnderlineOffset: 2,
		color: { default: "inherit", ":hover": color.fg },
	},
	sent: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		margin: 0,
		marginBlockStart: space.sm,
		paddingInlineStart: space.lg,
		listStyleType: "disc",
	},
	from: { marginBlockEnd: space.sm, paddingInline: space.sm },
	worksOn: { display: "flex", alignItems: "center", gap: space.xs },
	worksOnWords: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	fromLink: { color: "inherit", textDecorationLine: "underline", textUnderlineOffset: 2 },
})

/** Where a session starts and what runs it, in a composer's tools: the machine, the project, the tool. */
/**
 * How a workspace's repository is had on a machine that keeps no folder for it: cloned for the
 * person where the machine puts clones, or the folder of one they already have there.
 */
const FolderPick = Schema.Union([
	Schema.TaggedStruct("Clone", {}),
	Schema.TaggedStruct("Have", { path: Schema.String }),
])
type FolderPick = typeof FolderPick.Type
const CLONED: FolderPick = { _tag: "Clone" }

/**
 * The workspace a session on a machine asks about: one with a repository, on a machine that says how
 * it is set up and keeps no folder for it that will do. Nothing before the machine has answered.
 */
const askedFolder = (
	project: string | null,
	projects: Parameters<typeof liveProjectsOf>[0],
	setup: AsyncResult.AsyncResult<Arranged, unknown>,
): { readonly id: string; readonly title: string; readonly repo: string } | undefined => {
	const workspace = liveProjectsOf(projects).find((each) => each.id === project)
	const arranged = Option.getOrUndefined(stillOpen(setup))
	return workspace === undefined ||
		workspace.repo === null ||
		arranged?._tag !== "Stands" ||
		arranged.arrangement.folders.some(
			(each) => each.project.id === workspace.id && each.fault === null,
		)
		? undefined
		: { id: workspace.id, title: workspace.title, repo: workspace.repo }
}

/** Those of a session's further repositories the machine has said it keeps no folder of that will do. */
const reposNotOn = (
	repos: ReadonlyArray<string>,
	setup: AsyncResult.AsyncResult<Arranged, unknown>,
): ReadonlyArray<string> => {
	const arranged = Option.getOrUndefined(stillOpen(setup))
	return arranged?._tag === "Stands"
		? repos.filter(
				(repo) =>
					!arranged.arrangement.folders.some(
						(each) => each.project.id === repo && each.fault === null,
					),
			)
		: []
}

/** Whether a machine has said it keeps a folder for the workspace, and one that will do. */
const keepsFolder = (project: string, setup: AsyncResult.AsyncResult<Arranged, unknown>) => {
	const arranged = Option.getOrUndefined(stillOpen(setup))
	return (
		arranged?._tag === "Stands" &&
		arranged.arrangement.folders.some((each) => each.project.id === project && each.fault === null)
	)
}

/** The Where choice a start makes: the agents' host in the cloud, or one of the person's machines. */
const WhereToggle = <M>(
	h: Html.H<M>,
	options: {
		readonly where: Where
		/** the host has something to run a session on */
		readonly cloudReady: boolean
		readonly machines: ReadonlyArray<Mine>
		readonly picked: (machine: string) => M
	},
) => {
	const online = options.machines.filter((machine) => machine.online)
	const local = options.where._tag === "Machine"
	// nothing picked yet reads as the place a session would start: the host where there is one
	const cloud =
		options.where._tag === "Host" || (options.where._tag === "Unpicked" && options.cloudReady)
	const localHint =
		options.machines.length === 0
			? "Connect a machine to run sessions locally."
			: online.length === 0
				? "Your machine is offline."
				: undefined
	// with none of yours at all, the note is the way to connect one, from where the reader is
	// (below); with one that is down, it says so
	const localNote =
		options.machines.length > 0 && online.length === 0 ? "Machine offline" : undefined
	return h.span.attrs(sx(styles.where)).children(
		// one control with one picked: which of the two it runs on is read from its fill, not guessed
		SegmentedControl(h, {
			key: "where",
			label: "Where it runs",
			size: "sm",
			value: cloud ? "cloud" : local ? "local" : null,
			options: [
				{
					value: "cloud",
					label: "Cloud",
					disabled: !options.cloudReady,
					...(options.cloudReady ? {} : { title: "Cloud isn't set up for this workspace yet." }),
				},
				{
					value: "local",
					label: "Local",
					disabled: localHint !== undefined,
					...(localHint === undefined ? {} : { title: localHint }),
				},
			],
			// Cloud is the host; Local is the first of the person's machines that is online. A pick
			// arrives only when it changes, and Local is off while none is online.
			onChange: (value) =>
				value === "local" && online[0] !== undefined
					? options.picked(online[0].id)
					: options.picked(HOST),
		}),
		// the reasons Cloud and Local are off, in view and not only on hover
		!options.cloudReady && h.span.attrs(sx(styles.whyNot)).children("Cloud isn't set up"),
		localNote !== undefined && h.span.attrs(sx(styles.whyNot)).children(localNote),
		// the way to connect one is drawn whether or not it is offered: the panel it opens must
		// outlast the machine it waits for, which is the moment the way to connect goes
		h.span.attrs(sx(options.machines.length === 0 && styles.whyNot)).children(
			ConnectMachineLink(h, {
				key: "connect-machine",
				props: { label: "Connect a machine", offered: options.machines.length === 0 },
			}),
		),
		local &&
			online.length > 1 &&
			Menu(h, {
				key: "machine",
				props: {
					label:
						online.find((m) => options.where._tag === "Machine" && m.id === options.where.id)
							?.name ?? "Machine",
					title: "On",
					emphasis: "ghost",
					size: "sm",
					closeOnPick: true,
					entries: [
						{
							_tag: "Radio",
							group: "machine",
							label: "On",
							value: options.where._tag === "Machine" ? options.where.id : "",
							options: online.map((machine) => ({
								value: machine.id,
								label: machine.name,
								description: "Your machine, on the coding tools signed in there",
							})),
						},
					],
				},
				onEmit: only({
					RequestedPickRadio: ({ value }) => options.picked(value),
				}),
			}),
	)
}

/** What the machine's picker takes: its choices, with the model the agent picks for itself named by the agent. */
export const agentChoices = (offered: Extract<Offered, { _tag: "Agents" }>, runs: Runs) => {
	const { agents, models, harness } = choicesOf(offered, runs)
	return {
		agents,
		// the agent or tool picks its own model on the machine: the button names it
		models,
		value: { harness, model: harness, effort: "default" as const, fast: false },
	}
}

const pickers = <M>(
	h: Html.H<M>,
	options: {
		readonly project: string | null
		/** What its machine offers to start on, and what is picked of it. */
		readonly offered: Offered
		readonly runs: Runs
		readonly picked: (choice: { readonly harness: string; readonly model: string }) => M
		/** The caller's own machines, and which are reachable now. */
		readonly machines: ReadonlyArray<Mine>
		/** Where the person said it runs, as the toggle shows it. */
		readonly where: Where
		/** The machine to run on; null when it runs on the host. */
		readonly machine: Mine | null
		readonly pickedMachine: (machine: string) => M
		/** How much it may do by itself, when it runs on the host. */
		readonly leeway: Leeway
		readonly pickedLeeway: (leeway: Leeway) => M
		/** The models the host can run; none when no host is set up. */
		readonly models: ReadonlyArray<string>
		/** The model picked, when it runs on the host. */
		readonly model: string | null
		/** where it starts from, as a person would type it; null when its project has no repository to start from */
		readonly startFrom: string | null
		readonly pickedStartFrom: (picked: {
			readonly place: string
			readonly fork: boolean | null
		}) => M
	},
) =>
	h.span.attrs(sx(styles.tools)).children(
		// where it runs: Cloud on the workspace's models, Local on a machine of the person's own.
		// Disabled says why: no host set up, or no machine connected.
		WhereToggle(h, {
			where: options.where,
			cloudReady: options.models.length > 0,
			machines: options.machines,
			picked: options.pickedMachine,
		}),
		options.startFrom !== null &&
			options.project !== null &&
			StartFromPicker(h, {
				// another project's or machine's places are another list
				key: `start-from-${options.project}-${options.machine?.id ?? HOST}`,
				props: {
					project: options.project,
					machine: options.machine?.id ?? null,
					place: options.startFrom,
				},
				onEmit: (picked) => options.pickedStartFrom(picked),
			}),
		options.machine === null
			? AgentPicker(h, {
					key: "model",
					// the host gives a model without a level its nearest, and does not say which it has
					models: options.models.map((id) => ({
						id,
						name: modelLabel(id),
						efforts: CodeEffort.literals,
					})),
					value: {
						harness: HOST,
						model: options.model ?? options.models[0] ?? "",
						effort: "default",
						fast: false,
					},
					onChange: (choice) => options.picked(choice),
				})
			: options.offered._tag === "Agents"
				? AgentPicker(h, {
						key: "agent",
						...agentChoices(options.offered, options.runs),
						onChange: (choice) => options.picked(choice),
					})
				: h.span
						.key("agent")
						.attrs(sx(styles.whyNot))
						.children(
							options.offered.why === "reading"
								? `Reading how ${options.machine.name} is set up…`
								: `${options.machine.name} offers no agent: its connector needs an update.`,
						),
		// a machine's agent has ways of its own
		options.machine === null &&
			LeewayMenu(h, {
				value: options.leeway,
				offers: Leeway.literals,
				later: false,
				onPick: options.pickedLeeway,
			}),
	)

/** What a project gives each session it starts: nothing before it is read, or with none picked. */
/** A message a session starts from: its words, and who wrote it and where, as a thread says it. */
export const StartFrom = Schema.Struct({
	id: Schema.String,
	body: Schema.String,
	/** "Bea in # general" */
	words: Schema.String,
	/** where the message is, for a link back to it */
	path: Schema.NullOr(Schema.String),
})
export type StartFrom = typeof StartFrom.Type

/** The issue a session is started from. */
export const StartIssue = Schema.Struct({
	id: Schema.String,
	/** KIR-12 */
	key: Schema.String,
	title: Schema.String,
	/** the issue's page, for a link back to it */
	path: Schema.String,
})
export type StartIssue = typeof StartIssue.Type

/** The session a new one goes on from. */
export const StartAfter = Schema.Struct({
	id: Schema.String,
	title: Schema.String,
	/** the earlier session's page, for a link back to it */
	path: Schema.String,
	/**
	 * What the field starts with, its person's to change: what the earlier one was asked, where it
	 * never did it; empty where it did, since what comes next is not what came before.
	 */
	asked: Schema.String,
	/** the model it ran on; null for the host's first */
	model: Schema.NullOr(Schema.String),
	/** the machine it ran on; null for the host */
	machine: Schema.NullOr(Schema.String),
	/** its open pull request, by number: what is pushed there can go along */
	pull: Schema.NullOr(Schema.Int),
})
export type StartAfter = typeof StartAfter.Type

/** What is said of a pull request from a fork before a session starts on it. */
const FORK_WORDS =
	"This pull request is from a fork, so it is someone else's code: the session gets none of the project's secrets and none of its repository access, and can't push back to it."
/** The same of one kira has not heard of, or whose host did not say. */
const MAYBE_FORK_WORDS =
	"If this pull request is from a fork, or kira can't tell, it is someone else's code: the session reads it with none of the project's secrets and none of its repository access."

const pullTyped = (typed: string) =>
	startFromOf(typed)._tag === "From" && typed.trim().startsWith("#")

/** Whether the pull request it starts from is a fork's; null where kira can't say. */
const forkOf = (
	{ fork, startFrom }: { readonly fork: boolean | null; readonly startFrom: string },
	pulls: AsyncResult.AsyncResult<
		ReadonlyArray<{ readonly number: number; readonly fork: boolean }>,
		unknown
	>,
): boolean | null =>
	fork ??
	Option.getOrElse(stillOpen(pulls), () => []).find(
		({ number }) => `#${number}` === startFrom.trim(),
	)?.fork ??
	null

/** The one thing to know before sending to the host; the rest is behind "What's sent". */
export const READ_BY_ALL = "Everyone in this workspace can read what you ask and what it does."

/** Where it starts from as typed: asked of a project that has a repository, nothing for any other. */
const startsFrom = (
	project: string | null,
	projects: Parameters<typeof liveProjectsOf>[0],
	typed: string,
): StartFromRead =>
	liveProjectsOf(projects).some((each) => each.id === project && each.repo !== null)
		? startFromOf(typed)
		: { _tag: "Nothing" }

/** What a start carries of where it starts from: nothing for its project's own base. */
const startOf = (
	project: string | null,
	projects: Parameters<typeof liveProjectsOf>[0],
	typed: string,
) => {
	const place = startsFrom(project, projects, typed)
	return place._tag === "From" ? { base: place.base } : {}
}

const StartSessionMessage = UiSchema.TaggedEnum({
	PickedProject: { project: Schema.NullOr(Schema.String) },
	PickedAgent: { harness: Schema.String, model: Schema.String },
	PickedMachine: { machine: Schema.String },
	PickedLeeway: { leeway: Leeway },
	/** what this browser kept of the last choice, read as the form opens */
	ReadLeeway: { leeway: Leeway },
	Sent: { text: Schema.String, request: Schema.String, files: Schema.Array(Schema.String) },
	/** the files picked in the composer, by its ids for them, and what they are */
	Attached: {
		ids: Schema.Array(Schema.String),
		added: Schema.Array(
			Schema.Struct({ id: Schema.String, file: Schema.instanceOf(globalThis.File) }),
		),
	},
	/** the files went ahead of the session: its id, its first words and what did not go */
	Held: {
		id: Schema.String,
		/** the machine it begins on; null for the agent service */
		machine: Schema.NullOr(Schema.String),
		text: Schema.String,
		attached: SentFiles,
		failed: Schema.Array(NotGiven),
	},
	/** the files could not be sent at all: why */
	NotHeld: { error: Schema.String },
	Answered: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	/** how the repository is to be had on the machine: cloned for them, or one they have there */
	PickedFolder: { have: Schema.Boolean },
	/** where the one they have is, as typed */
	TypedFolder: { text: Schema.String },
	/** the machine's answer to where the repository is kept: the session starts once it is */
	Arranged: {
		arranged: Arranged,
		id: Schema.NullOr(Schema.String),
		text: Schema.String,
		machine: Schema.String,
		/** the repository it was asked about, where the session has several */
		of: Schema.NullOr(Schema.String),
		/** what the machine is still to be asked before the session starts */
		then: Schema.Array(ArrangeChange),
	},
	/** what is in the box, as it changes */
	Typed: { text: Schema.String },
	/** a file is being named after an "@", by these letters; null once none is */
	NamedFile: { query: Schema.NullOr(Schema.String) },
	/** where it starts from, as typed */
	PickedStartFrom: { place: Schema.String, fork: Schema.NullOr(Schema.Boolean) },
	/** whether a session on a machine is given kira's tools */
	ToggledTools: { on: Schema.Boolean },
	ToggledMayStart: { on: Schema.Boolean },
	/** whether its agent is given a browser on the machine */
	ToggledBrowser: { on: Schema.Boolean },
	/** one of its project's tool servers, given to it or left out */
	ToggledServer: { key: Schema.String, on: Schema.Boolean },
	/** one of its project's other repositories, given to it or left out */
	ToggledRepo: { repo: Schema.String, on: Schema.Boolean },
	/** the issue it was started from is not to be linked */
	LetIssueGo: {},
	/** the words written after Send are kept for the session's box: the page may move there */
	Carried: { id: Schema.String },
})

/** Where the form stands as it opens: where the session it goes on from ran, if that was a machine. */
const ranOn = (after: StartAfter | null): Where =>
	after === null || after.machine === null
		? { _tag: "Unpicked" }
		: { _tag: "Machine", id: after.machine }

/** Whether it would work in the folder of the session it goes on from: on the machine that one ran on. */
const inItsFolder = (after: StartAfter | null, machine: Mine | null | undefined) =>
	after !== null && after.machine !== null && machine?.id === after.machine

/** What goes along from the session it goes on from, and what does not. */
const goesAlong = (after: StartAfter, machine: Mine | null | undefined): string =>
	inItsFolder(after, machine)
		? `The new session is told what was said there and works in the same folder, on the same branch, with every file as it is. The earlier one ends.`
		: `The new session is told what was said there. It works in a folder of its own${
				after.pull === null ? "" : `, begun from pull request #${after.pull}`
			}: anything not pushed stays in the earlier one, which is left as it is.${
				after.pull === null && after.machine !== null
					? " To take its files along, open a pull request from it first."
					: ""
			}`

/** What a start tells the page it is on. */
export const StartSessionEvents = UiSchema.TaggedEnum({
	/** The project was picked; the page holds it, since its other words follow it. */
	PickedProject: { project: Schema.NullOr(Schema.String) },
	/** The board holds the session: its id. */
	Started: { id: Schema.String },
})

/** How a start ended, as this hears it. */
const answered = Command.match({
	onSuccess: ({ id }: { readonly id: string }) => StartSessionMessage.Answered({ id, error: null }),
	onFailure: (failure: typeof Failure.Type) =>
		StartSessionMessage.Answered({ id: null, error: failureText(failure) }),
})

/** Your own machines, and which are reachable now. Only they run your sessions. */
export const mineOf = (queries: {
	readonly me: AsyncResult.AsyncResult<{ readonly email: string }, unknown>
	readonly machines: AsyncResult.AsyncResult<
		ReadonlyArray<Mine & { readonly owner: string }>,
		unknown
	>
}): ReadonlyArray<Mine> => {
	const me = Option.getOrUndefined(stillOpen(queries.me))
	return Option.getOrElse(stillOpen(queries.machines), () => [])
		.filter((machine) => machine.owner === me?.email)
		.map(({ id, name, online }) => ({ id, name, online }))
}

/** The models the host can run; none while unread, or when no host is set up. */
const modelsOf = (models: AsyncResult.AsyncResult<ReadonlyArray<string>, unknown>) =>
	Option.getOrElse(stillOpen(models), (): ReadonlyArray<string> => [])

/** Whether a session runs on the host: it was picked, or nothing was and there is one. */
const hosted = (where: Where, models: ReadonlyArray<string>) =>
	models.length > 0 && where._tag !== "Machine"

/** The host's model a session starts on: the one picked while the host still runs it, or its first. */
const modelOf = (picked: string | null, models: ReadonlyArray<string>): string | undefined =>
	picked !== null && models.includes(picked) ? picked : models[0]

/** The composer a session starts from, or that nothing starts until the agents' host is connected. */
/**
 * Whether the start field has what it draws from: your machines, who you are, and the host's
 * models, read or failed. Until then it draws nothing, and takes no room: a page that lists
 * anything under it waits for this too, so nothing a person is about to press moves down.
 */
export const startDrawn = (queries: {
	readonly machines: AsyncResult.AsyncResult<unknown, unknown>
	readonly me: AsyncResult.AsyncResult<unknown, unknown>
	readonly models: AsyncResult.AsyncResult<unknown, unknown>
}) =>
	AsyncResult.isSuccess(queries.machines) &&
	AsyncResult.isSuccess(queries.me) &&
	!AsyncResult.isInitial(queries.models)

interface Places {
	readonly me: Parameters<typeof mineOf>[0]["me"]
	readonly machines: Parameters<typeof mineOf>[0]["machines"]
	readonly models: AsyncResult.AsyncResult<ReadonlyArray<string>, unknown>
}

/** The machine it would start on: null for the host, undefined for nowhere, or while that is not known. */
const startsOn = (model: { readonly where: Where }, queries: Places): Mine | null | undefined =>
	!startDrawn(queries)
		? undefined
		: hosted(model.where, modelsOf(queries.models))
			? null
			: machineOf(mineOf(queries), model.where)

/** The repository of the project it is filed under. */
const repoOf = (project: string | null, projects: Parameters<typeof liveProjectsOf>[0]) =>
	liveProjectsOf(projects).find((each) => each.id === project)?.repo ?? null

/** The person's last session on the host in a project, whose saved files are the nearest to what the next has. */
const savedBefore = (
	project: string | null,
	queries: {
		readonly projects: Parameters<typeof liveProjectsOf>[0]
		readonly sessions: AsyncResult.AsyncResult<
			ReadonlyArray<Pick<CodeSession, "id" | "project" | "machine" | "life" | "repos">>,
			unknown
		>
	},
) => {
	const repo = repoOf(project, queries.projects)
	const last = Option.getOrElse(stillOpen(queries.sessions), () => []).find(
		(each) => each.project === project && each.machine === null && runIn(each.life) !== null,
	)
	return repo === null || last === undefined
		? undefined
		: { id: last.id, root: workRoot(repo, last) }
}

const projectIn = (detail: AsyncResult.AsyncResult<typeof ProjectGet.success.Type, unknown>) =>
	Option.getOrUndefined(stillOpen(detail))?.project

/** The project's repositories a session may leave out: all but its first. */
const otherRepos = (detail: AsyncResult.AsyncResult<typeof ProjectGet.success.Type, unknown>) => {
	const project = projectIn(detail)
	return project === undefined ? [] : reposOf(project).slice(1)
}

/**
 * The folder the files of a project's first repository are in, for a session given others beside it;
 * null where it is given that one alone.
 */
const firstFolder = (
	after: StartAfter | null,
	model: {
		readonly fork: boolean | null
		readonly startFrom: string
		readonly withoutRepos: ReadonlyArray<string>
	},
	queries: {
		readonly detail: Parameters<typeof otherRepos>[0]
		readonly pulls: Parameters<typeof forkOf>[1]
	},
	machine: Mine,
): string | null => {
	const project = projectIn(queries.detail)
	const [first, ...others] = project === undefined ? [] : reposOf(project)
	return first === undefined ||
		inItsFolder(after, machine) ||
		(pullTyped(model.startFrom) && forkOf(model, queries.pulls) !== false) ||
		others.every(({ repo }) => model.withoutRepos.includes(repo))
		? null
		: first.name
}

/**
 * The project's tool servers a session started here could have, each with why it would not get it as
 * things stand; null where it would. One nobody can give there (a program, in the cloud) is not offered.
 */
const offeredTools = (
	queries: {
		readonly detail: AsyncResult.AsyncResult<typeof ProjectGet.success.Type, unknown>
		readonly connections: AsyncResult.AsyncResult<ReadonlyArray<Connection>, unknown>
	},
	where: "cloud" | "machine",
) => {
	const project = projectIn(queries.detail)
	const connections = Option.getOrElse(
		stillOpen(queries.connections),
		(): ReadonlyArray<Connection> => [],
	)
	return toolServersIn(project?.tool_servers).flatMap((server) => {
		const connection =
			server._tag === "Connection"
				? connections.find(({ id }) => id === server.connection)
				: undefined
		const name =
			server._tag === "Program"
				? server.name
				: connection === undefined
					? undefined
					: appNameOf(connection)
		if (!server.on || name === undefined || project === undefined) {
			return []
		}
		if (where === "machine") {
			return notOnMachines(server, connections) === null
				? [{ key: serverKey(server), name, waits: false }]
				: []
		}
		const use = server._tag === "Program" ? "gone" : hostedUse(project, connection)
		return use === "given" || use === "waiting"
			? [{ key: serverKey(server), name, waits: use === "waiting" }]
			: []
	})
}

export const StartSession = Html.component({
	name: "StartSession",
	props: Schema.Struct({
		/** The project the session is filed under; the page's to hold. */
		project: Schema.NullOr(Schema.String),
		/** The message it starts from, when it does: its words are what is asked first. */
		from: Schema.NullOr(StartFrom),
		/** The session it carries on, when it does: it runs on the host, as that one did, told of it. */
		after: Schema.optional(Schema.NullOr(StartAfter)),
		/** The issue it works on, when it is started from one: linked, unless its person lets it go here. */
		issue: Schema.optional(Schema.NullOr(StartIssue)),
		/** Words the box starts with, for its person to change: never sent by themselves. */
		draft: Schema.optional(Schema.String),
		/** Where it starts from at first, as a person would type it: "#12" for a pull request. */
		startFrom: Schema.optional(Schema.String),
		/**
		 * The page's Getting started says how to get somewhere to run a session, with its link: while
		 * there is nowhere, nothing more is said here (KIR-1379). A machine that is offline still is.
		 */
		toldWhere: Schema.optional(Schema.Boolean),
	}),
	// the pickers' words: kira's, from the shell
	reads: { looking: lookingSource, locale: localeSource },
	model: Schema.Struct({
		/** what a session on a machine starts on; the machine's own offer decides what that is */
		runs: Runs.pipe(Schema.withDecodingDefaultKey(Effect.succeed(STARTS_ON))),
		where: Where,
		/** the host's model picked; null takes its first */
		model: Schema.NullOr(Schema.String),
		/** how much a session on the host may do by itself */
		leeway: Leeway.pipe(Schema.withDecodingDefaultKey(Effect.succeed("works" as const))),
		outcome: Schema.NullOr(Outcome),
		/** what is in the box: written after Send, it goes with the page to the new session */
		typed: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
		/** the files picked in the composer, by its ids for them, until the session starts */
		held: Schema.Array(
			Schema.Struct({ id: Schema.String, file: Schema.instanceOf(globalThis.File) }),
		).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** where it starts from, as typed: a branch, or #12 for a pull request; nothing for its project's base */
		startFrom: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
		/** whether that is a pull request from a fork; null where kira has not heard of it */
		fork: Schema.NullOr(Schema.Boolean).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** the issue it was started from is let go: the session works on none */
		offIssue: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** the files that did not go with its first words, said once it starts */
		notGiven: Schema.Array(NotGiven).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** where the workspace's repository is on the machine, when it is asked: cloned for them, or theirs */
		folder: FolderPick.pipe(Schema.withDecodingDefaultKey(Effect.succeed(CLONED))),
		/** a session on a machine is given kira's tools: it reads kira and comments, on a key of its own */
		tools: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** with those, it may start other sessions (CodeHelpers.ts in the board) */
		mayStart: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** its agent is given a browser, where the machine it starts on has one to give */
		browser: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** the project's tool servers left out of it, by their keys */
		without: Schema.Array(Schema.String).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed([] as ReadonlyArray<string>)),
		),
		/** the project's other repositories left out of it, by their addresses */
		withoutRepos: Schema.Array(Schema.String).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed([] as ReadonlyArray<string>)),
		),
		/** the letters after the "@" being written, for the files it can name; null while none is */
		naming: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
	message: StartSessionMessage,
	events: StartSessionEvents,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		machines: { query: Machines, args: () => ({}) },
		projects: { query: CodeProjects, args: () => ({}) },
		models: { query: CodeModels, args: () => ({}) },
		// what the workspace's keys pay for: said when the host has nothing to run a session on
		keys: { query: ModelKeysOf, args: () => ({}) },
		// the pull request it starts from, where it was not picked from the list that says it is a fork's
		pulls: {
			query: PullsToStart,
			args: ({ props, model }) =>
				props.project !== null && pullTyped(model.startFrom) && model.fork === null
					? { project: props.project }
					: undefined,
		},
		// the project's tool servers, and what each connection among them is
		detail: {
			query: ProjectGet,
			args: ({ props }) => (props.project === null ? undefined : { id: props.project }),
		},
		connections: {
			query: ConnectionsOf,
			args: ({ queries }) =>
				(projectIn(queries.detail)?.tool_servers ?? null) === null ? undefined : {},
		},
		// the tools installed on the machine it starts on, asked of the machine itself
		setup: {
			query: MachineSetupOf,
			args: ({ props, model, queries }) => {
				const machine = startsOn(model, queries)
				return machine === undefined || machine === null ? undefined : { id: machine.id }
			},
		},
		// what "@" offers: the project's files on the machine picked, or as its last session here saved them
		tracked: {
			query: FolderNames,
			restore: false,
			args: ({ props, model, queries }) => {
				const machine = startsOn(model, queries)
				if (
					machine === null ||
					machine === undefined ||
					model.naming === null ||
					repoOf(props.project, queries.projects) === null
				) {
					return undefined
				}
				const query = askedIn(
					firstFolder(props.after ?? null, model, queries, machine),
					model.naming,
				)
				return fileQuery(query)
					? { project: props.project ?? "", machine: machine.id, query }
					: undefined
			},
		},
		sessions: {
			query: CodeSessions,
			args: ({ props, model, queries }) =>
				model.naming !== null &&
				startsOn(model, queries) === null &&
				repoOf(props.project, queries.projects) !== null
					? {}
					: undefined,
		},
		folder: {
			query: FolderOf,
			args: ({ props, model, queries }) => {
				const saved = savedBefore(props.project, queries)
				return saved === undefined ? undefined : folderNamed(saved.id, saved.root, model.naming)
			},
		},
		found: {
			query: FoundIn,
			args: ({ props, model, queries }) => {
				const saved = savedBefore(props.project, queries)
				return saved === undefined ? undefined : wordsNamed(saved.id, saved.root, model.naming)
			},
		},
	},
})
	.make({
		init: ($) =>
			$.set({
				leeway: "works",
				runs: STARTS_ON,
				// one that goes on from a session stands where that one ran, on its model
				where: ranOn($.props.after ?? null),
				model: $.props.after?.model ?? null,
				outcome: null,
				typed: "",
				held: [],
				startFrom: $.props.startFrom ?? "",
				fork: null,
				offIssue: false,
				notGiven: [],
				folder: CLONED,
				tools: false,
				mayStart: false,
				browser: false,
				without: [],
				withoutRepos: [],
				naming: null,
			}).run(
				// an answer taken into work is not to be answered again: that start stands at doing the work
				...($.props.draft === undefined
					? [
							ReadLeeway.make({}).pipe(
								Command.map((leeway) => StartSessionMessage.ReadLeeway({ leeway })),
							),
						]
					: []),
			),
		update: ($, message) => {
			const issue = $.model.offIssue ? null : ($.props.issue ?? null)
			const worksOn = issue === null ? {} : { issue: issue.id }
			// only what this project has now: a key left from another picked before says nothing here
			const withoutOf = (where: "cloud" | "machine") => {
				const without = offeredTools($.queries, where).flatMap(({ key }) =>
					$.model.without.includes(key) ? [key] : [],
				)
				return without.length === 0 ? {} : { without }
			}
			const others = otherRepos($.queries.detail)
			const withoutRepos = others.flatMap(({ repo }) =>
				$.model.withoutRepos.includes(repo) ? [repo] : [],
			)
			// the session on the host: its model, what it is asked, and (when files went ahead) its id
			const hostedStart = (
				id: string | undefined,
				text: string,
				model: string,
				attached: ReadonlyArray<SentFile> = [],
			) => {
				const after = $.props.after ?? null
				return HostCode.make({
					...(id === undefined ? {} : { id }),
					...(attached.length === 0 ? {} : { attached }),
					...startOf($.props.project, $.queries.projects, $.model.startFrom),
					prompt: text,
					...(after === null ? {} : { after: after.id }),
					project: $.props.project,
					model,
					askedIn: $.props.from?.id ?? null,
					...worksOn,
					...startsWith($.model.leeway),
					...withoutOf("cloud"),
					...(withoutRepos.length === 0 ? {} : { withoutRepos }),
				})
			}
			// the session on a person's own machine, on the tool picked there
			const machineStart = (id: string | undefined, text: string, machine: string) => {
				const offered = offeredOn($.queries.setup)
				const after = $.props.after ?? null
				return StartCode.make({
					...(id === undefined ? {} : { id }),
					...(after === null ? {} : { after: after.id }),
					prompt: text,
					project: $.props.project,
					machine,
					...agentOf(runsOf($.model.runs, offered), offered),
					askedIn: $.props.from?.id ?? null,
					...worksOn,
					...startOf($.props.project, $.queries.projects, $.model.startFrom),
					...($.model.tools ? { tools: true } : {}),
					...($.model.tools && $.model.mayStart ? { mayStart: true } : {}),
					...($.model.browser && givesBrowser($.queries.setup) ? { browser: true } : {}),
					...withoutOf("machine"),
					...(withoutRepos.length === 0 ? {} : { withoutRepos }),
				})
			}
			/** The session, once the machine has made each of these changes, one after another. */
			const startAfter = (
				[change, ...then]: ReadonlyArray<ArrangeChange>,
				id: string | undefined,
				text: string,
				machine: string,
			) =>
				change === undefined
					? machineStart(id, text, machine).pipe(answered)
					: ArrangeMachine.make({ id: machine, change }).pipe(
							Command.match({
								onSuccess: (arranged) =>
									StartSessionMessage.Arranged({
										arranged,
										id: id ?? null,
										text,
										machine,
										of: change._tag === "Clone" && others.length > 0 ? repoName(change.repo) : null,
										then,
									}),
								onFailure: (error: string) => StartSessionMessage.NotHeld({ error }),
							}),
						)
			// the session on a machine that keeps no folder for a repository of the workspace: the machine is
			// asked first to clone it or keep the folder given, and the session starts once it has
			const startOnMachine = (id: string | undefined, text: string, machine: string) => {
				const asked = askedFolder($.props.project, $.queries.projects, $.queries.setup)
				const { folder } = $.model
				const first: ReadonlyArray<ArrangeChange> =
					asked === undefined
						? []
						: [
								folder._tag === "Clone"
									? { _tag: "Clone", project: asked.id, repo: asked.repo }
									: {
											_tag: "Folder",
											project: asked.id,
											path: folder.path.trim(),
											repo: asked.repo,
										},
							]
				// none for a session that is given none: in another's folder, or on someone else's code
				const given =
					inItsFolder($.props.after ?? null, machineOf(mineOf($.queries), $.model.where)) ||
					(pullTyped($.model.startFrom) && forkOf($.model, $.queries.pulls) !== false)
						? []
						: others.flatMap(({ repo }) => (withoutRepos.includes(repo) ? [] : [repo]))
				const more = reposNotOn(given, $.queries.setup).map((repo): ArrangeChange => ({
					_tag: "Clone",
					project: repo,
					repo,
				}))
				return startAfter([...first, ...more], id, text, machine)
			}
			// files go ahead of the session, for the id made there
			const giveFiles = (
				text: string,
				files: ReadonlyArray<globalThis.File>,
				machine: string | null,
			) =>
				HoldForNewSession.make({ text, files, machine }).pipe(
					Command.match({
						onSuccess: (given) => StartSessionMessage.Held(given),
						onFailure: (error: string) => StartSessionMessage.NotHeld({ error }),
					}),
				)
			return StartSessionMessage.match(message, {
				PickedProject: ({ project }) =>
					$.set($.model).emit(StartSessionEvents.PickedProject({ project })),
				PickedAgent: ({ harness, model }) => {
					if (harness === HOST) {
						return $.evolve({ model })
					}
					const offered = offeredOn($.queries.setup)
					if (harness.startsWith(AGENT_PREFIX)) {
						const id = harness.slice(AGENT_PREFIX.length)
						return offered._tag === "Agents" && offered.agents.some((each) => each.id === id)
							? $.evolve({ runs: { _tag: "Agent", id } as const })
							: $.model
					}
					return $.model
				},
				PickedMachine: ({ machine }) =>
					$.evolve({
						where: machine === HOST ? { _tag: "Host" } : { _tag: "Machine", id: machine },
					}),
				PickedLeeway: ({ leeway }) =>
					$.evolve({ leeway }).run(KeepLeeway.make({ leeway }).pipe(Command.asNoop)),
				ReadLeeway: ({ leeway }) => $.evolve({ leeway }),
				Sent: ({ text, request, files }) => {
					// where it starts from is asked of a project that has a repository, and only then
					const place = startsFrom($.props.project, $.queries.projects, $.model.startFrom)
					if (place._tag === "Refused") {
						return $.evolve({ outcome: refused(request, place.why) })
					}
					const models = modelsOf($.queries.models)
					const picked = files.flatMap(
						(id) => $.model.held.find((held) => held.id === id)?.file ?? [],
					)
					if (hosted($.model.where, models)) {
						const model = modelOf($.model.model, models)
						return model === undefined
							? $.model
							: picked.length > 0
								? // files go ahead of the session, for the id made here
									$.evolve({ outcome: pending(request), notGiven: [] }).run(
										giveFiles(text, picked, null),
									)
								: $.evolve({ outcome: pending(request) }).run(
										hostedStart(undefined, text, model).pipe(answered),
									)
					}
					const machine = machineOf(mineOf($.queries), $.model.where)
					if (machine === undefined) {
						return $.evolve({
							outcome: refused(request, "None of your machines is online to run this."),
						})
					}
					// a session on a machine is an agent's: nothing is started on one that offers none
					const offered = offeredOn($.queries.setup)
					if (offered._tag === "None") {
						return $.evolve({ outcome: refused(request, noAgentWords(machine.name, offered.why)) })
					}
					// a folder they say they have is a path, said before anything is sent
					if (
						askedFolder($.props.project, $.queries.projects, $.queries.setup) !== undefined &&
						$.model.folder._tag === "Have" &&
						!isPath($.model.folder.path.trim())
					) {
						return $.evolve({ outcome: refused(request, PATH_WORDS) })
					}
					return picked.length > 0
						? $.evolve({ outcome: pending(request), notGiven: [] }).run(
								giveFiles(text, picked, machine.id),
							)
						: $.evolve({ outcome: pending(request) }).run(
								startOnMachine(undefined, text, machine.id),
							)
				},
				Attached: ({ ids, added }) =>
					$.evolve({ held: (held) => [...held, ...added].filter((one) => ids.includes(one.id)) }),
				Held: ({ id, machine, text, attached, failed }) => {
					const request = $.model.outcome?.request ?? ""
					if (machine !== null) {
						return $.set($.model).run(startOnMachine(id, text, machine))
					}
					const model = modelOf($.model.model, modelsOf($.queries.models))
					return model === undefined
						? $.evolve({
								outcome: refused(request, "The agent service lists no model to run on."),
							})
						: $.evolve({ notGiven: failed }).run(
								hostedStart(id, text, model, attached).pipe(answered),
							)
				},
				NotHeld: ({ error }) =>
					$.evolve({ outcome: refused($.model.outcome?.request ?? "", error) }),
				Answered: ({ id, error }) => {
					const request = $.model.outcome?.request ?? ""
					if (id === null) {
						return $.evolve({ outcome: refused(request, error ?? "Couldn't start the session.") })
					}
					// the first words went; a file that could not is said, so nobody thinks it was read
					if ($.model.notGiven.length > 0) {
						const named = $.model.notGiven.map((each) => `${each.name} (${each.why})`).join("; ")
						return $.evolve({ outcome: accepted(request), held: [], notGiven: [] })
							.send(
								ToastProvider,
								showToast({
									id: "code-start-files",
									title: `Not attached: ${named}`,
									timeout: 12_000,
								}),
							)
							.emit(StartSessionEvents.Started({ id }))
					}
					// the words written after Send are kept where the session's box reads its draft, before
					// the page moves there: the move drops this box, not them
					const key = keptAs($.queries.me, `code:${id}`).draftKey
					const done = $.evolve({ outcome: accepted(request) })
					return $.model.typed.trim() === "" || key === undefined
						? done.emit(StartSessionEvents.Started({ id }))
						: done.run(
								KeepDraft.make({ key, text: $.model.typed }).pipe(
									Command.as(StartSessionMessage.Carried({ id })),
								),
							)
				},
				PickedFolder: ({ have }) =>
					$.evolve({ folder: have ? ({ _tag: "Have", path: "" } as const) : CLONED }),
				TypedFolder: ({ text }) =>
					$.model.folder._tag === "Have"
						? $.evolve({ folder: { _tag: "Have", path: text } as const })
						: $.model,
				Arranged: ({ arranged, id, text, machine, of, then }) => {
					const request = $.model.outcome?.request ?? ""
					const why =
						arranged._tag === "Refused"
							? FAULTS[arranged.why]
							: "The machine could not say where the repository is."
					return arranged._tag === "Stands"
						? $.set($.model).run(startAfter(then, id ?? undefined, text, machine))
						: $.evolve({ outcome: refused(request, of === null ? why : `${of}: ${why}`) })
				},
				Typed: ({ text }) => $.evolve({ typed: text }),
				NamedFile: ({ query }) => $.evolve({ naming: query }),
				PickedStartFrom: ({ place, fork }) => $.evolve({ startFrom: place, fork }),
				ToggledTools: ({ on }) => $.evolve({ tools: on, mayStart: false }),
				ToggledMayStart: ({ on }) => $.evolve({ mayStart: on }),
				ToggledBrowser: ({ on }) => $.evolve({ browser: on }),
				ToggledServer: ({ key, on }) =>
					$.evolve({
						without: on
							? $.model.without.filter((each) => each !== key)
							: [...$.model.without, key],
					}),
				ToggledRepo: ({ repo, on }) =>
					$.evolve({
						withoutRepos: on
							? $.model.withoutRepos.filter((each) => each !== repo)
							: [...$.model.withoutRepos, repo],
					}),
				LetIssueGo: () => $.evolve({ offIssue: true }),
				Carried: ({ id }) => $.set($.model).emit(StartSessionEvents.Started({ id })),
			})
		},
		view: (h, model) => {
			const mine = mineOf(h.queries)
			const fork = forkOf(model, h.queries.pulls)
			const models = modelsOf(h.queries.models)
			// the service is there and takes keys from kira: a session with nothing to run on is a
			// key to be added, not a service to be set up
			const keysConnected = hasAgentService(h.queries.keys) === true
			const after = h.props.after ?? null
			const onHost = hosted(model.where, models)
			const machine = onHost ? null : machineOf(mine, model.where)
			// until your machines and the host's models are read there is nothing to offer or to ask for
			if (!startDrawn(h.queries)) {
				return h.div
			}
			// nowhere to run one: say what a person can do about it, the nearest thing first
			if (machine === undefined) {
				const connect = h.div.children(
					ButtonLink(h, codeMachinesHref(), { size: "sm" }).children(
						mine.length > 0 ? "Machines" : "Connect a machine",
					),
				)
				const yours =
					mine.length > 0
						? `${mine.length === 1 ? `${mine[0]?.name ?? "Your machine"} is` : "Your machines are"} offline. Run the kira connector there and a session can start on it.`
						: null
				// the machine picked is offline and so is any other, but the cloud can run it
				if (models.length > 0) {
					return h.div.attrs({ role: "status", ...sx(styles.nowhere) }).children(
						h.p.attrs(sx(styles.note)).children(yours),
						Button(h, { size: "sm" })
							.on("click", () => StartSessionMessage.PickedMachine({ machine: HOST }))
							.children("Start in the cloud"),
						connect,
					)
				}
				if (
					h.props.toldWhere === true &&
					mine.length === 0 &&
					!AsyncResult.isFailure(h.queries.models)
				) {
					return h.div
				}
				// a host is set up and did not answer: that is not a workspace with none
				if (AsyncResult.isFailure(h.queries.models)) {
					return h.div
						.attrs({ role: "status", ...sx(styles.nowhere) })
						.children(
							h.p
								.attrs(sx(styles.note))
								.children(
									`${HOST_UNREACHED}, so a session cannot start there now. Reload to try again.`,
								),
							h.p
								.attrs(sx(styles.note))
								.children(
									yours ??
										"Or run sessions on a machine of your own: your computer, or any machine or container that runs the kira connector (the small program that links a machine to kira).",
								),
							connect,
						)
				}
				return h.div.attrs({ role: "status", ...sx(styles.nowhere) }).children(
					h.p
						.attrs(sx(styles.note))
						.children(
							yours ??
								"Nothing here can run a session yet. Connect a machine of your own: your computer, or any machine or container that runs the kira connector (the small program that links a machine to kira), with the coding tools signed in there.",
						),
					connect,
					h.p.attrs(sx(styles.note)).children(
						keysConnected
							? [
									"No models yet. Add a key in ",
									h.a
										.attrs({
											href: AppRoute.SettingsSection.href({ params: { section: "models" } }),
											...sx(styles.fromLink),
										})
										.children("Settings → AI models"),
									".",
								]
							: "Or ask whoever runs kira here to turn on the agent service, which runs sessions in the cloud for everyone.",
					),
				)
			}
			// the repositories a session started now is given, the first of them its project's own
			const first = repoOf(h.props.project, h.queries.projects)
			const given =
				first === null
					? []
					: [
							first,
							...(pullTyped(model.startFrom) && fork !== false
								? []
								: otherRepos(h.queries.detail).flatMap(({ repo }) =>
										model.withoutRepos.includes(repo) ? [] : [repo],
									)),
						]
			const saved = savedBefore(h.props.project, h.queries)
			const namesHere =
				machine === null
					? saved === undefined
						? []
						: filesNamed(
								{ changed: [], folder: h.queries.folder, found: h.queries.found },
								saved.root,
								model.naming,
							)
					: localNames(
							[],
							model.naming,
							h.props.project ?? "",
							machine.id,
							h.queries.tracked,
							firstFolder(h.props.after ?? null, model, h.queries, machine),
						)
			const from = h.props.from
			const issue = model.offIssue ? null : (h.props.issue ?? null)
			return h.div.children(
				// where its first words came from, with the way back
				from !== null &&
					h.p
						.attrs(sx(styles.note, styles.from))
						.children(
							"From ",
							from.path === null
								? from.words
								: h.a.attrs({ href: from.path, ...sx(styles.fromLink) }).children(from.words),
							". The session will show under that message.",
						),
				issue !== null &&
					h.div.attrs(sx(styles.note, styles.from, styles.worksOn)).children(
						h.span
							.attrs(sx(styles.worksOnWords))
							.children(
								"Works on ",
								h.a
									.attrs({ href: issue.path, ...sx(styles.fromLink) })
									.children(`${issue.key} ${issue.title}`),
							),
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({
								"aria-label": `Don't link ${issue.key}`,
								title: `Don't link ${issue.key}`,
							})
							.on("click", () => StartSessionMessage.LetIssueGo())
							.children(FrameIcon(h, "close")),
					),
				// which session it goes on from, and what of it goes along
				after !== null &&
					h.p.attrs(sx(styles.note, styles.from)).children(
						"Goes on from ",
						h.a.attrs({ href: after.path, ...sx(styles.fromLink) }).children(after.title),
						// a title that ends its own sentence is not given a second stop
						`${/[.!?…]$/u.test(after.title) ? "" : "."} ${goesAlong(after, machine)}`,
					),
				Composer(h, {
					key: "start",
					props: {
						label: "Start a session",
						disabledReason: lookingWords(lookingOf(h)),
						agentId: "code-start",
						placeholder:
							after !== null && after.asked === ""
								? "What should it do next?"
								: "Ask a question or describe a change…",
						outcome: model.outcome,
						hints: false,
						attachments: !lookingOf(h),
						dictation: !lookingOf(h),
						names: { query: model.naming, items: namesHere },
						// the page is this one question: the caret is in it, where the pointer is fine (on a
						// touch screen that would raise the keyboard over the page before it is read)
						autoFocus: "fine",
						// read once as it mounts: the message's words, for the person to change before sending
						...(after !== null
							? after.asked === ""
								? {}
								: { initialDraft: after.asked }
							: from === null
								? h.props.draft === undefined
									? {}
									: { initialDraft: h.props.draft }
								: { initialDraft: from.body }),
					},
					onEmit: (event) =>
						event._tag === "Drafted"
							? StartSessionMessage.Typed({ text: event.text })
							: event._tag === "Named"
								? StartSessionMessage.NamedFile({ query: event.query })
								: event._tag === "Attached"
									? StartSessionMessage.Attached({
											ids: (event.files ?? []).map((file) => file.id),
											added: event.added ?? [],
										})
									: event._tag === "Sent" && event.text.trim() !== ""
										? StartSessionMessage.Sent({
												text: event.text,
												// one start is in flight at a time, so one name tells it from none
												request: event.request ?? "start",
												files: (event.files ?? []).map((file) => file.id),
											})
										: undefined,
					slots: {
						tools:
							!lookingOf(h) &&
							pickers(h, {
								project: h.props.project,
								where: model.where,
								offered: offeredOn(h.queries.setup),
								runs: runsOf(model.runs, offeredOn(h.queries.setup)),
								picked: (choice) => StartSessionMessage.PickedAgent(choice),
								machines: mine,
								machine,
								models,
								model: modelOf(model.model, models) ?? null,
								pickedMachine: (id) => StartSessionMessage.PickedMachine({ machine: id }),
								leeway: model.leeway,
								pickedLeeway: (leeway) => StartSessionMessage.PickedLeeway({ leeway }),
								startFrom:
									// in the folder of the one it goes on from, that is where it starts
									!inItsFolder(after, machine) &&
									liveProjectsOf(h.queries.projects).some(
										(each) => each.id === h.props.project && each.repo !== null,
									)
										? model.startFrom
										: null,
								pickedStartFrom: ({ place, fork }) =>
									StartSessionMessage.PickedStartFrom({ place, fork }),
							}),
					},
				}),
				// the workspace's repository on this machine: asked the first time, kept after
				...(() => {
					const asked =
						machine === null || machine === undefined
							? undefined
							: askedFolder(h.props.project, h.queries.projects, h.queries.setup)
					return asked === undefined || machine === null || machine === undefined
						? []
						: [
								h.div
									.key("folder-ask")
									.attrs({
										role: "group",
										"aria-label": `Where ${repoName(asked.repo)} is on ${machine.name}`,
										...sx(styles.folderAsk),
									})
									.children(
										h.p
											.attrs(sx(styles.note))
											.children(`Where is ${repoName(asked.repo)} on ${machine.name}?`),
										SegmentedControl(h, {
											key: "folder-how",
											label: "How to get it",
											size: "sm",
											value: model.folder._tag === "Clone" ? "clone" : "have",
											options: [
												{ value: "clone", label: "Clone it for me" },
												{ value: "have", label: "I already have it" },
											],
											onChange: (value) =>
												StartSessionMessage.PickedFolder({ have: value === "have" }),
										}),
										model.folder._tag === "Clone"
											? h.p
													.attrs(sx(styles.note))
													.children(
														`It is cloned into ${cloneFolder(asked.repo)} on ${machine.name}, with the git there.`,
													)
											: Input(h, { size: "sm", style: styles.folderPath })
													.attrs({
														"aria-label": `Where it is on ${machine.name}`,
														placeholder: "~/code/web",
														autocomplete: "off",
														spellcheck: "false",
													})
													.value(model.folder.path)
													.on("input", ({ value }) =>
														StartSessionMessage.TypedFolder({ text: value }),
													),
									),
							]
				})(),
				// a conversation had there before kira, instead of first words
				...(() => {
					const { project } = h.props
					const offered = offeredOn(h.queries.setup)
					if (
						machine === null ||
						project === null ||
						after !== null ||
						from !== null ||
						offered._tag !== "Agents" ||
						lookingOf(h) ||
						repoOf(project, h.queries.projects) === null ||
						!keepsFolder(project, h.queries.setup)
					) {
						return []
					}
					const { agent, agentName } = agentOf(runsOf(model.runs, offered), offered)
					const without = offeredTools(h.queries, "machine").flatMap(({ key }) =>
						model.without.includes(key) ? [key] : [],
					)
					return [
						ConversationPicker(h, {
							key: `conversations:${machine.id}:${project}:${agent}`,
							props: {
								project,
								machine: { id: machine.id, name: machine.name },
								agent: { id: agent, name: agentName },
								gives: {
									...(issue === null ? {} : { issue: issue.id }),
									...(model.tools ? { tools: true } : {}),
									...(model.tools && model.mayStart ? { mayStart: true } : {}),
									...(model.browser && givesBrowser(h.queries.setup) ? { browser: true } : {}),
									...(without.length === 0 ? {} : { without }),
								},
							},
							onEmit: ({ id }) => StartSessionMessage.Answered({ id, error: null }),
						}),
					]
				})(),
				// off until its person turns it on: a key to the workspace is theirs to hand out
				machine !== null &&
					machine !== undefined &&
					Checkbox(h, {
						key: "kira-tools",
						checked: model.tools,
						label: "Let it read kira and comment, on a key that ends with the session",
						onToggle: (on) => StartSessionMessage.ToggledTools({ on }),
					}),
				machine !== null &&
					machine !== undefined &&
					model.tools &&
					h.p
						.key("kira-tools-means")
						.attrs(sx(styles.note))
						.children(
							`This key only reads kira${model.mayStart ? ", comments and starts sessions" : " and comments"}. If you added a kira server to your coding tool yourself, the agent has that too, signed in as you.`,
						),
				machine !== null &&
					machine !== undefined &&
					model.tools &&
					Checkbox(h, {
						key: "may-start",
						checked: model.mayStart,
						label: `Let it start other sessions here without asking, up to ${HELPERS_MOST} at once, that work as it does`,
						onToggle: (on) => StartSessionMessage.ToggledMayStart({ on }),
					}),
				// the project's other repositories, each beside the first unless it is left out here; none where it
				// starts on someone else's code, and in another's folder it has that one's
				...(() => {
					const others =
						machine === undefined ||
						inItsFolder(after, machine) ||
						(pullTyped(model.startFrom) && fork !== false)
							? []
							: otherRepos(h.queries.detail)
					const cloned =
						machine === null || machine === undefined
							? []
							: reposNotOn(
									others.flatMap(({ repo }) => (model.withoutRepos.includes(repo) ? [] : [repo])),
									h.queries.setup,
								)
					return others.length === 0
						? []
						: [
								h.div
									.key("repositories")
									.attrs({ role: "group", "aria-label": "Repositories", ...sx(styles.servers) })
									.children(
										others.map(({ repo }) =>
											Checkbox(h, {
												key: repo,
												checked: !model.withoutRepos.includes(repo),
												label: `Give it ${repoName(repo)} too`,
												onToggle: (on) => StartSessionMessage.ToggledRepo({ repo, on }),
											}),
										),
										machine !== null &&
											machine !== undefined &&
											cloned.length > 0 &&
											h.p
												.attrs(sx(styles.note))
												.children(
													`${machine.name} has no folder of ${cloned.map(repoName).join(", ")} yet, so it is cloned into ~/kira-code there first. If you have it there already, name its folder in the workspace's settings.`,
												),
									),
							]
				})(),
				machine !== null &&
					machine !== undefined &&
					givesBrowser(h.queries.setup) &&
					Checkbox(h, {
						key: "browser",
						checked: model.browser,
						label: `Give it a browser on ${machine.name}, with nobody signed in`,
						onToggle: (on) => StartSessionMessage.ToggledBrowser({ on }),
					}),
				// what its project gives it: each can be left out of this one session
				...(() => {
					const reads = onHost && model.leeway === "only_asks"
					const offered =
						machine === undefined || reads || (pullTyped(model.startFrom) && fork !== false)
							? []
							: offeredTools(h.queries, machine === null ? "cloud" : "machine")
					return offered.length === 0
						? []
						: [
								h.div
									.key("tool-servers")
									.attrs({ role: "group", "aria-label": "Tool servers", ...sx(styles.servers) })
									.children(
										offered.map(({ key, name, waits }) =>
											waits
												? h.p
														.key(key)
														.attrs(sx(styles.note))
														.children(
															`${name} isn't given to cloud sessions yet: it waits to be allowed in the project's settings.`,
														)
												: Checkbox(h, {
														key,
														checked: !model.without.includes(key),
														label: `Give it ${name}`,
														onToggle: (on) => StartSessionMessage.ToggledServer({ key, on }),
													}),
										),
									),
							]
				})(),
				// a pull request from a fork is someone else's code: said before the session starts
				!inItsFolder(after, machine) &&
					pullTyped(model.startFrom) &&
					fork !== false &&
					h.p
						.attrs({
							role: "status",
							"aria-label": "Starting from a pull request",
							...sx(styles.note, styles.shared),
						})
						.children(fork === true ? FORK_WORDS : MAYBE_FORK_WORDS),
				// said before the first word is typed: a session is the team's to read
				h.div.attrs({ role: "note", ...sx(styles.note, styles.shared) }).children(
					onHost
						? h.details.children(
								h.summary
									.attrs(sx(styles.sentSummary))
									.children(
										`${READ_BY_ALL} `,
										h.span.attrs(sx(styles.sentMore)).children("What's sent"),
									),
								h.ul.attrs(sx(styles.sent)).children(
									...[
										"Only you can message it.",
										SENT_TO_HOST,
										// a project with a repository or vaults: starting lets the session push there, with their secrets
										...liveProjectsOf(h.queries.projects).flatMap((project) =>
											project.id === h.props.project
												? [
														...given.map(pushesTo),
														...(project.vaults === null
															? []
															: [secretsFrom(vaultsOf(project.vaults).length, given)]),
													]
												: [],
										),
										SPENDS,
									].map((line) => h.li.children(line)),
								),
							)
						: "Everyone in this workspace can read what you ask here and watch the session. Only you can message it.",
				),
			)
		},
	})
	// its ids come from the browser's crypto, which the app's own layer keeps to itself
	.pipe(
		// the words written after Send, kept for the session's box: this tab's session storage
		Component.provide(keptDraftLayer),
		Component.provide(StartCode.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto))),
		Component.provide(HostCode.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto))),
	)
