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
import { modelLabel, StartCode } from "./Code.ts"
import { ConversationPicker } from "./ConversationPicker.ts"
import { StartFromPicker } from "./StartFromPicker.ts"
import { startFromOf } from "./StartFromText.ts"
import type { StartFromRead } from "./StartFromText.ts"
import { CodeModels, FolderNames, HostCode, unreadWords } from "./CodeRun.ts"
import type { Unread } from "./CodeRun.ts"
import { KeepLeeway, LeewayMenu, ReadLeeway } from "./SessionLeeway.ts"
import { hasAgentService, ModelKeysOf } from "./ModelKeys.ts"
import { noModels } from "./NoModels.ts"
import { ConnectMachineLink } from "./CodeConnect.ts"
import { codeMachinesHref, codeProjectHref } from "./routes.ts"
import { HoldForNewSession, NotGiven } from "./CodeStartFiles.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import {
	askAnAdmin,
	CodeProjects,
	CodeSessions,
	ConnectionsOf,
	failureText,
	GetMe,
	liveProjectsOf,
	Machines,
	People,
	ProjectGet,
	PullsToStart,
} from "./Kira.ts"
import { reposOf } from "@kira/board/ProjectRepos"
import { hostedUse } from "@kira/board/ProjectTools"
import { notOnMachines, serverKey, toolServersIn } from "@kira/board/ToolServers"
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
import {
	accepted,
	Outcome,
	pending,
	refusalOf,
	refused,
} from "./ui/uicontext/components/domain/Outcome.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { namedApart } from "./MachineNames.ts"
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

type Mine = {
	readonly id: string
	readonly name: string
	readonly online: boolean
	readonly connectedAt: number
}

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

/**
 * The machine a session starts on: the one picked, or your first online one. A pick stays though its
 * machine goes offline, and Send says so: words meant for one computer never start on another. None
 * while no machine of yours is online.
 */
const machineOf = (mine: ReadonlyArray<Mine>, where: Where) => {
	const online = mine.find((machine) => machine.online)
	return online === undefined || where._tag !== "Machine"
		? online
		: (mine.find((machine) => machine.id === where.id) ?? online)
}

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
 * machine is an agent's, in the chat, and never a tool in a terminal. Where it offers none it says
 * why: its setup is still being read, could not be read (in the server's words), or lists no agent.
 */
type Offered =
	| { readonly _tag: "Agents"; readonly agents: ReadonlyArray<OfferedAgent> }
	| { readonly _tag: "Reading" }
	| { readonly _tag: "Unread"; readonly said: string }
	| { readonly _tag: "NoAgent" }

export const offeredOn = (setup: AsyncResult.AsyncResult<Arranged, Unread>): Offered => {
	const arranged = Option.getOrUndefined(stillOpen(setup))
	if (arranged === undefined) {
		return AsyncResult.isFailure(setup)
			? {
					_tag: "Unread",
					said: Option.getOrElse(
						Option.map(AsyncResult.error(setup), unreadWords),
						() => "It didn't say how it is set up.",
					),
				}
			: { _tag: "Reading" }
	}
	if (arranged._tag === "Refused") {
		return { _tag: "Unread", said: FAULTS[arranged.why] }
	}
	return arranged._tag === "Stands" && arranged.arrangement.agents.length > 0
		? { _tag: "Agents", agents: arranged.arrangement.agents }
		: { _tag: "NoAgent" }
}

/** Whether a session on the machine can be given a browser there. */
const givesBrowser = (setup: AsyncResult.AsyncResult<Arranged, unknown>): boolean => {
	const arranged = Option.getOrUndefined(stillOpen(setup))
	return arranged?._tag === "Stands" && arranged.arrangement.browser === true
}

/**
 * Where words half written for a new session are kept: by its project (Drafts.ts), so they are here again
 * after a reload or on coming back. Nowhere for a start that begins with words of its own, or on an issue.
 */
const startKept = (
	me: Parameters<typeof keptAs>[0],
	start: {
		readonly project: string | null
		readonly from: StartFrom | null
		readonly after?: StartAfter | null | undefined
		readonly draft?: string | undefined
	},
	issue: StartIssue | null,
) =>
	start.from === null &&
	(start.after ?? null) === null &&
	start.draft === undefined &&
	issue === null
		? keptAs(me, `new-code:${start.project ?? ""}`)
		: {}

/** What is said where a machine offers no agent to start a session on, and what to do about it. */
const noAgentWords = (machine: string, why: Exclude<Offered, { _tag: "Agents" }>): string => {
	switch (why._tag) {
		case "Reading":
			return `Reading how ${machine} is set up…`
		case "Unread":
			return `${machine} can't start a session now: ${why.said}`
		case "NoAgent":
			return `${machine} has no agent to run this. Add one, or update its connector, under Machines.`
	}
}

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
	// asked of a project's repository on a machine: one question, its two ways, and where
	folderAsk: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		alignItems: "flex-start",
		marginBlockStart: space.sm,
		paddingInline: space.sm,
	},
	given: { display: "flex", flexDirection: "column", gap: space.xs, marginBlockStart: space.sm },
	givenLine: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.xs,
		paddingInline: space.sm,
	},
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

