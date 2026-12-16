import { ago } from "./Dates.ts"
import { Command, Component, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { SentFiles } from "@kira/board/SentWith"
import type { SentFile } from "@kira/board/SentWith"
import * as stylex from "@stylexjs/stylex"
import { Effect, Layer, Option, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { AsyncResult } from "effect/reactivity"
import type { Arranged } from "@kira/board/MachineArranging"
import { MachineHarness, pushesTo, secretsFrom, SENT_TO_HOST } from "@kira/board/CodeSessions"
import { repoName, vaultsOf } from "@kira/board/Projects"
import { CodeEffort } from "@kira/board/SpendLimits"
import { EFFORT_NOTE, LIMIT_LABEL, LIMIT_NOTE, limitFrom, limitText } from "./SpendWords.ts"
import { Effort } from "./ui/uicontext/components/domain/AgentDefault.ts"
import { harnessLabel, modelLabel, StartCode } from "./Code.ts"
import { startFromOf } from "./StartFromText.ts"
import type { StartFromRead } from "./StartFromText.ts"
import { CodeModels, HostCode } from "./CodeRun.ts"
import { ModelKeysOf } from "./settings/Models.ts"
import { AppRoute } from "./routes.ts"
import { HoldForNewSession, NotGiven } from "./CodeStartFiles.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { failureText, GetMe, liveProjectsOf, Machines, Projects } from "./Kira.ts"
import type { Failure } from "./kira/Client.ts"
import { MachineSetupOf } from "./MachineSetup.ts"
import { codeMachinesHref } from "./routes.ts"
import { ButtonLink } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Composer } from "./ui/uicontext/components/Composer.ts"
import { KeepDraft, keptDraftLayer } from "./ui/uicontext/components/KeptDraft.ts"
import { keptAs } from "./Drafts.ts"
import { AsksChoice, KeepAsks, ReadAsks } from "./AsksKept.ts"
import { AgentPicker } from "./ui/uicontext/components/AgentPicker.ts"
import { EnvironmentPicker } from "./ui/uicontext/components/EnvironmentPicker.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

/** What a session on the agent service costs, said beside what it shares: no price, only whose key. */
const SPENDS = "Each session spends model time on this workspace's key."

/** Said wherever something waits on the agents' host and its read failed: one is set up, and did not answer. */
export const HOST_UNREACHED = "The agent service could not be reached"

/** How long a page says its bot or automation was made again on its host. */
export const REMADE_SAID_FOR = 7 * 24 * 60 * 60 * 1000

/**
 * What a bot's or an automation's page says once its host no longer knew it (a host replaced) and
 * Kira made it there again, as it does by itself.
 */
export const remadeWords = (at: number, now: number | null): string => {
	const when = ago(at, now)
	// said for its person, who never set up a host: what happened to theirs, and what it means
	return `Kira set it up again${when === "" ? "" : ` ${when}`}, because the agent service was replaced. Its chats and runs from before stay here to read.`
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
 * The coding tools to offer on a machine: those installed there. Every one while the machine has not
 * answered, or when it has none of them.
 */
const toolsOn = (
	setup: AsyncResult.AsyncResult<Arranged, unknown>,
): ReadonlyArray<MachineHarness> => {
	const arranged = Option.getOrUndefined(AsyncResult.value(setup))
	const tools = arranged?._tag === "Stands" ? arranged.arrangement.tools : []
	const named = MachineHarness.literals.filter((id) => id !== "other")
	// a tool is offered where its machine says it is there; "other" only where its owner set its command
	const installed = MachineHarness.literals.filter((id) =>
		id === "other"
			? tools.some((each) => each.tool === id && each.installed)
			: !tools.some((each) => each.tool === id && !each.installed),
	)
	return installed.length === 0 ? named : installed
}

/** The tool a session starts on: the one picked where it is offered, or the first that is. */
const toolOf = (picked: MachineHarness, offered: ReadonlyArray<MachineHarness>) =>
	offered.includes(picked) ? picked : (offered[0] ?? picked)

const styles = stylex.create({
	// its pickers go to a second line where there is no room for them, as on a phone: never under Send
	tools: {
		display: "inline-flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.xs,
		minWidth: 0,
	},
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	nowhere: { display: "flex", flexDirection: "column", gap: space.md, alignItems: "flex-start" },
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
	// as wide as "From: default branch", so a project's whole row fits on one line
	startFrom: {
		inlineSize: "9rem",
		minWidth: 0,
		// a finger gets the kit's field height
		minBlockSize: { default: null, "@media (pointer: coarse)": density.field },
		paddingBlock: space.xs,
		paddingInline: space.sm,
		fontSize: font.sm,
		color: "inherit",
		backgroundColor: "transparent",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 6,
	},
	// what the amount is stays beside it once one is typed; the two wrap as one where there is no room
	spend: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		fontSize: font.sm,
		whiteSpace: "nowrap",
	},
	// as wide as "No limit": on a phone it shares its line with how the session works
	amount: { inlineSize: "4rem" },
	fromLink: { color: "inherit", textDecorationLine: "underline", textUnderlineOffset: 2 },
})

/** Where a session starts and what runs it, in a composer's tools: the machine, the project, the tool. */
const pickers = <M>(
	h: Html.H<M>,
	options: {
		readonly projects: ReadonlyArray<{
			readonly id: string
			readonly title: string
			readonly repo: string | null
		}>
		readonly project: string | null
		readonly harness: MachineHarness
		/** The tools its machine has. */
		readonly harnesses: ReadonlyArray<MachineHarness>
		readonly picked: (choice: {
			readonly harness: string
			readonly model: string
			readonly effort: Effort
		}) => M
		readonly pickedProject: (project: string | null) => M
		/** The caller's own machines, and which are reachable now. */
		readonly machines: ReadonlyArray<Mine>
		/** The machine to run on; null when it runs on the host. */
		readonly machine: Mine | null
		readonly pickedMachine: (machine: string) => M
		/** The models the host can run; none when no host is set up. */
		readonly models: ReadonlyArray<string>
		/** The model picked, when it runs on the host. */
		readonly model: string | null
		/** how hard it thinks, on the host */
		readonly effort: Effort
		/** the most it may spend, as typed, on the host */
		readonly spend: string
		readonly typedSpend: (text: string) => M
		/** where it starts from, as typed; null when its project has no repository to start from */
		readonly startFrom: string | null
		readonly typedStartFrom: (text: string) => M
		/** how a session on the host works; null on a machine, where its own tool asks in its terminal */
		readonly how: {
			/** null for one that carries another on: it goes on from there, with no way to pick */
			readonly way: Way | null
			readonly asks: boolean
		} | null
		readonly pickedWay: (way: Way) => M
		readonly toggledAsks: (asks: boolean) => M
	},
) =>
	h.span.attrs(sx(styles.tools)).children(
		// where it runs is a choice only for a person with a machine of their own
		options.machines.length > 0 &&
			Menu(h, {
				key: "where",
				props: {
					label: options.machine?.name ?? "Agent service",
					title: "Runs on",
					emphasis: "ghost",
					size: "sm",
					// one choice, as a picker's: taking it shuts the list
					closeOnPick: true,
					entries: [
						{
							_tag: "Radio",
							group: "where",
							label: "Runs on",
							value: options.machine?.id ?? HOST,
							options: [
								...(options.models.length === 0
									? []
									: [
											{
												value: HOST,
												label: "Agent service",
												description: "In the cloud, on the workspace's models",
											},
										]),
								...options.machines.map((machine) => ({
									value: machine.id,
									label: machine.name,
									description: machine.online
										? "Your machine, on the coding tools signed in there"
										: "Your machine · offline",
									...(machine.online ? {} : { disabled: true }),
								})),
							],
						},
					],
				},
				onEmit: only({
					RequestedPickRadio: ({ value }) => options.pickedMachine(value),
				}),
			}),
		EnvironmentPicker(h, {
			key: "project",
			allowNone: true,
			value: options.project,
			// the project a session is filed under: it runs on the machine picked, like any other
			// each says the repository its sessions work on; on Kira's host all run in one place
			environments: options.projects.map((p) => {
				// a project with no repository says so once it is the one picked, not on every line of
				// the list (the picker leaves out a line that only repeats the project's name)
				const repo =
					p.repo !== null ? repoName(p.repo) : p.id === options.project ? "No repository" : p.title
				return options.machine === null
					? { id: p.id, name: p.title, repo, location: "cloud" as const }
					: {
							id: p.id,
							name: p.title,
							repo,
							location: "device" as const,
							device: options.machine.id,
						}
			}),
			showWhere: options.machine !== null,
			devices: options.machine === null ? [] : [options.machine],
			onChange: options.pickedProject,
		}),
		options.startFrom !== null &&
			h.input
				.attrs({
					name: "start-from",
					placeholder: "From: default branch",
					"aria-label": START_FROM_LABEL,
					title: "A branch, or #12 for a pull request",
					autocomplete: "off",
					spellcheck: "false",
					...sx(styles.startFrom),
				})
				.value(options.startFrom)
				.on("input", ({ value }) => options.typedStartFrom(value)),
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
						effort: options.effort,
						fast: false,
					},
					onChange: (choice) => options.picked(choice),
				})
			: AgentPicker(h, {
					key: "agent",
					agents: options.harnesses.map((id) => ({ id, name: harnessLabel(id) })),
					// the tool picks its own model on the machine: the button names the tool
					models: [{ id: options.harness, name: harnessLabel(options.harness) }],
					value: {
						harness: options.harness,
						model: options.harness,
						effort: "default",
						fast: false,
					},
					onChange: (choice) => options.picked(choice),
				}),
		options.how !== null &&
			Menu(h, {
				key: "how",
				props: {
					names: HOW_LABEL,
					label: howWords(options.how.way ?? "work", options.how.asks),
					hint:
						options.how.way === null
							? options.how.asks
								? ASKS.means
								: ASKS.not
							: howMeans(options.how.way, options.how.asks),
					title: HOW_LABEL,
					emphasis: "ghost",
					size: "sm",
					entries: [
						...(options.how.way === null
							? []
							: [
									{
										_tag: "Radio" as const,
										group: "way",
										label: HOW_LABEL,
										value: options.how.way,
										options: Way.literals.map((way) => ({
											value: way,
											label: WAYS[way].label,
											description: WAYS[way].means,
										})),
									},
									{ _tag: "Separator" as const },
								]),
						{
							_tag: "Checkbox",
							value: "asks",
							label: ASKS.label,
							description: ASKS.means,
							checked: options.how.asks,
						},
					],
				},
				onEmit: only({
					RequestedPickRadio: ({ value }) =>
						Schema.is(Way)(value) ? options.pickedWay(value) : undefined,
					RequestedToggle: ({ checked }) => options.toggledAsks(checked),
				}),
			}),
		options.machine === null &&
			h.label.attrs(sx(styles.spend)).children(
				"Spend at most $",
				h.input
					.attrs({
						name: "spend-limit",
						placeholder: "No limit",
						"aria-label": LIMIT_LABEL,
						title: "The most this session may spend, in dollars. Empty is no limit.",
						autocomplete: "off",
						inputmode: "decimal",
						...sx(styles.startFrom, styles.amount),
					})
					.value(options.spend)
					.on("input", ({ value }) => options.typedSpend(value)),
			),
	)

/** How hard a session thinks: as picked, else as its project has it, else the model's own. */
const effortOf = (picked: Effort | null, project: Effort | null): Effort =>
	picked ?? project ?? "default"

/** What a project gives each session it starts: nothing before it is read, or with none picked. */
const givenBy = (project: string | null, projects: Parameters<typeof liveProjectsOf>[0]) => {
	const found = liveProjectsOf(projects).find((each) => each.id === project)
	return { limit: found?.spend_limit ?? null, effort: found?.effort ?? null }
}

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

/** The issue a session is started from: it works on it, and is told it. */
export const StartIssue = Schema.Struct({
	id: Schema.String,
	/** KIR-12 */
	key: Schema.String,
	title: Schema.String,
	/** the issue's page, for a link back to it */
	path: Schema.String,
})
export type StartIssue = typeof StartIssue.Type

/** The session a new one carries on: what was asked, on which model, and what the new one is told of it. */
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
	/** what the new session is told of it, after what is asked (CodeCarryOn.ts) */
	preface: Schema.String,
})
export type StartAfter = typeof StartAfter.Type

/** What is said of a pull request to start from: the host may not say whether it is from a fork. */
const FORK_WORDS =
	"If this pull request is from a fork, or Kira can't tell, it is someone else's code: the session reads it with none of the project's secrets and none of its repository access."