/**
 * How a project's repository is had on a machine that keeps no folder for it: cloned for the
 * person where the machine puts clones, or the folder of one they already have there.
 */
const FolderPick = Schema.Union([
	Schema.TaggedStruct("Clone", {}),
	Schema.TaggedStruct("Have", { path: Schema.String }),
])
type FolderPick = typeof FolderPick.Type
const CLONED: FolderPick = { _tag: "Clone" }

/**
 * The project a session on a machine asks about: one with a repository, on a machine that says how
 * it is set up and keeps no folder for it that will do. Nothing before the machine has answered.
 */
const askedFolder = (
	project: string | null,
	projects: Parameters<typeof liveProjectsOf>[0],
	setup: AsyncResult.AsyncResult<Arranged, unknown>,
): { readonly id: string; readonly title: string; readonly repo: string } | undefined => {
	const asked = liveProjectsOf(projects).find((each) => each.id === project)
	const arranged = Option.getOrUndefined(stillOpen(setup))
	return asked === undefined ||
		asked.repo === null ||
		arranged?._tag !== "Stands" ||
		arranged.arrangement.folders.some((each) => each.project.id === asked.id && each.fault === null)
		? undefined
		: { id: asked.id, title: asked.title, repo: asked.repo }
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

/** Whether a machine has said it keeps a folder for the project, and one that will do. */
const keepsFolder = (project: string, setup: AsyncResult.AsyncResult<Arranged, unknown>) => {
	const arranged = Option.getOrUndefined(stillOpen(setup))
	return (
		arranged?._tag === "Stands" &&
		arranged.arrangement.folders.some((each) => each.project.id === project && each.fault === null)
	)
}

/** One choice, as a menu whose button says what is picked; only said where there is nothing to choose. */
const OneOf = <M>(
	h: Html.H<M>,
	options: {
		readonly key: string
		readonly title: string
		readonly value: string
		readonly among: ReadonlyArray<{ readonly id: string; readonly name: string }>
		/** what is said where there is only the one */
		readonly only: (name: string) => string
		readonly picked: (id: string) => M
	},
) => {
	const name = options.among.find((each) => each.id === options.value)?.name ?? options.value
	return options.among.length < 2
		? h.span.key(options.key).attrs(sx(styles.whyNot)).children(options.only(name))
		: Menu(h, {
				key: options.key,
				props: {
					label: name,
					title: options.title,
					emphasis: "ghost",
					size: "sm",
					closeOnPick: true,
					entries: [
						{
							_tag: "Radio",
							group: options.key,
							label: options.title,
							value: options.value,
							options: options.among.map((each) => ({ value: each.id, label: each.name })),
						},
					],
				},
				onEmit: only({ RequestedPickRadio: ({ value }) => options.picked(value) }),
			})
}

/**
 * Where a start runs: the agents' host in the cloud, or one of the person's machines, by its name.
 * With nothing in the cloud there is no such choice to draw, and the machine is said alone.
 */
const WhereToggle = <M>(
	h: Html.H<M>,
	options: {
		/** the machine it runs on; null for the host */
		readonly machine: Mine | null
		/** the host has something to run a session on */
		readonly cloudReady: boolean
		readonly machines: ReadonlyArray<Mine>
		readonly picked: (machine: string) => M
	},
) => {
	const online = options.machines.filter((machine) => machine.online)
	const on =
		options.machine !== null &&
		OneOf(h, {
			key: "machine",
			title: "Runs on",
			value: options.machine.id,
			among: namedApart(
				options.machines.filter(({ id, online: here }) => here || id === options.machine?.id),
			).map(({ id, label, online: here }) => ({ id, name: here ? label : `${label} (offline)` })),
			only: (name) => `On ${name}`,
			picked: options.picked,
		})
	if (!options.cloudReady) {
		return h.span.attrs(sx(styles.where)).children(on)
	}
	const [first] = options.machines
	const offline =
		first === undefined || online.length > 0
			? undefined
			: options.machines.length === 1
				? `${first.name} is offline`
				: "Your machines are offline"
	const localHint = first === undefined ? "Connect a machine to run sessions locally." : offline
	return h.span.attrs(sx(styles.where)).children(
		// one control with one picked: which of the two it runs on is read from its fill, not guessed
		SegmentedControl(h, {
			key: "where",
			label: "Where it runs",
			size: "sm",
			value: options.machine === null ? "cloud" : "local",
			options: [
				{ value: "cloud", label: "Cloud" },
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
		// the reason Local is off, in view and not only on hover
		offline !== undefined && h.span.attrs(sx(styles.whyNot)).children(offline),
		// the way to connect one is drawn whether or not it is offered: the panel it opens must
		// outlast the machine it waits for, which is the moment the way to connect goes
		h.span.attrs(sx(first === undefined && styles.whyNot)).children(
			ConnectMachineLink(h, {
				key: "connect-machine",
				props: { label: "Connect a machine", offered: first === undefined },
			}),
		),
		on,
	)
}

/** Where a session starts and what runs it, in a composer's tools: the machine, the place, the model or agent. */
const pickers = <M>(
	h: Html.H<M>,
	options: {
		readonly project: string | null
		/** What its machine offers to start on, and what is picked of it. */
		readonly offered: Offered
		readonly runs: Runs
		readonly pickedAgent: (id: string) => M
		/** The caller's own machines, and which are reachable now. */
		readonly machines: ReadonlyArray<Mine>
		/** The machine to run on; null when it runs on the host. */
		readonly machine: Mine | null
		readonly pickedMachine: (machine: string) => M
		/** why the last send was refused, as the box says it: not said here a second time */
		readonly refusal: string | null
		/** How much it may do by itself, when it runs on the host. */
		readonly leeway: Leeway
		readonly pickedLeeway: (leeway: Leeway) => M
		/** The models the host can run; none when no host is set up. */
		readonly models: ReadonlyArray<string>
		/** The model picked, when it runs on the host. */
		readonly model: string | null
		readonly pickedModel: (model: string) => M
		/** where it starts from, as a person would type it; null when its project has no repository to start from */
		readonly startFrom: string | null
		readonly pickedStartFrom: (picked: {
			readonly place: string
			readonly fork: boolean | null
		}) => M
	},
) =>
	h.span.attrs(sx(styles.tools)).children(
		WhereToggle(h, {
			machine: options.machine,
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
					models: options.models.map((id) => ({ id, name: modelLabel(id) })),
					value: {
						harness: HOST,
						model: options.model ?? options.models[0] ?? "",
						effort: "default",
						fast: false,
					},
					onChange: ({ model }) => options.pickedModel(model),
				})
			: options.offered._tag === "Agents"
				? // the agent picks its own model on the machine: the button names it
					OneOf(h, {
						key: "agent",
						title: "Agent",
						value: options.runs.id,
						among: options.offered.agents,
						only: (name) => name,
						picked: options.pickedAgent,
					})
				: options.refusal !== noAgentWords(options.machine.name, options.offered) &&
					h.span
						.key("agent")
						.attrs(sx(styles.whyNot))
						.children(noAgentWords(options.machine.name, options.offered)),
		// a machine's agent has ways of its own
		options.machine === null &&
			LeewayMenu(h, {
				value: options.leeway,
				offers: Leeway.literals,
				later: false,
				onPick: options.pickedLeeway,
			}),
	)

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
	PickedModel: { model: Schema.String },
	/** one of the machine's agents, by its id */
	PickedAgent: { id: Schema.String },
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
	/** what it is given besides its project, opened to change or put away */
	ToggledGives: { open: Schema.Boolean },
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
		.map(({ id, name, online, connectedAt }) => ({ id, name, online, connectedAt }))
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
		/** where the project's repository is on the machine, when it is asked: cloned for them, or theirs */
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
		/** what it is given besides its project is open to change */
		gives: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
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
		// who can add one, for a person who can't
		people: { query: People, args: () => ({}) },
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
				gives: false,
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
			// the session on a machine that keeps no folder for a repository of the project: the machine is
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
				PickedModel: ({ model }) => $.evolve({ model }),
				PickedAgent: ({ id }) => $.evolve({ runs: { _tag: "Agent", id } as const }),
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
					if (!machine.online) {
						return $.evolve({
							outcome: refused(
								request,
								`${machine.name} is offline. Pick another place to run this, or send again once it is back.`,
							),
						})
					}
					// a session on a machine is an agent's: nothing is started on one that offers none
					const offered = offeredOn($.queries.setup)
					if (offered._tag !== "Agents") {
						return $.evolve({ outcome: refused(request, noAgentWords(machine.name, offered)) })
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
					const named = $.model.notGiven.map((each) => `${each.name} (${each.why})`).join("; ")
					const done =
						named === ""
							? $.evolve({ outcome: accepted(request) })
							: $.evolve({ outcome: accepted(request), held: [], notGiven: [] }).send(
									ToastProvider,
									showToast({
										id: "code-start-files",
										title: `Not attached: ${named}`,
										timeout: 12_000,
									}),
								)
					// the words written after Send are kept where the session's box reads its draft, before
					// the page moves there: the move drops this box, not them. Kept at once: what is typed while
					// they rested would be in neither
					const key = keptAs($.queries.me, `code:${id}`).draftKey
					return $.model.typed.trim() === "" || key === undefined
						? done.emit(StartSessionEvents.Started({ id }))
						: done.run(
								KeepDraft.make({ key, text: $.model.typed, now: true }).pipe(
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
				ToggledGives: ({ open }) => $.evolve({ gives: open }),
				LetIssueGo: () => $.evolve({ offIssue: true }),
				// kept for the session: let go of here, so they are not in this box again on coming back
				Carried: ({ id }) => {
					const key = startKept($.queries.me, $.props, issue).draftKey
					return $.run(
						...(key === undefined ? [] : [KeepDraft.make({ key, text: "" }).pipe(Command.asNoop)]),
					).emit(StartSessionEvents.Started({ id }))
				},
			})
		},
		view: (h, model) => {
			const mine = mineOf(h.queries)
			const looking = lookingOf(h)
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
				// a viewer starts none anywhere: there is nothing for them to connect or to set up
				if (looking) {
					return h.div
				}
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
								.children(yours ?? "Or run sessions on a machine of your own."),
							connect,
						)
				}
				return h.div
					.attrs({ role: "status", ...sx(styles.nowhere) })
					.children(
						h.p
							.attrs(sx(styles.note))
							.children(
								yours ??
									"Nothing here can run a session yet. Connect a machine of your own: this computer, or any other. Sessions run there, on the coding tools signed in there.",
							),
						connect,
						h.p
							.attrs(sx(styles.note))
							.children(
								keysConnected
									? noModels(h, askAnAdmin(h.queries.me, h.queries.people))
									: "Or ask whoever runs kira here to turn on the agent service, which runs sessions in the cloud for everyone.",
							),
					)
			}
			const offered = offeredOn(h.queries.setup)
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
			// on someone else's code it is given nothing of the project's
			const notOurs = pullTyped(model.startFrom) && fork !== false
			// in another's folder it has that one's repositories
			const others = inItsFolder(after, machine) || notOurs ? [] : otherRepos(h.queries.detail)
			const keptRepos = others.flatMap(({ repo }) =>
				model.withoutRepos.includes(repo) ? [] : [repo],
			)
			// the repositories a session started now is given, the first of them its project's own
			const first = repoOf(h.props.project, h.queries.projects)
			const given = first === null ? [] : [first, ...keptRepos]
			const cloned = machine === null ? [] : reposNotOn(keptRepos, h.queries.setup)
			const servers =
				(onHost && model.leeway === "only_asks") || notOurs
					? []
					: offeredTools(h.queries, machine === null ? "cloud" : "machine")
			const browser = machine !== null && givesBrowser(h.queries.setup)
			const waiting = servers.flatMap(({ name, waits }) => (waits ? [name] : []))
			const also = [
				...keptRepos.map(repoName),
				...servers.flatMap(({ key, name, waits }) =>
					waits || model.without.includes(key) ? [] : [name],
				),
				...(browser && model.browser ? ["a browser"] : []),
				...(machine !== null && model.tools
					? [model.mayStart ? "kira's tools, starting other sessions too" : "kira's tools"]
					: []),
			]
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
						disabledReason: lookingWords(looking),
						sendDisabled: machine !== null && offered._tag === "Reading",
						agentId: "code-start",
						placeholder:
							after !== null && after.asked === ""
								? "What should it do next?"
								: "Ask a question or describe a change…",
						outcome: model.outcome,
						hints: false,
						attachments: !looking,
						dictation: !looking,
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
						...startKept(h.queries.me, h.props, issue),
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
							!looking &&
							pickers(h, {
								project: h.props.project,
								offered,
								runs: runsOf(model.runs, offered),
								pickedAgent: (id) => StartSessionMessage.PickedAgent({ id }),
								pickedModel: (picked) => StartSessionMessage.PickedModel({ model: picked }),
								machines: mine,
								machine,
								models,
								model: modelOf(model.model, models) ?? null,
								refusal: refusalOf(model.outcome),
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
				!looking && [
					// a pull request from a fork is someone else's code: said before the session starts
					!inItsFolder(after, machine) &&
						notOurs &&
						h.p
							.attrs({
								role: "status",
								"aria-label": "Starting from a pull request",
								...sx(styles.note, styles.shared),
							})
							.children(fork === true ? FORK_WORDS : MAYBE_FORK_WORDS),
					// the project's repository on this machine: asked the first time, kept after
					...(() => {
						const asked =
							machine === null
								? undefined
								: askedFolder(h.props.project, h.queries.projects, h.queries.setup)
						return asked === undefined || machine === null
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
					// the project's other repositories it is given and this machine has no folder of
					machine !== null &&
						cloned.length > 0 &&
						h.p
							.key("cloned")
							.attrs(sx(styles.note, styles.shared))
							.children(
								`${machine.name} has no folder of ${cloned.map(repoName).join(", ")} yet, so ${cloned.length === 1 ? "it is" : "each is"} cloned into ~/kira-code there first. `,
								...(h.props.project === null
									? []
									: [
											`If you have ${cloned.length === 1 ? "it" : "one"} there already, name its folder under Settings on `,
											h.a
												.attrs({
													href: codeProjectHref(h.props.project),
													...sx(styles.fromLink),
												})
												.children("the project's page"),
											".",
										]),
							),
					// what it is given besides its project: said in a line, and changed behind it
					(machine !== null || others.length > 0 || servers.length > 0) &&
						h.div
							.key("given")
							.attrs(sx(styles.given))
							.children(
								h.div.attrs(sx(styles.note, styles.givenLine)).children(
									h.span.children(
										also.length === 0
											? "It is given nothing from kira."
											: `It is also given ${also.join(", ")}.`,
									),
									waiting.length > 0 && h.span.children(`Not yet: ${waiting.join(", ")}.`),
									Button(h, { size: "sm", emphasis: "ghost" })
										.attrs({
											"aria-expanded": model.gives ? "true" : "false",
											"aria-label": "Change what it is given",
										})
										.on("click", StartSessionMessage.ToggledGives({ open: !model.gives }))
										.children(model.gives ? "Done" : "Change"),
								),
								model.gives && [
									...others.map(({ repo }) =>
										Checkbox(h, {
											key: repo,
											checked: !model.withoutRepos.includes(repo),
											label: `Give it ${repoName(repo)} too`,
											onToggle: (on) => StartSessionMessage.ToggledRepo({ repo, on }),
										}),
									),
									...servers.map(({ key, name, waits }) =>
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
									machine !== null &&
										browser &&
										Checkbox(h, {
											key: "browser",
											checked: model.browser,
											label: `Give it a browser on ${machine.name}, with nobody signed in`,
											onToggle: (on) => StartSessionMessage.ToggledBrowser({ on }),
										}),
									// off until its person turns it on: a key to the workspace is theirs to hand out
									machine !== null &&
										Checkbox(h, {
											key: "kira-tools",
											checked: model.tools,
											label: "Let it read kira and comment, on a key that ends with the session",
											onToggle: (on) => StartSessionMessage.ToggledTools({ on }),
										}),
									machine !== null &&
										model.tools &&
										h.p
											.key("kira-tools-means")
											.attrs(sx(styles.note))
											.children(
												`This key only reads kira${model.mayStart ? ", comments and starts sessions" : " and comments"}. If you added a kira server to your coding tool yourself, the agent has that too, signed in as you.`,
											),
									machine !== null &&
										model.tools &&
										Checkbox(h, {
											key: "may-start",
											checked: model.mayStart,
											label: `Let it start other sessions here without asking, up to ${HELPERS_MOST} at once, that work as it does`,
											onToggle: (on) => StartSessionMessage.ToggledMayStart({ on }),
										}),
								],
							),
					// a conversation had there before kira, instead of first words
					...(() => {
						const { project } = h.props
						if (
							machine === null ||
							project === null ||
							after !== null ||
							from !== null ||
							offered._tag !== "Agents" ||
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
							: `${READ_BY_ALL} Only you can message it.`,
					),
				],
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