const pullTyped = (typed: string) =>
	startFromOf(typed)._tag === "From" && typed.trim().startsWith("#")

/** The label of the field that says where a session starts from. */
const START_FROM_LABEL = "Start from a branch or a pull request"

/** What a session does with what is asked: the work, a plan first, or an answer and no work. One of them. */
const Way = Schema.Literals(["work", "plan", "answer"])
type Way = typeof Way.Type

/** Each way, as the start field offers it: a few words, and all of what it means. */
export const WAYS: Readonly<Record<Way, { readonly label: string; readonly means: string }>> = {
	work: { label: "Do the work", means: "It starts on what you ask at once." },
	plan: {
		label: "Plan first",
		means: "It proposes a plan and waits for a yes before changing anything.",
	},
	answer: { label: "Only answer", means: "It reads the code and answers, and no work starts." },
}

/** Whether it stops to ask, as the start field offers it. */
export const ASKS = {
	label: "Ask first",
	means: "It asks before it runs commands or changes files.",
	not: "It runs commands and changes files without asking.",
} as const

/** What the control that holds these is called aloud, before what stands. */
const HOW_LABEL = "How it works"

/** What stands, on the control: never silent about a session that will not ask. */
const howWords = (way: Way, asks: boolean): string => {
	switch (way) {
		case "work":
			return asks ? "Asks first" : "Doesn't ask"
		case "plan":
			return asks ? "Plans first, asks" : "Plans first, doesn't ask"
		case "answer":
			// it has nothing to run or change files with: there is nothing to ask about
			return "Only answers"
	}
}

/** The same in full, for a pointer at rest on the control and for a screen reader. */
const howMeans = (way: Way, asks: boolean): string =>
	way === "answer" ? WAYS.answer.means : `${WAYS[way].means} ${asks ? ASKS.means : ASKS.not}`

/** The one thing to know before sending to the host; the rest is behind "What's sent". */
export const READ_BY_ALL = "Everyone in this workspace can read what you ask and what it does."

/** Whether a session asks first, by the choice: on until its person turns it off. */
const asksOf = (choice: AsksChoice) => choice._tag === "NeverChosen" || choice.on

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
	PickedAgent: { harness: Schema.String, model: Schema.String, effort: Effort },
	TypedSpend: { text: Schema.String },
	PickedMachine: { machine: Schema.String },
	ToggledAsks: { asks: Schema.Boolean },
	PickedWay: { way: Way },
	ReadAsks: { choice: AsksChoice },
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
	/** what is in the box, as it changes */
	Typed: { text: Schema.String },
	/** where it starts from, as typed */
	TypedStartFrom: { text: Schema.String },
	/** the words written after Send are kept for the session's box: the page may move there */
	Carried: { id: Schema.String },
})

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
	const me = Option.getOrUndefined(AsyncResult.value(queries.me))
	return Option.getOrElse(AsyncResult.value(queries.machines), () => [])
		.filter((machine) => machine.owner === me?.email)
		.map(({ id, name, online }) => ({ id, name, online }))
}

/** The models the host can run; none while unread, or when no host is set up. */
const modelsOf = (models: AsyncResult.AsyncResult<ReadonlyArray<string>, unknown>) =>
	Option.getOrElse(AsyncResult.value(models), (): ReadonlyArray<string> => [])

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

export const StartSession = Html.component({
	name: "StartSession",
	props: Schema.Struct({
		/** The project the session is filed under; the page's to hold. */
		project: Schema.NullOr(Schema.String),
		/** The message it starts from, when it does: its words are what is asked first. */
		from: Schema.NullOr(StartFrom),
		/** The issue it works on, when it is started from one: it runs where it is picked, told the issue. */
		issue: Schema.optional(Schema.NullOr(StartIssue)),
		/** The session it carries on, when it does: it runs on the host, as that one did, told of it. */
		after: Schema.optional(Schema.NullOr(StartAfter)),
		/** Words the box starts with, for its person to change: never sent by themselves. */
		draft: Schema.optional(Schema.String),
	}),
	// the pickers' words: Kira's, from the shell
	reads: { locale: localeSource },
	model: Schema.Struct({
		harness: MachineHarness,
		where: Where,
		/** the host's model picked; null takes its first */
		model: Schema.NullOr(Schema.String),
		/** whether a session on the host stops to ask before commands and file changes */
		asks: AsksChoice,
		/** how hard it thinks, once picked; null is as its project has it */
		effort: Schema.NullOr(Effort).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** the most it may spend, once typed; null is as its project has it, and nothing typed is no limit */
		spend: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** what it does with what is asked: picked each time, never kept */
		way: Way.pipe(Schema.withDecodingDefaultKey(Effect.succeed("work" as const))),
		outcome: Schema.NullOr(Outcome),
		/** what is in the box: written after Send, it goes with the page to the new session */
		typed: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
		/** the files picked in the composer, by its ids for them, until the session starts */
		held: Schema.Array(
			Schema.Struct({ id: Schema.String, file: Schema.instanceOf(globalThis.File) }),
		).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** where it starts from, as typed: a branch, or #12 for a pull request; nothing for its project's base */
		startFrom: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
		/** the files that did not go with its first words, said once it starts */
		notGiven: Schema.Array(NotGiven).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	}),
	message: StartSessionMessage,
	events: StartSessionEvents,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		machines: { query: Machines, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		models: { query: CodeModels, args: () => ({}) },
		// what the workspace's keys pay for: said when the host has nothing to run a session on
		keys: { query: ModelKeysOf, args: () => ({}) },
		// the tools installed on the machine it starts on, asked of the machine itself
		setup: {
			query: MachineSetupOf,
			args: ({ props, model, queries }) => {
				const machine =
					(props.after ?? null) !== null ||
					!startDrawn(queries) ||
					hosted(model.where, modelsOf(queries.models))
						? undefined
						: machineOf(mineOf(queries), model.where)
				return machine === undefined ? undefined : { id: machine.id }
			},
		},
	},
})
	.make({
		init: ($) => ({
			harness: "claude-code" as const,
			where: { _tag: "Unpicked" },
			// one that carries a session on starts on that session's model
			model: $.props.after?.model ?? null,
			asks: { _tag: "NeverChosen" as const },
			effort: null,
			spend: null,
			way: "work" as const,
			outcome: null,
			typed: "",
			held: [],
			startFrom: "",
			notGiven: [],
		}),
		update: ($, message) => {
			// the session on the host: its model, what it is asked, and (when files went ahead) its id
			const hostedStart = (
				id: string | undefined,
				text: string,
				model: string,
				attached: ReadonlyArray<SentFile> = [],
			) => {
				const issue = $.props.issue ?? null
				const after = $.props.after ?? null
				const spend =
					$.model.spend === null ? ({ _tag: "AsItsProject" } as const) : limitFrom($.model.spend)
				return HostCode.make({
					...(id === undefined ? {} : { id }),
					...(attached.length === 0 ? {} : { attached }),
					...startOf($.props.project, $.queries.projects, $.model.startFrom),
					// what it is told of the earlier session comes after what is asked
					prompt: after === null ? text : `${text.trim()}${after.preface}`,
					project: $.props.project,
					model,
					askedIn: $.props.from?.id ?? null,
					issue: issue?.id ?? null,
					...(asksOf($.model.asks) ? { asks: "commands_and_files" as const } : {}),
					// a session that carries another on goes on from where it was: no plan to ask for first
					...($.model.way === "plan" && after === null ? { planFirst: true } : {}),
					...($.model.way === "answer" && after === null ? { askOnly: true } : {}),
					...($.model.effort === null
						? {}
						: { effort: $.model.effort === "default" ? null : $.model.effort }),
					// what can't be read as an amount was refused before this: see Sent
					...(spend._tag === "Limit"
						? { spendLimit: spend.micros }
						: spend._tag === "None"
							? { spendLimit: null }
							: {}),
				})
			}
			// the session on a person's own machine, on the tool picked there
			const machineStart = (id: string | undefined, text: string, machine: string) => {
				const issue = $.props.issue ?? null
				return StartCode.make({
					...(id === undefined ? {} : { id }),
					prompt: text,
					project: $.props.project,
					machine,
					harness: toolOf($.model.harness, toolsOn($.queries.setup)),
					askedIn: $.props.from?.id ?? null,
					...(issue === null ? {} : { issue: issue.id }),
					...startOf($.props.project, $.queries.projects, $.model.startFrom),
				})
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
				PickedAgent: ({ harness, model, effort }) =>
					harness === HOST
						? $.evolve({
								model,
								// picking a model alone leaves the effort as its project has it
								...(effort ===
								effortOf($.model.effort, givenBy($.props.project, $.queries.projects).effort)
									? {}
									: { effort }),
							})
						: Schema.is(MachineHarness)(harness)
							? $.evolve({ harness })
							: $.model,
				PickedMachine: ({ machine }) =>
					$.evolve({
						where: machine === HOST ? { _tag: "Host" } : { _tag: "Machine", id: machine },
					}),
				ToggledAsks: ({ asks }) =>
					$.evolve({ asks: { _tag: "Chosen", on: asks } }).run(
						KeepAsks.make({ on: asks }).pipe(Command.asNoop),
					),
				ReadAsks: ({ choice }) => $.evolve({ asks: choice }),
				PickedWay: ({ way }) => $.evolve({ way }),
				Sent: ({ text, request, files }) => {
					// where it starts from is asked of a project that has a repository, and only then
					const place = startsFrom($.props.project, $.queries.projects, $.model.startFrom)
					if (place._tag === "Refused") {
						return $.evolve({ outcome: refused(request, place.why) })
					}
					const models = modelsOf($.queries.models)
					const after = $.props.after ?? null
					const picked = files.flatMap(
						(id) => $.model.held.find((held) => held.id === id)?.file ?? [],
					)
					// one that carries a session on runs where that one did, on the host; a session from an
					// issue runs where it is picked, and is told the issue either way
					if (after !== null || hosted($.model.where, models)) {
						const spend = limitFrom($.model.spend ?? "")
						if (spend._tag === "Refused") {
							return $.evolve({ outcome: refused(request, spend.why) })
						}
						const model = modelOf($.model.model, models)
						return model === undefined
							? after === null
								? $.model
								: $.evolve({
										outcome: refused(
											request,
											"A session that carries one on runs on the agent service, and none is set up here.",
										),
									})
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
					return picked.length > 0
						? $.evolve({ outcome: pending(request), notGiven: [] }).run(
								giveFiles(text, picked, machine.id),
							)
						: $.evolve({ outcome: pending(request) }).run(
								machineStart(undefined, text, machine.id).pipe(answered),
							)
				},
				Attached: ({ ids, added }) =>
					$.evolve({ held: (held) => [...held, ...added].filter((one) => ids.includes(one.id)) }),
				Held: ({ id, machine, text, attached, failed }) => {
					const request = $.model.outcome?.request ?? ""
					if (machine !== null) {
						return $.set($.model).run(machineStart(id, text, machine).pipe(answered))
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
				Typed: ({ text }) => $.evolve({ typed: text }),
				TypedSpend: ({ text }) => $.evolve({ spend: text }),
				TypedStartFrom: ({ text }) => $.evolve({ startFrom: text }),
				Carried: ({ id }) => $.set($.model).emit(StartSessionEvents.Started({ id })),
			})
		},
		view: (h, model) => {
			const mine = mineOf(h.queries)
			const models = modelsOf(h.queries.models)
			// the service is there and takes keys from Kira: a session with nothing to run on is a
			// key to be added, not a service to be set up
			const keysConnected =
				AsyncResult.isSuccess(h.queries.keys) &&
				AsyncResult.getOrElse(h.queries.keys, () => ({
					service: { connected: false, canKeepKeys: false },
					providers: [],
				})).service.connected
			const issue = h.props.issue ?? null
			const after = h.props.after ?? null
			const onHost = after !== null || hosted(model.where, models)
			const machine = onHost ? null : machineOf(mine, model.where)
			const given = givenBy(h.props.project, h.queries.projects)
			const spend = model.spend ?? limitText(given.limit)
			const effort = effortOf(model.effort, given.effort)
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
						? `${mine.length === 1 ? `${mine[0]?.name ?? "Your machine"} is` : "Your machines are"} offline. Run the Kira connector there and a session can start on it.`
						: null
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
										"Or run sessions on a machine of your own: your computer, or any machine or container that runs the Kira connector (the small program that links a machine to Kira).",
								),
							connect,
						)
				}
				return h.div.attrs({ role: "status", ...sx(styles.nowhere) }).children(
					h.p
						.attrs(sx(styles.note))
						.children(
							yours ??
								"Nothing here can run a session yet. Connect a machine of your own: your computer, or any machine or container that runs the Kira connector (the small program that links a machine to Kira), with the coding tools signed in there.",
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
							: "Or set up the agent service, which runs sessions in the cloud for the whole workspace: whoever runs it sets CHECKFU_URL and CHECKFU_API_KEY and deploys again. The README says how.",
					),
				)
			}
			const from = h.props.from
			// one that must run on the host, where the host offers nothing to run it on: said before
			// a word is typed, not after it is sent
			if (after !== null && models.length === 0) {
				const what = "A session that carries one on"
				return h.p.attrs({ role: "status", ...sx(styles.note) }).children(
					AsyncResult.isFailure(h.queries.models)
						? `${what} runs on the agent service, and it could not be reached. Reload to try again.`
						: keysConnected
							? [
									`${what} runs on the agent service, and it has nothing to run on yet. Add a key in `,
									h.a
										.attrs({
											href: AppRoute.SettingsSection.href({ params: { section: "models" } }),
											...sx(styles.fromLink),
										})
										.children("Settings → AI models"),
									".",
								]
							: `${what} runs on the agent service, and none is set up here.`,
				)
			}
			return h.div
				.onMount(ReadAsks().pipe(Mount.map((choice) => StartSessionMessage.ReadAsks({ choice }))))
				.children(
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
					// what it works on, and what that does
					issue !== null &&
						h.p
							.attrs(sx(styles.note, styles.from))
							.children(
								"Works on ",
								h.a
									.attrs({ href: issue.path, ...sx(styles.fromLink) })
									.children(`${issue.key} ${issue.title}`),
								". It is told the issue and the latest of its thread, and the issue moves to In progress if it has not started.",
							),
					// which session it carries on, and what the new one is told
					after !== null &&
						h.p.attrs(sx(styles.note, styles.from)).children(
							"Carries on from ",
							h.a.attrs({ href: after.path, ...sx(styles.fromLink) }).children(after.title),
							// a title that ends its own sentence is not given a second stop
							`${/[.!?…]$/u.test(after.title) ? "" : "."} The new session is told which one that was, how it ended and where its work was. It starts on a branch of its own.`,
						),
					Composer(h, {
						key: "start",
						props: {
							label: "Start a session",
							agentId: "code-start",
							placeholder:
								after !== null && after.asked === ""
									? "What should it do next?"
									: "Describe an issue, a bug, or a question about the code…",
							outcome: model.outcome,
							hints: false,
							attachments: true,
							// the page is this one question: the caret is in it, where the pointer is fine (on a
							// touch screen that would raise the keyboard over the page before it is read)
							autoFocus: "fine",
							// read once as it mounts: the message's words, for the person to change before sending
							...(after !== null
								? after.asked === ""
									? {}
									: { initialDraft: after.asked }
								: from === null
									? issue === null
										? h.props.draft === undefined
											? {}
											: { initialDraft: h.props.draft }
										: { initialDraft: `Work on ${issue.key}: ${issue.title}` }
									: { initialDraft: from.body }),
						},
						onEmit: (event) =>
							event._tag === "Drafted"
								? StartSessionMessage.Typed({ text: event.text })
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
							tools: pickers(h, {
								projects: liveProjectsOf(h.queries.projects),
								project: h.props.project,
								harness: toolOf(model.harness, toolsOn(h.queries.setup)),
								harnesses: toolsOn(h.queries.setup),
								picked: (choice) => StartSessionMessage.PickedAgent(choice),
								pickedProject: (project) => StartSessionMessage.PickedProject({ project }),
								machines: mine,
								machine,
								models,
								model: modelOf(model.model, models) ?? null,
								effort,
								spend,
								typedSpend: (text) => StartSessionMessage.TypedSpend({ text }),
								pickedMachine: (id) => StartSessionMessage.PickedMachine({ machine: id }),
								startFrom:
									after === null &&
									liveProjectsOf(h.queries.projects).some(
										(each) => each.id === h.props.project && each.repo !== null,
									)
										? model.startFrom
										: null,
								typedStartFrom: (text) => StartSessionMessage.TypedStartFrom({ text }),
								// on a machine its own tool asks, in its terminal: the choice is the host's alone
								how: onHost
									? { way: after === null ? model.way : null, asks: asksOf(model.asks) }
									: null,
								pickedWay: (way) => StartSessionMessage.PickedWay({ way }),
								toggledAsks: (asks) => StartSessionMessage.ToggledAsks({ asks }),
							}),
						},
					}),
					// what a limit and an effort mean, once either is set
					onHost &&
						(spend.trim() !== "" || effort !== "default") &&
						h.p
							.attrs({ role: "note", ...sx(styles.note, styles.shared) })
							.children(
								[spend.trim() === "" ? "" : LIMIT_NOTE, effort === "default" ? "" : EFFORT_NOTE]
									.filter((part) => part !== "")
									.join(" "),
							),
					// a pull request from a fork is someone else's code: said before the session starts
					pullTyped(model.startFrom) &&
						h.p
							.attrs({
								role: "status",
								"aria-label": "Starting from a pull request",
								...sx(styles.note, styles.shared),
							})
							.children(FORK_WORDS),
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
															...(project.repo === null ? [] : [pushesTo(project.repo)]),
															...(project.vaults === null
																? []
																: [secretsFrom(vaultsOf(project.vaults).length, project.repo)]),
														]
													: [],
											),
											SPENDS,
										].map((line) => h.li.children(line)),
									),
								)
							: "Everyone in this workspace can read what you ask here and watch the terminal. Only you can type in it.",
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
