import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { canUseExamples } from "@kira/board/AutomationOutputs"
import { HookAddress } from "./HookAddress.ts"
import { keptDrawn } from "./Drawn.ts"
import { LoadingShape, PageLoading } from "./PageLoading.ts"
import { ownPresses } from "./ui/uicontext/components/OwnKeys.ts"
import { pillStyle } from "./ui/uicontext/components/PillRow.ts"
import { flow, triggerIcon } from "./AutomationFlow.ts"
import { atOnceWords } from "./AutomationPaceFields.ts"
import { turnedAway, TurnedAwayList } from "./AutomationTurnedAway.ts"
import { VersionFlow } from "./AutomationVersionFlow.ts"
import { BotFace } from "./bots/Face.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import { ArchivedBanner } from "./ArchivedBanner.ts"
import * as stylex from "@stylexjs/stylex"
import { firstRunsAs, runsAsChoices } from "./RunsAs.ts"
import { openChannels } from "./AutomationTells.ts"
import {
	Channels,
	HostedBots,
	actorsOf,
	AutomationOf,
	BotNames,
	Bots,
	ConnectionsOf,
	EditAutomation,
	failureText,
	GetMe,
	prefixShown,
	actorName,
	nameOf,
	AutomationSamplesOf,
	AutomationActionsOf,
	AutomationSecretsOf,
	MakeAutomationHook,
	People,
	ReadRunInput,
	ReadRunOutputs,
	RetryAutomationRun,
	StopAutomationRun,
	TryAutomationStep,
	RunAutomationNow,
	TablesOf,
	Docs,
	SaveAutomationDraft,
	TurnOffAutomation,
	TurnOnAutomation,
} from "./Kira.ts"
import { AskedSaid, BUSY, ended, IDLE, isBusy, withoutFailure } from "./Asked.ts"
import type { AutomationRun, AutomationVersion } from "@kira/board/Automations"
import { nameIn, namesFrom, columnsFor, docsNamed } from "./AutomationNames.ts"
import { OutwardPolicy, POLICY_WORDS, startingPolicy } from "@kira/board/Outward"
import {
	Backlog,
	Definition,
	automationNodeCountOf,
	outwardOf,
	startsNothing,
	STOPS_AFTER,
	upTo,
} from "@kira/board/Automations"
import { atOnceOf, queueMostOf } from "@kira/board/AutomationPace"
import { needsHostAt } from "@kira/board/AutomationLocal"
import { spends as stepsSpend } from "@kira/board/AutomationDefinition"
import { Clock, Effect, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, Router, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { hostMissing, hostNotice } from "./AutomationsPage.ts"
import { leavePrompt, saveAfterPause } from "./SaveAfterPause.ts"
import { whenHidden } from "./WhenHidden.ts"
import { AutomationHandOver } from "./AutomationHandOver.ts"
import {
	endedWords,
	lifeOf,
	lifeWords,
	goesOn,
	numberOf,
	onVersion,
	archivedNow,
	runsAsWords,
	standingIn,
	ringOf,
	retrySendsAgain,
} from "./AutomationWords.ts"
import type { RunFailed } from "./RunSteps.ts"
import { RunFailure, runFailed } from "./RunSteps.ts"
import {
	Builder,
	focusAfter,
	LISTEN_MOST,
	Listen,
	RunsPart,
	StepCard,
	stepDrag,
	openChatBotOf,
	openToolConnectionOf,
} from "./AutomationBuilder.ts"
import { CatalogEntryOf } from "./bots/ConnectApp.ts"
import { WebhookSample } from "@kira/board/WebhookSamples"
import { onlyMovesCaret } from "./AutomationPillField.ts"
import { queuePeople } from "./AutomationQueuePart.ts"
import {
	Building,
	definitionOf,
	edited,
	formOf,
	stepAfter,
	Unbuildable,
	Form,
	FormEdit,
	nameWords,
	savedOf,
	STARTER,
} from "./AutomationForm.ts"
import { KeepDraft, keptDraftLayer, ReadDraft } from "./ui/uicontext/components/KeptDraft.ts"
import { discardedUndo, Kept, KEPT, unsavedKey } from "./UnsavedText.ts"
import { stepCalled, filteredWords } from "./AutomationSteps.ts"
import { REMADE_SAID_FOR, remadeWords } from "./CodeStart.ts"
import { ago } from "./Dates.ts"
import { capitalized } from "./ScheduleWords.ts"
import type { Failure } from "./kira/Client.ts"
import { nowOf, nowSource } from "./Now.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { PropertyFact, PropertyPickers } from "./PropertyPickers.ts"
import type { Fact, PickerRow } from "./PropertyPickers.ts"
import { quietList } from "./QuietRow.ts"
import { otherSide, record, RecordLayout, sideKey, SideField, sideToggle } from "./RecordPage.ts"
import { pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import {
	AppRoute,
	automationHref,
	automationRunHref,
	automationRunsHref,
	automationTabHref,
	automationVersionHref,
	automationsHref,
	botsYoursHref,
} from "./routes.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLabel } from "./ui/uicontext/components/Button.ts"
import { archivingTo, ArchivingField, AS_READ, READ_BACK } from "./Archiving.ts"
import { AutomationSecretsSection } from "./AutomationSecretsSection.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import type { Glyph } from "./ui/uicontext/components/domain/Glyph.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { GlyphView } from "./ui/uicontext/components/Glyph.ts"
import { Select, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { BackupModels, CodeModels } from "./CodeRun.ts"
import { CyclesOf } from "./kira/Cycles.ts"
import { LabelsOf } from "./kira/Labels.ts"
import { Projects } from "./kira/Issues.ts"
import { AutomationsOf, AutomationsPausedOf, hookAddress } from "./kira/Automations.ts"
import { peopleOf, projectsOf } from "./kira/Selectors.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { GetDoor, sayDoor } from "./settings/Door.ts"
import { madeAddressSource, MadeAddressKey, MadeAddressMessage } from "./MadeAddress.ts"
import { touchArea } from "./ui/uicontext/components/touch.stylex.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import {
	color,
	corner,
	font,
	signal,
	space,
	status as statusColor,
	weight,
} from "./ui/uicontext/components/tokens.stylex.ts"
import {
	ADDRESSED,
	EMAIL_STARTS_NOTHING,
	causeWords,
	draftHeading,
	isAddressed,
	money,
	newerSaved,
	takingOf,
	takingOverMeans,
	triggerWords,
} from "./AutomationPageWords.ts"
import { plural } from "./Plural.ts"
import {
	ARCHIVE_MEANS,
	STAYS_ON,
	TEST_TO_HERE,
	TEST_WITHOUT_TURNING_ON,
	TRY_SENDS,
	TRY_THINKS,
	UNBUILDABLE_SAYS,
	keptOpenDraftFrom,
	keptOpenDraftText,
	keptPlace,
	madeFromWords,
	newAddressMeans,
	standingRing,
	testSpends,
	wouldWords,
} from "./AutomationPageWording.ts"
import { refusedAs, stillOpen } from "./StillOpen.ts"

// One automation: whether it is on, its newest version (the trigger, each step, and anything
// that keeps it from being turned on), and turning that version on. A person turns on exactly
// the version shown here, choosing for each step that reaches outside whether every run may go
// ahead or each one waits for a yes. A draft an untrusted bot saved says so before anything.

const styles = stylex.create({
	callerLink: { display: "block" },
	/** a card's name that opens a new draft at its step: a title until pointed at */
	openStep: {
		appearance: "none",
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: "inherit",
		fontFamily: "inherit",
		textAlign: "start",
		cursor: "pointer",
		textDecorationLine: { default: "none", ":hover": "underline" },
		textUnderlineOffset: 3,
		// a finger gets 44px around its words
		position: { default: null, "@media (pointer: coarse)": "relative" },
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
	},
	column: {
		paddingBlock: space.xl,
		paddingInline: space.md,
		display: "flex",
		flexDirection: "column",
		gap: space.lg,
	},
	/** what turning it on will do, under the state: a line of its own among the rows or chips */
	stateNote: {
		margin: 0,
		flexBasis: "100%",
		paddingInline: space.sm,
		paddingBlockEnd: space.xs,
		fontSize: font.sm,
		color: color.muted,
	},
	/** what turning it on decides, under its properties */
	side: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		marginBlockStart: space.lg,
		paddingInline: space.sm,
	},
	glyph: { display: "grid", flexShrink: 0 },
	state: { margin: 0, fontSize: font.sm, fontWeight: weight.medium },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	section: { display: "flex", flexDirection: "column", gap: space.sm },
	// the whole block opens the run, its reason with it: the link in it reaches over all of it. SEEN on
	// live: the row lit up under the pointer, and only the words "Run 1" answered a press
	run: {
		position: "relative",
		display: "flex",
		flexDirection: "column",
		marginInline: -8,
		paddingInline: 8,
		borderRadius: corner.control,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":has(a:focus-visible)": `2px solid ${color.focusRing}` },
	},
	runRow: { marginInline: 0, paddingInline: 0, backgroundColor: "transparent" },
	runOpens: {
		color: "inherit",
		textDecoration: "none",
		outline: "none",
		"::after": { content: "''", position: "absolute", inset: 0 },
	},
	// what a run says under its line stands under its name, past the mark
	runUnder: { paddingInlineStart: 22, paddingBlockEnd: 6 },
	/** what is pressed for itself, above the link that covers the run */
	runAbove: { position: "relative", zIndex: 1 },
	runName: { flexShrink: 0, fontWeight: weight.medium },
	runLink: {
		color: "inherit",
		textDecorationLine: { default: "none", ":hover": "underline" },
	},
	// under its line, at full width, wrapping wherever it must. SEEN: in the line, a long reason
	// made the row wider than a 390 screen and pushed Retry off it
	why: { margin: 0, fontSize: font.sm, color: color.danger, overflowWrap: "anywhere" },
	kind: { flexShrink: 0, color: color.muted },
	// the step's words on top, its policy select under them: the side column is too narrow for both
	// on a line (SEEN at 1440: the words wrapped one to a line beside the select)
	outward: {
		display: "grid",
		gridTemplateColumns: "minmax(0, 1fr)",
		justifyItems: "start",
		gap: space.xs,
		paddingBlock: space.sm,
	},
	stepWords: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		minWidth: 0,
		maxWidth: "100%",
		fontSize: font.sm,
	},
	// a long step name gives way to an ellipsis; its title says it whole
	stepName: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	/** what a step does, in words, under its line */
	sentence: { margin: 0, fontSize: font.sm, color: color.muted, overflowWrap: "anywhere" },
	/** a row's own action, at its end */
	end: { marginInlineStart: "auto", flexShrink: 0 },
	versionHead: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.sm,
	},
	/** the version's name takes the row, so what is done with it stands together at its end */
	versionName: { flexGrow: 1 },
	backlog: {
		display: "flex",
		flexDirection: "column",
		alignItems: "flex-start",
		gap: space.sm,
		minWidth: 0,
	},
	actions: { display: "flex", gap: space.sm },
	tabs: {
		display: "flex",
		alignItems: "center",
		marginBlockEnd: space.sm,
		paddingBlockEnd: space.sm,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
	},
	link: { textDecoration: "none" },
	test: { display: "flex", flexDirection: "column", gap: space.xs },
})

/**
 * How the editor opens on a definition: in the builder when it can show it, else read-only, as it
 * was written outside the builder. `from` is the version the draft starts from (0 when there is
 * none yet): what its save replaces.
 */
const opening = (definition: Definition, from: number, step?: string) => {
	const shown = formOf(definition)
	return "form" in shown
		? AutomationPageMessage.OpenedBuilder({ form: shown.form, from, step })
		: AutomationPageMessage.OpenedUnbuildable({ definition, why: shown.why })
}

const Policy = OutwardPolicy

/**
 * The run a line is about, and until when the line holds: "Queued run 2." until it starts,
 * "Stopping run 2." until it has ended.
 */
const SaidAbout = Schema.Struct({
	run: Schema.String,
	until: Schema.Literals(["started", "ended"]),
})

/** How long Run now takes no press once it is turned on. */
const HOLD_MS = 1000

/**
 * Whether Run now takes a press. Turning it on shows Run now beside Turn off, which takes Turn on's
 * place; a moment's hold besides keeps a hurried second press from spending a run: Turned, it is
 * held until the page's clock is read, then Held until a time on that clock, then Open again.
 */
const RunPress = Schema.Union([
	Schema.TaggedStruct("Open", {}),
	Schema.TaggedStruct("Turned", {}),
	Schema.TaggedStruct("Held", { until: Schema.Int }),
])

const OPEN = { _tag: "Open" as const }

/**
 * Run now on one that is off: asked first whether to turn on the version shown and run it, then
 * TurningOn while that is on its way, and its run asked for once it is on.
 */
const RunAsk = Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	Schema.TaggedStruct("Asking", {}),
	Schema.TaggedStruct("TurningOn", {}),
])

const NOT_ASKING = { _tag: "Closed" as const }

const readExample = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.JsonObject))
const AutomationPageMessage = UiSchema.TaggedEnum({
	ChangedExample: { version: Schema.Int, step: Schema.String, text: Schema.String },
	/** ⌘.: the Properties shown, or put away */
	ToggledSide: {},
	/** the page opened: an address New automation made for it, the once, is taken to show here */
	Arrived: {},
	PickedPolicy: { step: Schema.String, policy: Policy },
	ClickedTurnOn: { backlog: Schema.NullOr(Backlog) },
	/** it ran as someone else until now: yes to its acting and spending as the reader, on this bot */
	ConfirmedTakeOver: {},
	CanceledTakeOver: {},
	/** turning it on came back: Run now, just shown, waits a moment before a press */
	TurnedOn: { error: Schema.NullOr(Schema.String) },
	/** turning it off came back, and the page has read it again */
	TurnedOff: { error: Schema.NullOr(Schema.String) },
	HeldUntil: { until: Schema.Int },
	Freed: { until: Schema.Int },
	ClickedTurnOff: {},
	ConfirmedOff: {},
	CanceledOff: {},
	/** the state's picker, beside the page as an issue's status is */
	OpenedState: {},
	ClosedState: {},
	TypedState: { query: Schema.String },
	/** "on", "latest" (a newer version on in place of the one that is), or "off" */
	PickedState: { value: Schema.String },
	ClickedRun: {},
	/** Run now on one that is off, asked about: turned on and run, or nothing */
	ConfirmedTurnOnAndRun: {},
	CanceledTurnOnAndRun: {},
	ClickedTry: { version: Schema.NullOr(Schema.Int) },
	/** a test that would spend is asked about first */
	AskedTest: { version: Schema.Int, step: Schema.String },
	CanceledTest: {},
	ClickedTest: { version: Schema.Int, step: Schema.String },
	ClickedRetry: { run: Schema.String },
	/** a retry the board refused: said by the run it was asked of */
	RetryRefused: { run: Schema.String, text: Schema.String },
	ClickedStop: { run: Schema.String, number: Schema.Int },
	/**
	 * `opens`: the run whose page opens, one just asked for by hand. `about`: the run
	 * `said` speaks of and until when it holds, so the line goes when the run has moved past it.
	 */
	Ran: {
		said: Schema.String,
		opens: Schema.NullOr(Schema.String),
		about: Schema.NullOr(SaidAbout),
	},
	ClickedMakeHook: {},
	/** asked first, as the address before stops working: a new one is made, or nothing is */
	ConfirmedMakeHook: {},
	CanceledMakeHook: {},
	MadeHook: { address: Schema.NullOr(Schema.String) },
	/** the signing secret's value typed in the trigger card, kept at once, held by no state */
	/** the card listens for a test request, from the moment the clock is read */
	ClickedListen: {},
	/** the heard request's Remove: the draft's sample is taken back out, and it listens for another */
	ClickedRemoveHeard: {},
	/** the listen started, at the moment it began */
	StartedListening: { since: Schema.Finite },
	/** the listen came to its five minutes, and hears no more */
	ListenedLong: { since: Schema.Finite },
	/** a test request arrived while the card listened: its body is the draft's sample now */
	SampleHeard: { sample: WebhookSample },
	/** read-only, as it was written outside the builder */
	OpenedUnbuildable: { definition: Definition, why: Schema.String },
	/** with the step it was opened at, whose name it starts in */
	OpenedBuilder: { form: Form, from: Schema.Int, step: Schema.optional(Schema.String) },
	/** a step's settings opened beside the path, or (null) closed */
	OpenedStep: { step: Schema.NullOr(Schema.String) },
	EditedForm: { edit: FormEdit },

	ClickedSave: {},
	ClosedEditor: {},
	/** Undo, after the editor's Discard: the draft it let go is open again, as it was */
	UndidDiscard: {},
	Done: { error: Schema.NullOr(Schema.String) },
	/** the webhook sample taken from the newest run's input */
	ClickedSampleFromRun: {},
	/** the fields of what a test's steps gave back, taken from its newest run */
	ClickedFieldsFromRun: {},
	/** one step of the draft tried without a run: its samples go with it */
	ClickedTryStep: { step: Schema.String, samples: Schema.Record(Schema.String, Schema.Json) },
	/** what a try's sample field holds, as it is typed */
	TypedTrySample: { step: Schema.String, path: Schema.String, value: Schema.String },
	/** the try came back: what the step would call, as the host resolved it */
	TriedStep: {
		step: Schema.String,
		verdict: Schema.String,
		actionName: Schema.NullOr(Schema.String),
		arguments: Schema.NullOr(Schema.Json),
	},
	/** the try came to nothing: the host refused it, or there is no host to ask */
	TryRefused: { step: Schema.String, why: Schema.String },
	/** what each step gave back, as JSON text by step id; empty when none gave fields */
	ReadOutputs: { outputs: Schema.Record(Schema.String, Schema.String) },
	/** that input, as it was read: empty when the run kept none to show */
	ReadSample: { words: Schema.String },
	Saved: { error: Schema.NullOr(Schema.String), address: Schema.NullOr(Schema.String) },
	TypedTitle: { title: Schema.String },
	/** typing in the title paused: what is typed is saved, and stays in the field as typed */
	TitlePaused: {},
	/** the save a pause or leaving the field sent was not kept: `was` is the title it was typed over again */
	TitleNotKept: { was: Schema.String, error: Schema.String },
	/** the save leaving the field sent was kept: `to` is the title now */
	TitleChanged: { to: Schema.String },
	ChangedTitle: { title: Schema.String },
	ClickedArchive: {},
	/** a new one begun from this one's newest draft */
	ClickedDuplicate: {},
	CanceledArchive: {},
	ConfirmedArchive: {},
	Archived: { error: Schema.NullOr(Schema.String) },
	/** an archived one back among the others, off as it was archived */
	ClickedRestore: {},
	Restored: { error: Schema.NullOr(Schema.String) },
	/** Enter in the title: it is kept as the field is left, and a title has one line */
	EnteredTitle: {},
	/** Escape in the title: the name it has is put back */
	EscapedTitle: {},
	/** a move away while the open draft holds changes: held, to ask first */
	Leaving: { attempt: Router.Attempt },
	StayedOnDraft: {},
	LeftDraft: {},
	/** the person and the automation are known: what the tab kept of an open draft is looked for */
	LookForKept: {},
	/** what the tab kept of an open draft, read: "" for none */
	ReadKept: { text: Schema.String },
	/** the open draft changed and rested: it is kept for a reload */
	KeepOpenDraft: {},
})

/** Discard, and its Undo: the two messages that leave Undo where it is (every other lets it go). */
const undoesOrDiscards = (message: typeof AutomationPageMessage.Type) =>
	message._tag === "ClosedEditor" || message._tag === "UndidDiscard"

/** No test request is listened for on the webhook's card. */
const LISTEN_IDLE: Listen = { _tag: "Idle" }

/** One step of the draft tried without a run: nothing yet, on its way, what it would call, or why not. */
const Trying = Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	Schema.TaggedStruct("Asking", { step: Schema.String }),
	Schema.TaggedStruct("Tested", {
		step: Schema.String,
		verdict: Schema.String,
		actionName: Schema.NullOr(Schema.String),
		arguments: Schema.NullOr(Schema.Json),
	}),
	Schema.TaggedStruct("Refused", { step: Schema.String, why: Schema.String }),
])
const NOT_TRYING: typeof Trying.Type = { _tag: "Idle" }

/** What a try says where this workspace has no agents' host to ask. */
const NO_HOST_TO_TRY = "There is no agent service in this workspace, so a step can't be tried."

/**
 * Reads the clock, so a listen on the webhook's card starts at the moment it began, and the
 * five minutes it may wait are said from there.
 */
const ListenAt = AppCommand.make("ListenAt", {}, () =>
	Effect.map(Clock.currentTimeMillis, (at) =>
		AutomationPageMessage.StartedListening({ since: Math.floor(at) }),
	),
)

/** Asks for a run of one that is on, now, and says what came of it. */
const runNow = (id: string) =>
	RunAutomationNow.make({ id }).pipe(
		Command.match({
			onSuccess: (ran) =>
				AutomationPageMessage.Ran({
					// run by hand to see it go, as a try is
					opens: ran.outcome === "admitted" ? ran.run : null,
					about: ran.outcome === "admitted" ? { run: ran.run, until: "started" } : null,
					said:
						ran.outcome === "admitted"
							? `Queued run ${ran.run.slice(ran.run.lastIndexOf(".") + 1)}.`
							: ran.outcome === "dropped"
								? `No run started: ${ran.why}`
								: "No run started.",
				}),
			onFailure: (failure: typeof Failure.Type) =>
				AutomationPageMessage.Done({ error: failureText(failure) }),
		}),
	)

/** Run now's press, held for a while after it was turned on, as the page's clock says. */
const holding = (
	press: typeof RunPress.Type,
): ReadonlyArray<Subscription.Subscription<typeof AutomationPageMessage.Type>> =>
	press._tag === "Turned"
		? [
				Subscription.make("run-held", "turned", () =>
					Stream.fromEffect(
						Effect.map(Clock.currentTimeMillis, (at) =>
							AutomationPageMessage.HeldUntil({ until: Math.floor(at) + HOLD_MS }),
						),
					),
				),
			]
		: press._tag === "Held"
			? [
					Subscription.make("run-held", press.until, (until) =>
						Stream.fromEffect(
							Effect.flatMap(Clock.currentTimeMillis, (at) =>
								Effect.as(
									Effect.sleep(Math.max(0, until - at)),
									AutomationPageMessage.Freed({ until }),
								),
							),
						),
					),
				]
			: []

const TitleField = Html.ref("AutomationPage.title", "textarea")
/** Enter keeps the title, never a second line, and Escape puts it back; a word being composed is typing. */
const titleKey = ({ key, composing }: { readonly key: string; readonly composing: boolean }) =>
	composing
		? undefined
		: key === "Enter"
			? AutomationPageMessage.EnteredTitle()
			: key === "Escape"
				? AutomationPageMessage.EscapedTitle()
				: undefined

/** No draft is being written. */
const CLOSED = { _tag: "Closed" as const }

/** Why a run failed, under its line; its Details are opened there, so they are above the run's link. */
const RunWhy = <M>(h: Html.H<M>, failed: RunFailed) =>
	h.div
		.attrs(sx(styles.runUnder, failed.raw.length > 0 && styles.runAbove))
		.children(RunFailure(h, failed))

/** How a run stands, as the one mark every list and page shows for it. */
export const runRing = (
	run: Pick<AutomationRun, "state" | "endedHow" | "life">,
	label: string = lifeWords(lifeOf(run)),
): Glyph => {
	const life = lifeOf(run)
	switch (life._tag) {
		case "Queued":
			return { _tag: "Ring", color: statusColor.backlog, progress: 0, dashed: true, label }
		case "Running":
		case "Stopping":
			return { _tag: "Ring", color: statusColor.progress, progress: 0.5, label }
		case "Waiting":
			return { _tag: "Ring", color: signal.warning, progress: 0.25, label }
		case "Ended":
			switch (life.how) {
				case "done":
				case "filtered":
					return { _tag: "Ring", color: signal.success, progress: 1, mark: "check", label }
				case "failed":
					return { _tag: "Ring", color: signal.danger, progress: 1, mark: "cross", label }
				case "over_budget":
					return { _tag: "Ring", color: signal.warning, progress: 1, mark: "cross", label }
				case "stopped":
					return { _tag: "Ring", color: statusColor.canceled, progress: 1, mark: "slash", label }
			}
	}
}

/**
 * Whether what was said of a run still holds: while the run has not moved past what was said of
 * it, and while the page has not read the run yet. What was said of no run holds until the next ask.
 */
export const stillTrue = (
	about: typeof SaidAbout.Type | null,
	runs: ReadonlyArray<{ readonly id: string; readonly state: string }>,
): boolean => {
	const run = about === null ? undefined : runs.find((each) => each.id === about.run)
	return (
		about === null ||
		run === undefined ||
		(about.until === "started" ? run.state === "queued" : run.state !== "ended")
	)
}

/** A step dragged to another place in its list: the same edit the keys make. */
const StepDrag = stepDrag<typeof AutomationPageMessage.Type>("AutomationPage.StepDrag", (edit) =>
	AutomationPageMessage.EditedForm({ edit }),
)

export const AutomationPage = Html.component({
	name: "AutomationPage",
	props: Schema.Struct({
		id: Schema.String,
		/** the page's part, from the address (`?tab=`): its build unless said otherwise */
		tab: Schema.optional(Schema.Literals(["build", "runs", "versions", "settings"])),
	}),
	model: Schema.Struct({
		/** what was last asked of the board from here; the next ask takes down what the last came to */
		asked: AskedSaid,
		/**
		 * The run that what was last said is about ("Queued try 1…", "Stopping run 3."), and until
		 * when it holds. The line goes once the run has moved past that, and its row says the rest.
		 * Null when what was said is about no run.
		 */
		about: Schema.NullOr(SaidAbout),
		/** the policies picked here, over each step's starting one */
		picked: Schema.Record(Schema.String, Policy),
		/** the test being asked about before it runs, since it would spend; null when none is */
		examples: Schema.optional(
			Schema.Struct({ version: Schema.Int, values: Schema.Record(Schema.String, Schema.String) }),
		),
		testing: Schema.NullOr(Schema.Struct({ version: Schema.Int, step: Schema.String })),
		/**
		 * The version the open draft started from (0: none yet). Its save says it replaces this
		 * one, so the board refuses it once a newer version exists. Set as the editor opens.
		 */
		from: Schema.Int,
		/**
		 * The draft being written, in the builder; Closed when none is; Unbuildable, read-only, when
		 * what was asked for can't be held by the builder.
		 */
		draft: Schema.Union([Schema.TaggedStruct("Closed", {}), Building, Unbuildable]),
		/** whether the open draft was changed since it opened: it is only here until it is saved */
		changed: Schema.Boolean,
		/** the step whose settings are open beside the path, by its id; none when null */
		step: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** a move away held while the open draft holds changes, until the person says to leave or stay */
		leaving: Schema.NullOr(Router.Attempt),
		/**
		 * A changed draft the editor's Discard let go, and the version it started from, for Undo:
		 * until another draft is opened or saved
		 */
		letGo: Schema.Union([
			Kept,
			Schema.TaggedStruct("Discarded", {
				draft: Building,
				from: Schema.Int,
			}),
		]).pipe(Schema.withDecodingDefaultKey(Effect.succeed(KEPT))),
		/** a webhook address just made, shown this once */
		address: Schema.NullOr(Schema.String),
		/** whether making a new address is being asked about before it is made */
		askingHook: Schema.Boolean,
		/** a test request listened for on the webhook's card: Idle, or Listening since a moment */
		listen: Listen.pipe(Schema.withDecodingDefaultKey(Effect.succeed(LISTEN_IDLE))),
		/** one step of the draft tried without a run: how its try stands, by its step */
		trying: Trying.pipe(Schema.withDecodingDefaultKey(Effect.succeed(NOT_TRYING))),
		/** what is typed for a try's samples, by the step and the field path each fills */
		trySamples: Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.String)).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed({})),
		),
		/**
		 * What is typed in its title, until it is kept; null when nothing is. `saw` is the title
		 * it was typed over: the one shown as the typing began, then each one a pause saved.
		 */
		// a page kept in the browser's history by an earlier build has none: nothing typed
		naming: Schema.NullOr(Schema.Struct({ words: Schema.String, saw: Schema.String })).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		/** whether archiving it is being asked about before it is done */
		archiving: Schema.Boolean,
		confirmOff: Schema.optional(Schema.Boolean),
		/** the state's picker, while it is open, and what is typed in it */
		picker: Schema.NullOr(Schema.Struct({ key: Schema.Literals(["state"]), query: Schema.String })),
		/** whether Run now takes a press, held a moment after it was turned on */
		press: RunPress,
		/**
		 * turning it on would make it the reader's, where it is someone else's: asked about first, with
		 * the bot picked for it (null for the first that can); null when nothing is asked
		 */
		taking: Schema.NullOr(
			Schema.Struct({ backlog: Schema.NullOr(Backlog), thenRun: Schema.Boolean }),
		).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** Run now on one that is off: asked about, then turning it on to run it */
		runAsk: RunAsk.pipe(Schema.withDecodingDefaultKey(Effect.succeed(NOT_ASKING))),
		/**
		 * Its turning on or off, while on its way: the in-between piece archiving uses
		 * (Archiving.ts), `archived` there being what was asked of `on`. The button pressed says
		 * so at once, and another press sends nothing
		 */
		turning: ArchivingField,
		/** a retry refused, and why, said under the run it was asked of until a retry is asked again */
		refused: Schema.NullOr(Schema.Struct({ run: Schema.String, text: Schema.String })),
		/** its Properties, shown or put away by ⌘. */
		side: SideField,
	}),
	message: AutomationPageMessage,
	// Back, forward and a reload start no call again: nothing is on its way. An address shown once
	// is never written to the browser's history
	restore: (model) => ({
		...model,
		turning: AS_READ,
		taking: null,
		runAsk: NOT_ASKING,
		address: null,
		listen: LISTEN_IDLE,
	}),
	reads: {
		locale: localeSource,
		now: nowSource,
		made: madeAddressSource,
		looking: lookingSource,
	},
	queries: {
		preferences: ownKeysQuery,
		// where a webhook is delivered: the public door, since sign-in stands in front of the app
		door: { query: GetDoor, args: () => ({}) },
		// what a tool step may call, each with the actions confirmed on it
		connections: { query: ConnectionsOf, args: () => ({}) },
		detail: {
			query: AutomationOf,
			args: ({ props }) => ({ id: props.id }),
		},
		// what its webhook has delivered, read again and again while the card listens for a test
		// request: what it hears first is for the listen to take, from the moment it began
		samples: {
			query: AutomationSamplesOf,
			args: ({ model, props }) =>
				model.listen._tag === "Listening" ? { id: props.id } : undefined,
			onChange: (result) => {
				const heard = Option.getOrUndefined(stillOpen(result))
				const heardOne = heard?.samples[0]
				return heardOne !== undefined
					? AutomationPageMessage.SampleHeard({ sample: heardOne })
					: undefined
			},
		},
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		hosted: { query: HostedBots, args: () => ({}) },
		channels: { query: Channels, args: () => ({}) },
		secrets: { query: AutomationSecretsOf, args: () => ({}) },
		paused: { query: AutomationsPausedOf, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
		models: { query: CodeModels, args: () => ({}) },
		// a trigger's labels are said by name; archived ones too, as an issue shows them
		cycles: { query: CyclesOf, args: () => ({}) },
		labels: { query: LabelsOf, args: () => ({ archived: true }) },
		// the tables a condition on a row names, archived ones too
		tables: { query: TablesOf, args: () => ({ archived: true, inDocs: true }) },
		docs: {
			query: Docs,
			args: ({ model, queries }) =>
				docsNamed(
					model.draft._tag === "Building"
						? model.draft.form.trigger
						: Option.getOrElse(stillOpen(queries.detail), () => undefined)?.versions[0]?.definition
								.trigger,
				),
		},
		// a trigger may be in one project, said and picked by its name
		projects: { query: Projects, args: () => ({}) },
		// a "Run another automation" step picks one by its name
		automations: { query: AutomationsOf, args: () => ({}) },
		// the open tool step's API app, read while that step is open: its operations, and its name
		actions: {
			query: AutomationActionsOf,
			args: ({ model }) => {
				const connection = openToolConnectionOf(
					model.draft._tag === "Building" ? model.draft.form : null,
					model.step,
				)
				return connection === null ? undefined : { connection }
			},
		},
		// the models the open chat step's bot can run on beside its own
		otherModels: {
			query: BackupModels,
			args: ({ model, queries }) => {
				const bot = openChatBotOf(
					model.draft._tag === "Building" ? model.draft.form : null,
					model.step,
				)
				const made =
					bot === null
						? undefined
						: Option.getOrElse(stillOpen(queries.hosted), () => []).find((each) => each.id === bot)
				return made === undefined ? undefined : { model: made.model }
			},
		},
		app: {
			query: CatalogEntryOf,
			args: ({ model, queries }) => {
				const connection = openToolConnectionOf(
					model.draft._tag === "Building" ? model.draft.form : null,
					model.step,
				)
				const found =
					connection === null
						? undefined
						: Option.getOrElse(stillOpen(queries.connections), () => []).find(
								(each) => each.id === connection,
							)
				return found !== undefined && found.kind === "api" && found.catalogId !== null
					? { id: found.catalogId }
					: undefined
			},
		},
	},
})
	.make({
		init: () => ({
			asked: IDLE,
			about: null,
			from: 0,
			picked: {},
			testing: null,
			draft: CLOSED,
			letGo: KEPT,
			changed: false,
			step: null,
			leaving: null,
			address: null,
			askingHook: false,
			naming: null,
			archiving: false,
			picker: null,
			press: OPEN,
			taking: null,
			runAsk: NOT_ASKING,
			turning: AS_READ,
			refused: null,
			listen: LISTEN_IDLE,
			trying: NOT_TRYING,
			trySamples: {},
			side: "shown",
		}),
		subscriptions: ($) => {
			const naming = $.model.naming
			const saved = Option.getOrUndefined(stillOpen($.queries.detail))?.automation.latest ?? 0
			const keptKey = unsavedKey($.queries.me, keptPlace($.props.id))
			const detail = Option.getOrUndefined(stillOpen($.queries.detail))
			const drafting = $.model.draft._tag === "Building" ? $.model.draft.form.trigger.kind : null
			// the webhook's draft of an automation that is off, with its address made
			const standingOff =
				detail !== undefined &&
				onVersion(detail.automation) === null &&
				detail.automation.hookMadeAt !== null &&
				drafting === "webhook"
			const standing = standingOff && $.model.listen._tag === "Idle"
			return [
				pageKeys(ownPresses(ownKeysOf($), [sideKey(AutomationPageMessage.ToggledSide())])),
				Subscription.make("arrived", $.props.id, () =>
					Stream.make(AutomationPageMessage.Arrived()),
				),
				...holding($.model.press),
				// a draft of a webhook that is off listens as long as it is open: what is sent to its address
				// is kept as a sample either way, and the card says Listening, then Heard
				...(standing
					? [
							Subscription.make("listen-standing", "off", () =>
								Stream.make(AutomationPageMessage.ClickedListen()),
							),
						]
					: []),
				// a listen the person pressed, on an automation that is on, ends after five minutes
				...($.model.listen._tag === "Listening" && !standingOff
					? [
							Subscription.make("listen-ends", $.model.listen.since, (since) =>
								Stream.fromEffect(
									Effect.flatMap(Clock.currentTimeMillis, (at) =>
										Effect.as(
											Effect.sleep(Math.max(0, since + LISTEN_MOST - at)),
											AutomationPageMessage.ListenedLong({ since }),
										),
									),
								),
							),
						]
					: []),
				// who is reading it and what it is are known: look for a draft kept from before a reload
				keptKey !== null &&
					saved > 0 &&
					Subscription.make("automation-draft-look", keptKey, () =>
						Stream.make(AutomationPageMessage.LookForKept()),
					),
				// a changed draft is kept in the tab as it rests, so a reload brings it back
				keptKey !== null &&
					$.model.changed &&
					$.model.draft._tag === "Building" &&
					Subscription.make(
						"automation-draft-keep",
						keptOpenDraftText({ from: $.model.from, draft: $.model.draft }),
						() => Stream.make(AutomationPageMessage.KeepOpenDraft()),
					),
				// a changed draft asks before it is left, in the app and in the browser (a reload, a closed tab)
				...($.model.changed
					? [
							Router.blocked(`automation-draft:${$.props.id}`, (attempt) =>
								AutomationPageMessage.Leaving({ attempt }),
							),
							Subscription.make("automation-draft-leave", $.props.id, () => leavePrompt),
						]
					: []),
				// a title typed in is saved when typing pauses, not only when its field is left, and at
				// once when the page is hidden
				naming !== null &&
					saveAfterPause("automation-title", naming.words, () =>
						AutomationPageMessage.TitlePaused(),
					),
				naming !== null && whenHidden(AutomationPageMessage.TitlePaused()),
				// and a reload or a closed tab is asked about while it is not kept
				naming !== null &&
					naming.words.trim() !== "" &&
					naming.words.trim() !== naming.saw &&
					Subscription.make("automation-title-leave", "", () => leavePrompt),
			]
		},
		update: ($, message) => {
			const detail = Option.getOrUndefined(stillOpen($.queries.detail))
			// where this tab keeps the person's open draft of this automation, and letting it go
			const keptKey = unsavedKey($.queries.me, keptPlace($.props.id))
			const forgetKept = keptKey === null ? [] : [KeepDraft.make({ key: keptKey, text: "" })]
			const finished = (onDone: (error: string | null) => typeof AutomationPageMessage.Type) =>
				Command.match({
					onSuccess: () => onDone(null),
					onFailure: (failure: typeof Failure.Type) => onDone(failureText(failure)),
				})
			/** What turns it on now, by its kind: the live version's trigger. */
			const liveKind = detail?.versions.find((version) => version.number === detail.automation.live)
				?.definition.trigger.kind
			/** The explicit "Make a new address" press: the address before keeps working for ten
			 * minutes, then not, and the new one is shown the once. */
			const makeHook = () => {
				if (detail === undefined) {
					return $.evolve({ askingHook: false })
				}
				const door = Option.getOrUndefined(stillOpen($.queries.door))
				if (door === undefined) {
					// its address is built on the door's: unread, it would be given the wrong one
					return $.evolve({
						askingHook: false,
						asked: { _tag: "Failed", text: sayDoor($, "settings.door.unread") },
					})
				}
				const address = door.mail
				if (liveKind === "email" && address === undefined) {
					return $.evolve({
						askingHook: false,
						asked: { _tag: "Failed", text: EMAIL_STARTS_NOTHING },
					})
				}
				return $.evolve({ askingHook: false, asked: BUSY, address: null }).run(
					MakeAutomationHook.make({
						id: detail.automation.id,
						takes:
							liveKind === "email" && address !== undefined
								? { _tag: "Email", address }
								: { _tag: "Webhook", door: door.url },
					}).pipe(
						Command.match({
							onSuccess: (address) => AutomationPageMessage.MadeHook({ address }),
							onFailure: (failure: typeof Failure.Type) =>
								AutomationPageMessage.Done({ error: failureText(failure) }),
						}),
					),
				)
			}
			/**
			 * Turns on the version shown, with the policies picked; the state's picker closes. `thenRun`:
			 * asked for by Run now, it is run once it is on.
			 */
			const me = Option.getOrUndefined(stillOpen($.queries.me))?.email.toLowerCase()
			const turnOn = (backlog: Backlog | null, thenRun: boolean) => {
				const latest = detail?.automation
				// someone else's until now: what it means is asked first, once
				if (detail !== undefined && takingOf(detail, me) !== null && $.model.taking === null) {
					return $.evolve({
						picker: null,
						runAsk: NOT_ASKING,
						taking: { backlog, thenRun },
					})
				}
				const to = latest === undefined ? null : archivingTo($.model.turning, latest.id, true)
				if (latest === undefined || latest.latestDigest === null || to === null) {
					return $.evolve({ picker: null, runAsk: NOT_ASKING })
				}
				// shown at once, sent once: see Archiving.ts
				return $.evolve({
					asked: withoutFailure($.model.asked),
					picker: null,
					taking: null,
					turning: to,
					runAsk: thenRun ? { _tag: "TurningOn" } : NOT_ASKING,
				}).run(
					TurnOnAutomation.make({
						id: latest.id,
						was: latest.latest,
						digest: latest.latestDigest,
						policies: $.model.picked,
						...(backlog === null ? {} : { backlog }),
					}).pipe(
						finished((error) => AutomationPageMessage.TurnedOn({ error })),
						// with the page read on, so Run now shows with its hold, never after it ran out
						Command.afterRefetch(READ_BACK),
					),
				)
			}
			const turnOff = (confirmed = false) => {
				if (!confirmed && detail?.callers && detail.callers.count > 0) {
					return $.evolve({ confirmOff: true, picker: null })
				}
				const to =
					detail === undefined ? null : archivingTo($.model.turning, detail.automation.id, false)
				return detail === undefined || to === null
					? $.evolve({ picker: null })
					: $.evolve({
							asked: withoutFailure($.model.asked),
							picker: null,
							turning: to,
							confirmOff: false,
						}).run(
							TurnOffAutomation.make({ id: detail.automation.id }).pipe(
								finished((error) => AutomationPageMessage.TurnedOff({ error })),
								// with the page read off, so it never shows on again in between
								Command.afterRefetch(READ_BACK),
							),
						)
			}
			const exampleArgs = (version: number | null) => {
				const held = $.model.examples
				if (held === undefined || held.version !== version) {
					return {}
				}
				const examples: Array<{ step: string; result: Schema.JsonObject }> = []
				for (const [step, text] of Object.entries(held.values)) {
					if (text.trim() === "") {
						continue
					}
					const result = readExample(text)
					if (Option.isNone(result)) {
						return {
							error: "Enter a JSON object for " + nameWords(step) + " or clear the example.",
						}
					}
					examples.push({ step, result: result.value })
				}
				return examples.length === 0 ? {} : { examples }
			}
			const handled = AutomationPageMessage.match(message, {
				ChangedExample: ({ version, step, text }) =>
					$.evolve({
						examples: {
							version,
							values: {
								...($.model.examples?.version === version ? $.model.examples.values : {}),
								[step]: text,
							},
						},
					}),
				ToggledSide: () => $.evolve({ side: otherSide($.model.side) }),
				Arrived: () => {
					const made = $.reads.made
					return made?.automation === $.props.id
						? $.evolve({ address: made.address }).send(
								MadeAddressKey,
								MadeAddressMessage.Taken({ automation: made.automation }),
							)
						: $.model
				},
				PickedPolicy: ({ step, policy }) =>
					$.evolve({ picked: { ...$.model.picked, [step]: policy } }),
				ClickedTurnOn: ({ backlog }) => turnOn(backlog, false),
				ConfirmedTakeOver: () =>
					$.model.taking === null
						? $.model
						: turnOn($.model.taking.backlog, $.model.taking.thenRun),
				CanceledTakeOver: () => $.evolve({ taking: null }),
				// on, and asked to run by Run now: its run is asked for at once, Run now held all the same
				TurnedOn: ({ error }) =>
					error !== null
						? $.evolve({ asked: ended(error), turning: AS_READ, runAsk: NOT_ASKING })
						: $.model.runAsk._tag === "TurningOn" && detail !== undefined
							? $.evolve({
									asked: BUSY,
									press: { _tag: "Turned" },
									turning: AS_READ,
									runAsk: NOT_ASKING,
								}).run(runNow(detail.automation.id))
							: $.evolve({ asked: IDLE, press: { _tag: "Turned" }, turning: AS_READ }),
				TurnedOff: ({ error }) => $.evolve({ asked: ended(error), turning: AS_READ }),
				HeldUntil: ({ until }) =>
					$.model.press._tag === "Turned" ? $.evolve({ press: { _tag: "Held", until } }) : $.model,
				Freed: ({ until }) =>
					$.model.press._tag === "Held" && $.model.press.until === until
						? $.evolve({ press: OPEN })
						: $.model,
				ClickedTurnOff: () => turnOff(),
				ConfirmedOff: () => turnOff(true),
				CanceledOff: () => $.evolve({ confirmOff: false }),
				OpenedState: () => $.evolve({ picker: { key: "state", query: "" } }),
				ClosedState: () => $.evolve({ picker: null }),
				TypedState: ({ query }) =>
					$.model.picker === null ? $.model : $.evolve({ picker: { ...$.model.picker, query } }),
				// the state's own picker turns it on or off, as the page's other controls do
				PickedState: ({ value }) =>
					value === "off" && detail !== undefined && onVersion(detail.automation) !== null
						? turnOff()
						: (value === "on" && detail !== undefined && onVersion(detail.automation) === null) ||
							  value === "latest"
							? turnOn(null, false)
							: $.evolve({ picker: null }),
				// off, it is asked first whether to turn it on and run it
				ClickedRun: () =>
					detail === undefined
						? $.model
						: onVersion(detail.automation) === null && takingOf(detail, me) !== null
							? turnOn(null, true)
							: onVersion(detail.automation) === null
								? $.evolve({ runAsk: { _tag: "Asking" } })
								: $.model.press._tag !== "Open"
									? $.model
									: $.evolve({ asked: BUSY }).run(runNow(detail.automation.id)),
				ConfirmedTurnOnAndRun: () =>
					$.model.runAsk._tag === "Asking" ? turnOn(null, true) : $.model,
				CanceledTurnOnAndRun: () =>
					$.model.runAsk._tag === "Asking" ? $.evolve({ runAsk: NOT_ASKING }) : $.model,
				ClickedRetry: ({ run }) =>
					detail === undefined
						? $.model
						: $.evolve({ asked: BUSY, refused: null }).run(
								RetryAutomationRun.make({ id: detail.automation.id, was: run }).pipe(
									Command.match({
										onSuccess: (retried) =>
											AutomationPageMessage.Ran({
												opens: null,
												about: { run: retried.run, until: "started" },
												said: `Queued run ${retried.run.slice(retried.run.lastIndexOf(".") + 1)}, from the step that failed.`,
											}),
										// SEEN: refused while it was off, Retry did nothing to be seen by the run
										onFailure: (failure: typeof Failure.Type) =>
											AutomationPageMessage.RetryRefused({ run, text: failureText(failure) }),
									}),
								),
							),
				ClickedStop: ({ run, number }) =>
					detail === undefined
						? $.model
						: $.evolve({ asked: BUSY }).run(
								StopAutomationRun.make({ id: detail.automation.id, run }).pipe(
									Command.match({
										onSuccess: () =>
											AutomationPageMessage.Ran({
												opens: null,
												about: { run, until: "ended" },
												said: `Stopping run ${number}.`,
											}),
										onFailure: (failure: typeof Failure.Type) =>
											AutomationPageMessage.Done({ error: failureText(failure) }),
									}),
								),
							),
				RetryRefused: ({ run, text }) => $.evolve({ asked: IDLE, refused: { run, text } }),
				AskedTest: ({ version, step }) =>
					$.evolve({ testing: { version, step }, asked: withoutFailure($.model.asked) }),
				CanceledTest: () => $.evolve({ testing: null }),
				ClickedTest: ({ version, step }) => {
					const args = exampleArgs(version)
					if ("error" in args && args.error !== undefined) {
						return $.evolve({ asked: { _tag: "Failed", text: args.error } })
					}
					return detail === undefined || isBusy($.model.asked)
						? $.model
						: $.evolve({
								asked: BUSY,
								examples: undefined,
								testing: null,
							}).run(
								RunAutomationNow.make({ ...args, id: detail.automation.id, version, step }).pipe(
									Command.match({
										onSuccess: (ran) =>
											AutomationPageMessage.Ran({
												opens: ran.outcome === "admitted" ? ran.run : null,
												about:
													ran.outcome === "admitted" ? { run: ran.run, until: "started" } : null,
												said:
													ran.outcome === "admitted"
														? `Queued test ${ran.run.slice(ran.run.lastIndexOf(".") + 1)}: it stops after ${nameWords(step)} and sends nothing outside.`
														: ran.outcome === "dropped"
															? `No test started: ${ran.why}`
															: "No test started.",
											}),
										onFailure: (failure: typeof Failure.Type) =>
											AutomationPageMessage.Done({ error: failureText(failure) }),
									}),
								),
							)
				},
				ClickedTry: ({ version }) => {
					const args = exampleArgs(version)
					if ("error" in args && args.error !== undefined) {
						return $.evolve({ asked: { _tag: "Failed", text: args.error } })
					}
					return detail === undefined
						? $.model
						: $.evolve({ asked: BUSY, ...(version === null ? {} : { examples: undefined }) }).run(
								RunAutomationNow.make({
									...args,
									id: detail.automation.id,
									dry: true,
									...(version === null ? {} : { version }),
								}).pipe(
									Command.match({
										onSuccess: (ran) =>
											AutomationPageMessage.Ran({
												opens: ran.outcome === "admitted" ? ran.run : null,
												about:
													ran.outcome === "admitted" ? { run: ran.run, until: "started" } : null,
												said:
													ran.outcome === "admitted"
														? `Queued try ${ran.run.slice(ran.run.lastIndexOf(".") + 1)}: it sends nothing outside.`
														: ran.outcome === "dropped"
															? `No try started: ${ran.why}`
															: "No try started.",
											}),
										onFailure: (failure: typeof Failure.Type) =>
											AutomationPageMessage.Done({ error: failureText(failure) }),
									}),
								),
							)
				},
				// one is run by hand to see what it does: its own page opens as it goes, unless a changed
				// draft would be left for it. Its row links to it all the same
				Ran: ({ said, opens, about }) => {
					const told = $.evolve({ asked: { _tag: "Said", text: said }, about })
					return opens === null || $.model.changed
						? told
						: told.run(
								Router.push(
									AppRoute,
									AppRoute.AutomationRun({
										params: { id: $.props.id, number: numberOf(opens) },
									}),
								).pipe(Command.asNoop),
							)
				},
				// an address shown, or one in use, is not let go by a press: asked first, saying what goes
				ClickedMakeHook: () =>
					detail !== undefined &&
					($.model.address !== null || (liveKind !== undefined && isAddressed(liveKind)))
						? $.evolve({ askingHook: true })
						: makeHook(),
				ConfirmedMakeHook: () => makeHook(),
				CanceledMakeHook: () => $.evolve({ askingHook: false }),
				MadeHook: ({ address }) => $.evolve({ address, asked: IDLE }),
				// a webhook's draft listens for a test request, from the moment the clock says
				ClickedListen: () =>
					detail === undefined ||
					$.model.draft._tag !== "Building" ||
					$.model.listen._tag !== "Idle" ||
					isBusy($.model.asked)
						? $.model
						: $.run(ListenAt.make({})),
				StartedListening: ({ since }) =>
					$.model.listen._tag === "Idle"
						? $.evolve({ listen: { _tag: "Listening", since } })
						: $.model,
				ListenedLong: ({ since }) =>
					$.model.listen._tag === "Listening" && $.model.listen.since === since
						? $.evolve({ listen: LISTEN_IDLE })
						: $.model,
				// what arrived is the draft's sample, and the listen is over: the sample below it holds
				// it — but only one that came after the listen began, for the query answers with the
				// newest kept, which may be one a pasted request left there before the press
				SampleHeard: ({ sample }) => {
					if ($.model.listen._tag !== "Listening" || sample.at < $.model.listen.since) {
						return $.model
					}
					return $.evolve({
						listen: { _tag: "Heard", sample },
						// a delivery that was not taken (its signature did not match) says why on the card and
						// fills nothing: its fields are not what the sender will send
						draft:
							$.model.draft._tag === "Building" && sample.note === null
								? {
										_tag: "Building",
										form: edited($.model.draft.form, {
											_tag: "Set",
											field: "sample",
											value: sample.body,
										}),
									}
								: $.model.draft,
					})
				},
				ClickedRemoveHeard: () =>
					$.model.listen._tag !== "Heard"
						? $.model
						: $.evolve({
								listen: LISTEN_IDLE,
								draft:
									$.model.draft._tag === "Building"
										? {
												_tag: "Building",
												form: edited($.model.draft.form, {
													_tag: "Set",
													field: "sample",
													value: "",
												}),
											}
										: $.model.draft,
							}),
				// what is typed for a try's sample, kept by the step and the field it fills
				TypedTrySample: ({ step, path, value }) =>
					$.evolve({
						trySamples: {
							...$.model.trySamples,
							[step]: { ...($.model.trySamples[step] ?? {}), [path]: value },
						},
					}),
				// the try is asked with the draft as it stands, saved or not: nothing is saved, nothing runs
				ClickedTryStep: ({ step, samples }) => {
					if (
						detail === undefined ||
						$.model.draft._tag !== "Building" ||
						$.model.trying._tag === "Asking"
					) {
						return $.model
					}
					const saved = savedOf($.model.draft.form)
					if ("refused" in saved) {
						return $.evolve({ trying: { _tag: "Refused", step, why: saved.refused } })
					}
					return $.evolve({ trying: { _tag: "Asking", step } }).run(
						TryAutomationStep.make({ definition: saved.definition, step, samples }).pipe(
							Command.match({
								onSuccess: (tried) =>
									tried._tag === "Tested"
										? AutomationPageMessage.TriedStep({
												step,
												verdict: tried.verdict,
												actionName: tried.actionName,
												arguments: tried.arguments,
											})
										: tried._tag === "NoHost"
											? AutomationPageMessage.TryRefused({ step, why: NO_HOST_TO_TRY })
											: AutomationPageMessage.TryRefused({ step, why: tried.why }),
								onFailure: (failure: typeof Failure.Type) =>
									AutomationPageMessage.TryRefused({ step, why: failureText(failure) }),
							}),
						),
					)
				},
				TriedStep: ({ step, verdict, actionName, arguments: resolved }) =>
					$.model.trying._tag === "Asking" && $.model.trying.step === step
						? $.evolve({
								trying: { _tag: "Tested", step, verdict, actionName, arguments: resolved },
							})
						: $.model,
				TryRefused: ({ step, why }) =>
					$.model.trying._tag === "Asking" && $.model.trying.step === step
						? $.evolve({ trying: { _tag: "Refused", step, why } })
						: $.model,
				// read-only, as it was written outside the builder
				OpenedUnbuildable: ({ definition, why }) =>
					$.evolve({
						draft: { _tag: "Unbuildable", definition, why },
						changed: false,
						letGo: KEPT,
						asked: withoutFailure($.model.asked),
					}),
				// opened at a step: its settings are open beside the path
				OpenedBuilder: ({ form, from, step }) =>
					$.evolve({
						draft: { _tag: "Building", form },
						from,
						changed: false,
						step: step ?? null,
						letGo: KEPT,
						asked: withoutFailure($.model.asked),
					}),
				// closed: focus goes back to the step's card
				OpenedStep: ({ step }) =>
					step === null && $.model.step !== null
						? $.evolve({ step: null }).run(
								HtmlCommand.Focus.make({ ref: StepCard.at($.model.step) }).pipe(Command.asNoop),
							)
						: $.evolve({ step }),
				EditedForm: ({ edit }) => {
					const now = $.model.draft
					if (now._tag !== "Building") {
						return $.model
					}
					const form = edited(now.form, edit)
					// the caret moving is no change to the draft; one a key or a chip moved takes focus
					return (
						onlyMovesCaret(edit)
							? $.evolve({ draft: { _tag: "Building", form } })
							: $.evolve({
									draft: { _tag: "Building", form },
									step: stepAfter(edit, now.form, form, $.model.step),
									changed: true,
									asked: withoutFailure($.model.asked),
									// another action picked: what the old one would have called says nothing now
									trying: edit._tag === "PickToolAction" ? NOT_TRYING : $.model.trying,
								})
					).run(...focusAfter(now.form, form, edit))
				},
				// a changed draft is let go by Discard, and Undo opens it again. SEEN: Cancel dropped every
				// change with one press and nothing brought them back
				ClosedEditor: () => {
					const draft = $.model.draft
					return $.evolve({
						draft: CLOSED,
						changed: false,
						asked: withoutFailure($.model.asked),
						letGo:
							$.model.changed && draft._tag === "Building"
								? { _tag: "Discarded", draft, from: $.model.from }
								: KEPT,
					}).run(...forgetKept)
				},
				UndidDiscard: () => {
					const letGo = $.model.letGo
					return letGo._tag === "Discarded" && $.model.draft._tag === "Closed"
						? $.evolve({
								draft: letGo.draft,
								from: letGo.from,
								changed: true,
								letGo: KEPT,
							})
						: $.model
				},
				ClickedSave: () => {
					if (detail === undefined || $.model.draft._tag !== "Building" || isBusy($.model.asked)) {
						return $.model
					}
					// a newer version than the draft's was saved meanwhile: this one would leave it out
					if (detail.automation.latest !== $.model.from) {
						return $.evolve({
							asked: { _tag: "Failed", text: newerSaved(detail.automation.latest) },
						})
					}
					const saved = savedOf($.model.draft.form)
					if ("refused" in saved) {
						return $.evolve({ asked: { _tag: "Failed", text: saved.refused } })
					}
					return $.evolve({ asked: BUSY }).run(
						SaveAutomationDraft.make({
							id: detail.automation.id,
							// the version the draft started from, not the newest read since
							was: $.model.from,
							definition: saved.definition,
						}).pipe(
							Command.match({
								// a webhook draft's first save makes its address on the server, and the answer
								// says it the once: shown till the page is left, never read back
								onSuccess: ({ address }) => AutomationPageMessage.Saved({ error: null, address }),
								onFailure: (failure: typeof Failure.Type) =>
									AutomationPageMessage.Saved({ error: failureText(failure), address: null }),
							}),
						),
					)
				},
				Done: ({ error }) => $.evolve({ asked: ended(error) }),
				ClickedSampleFromRun: () => {
					const newest = detail?.runs.at(0)
					return newest === undefined || isBusy($.model.asked)
						? $.model
						: $.evolve({ asked: BUSY }).run(
								ReadRunInput.make({ run: newest.id }).pipe(
									Command.match({
										onSuccess: (words) => AutomationPageMessage.ReadSample({ words }),
										onFailure: (failure: typeof Failure.Type) =>
											AutomationPageMessage.Done({ error: failureText(failure) }),
									}),
								),
							)
				},
				ClickedFieldsFromRun: () => {
					// a test's run if there is one, else the newest run: what its steps gave is as good a sample
					const tested = detail?.runs.find((run) => run.dry) ?? detail?.runs.at(0)
					return tested === undefined || isBusy($.model.asked)
						? $.model
						: $.evolve({ asked: BUSY }).run(
								ReadRunOutputs.make({ run: tested.id }).pipe(
									Command.match({
										onSuccess: (outputs) => AutomationPageMessage.ReadOutputs({ outputs }),
										onFailure: (failure: typeof Failure.Type) =>
											AutomationPageMessage.Done({ error: failureText(failure) }),
									}),
								),
							)
				},
				ReadOutputs: ({ outputs }) =>
					Object.keys(outputs).length === 0
						? $.evolve({
								asked: ended("No step of that run gave back fields to pick from."),
							})
						: $.evolve({
								asked: IDLE,
								draft:
									$.model.draft._tag === "Building"
										? {
												_tag: "Building",
												form: edited($.model.draft.form, { _tag: "SetOutputs", outputs }),
											}
										: $.model.draft,
							}),
				ReadSample: ({ words }) =>
					words === ""
						? $.evolve({
								asked: ended("That run kept no input to show. Send one more, or paste a sample."),
							})
						: $.evolve({
								asked: IDLE,
								draft:
									$.model.draft._tag === "Building"
										? {
												_tag: "Building",
												form: edited($.model.draft.form, {
													_tag: "Set",
													field: "sample",
													value: words,
												}),
											}
										: $.model.draft,
							}),
				Saved: ({ error, address }) =>
					error === null
						? $.evolve({
								asked: IDLE,
								draft: CLOSED,
								changed: false,
								picked: {},
								letGo: KEPT,
								// an address made by this save is shown from here, whole on the public door as
								// "Make a new address" gives it (KIR-1263); one made before stands
								...(address === null
									? {}
									: {
											address: hookAddress(
												Option.getOrUndefined(stillOpen($.queries.door))?.url ?? null,
												globalThis.location?.origin ?? "",
												address,
											),
										}),
							}).run(...forgetKept)
						: $.evolve({ asked: ended(error) }),
				TypedTitle: ({ title }) =>
					detail === undefined
						? $.model
						: $.evolve({
								naming: { words: title, saw: $.model.naming?.saw ?? detail.automation.title },
							}),
				ChangedTitle: ({ title }) => {
					const was = $.model.naming?.saw ?? detail?.automation.title
					const to = title.trim()
					// the field keeps what was typed until the save is answered: refused (renamed meanwhile,
					// say), the words stay, with why. SEEN: let go as it was sent, a refusal put the old
					// title back and the typed one was gone
					return was === undefined || to === "" || to === was
						? $.evolve({ naming: null })
						: $.evolve({ naming: { words: title, saw: was }, asked: BUSY }).run(
								EditAutomation.make({ id: $.props.id, field: "title", was, to }).pipe(
									Command.match({
										onSuccess: () => AutomationPageMessage.TitleChanged({ to }),
										onFailure: (failure: typeof Failure.Type) =>
											AutomationPageMessage.TitleNotKept({ was, error: failureText(failure) }),
									}),
								),
							)
				},
				// a pause in typing saves it too, and leaves the field as the person has it (not over
				// someone else's newer title, nor while something else is asked: leaving the field
				// sends it then)
				TitlePaused: () => {
					const naming = $.model.naming
					if (naming === null || detail === undefined || isBusy($.model.asked)) {
						return $.model
					}
					const to = naming.words.trim()
					const was = naming.saw
					return to === "" || to === was || detail.automation.title !== was
						? $.model
						: $.evolve({ naming: { ...naming, saw: to } }).run(
								EditAutomation.make({ id: $.props.id, field: "title", was, to }).pipe(
									Command.match({
										onSuccess: () => Component.noop,
										onFailure: (failure: typeof Failure.Type) =>
											AutomationPageMessage.TitleNotKept({ was, error: failureText(failure) }),
									}),
								),
							)
				},
				TitleChanged: ({ to }) =>
					$.evolve({
						naming: (naming) =>
							naming === null
								? null
								: { words: naming.words.trim() === to ? to : naming.words, saw: to },
						asked: IDLE,
					}),
				TitleNotKept: ({ was, error }) =>
					$.evolve({
						naming: (naming) => (naming === null ? null : { ...naming, saw: was }),
						asked: ended(error),
					}),
				ClickedDuplicate: () =>
					$.run(
						Router.push(AppRoute, AppRoute.AutomationCopy({ params: { id: $.props.id } })).pipe(
							Command.asNoop,
						),
					),
				ClickedArchive: () => $.evolve({ archiving: true, asked: withoutFailure($.model.asked) }),
				CanceledArchive: () => $.evolve({ archiving: false }),
				ConfirmedArchive: () =>
					!$.model.archiving || isBusy($.model.asked)
						? $.model
						: $.evolve({ archiving: false, asked: BUSY }).run(
								EditAutomation.make({
									id: $.props.id,
									field: "archived",
									was: false,
									to: true,
								}).pipe(finished((error) => AutomationPageMessage.Archived({ error }))),
							),
				// archived, it stays here, as every record does: the notice says so, with Restore beside it
				Archived: ({ error }) => $.evolve({ asked: error === null ? IDLE : ended(error) }),
				ClickedRestore: () =>
					isBusy($.model.asked)
						? $.model
						: $.evolve({ asked: BUSY }).run(
								EditAutomation.make({
									id: $.props.id,
									field: "archived",
									was: true,
									to: false,
								}).pipe(finished((error) => AutomationPageMessage.Restored({ error }))),
							),
				// restored, it stays here: off, among the others again
				Restored: ({ error }) => $.evolve({ asked: error === null ? IDLE : ended(error) }),
				// leaving the field sends its change, which keeps the title
				EnteredTitle: () => $.run(HtmlCommand.blur(TitleField, () => Component.noop)),
				// put back before the field is left, so leaving it keeps nothing
				EscapedTitle: () =>
					$.evolve({ naming: null }).run(HtmlCommand.blur(TitleField, () => Component.noop)),
				Leaving: ({ attempt }) => $.evolve({ leaving: attempt }),
				StayedOnDraft: () => $.evolve({ leaving: null }),
				// let go of, the draft no longer holds the move, and it goes on
				LeftDraft: () =>
					$.model.leaving === null
						? $.model
						: $.evolve({ draft: CLOSED, changed: false, leaving: null }).run(
								...forgetKept,
								Router.Retry.make({ attempt: $.model.leaving }).pipe(Command.asNoop),
							),
				LookForKept: () =>
					keptKey === null || $.model.draft._tag !== "Closed" || $.model.changed
						? $.model
						: $.run(
								ReadDraft.make({ key: keptKey }).pipe(
									Command.map((text) => AutomationPageMessage.ReadKept({ text })),
								),
							),
				// only into a page with no draft open, and only what reads back as a draft
				ReadKept: ({ text }) => {
					if (text === "" || $.model.draft._tag !== "Closed" || $.model.changed) {
						return $.model
					}
					const kept = Option.getOrUndefined(keptOpenDraftFrom(text))
					return kept === undefined
						? $.model
						: $.evolve({ draft: kept.draft, from: kept.from, changed: true, letGo: KEPT })
				},
				KeepOpenDraft: () =>
					keptKey === null || !$.model.changed || $.model.draft._tag === "Closed"
						? $.model
						: $.model.draft._tag !== "Building"
							? $.model
							: $.run(
									KeepDraft.make({
										key: keptKey,
										text: keptOpenDraftText({ from: $.model.from, draft: $.model.draft }),
									}),
								),
			})
			// Undo after Discard lasts until the person does anything else here: then it is gone, so it
			// never brings a draft back into a page that has moved on
			return undoesOrDiscards(message)
				? handled
				: $.combine(
						() => handled,
						(at) => at.evolve({ letGo: KEPT }),
					)
		},
		head: (h) => [
			Head.title(
				Option.match(stillOpen(h.queries.detail), {
					onNone: () => "Automation",
					onSome: ({ automation }) => automation.title.trim() || "Automation",
				}),
			),
		],
		view: keptDrawn((h, model) => {
			// an ask on its way holds every button until it is answered
			const busy = model.asked._tag === "Busy"
			const detail = Option.getOrUndefined(stillOpen(h.queries.detail))
			// one that is not there is the page every missing address has; a read that failed is said as one
			if (detail === undefined && refusedAs(h.queries.detail, "NotFound")) {
				return NoSuchPage(h, { key: "no-such-automation", props: { what: "automation" } })
			}
			if (detail === undefined) {
				return Page(
					h,
					{ trail: [{ label: "Automations", href: automationsHref() }] },
					PageColumn(
						h,
						{ width: "reading", style: styles.column },
						AsyncResult.isFailure(h.queries.detail)
							? NotLoaded(h, { key: "not-loaded", props: { what: "this automation", page: true } })
							: PageLoading(h, "this automation", LoadingShape.Generic()),
					),
				)
			}
			const { automation, versions, outward, policies, runs, queueMatching: matching } = detail
			// where it stands, read once: the version turned on, and whether it is put away
			const turnedOn = onVersion(automation)
			const pause = Option.getOrUndefined(stillOpen(h.queries.paused))
			const archived = archivedNow(automation)
			const callers = detail.callers
			const impact =
				callers === undefined
					? "Couldn’t check which automations use this one."
					: callers.count === 0
						? ""
						: `Calls from ${callers.parents
								.slice(0, 3)
								.map((parent) => parent.title)
								.join(
									", ",
								)}${callers.count > 3 ? " and more" : ""} will fail. The calling automations will stay on.`
			// the page's part, from the address's tab
			const tab = h.props.tab ?? "build"
			const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
			// it acts and spends as one person, the one "Runs as" names, whoever runs it. Any member saves
			// a draft, runs it, stops it or puts it away; turned on by someone else, it is theirs
			const me = Option.getOrUndefined(stillOpen(h.queries.me))?.email.toLowerCase()
			const mine = detail.runsAs !== null && me === detail.runsAs.toLowerCase()
			// a draft runs as its owner, as the automation does
			const drafts = mine
			// archived, it is read: only Restore and Duplicate act on it. A viewer only ever reads it
			const looking = lookingOf(h)
			const writes = !archived && !looking
			const takes = takingOf(detail, me)
			const labels = Option.getOrElse(stillOpen(h.queries.labels), () => [])
			const names = namesFrom({
				people: peopleOf(h.queries.people),
				actors,
				projects: projectsOf(h.queries.projects),
				labels,
				cycles: Option.getOrElse(stillOpen(h.queries.cycles), () => []),
				channels: Option.getOrElse(stillOpen(h.queries.channels), () => []),
				tables: Option.getOrElse(stillOpen(h.queries.tables), () => []),
				docs: Option.getOrElse(stillOpen(h.queries.docs), () => []),
				issues: detail.issues,
				prefix: prefixShown(h.queries.me),
			})
			const nameBy = nameIn(names)
			const columnsBy = (table: string) => columnsFor(names, table)
			const now = nowOf(h)
			const latest: AutomationVersion | undefined = versions.find(
				(version) => version.number === automation.latest,
			)
			const live: AutomationVersion | undefined = versions.find(
				(version) => version.number === automation.live,
			)
			// a flow of steps kira runs itself needs no agent service: a missing host is no news for it
			const needsHost = latest === undefined ? null : (needsHostAt(latest.definition) ?? null)
			// its own address, once its newest version starts by one (made at the draft's first save,
			// before it is turned on): an email's only where the workspace has a mail address
			const door = Option.getOrUndefined(stillOpen(h.queries.door))
			const mailless = door !== undefined && door.mail === undefined
			const starts = latest?.definition.trigger.kind
			const addressed =
				starts === undefined || !isAddressed(starts) || (starts === "email" && mailless)
					? undefined
					: ADDRESSED[starts]
			const hosted = Option.getOrElse(stillOpen(h.queries.hosted), () => [])
			const choices = runsAsChoices(
				Option.getOrElse(stillOpen(h.queries.bots), () => []),
				hosted,
			)
			const firstBot = firstRunsAs(choices)
			const opened = opening(
				latest === undefined ? STARTER(firstBot) : latest.definition,
				latest?.number ?? 0,
			)
			const { draft: written } = model
			// a new draft may be opened from the version shown, as "…" offers it
			const editable = writes && written._tag === "Closed" && latest !== undefined
			// a newer version was saved while this draft was open: its save is not offered
			const outrun = written._tag === "Building" && automation.latest !== model.from
			// a definition the builder can't hold, read as it stands
			const unbuildable = written._tag === "Unbuildable" ? written : null
			// what each outward step of the draft answers to: what is picked here, or the version's
			// own, or what it starts with — the same the turn-on picker offers
			const policyOf = (step: string, fixed: boolean) =>
				model.picked[step] ??
				(automation.live === automation.latest ? policies[step] : undefined) ??
				startingPolicy("step", { fixed })
			// the steps a version of this draft comes to on the host, said once it nears the most
			const nodes =
				written._tag === "Building" && "form" in written
					? (() => {
							const made = definitionOf(written.form)
							return "definition" in made
								? automationNodeCountOf(
										made.definition,
										Object.fromEntries(
											outwardOf(made.definition).map(({ step, fixed }) => [
												step,
												policyOf(step, fixed),
											]),
										),
									)
								: null
						})()
					: null
			const unwritten =
				written._tag === "Building" && model.asked._tag === "Failed"
					? definitionOf(written.form)
					: null
			// the reason it can't start here stands on the page; what the board would refuse for it isn't
			// offered. SEEN: Turn on, refused in the words already there, so a press changed nothing
			const stuck = hostMissing(h.queries.models, latest?.definition)
			const liveStuck = stuck && hostMissing(h.queries.models, live?.definition)
			// the version shown may be turned on: none of its problems, and not on already
			const turnable =
				latest !== undefined &&
				!stuck &&
				latest.problems.length === 0 &&
				writes &&
				turnedOn !== latest.number
			const nothingStarts =
				latest === undefined ? undefined : startsNothing(latest.definition.trigger)
			// a version with no problems may be tested up to a step, and a test that meets a bot spends
			const testable =
				latest !== undefined &&
				(drafts || automation.live === latest.number) &&
				latest.problems.length === 0 &&
				writes
			const spends = latest !== undefined && stepsSpend(latest.definition)
			// a draft may be tried before it is turned on: one that is not live, with no problems
			const draft =
				drafts &&
				latest !== undefined &&
				latest.problems.length === 0 &&
				latest.number !== automation.live &&
				writes
					? latest
					: undefined
			// a try sends nothing outside, but an agent step in it still thinks, and that costs
			const thinks = [turnedOn === null ? undefined : live, draft].some(
				(version) =>
					version !== undefined &&
					Object.values(version.definition.steps).some((step) => step.kind === "agent"),
			)
			// what a try spends, said where it is picked
			const tryWords = thinks ? TRY_THINKS : TRY_SENDS
			// every quiet action waits behind one button, so the bar fits a phone with its one action;
			// a definition the builder can't hold offers only what keeps it
			const more = [
				...(unbuildable === null && draft !== undefined
					? [
							{
								_tag: "Item" as const,
								value: "try-draft",
								label: "Try this draft",
								description: tryWords,
								disabled: busy || stuck,
							},
						]
					: []),
				...(unbuildable === null && writes && turnedOn !== null
					? [
							{
								_tag: "Item" as const,
								value: "try",
								label: "Try it",
								description: tryWords,
								disabled: busy || liveStuck,
							},
						]
					: []),
				...(unbuildable === null && writes && written._tag === "Closed" && latest !== undefined
					? [{ _tag: "Item" as const, value: "edit", label: "Edit as a new draft" }]
					: []),
				// a new one begun from its newest draft, unsaved until its person saves it
				...(latest === undefined || looking
					? []
					: [{ _tag: "Item" as const, value: "duplicate", label: "Duplicate" }]),
				...(unbuildable === null &&
				takes !== null &&
				writes &&
				!stuck &&
				latest !== undefined &&
				latest.problems.length === 0
					? [
							{
								_tag: "Item" as const,
								value: "take-over",
								label: "Take it over",
								description: "Turns it on as yours, with a bot of yours",
								disabled: busy,
							},
						]
					: []),
				...(!writes
					? []
					: [
							{ _tag: "Separator" as const },
							{ _tag: "Item" as const, value: "archive", label: "Archive", disabled: busy },
						]),
			]
			const morePicked = (value: string) =>
				value === "try-draft" && draft !== undefined
					? AutomationPageMessage.ClickedTry({ version: draft.number })
					: value === "try"
						? AutomationPageMessage.ClickedTry({ version: null })
						: value === "take-over"
							? AutomationPageMessage.ClickedTurnOn({ backlog: null })
							: value === "edit"
								? opened
								: value === "duplicate"
									? AutomationPageMessage.ClickedDuplicate()
									: value === "archive"
										? AutomationPageMessage.ClickedArchive()
										: undefined
			// the version shown turns on from the state control, or the page's one action, unless a queue
			// asks first what to do with what already matches it
			const turned = turnedAway(detail.triggers)
			const asksBacklog = matching !== null && matching > 0
			const turnOn = turnable && !asksBacklog ? latest : undefined
			// where it stands, picked as an issue's status is: on (the version shown, when it may be turned
			// on), or off
			const stateRow: PickerRow<"state"> = {
				key: "state",
				field: {
					key: "state",
					label: "State",
					kind: "select",
					required: true,
					options: [
						{
							value: "on",
							label:
								turnedOn !== null
									? standingIn(automation, pause)
									: turnOn === undefined
										? "On"
										: `On · version ${turnOn.number}`,
							glyph:
								turnedOn !== null
									? standingRing(automation)
									: ringOf("On", turnOn === undefined ? "On" : `On · version ${turnOn.number}`),
							offered: turnedOn !== null || turnOn !== undefined,
						},
						...(turnedOn !== null && turnOn !== undefined
							? [
									{
										value: "latest",
										label: `On · version ${turnOn.number}`,
										glyph: ringOf("On", `On · version ${turnOn.number}`),
									},
								]
							: []),
						{ value: "off", label: "Off", glyph: ringOf("Off", "Off") },
					],
				},
				value: turnedOn === null ? "off" : "on",
				empty: "State",
				unset: { _tag: "Dashes" },
			}
			// a try or a test to a step is not a run: the list names the newest real one
			const newest = runs.find((run) => !run.dry && run.only === null)
			const facts: ReadonlyArray<Fact> = [
				...(archived
					? [{ label: "State", words: "Archived", icon: "archive" as const }]
					: looking
						? [
								{
									label: "State",
									words: turnedOn === null ? "Off" : standingIn(automation, pause),
									icon: "flag" as const,
								},
							]
						: []),
				...(latest === undefined
					? []
					: [
							{
								label: "Starts",
								words: capitalized(triggerWords(latest.definition.trigger, nameBy, columnsBy)),
								// what starts it, by its own mark. SEEN: a clock for a webhook too
								icon: triggerIcon(latest.definition.trigger.kind),
							},
						]),
				// how it last ran, as the list says it of each
				...(newest === undefined
					? []
					: [
							{
								label: "Last run",
								// named a last run, with when: under what starts it, a bare "Done" read as part of that
								words: ((life) =>
									life._tag === "Ended"
										? `Last run ${endedWords(life).toLowerCase()} · ${ago(newest.endedAt ?? newest.createdAt, now)}`
										: `${lifeWords(life)} · ${ago(newest.createdAt, now)}`)(lifeOf(newest)),
								icon: "flag" as const,
							},
						]),
				...(detail.spentMonth === 0
					? []
					: [
							{
								label: "Spent this month",
								words: `${money(detail.spentMonth)} spent this month`,
								icon: "cube" as const,
							},
						]),
			]
			// the page's actions, last at the end: Turn on there, and once it is on, Turn off in that spot.
			// SEEN: Run now took Turn on's place, so a double click turned it on and spent a run; it sits
			// before Turn off, never under a pointer that pressed Turn on
			// its turning on or off on its way: the button pressed says so at once, in its place, and
			// takes another press without sending it again
			const turning =
				model.turning._tag === "OnItsWay" && model.turning.id === automation.id
					? model.turning.archived
						? "on"
						: "off"
					: null
			/** a test to this step is being asked about, because it spends */
			const testingAt = (step: string) =>
				model.testing?.version === latest?.number && model.testing?.step === step
			const trigger = latest?.definition.trigger
			// what starts it hands it something (a record, a webhook's body, an email): a bare Run now
			// would run its steps with every {{trigger.…}} empty. A schedule, or a plain manual, hands nothing
			const takesRecord =
				trigger !== undefined &&
				(trigger.kind === "manual" ? trigger.on !== undefined : trigger.kind !== "schedule")
			const primary = !writes
				? []
				: turnedOn !== null
					? [
							// one that takes a record is run from that record's own menu, or tried with Test
							!takesRecord &&
								Button(h, { size: "sm" })
									.attrs({
										disabled:
											busy || liveStuck || turning !== null || model.press._tag !== "Open"
												? ""
												: undefined,
									})
									.on("click", AutomationPageMessage.ClickedRun())
									.children("Run now"),
							Button(h, { size: "sm", emphasis: "outline" })
								.attrs({
									disabled: busy ? "" : undefined,
									"aria-busy": turning === "off" ? "true" : undefined,
								})
								.on("click", AutomationPageMessage.ClickedTurnOff())
								.children(ButtonLabel(h, turning === "off", "Turn off", "Turning off…")),
						]
					: turnOn === undefined
						? []
						: [
								// off, it asks first whether to turn it on and run it; it stands where it does once on
								!takesRecord &&
									Button(h, { size: "sm" })
										.attrs({
											disabled: busy || turning !== null ? "" : undefined,
											"aria-busy": model.runAsk._tag === "TurningOn" ? "true" : undefined,
										})
										.on("click", AutomationPageMessage.ClickedRun())
										.children("Run now"),
								Button(h, { size: "sm" })
									.attrs({
										disabled: busy ? "" : undefined,
										"aria-busy": turning === "on" ? "true" : undefined,
									})
									.on("click", AutomationPageMessage.ClickedTurnOn({ backlog: null }))
									.children(
										ButtonLabel(
											h,
											turning === "on",
											`Turn on version ${turnOn.number}`,
											"Turning on…",
										),
									),
							]
			// the page's parts, as the address's tab says (`?tab=`): Build, Runs, Versions, Settings.
			// The tab lives in the address, as a project's pages do: a row of links, no state of its own
			const tabRow = h.nav
				.attrs({ "aria-label": "Automation", ...sx(pillStyle.row, styles.tabs) })
				.children(
					(
						[
							["build", "Build"],
							["runs", "Runs"],
							["versions", "Versions"],
							["settings", "Settings"],
						] as const
					).map(([value, label]) =>
						h.a
							.key(value)
							.attrs({
								href:
									value === "build"
										? automationHref(automation.id)
										: automationTabHref(automation.id, value),
								"aria-current": tab === value ? "page" : undefined,
								...sx(pillStyle.pill, styles.link, tab === value && pillStyle.on),
							})
							.children(label),
					),
				)
			const inert = busy && written._tag === "Building" ? "" : undefined
			const editing =
				written._tag === "Building"
					? [
							h.section
								.attrs({ "aria-labelledby": "automation-builder", inert, ...sx(styles.section) })
								.children(
									h.h2
										.attrs({ id: "automation-builder", ...sx(quietList.heading) })
										.children(draftHeading(model.from)),
									Builder(h, {
										form: written.form,
										names,
										projects: projectsOf(h.queries.projects),
										// never this one: a step that runs its own automation would run itself
										automations: Option.getOrElse(
											stillOpen(h.queries.automations),
											() => [],
										).filter((each) => each.id !== h.props.id),
										people: queuePeople(h.queries.people, h.queries.bots),
										bots: choices,
										// a draft may keep the bot it runs as, whoever's it is
										heldBot:
											latest === undefined
												? undefined
												: {
														id: latest.definition.bot,
														name: runsAsWords(actors, latest.definition.bot),
													},
										channels: openChannels(
											Option.getOrElse(stillOpen(h.queries.channels), () => []),
										),
										botsHref: botsYoursHref(),
										secrets: Option.getOrElse(stillOpen(h.queries.secrets), () => []),
										connections: Option.getOrElse(stillOpen(h.queries.connections), () => [])
											.filter((each) => each.owner === "workspace" && each.state === "working")
											.map((each) => ({
												id: each.id,
												server: each.server,
												label: each.label,
												kind: each.kind,
												catalogId: each.catalogId,
												tools: each.tools.map((tool) => ({
													name: tool.name,
													inputSchema: tool.inputSchema ?? {},
												})),
											})),
										otherModels: Option.getOrElse(stillOpen(h.queries.otherModels), () => []),
										apiActions: Option.match(stillOpen(h.queries.actions), {
											onSome: (said) => (said._tag === "Actions" ? said.actions : null),
											// still on its way: the page says so where the step's settings are
											onNone: () => (AsyncResult.isInitial(h.queries.actions) ? undefined : null),
										}),
										appName: Option.getOrUndefined(stillOpen(h.queries.app))?.name ?? null,
										problem: unwritten !== null && "why" in unwritten ? unwritten : null,
										nodes,
										edit: (edit) => AutomationPageMessage.EditedForm({ edit }),
										drag: StepDrag,
										sampleFromRun:
											runs.length > 0 ? AutomationPageMessage.ClickedSampleFromRun() : undefined,
										fieldsFromRun:
											runs.length > 0 ? AutomationPageMessage.ClickedFieldsFromRun() : undefined,
										// the webhook's card: the address made at the last save, a test request listened for
										webhook: {
											saved: true,
											made: detail.automation.hookMadeAt !== null,
											address: model.address,
											listen: {
												state: model.listen,
												onListen: AutomationPageMessage.ClickedListen(),
												onRemove: AutomationPageMessage.ClickedRemoveHeard(),
											},
										},
										// the card's signing-secret form: a component of its own, which holds the value in no state
										signingSecret: { automation: detail.automation.id },
										// a tool step tried without a run: its samples, and what the try came to
										tryStep: {
											state: model.trying,
											samples: model.trySamples[model.step ?? ""] ?? {},
											ask: (step, samples) =>
												AutomationPageMessage.ClickedTryStep({ step, samples }),
											typed: (step, path, value) =>
												AutomationPageMessage.TypedTrySample({ step, path, value }),
										},
										open: model.step,
										onOpen: (step) => AutomationPageMessage.OpenedStep({ step }),
									}),
									h.div.attrs(sx(styles.actions)).children(
										Button(h, { size: "sm", tone: "primary" })
											.attrs({ disabled: busy || outrun ? "" : undefined })
											.on("click", AutomationPageMessage.ClickedSave())
											.children("Save draft"),
										Button(h, { size: "sm", emphasis: "ghost" })
											.on("click", AutomationPageMessage.ClosedEditor())
											.children(model.changed ? "Discard" : "Cancel"),
									),
								),
						]
					: []
			/** The newest version, as it stands, with its own address for what starts it. */
			const shown =
				latest === undefined
					? []
					: [
							latest.outside &&
								InlineNotice(h, {
									tone: "warning",
									text: "A bot its person doesn't trust wrote this version. Read every step before turning it on.",
								}),
							h.section.attrs({ "aria-labelledby": "version", ...sx(styles.section) }).children(
								h.div.attrs(sx(styles.versionHead)).children(
									h.h2
										.attrs({ id: "version", ...sx(quietList.heading, styles.versionName) })
										.children(
											`Version ${latest.number}${turnedOn === latest.number ? " · on" : ""}`,
										),
									// changing it is a press you can see, not only an item in "More": a saved version
									// is read here, and Edit opens a new draft of it
									editable &&
										unbuildable === null &&
										Button(h, { size: "sm", emphasis: "ghost" })
											.attrs({ title: "Opens a new draft of it, which you change and save" })
											.on("click", opened)
											.children("Edit"),
									// SEEN: with version 1 on, a saved version 2 was turned on only from the State
									// menu, which nothing said
									turnedOn !== null &&
										turnOn !== undefined &&
										Button(h, { size: "sm" })
											.attrs({ disabled: busy || turning !== null ? "" : undefined })
											.on("click", AutomationPageMessage.ClickedTurnOn({ backlog: null }))
											.children(`Turn on version ${turnOn.number}`),
								),
								latest.problems.length > 0 &&
									InlineNotice(h, {
										tone: "danger",
										text: `It can't be turned on yet: ${
											latest.problems
												.filter((problem) => problem.step === null)
												.map((problem) => problem.why)
												.join(" ") ||
											`${plural(latest.problems.length, "step needs", "steps need")} fixing.`
										}`,
									}),
								// one saved while there still were: its problems were found then, and none was
								latest.problems.length === 0 &&
									nothingStarts !== undefined &&
									InlineNotice(h, { tone: "warning", text: nothingStarts }),
								latest.definition.trigger.kind === "email" &&
									mailless &&
									InlineNotice(h, { tone: "warning", text: EMAIL_STARTS_NOTHING }),
								latest.definition.budget === 0 &&
									spends &&
									InlineNotice(h, {
										tone: "warning",
										text: "Its budget is 0¢, so a run that spends anything is stopped. Give it one in a new draft.",
									}),
								// SEEN by the owner: the steps were rows in one box, with nothing saying what
								// starts them. As the kit's flow diagram draws a workflow: what starts it on the
								// first card, each step a card under it, a line from each to the next
								testable &&
									canUseExamples(latest.definition) &&
									Object.values(latest.definition.steps).some((step) => step.kind === "act") &&
									h.details.children(
										h.summary.children("Example results for one test"),
										h.p
											.attrs(sx(styles.note))
											.children(
												"Use made-up data only. Everyone who can read the run can see these results. Enter a JSON object for each action to simulate, then test the draft or use Test to here. Leave blank for the usual preview.",
											),
										Object.entries(latest.definition.steps).map(
											([step, action]) =>
												action.kind === "act" &&
												h.label.children(
													"Example for " + nameWords(step),
													Textarea(h)
														.attrs({ placeholder: '{"issue":{"key":"KIR-12"}}', rows: "2" })
														.value(
															model.examples?.version === latest.number
																? (model.examples.values[step] ?? "")
																: "",
														)
														.on("input", ({ value }) =>
															AutomationPageMessage.ChangedExample({
																version: latest.number,
																step,
																text: value,
															}),
														),
												),
										),
									),
								VersionFlow(h, {
									version: latest,
									starts: capitalized(triggerWords(latest.definition.trigger, nameBy, columnsBy)),
									titled: (id) =>
										Option.getOrElse(stillOpen(h.queries.automations), () => []).find(
											(each) => each.id === id,
										)?.title,
									face: (id) =>
										BotFace(h, {
											bot: hosted.find((bot) => bot.id === id) ?? { id, emoji: "" },
										}),
									// a new draft may be opened: its name opens it at this step
									title: editable
										? ({ name, called }) =>
												h.button
													.attrs({
														type: "button",
														"aria-label": `Change ${called}`,
														...sx(flow.title, styles.openStep),
													})
													.on("click", opening(latest.definition, latest.number, name))
													.children(called)
										: undefined,
									end: ({ name, kind, called, bare, number }) =>
										testable &&
										STOPS_AFTER.has(kind) &&
										// what comes after the step tested isn't run, so it needs nothing here
										!hostMissing(h.queries.models, upTo(latest.definition, name)) &&
										!testingAt(name) &&
										Button(h, { size: "sm", emphasis: "ghost", style: styles.end })
											.attrs({
												disabled: busy ? "" : undefined,
												"aria-label": `Test to ${bare ? `step ${number}` : called}`,
												title: TEST_TO_HERE,
											})
											.on(
												"click",
												// one with a bot step on its way spends: asked about first
												spends
													? AutomationPageMessage.AskedTest({
															version: latest.number,
															step: name,
														})
													: AutomationPageMessage.ClickedTest({
															version: latest.number,
															step: name,
														}),
											)
											.children("Test to here"),
									after: ({ name, called }) =>
										testable &&
										testingAt(name) &&
										h.div
											.attrs({
												role: "group",
												"aria-label": `Test to ${called}`,
												...sx(styles.test),
											})
											.children(
												h.p
													.attrs(sx(styles.note))
													.children(testSpends(called, latest.definition.budget)),
												h.div.attrs(sx(styles.actions)).children(
													Button(h, { size: "sm" })
														.attrs({ disabled: busy ? "" : undefined })
														.on(
															"click",
															AutomationPageMessage.ClickedTest({
																version: latest.number,
																step: name,
															}),
														)
														.children("Run the test"),
													Button(h, { size: "sm", emphasis: "ghost" })
														.on("click", AutomationPageMessage.CanceledTest())
														.children("Cancel"),
												),
											),
								}),
							),
							addressed !== undefined &&
								h.section.attrs(sx(styles.section)).children(
									h.h2.attrs(sx(quietList.heading)).children(addressed.heading),
									model.address === null
										? h.p.attrs(sx(styles.note)).children(addressed.says)
										: h.div.children(
												HookAddress(h, addressed.label, model.address),
												h.p
													.attrs(sx(styles.note))
													.children(
														"Copy it now: kira keeps only a digest, and won't show it again.",
													),
											),
									writes &&
										h.div.attrs(sx(styles.actions)).children(
											Button(h, { size: "sm", emphasis: "ghost" })
												.attrs({ disabled: busy ? "" : undefined })
												.on("click", AutomationPageMessage.ClickedMakeHook())
												.children("Make a new address"),
										),
									// what a new address does to the one before, said before it is made
									ConfirmDialog(h, {
										key: "new-hook-address",
										open: model.askingHook,
										title: "Make a new address?",
										description: newAddressMeans(model.address !== null),
										confirmLabel: "Make a new address",
										onCancel: AutomationPageMessage.CanceledMakeHook(),
										onConfirm: AutomationPageMessage.ConfirmedMakeHook(),
									}),
								),
						]
			/** The runs it has had, newest first, and what its trigger turned away. */
			const runsTab = [
				runs.length === 0 || latest === undefined
					? EmptyState(h, {
							title: "No runs yet",
							hint: "It runs when it is on and what starts it happens. A try or a test is a run too.",
							density: "comfortable",
							art: "statuses",
						})
					: [
							h.section.attrs(sx(styles.section)).children(
								h.h2.attrs(sx(quietList.heading)).children("Runs"),
								h.ol.attrs({ "aria-label": "Runs", ...sx(quietList.list) }).children(
									runs.map((run) =>
										h.li
											.key(run.id)
											.attrs({
												"aria-label": `Run ${run.number} ${lifeWords(lifeOf(run)).toLowerCase()}`,
												...sx(styles.run),
											})
											.children(
												// its line, then why it failed under it at full width. SEEN: kept in the line, it
												// was squeezed beside it, and cut off at 390 wide
												h.div.attrs(sx(quietList.row, styles.runRow)).children(
													h.span.attrs(sx(styles.glyph)).children(GlyphView(h, runRing(run))),
													h.a
														.attrs({
															href: automationRunHref(automation.id, run.number),
															...sx(styles.runName, styles.runOpens),
														})
														.children(
															// a test says where it stopped: the steps after it didn't run because it was a test
															`Run ${run.number}${run.only !== null ? ` · test to ${stepCalled(latest.definition, run.only)}` : run.dry ? " · try" : ""}`,
														),
													h.span
														.attrs(sx(quietList.title, styles.kind))
														.children(
															`${madeFromWords(run.from)}${causeWords(run.cause)} · for ${nameOf(actors, run.forPerson)}${run.spent > 0 ? ` · ${money(run.spent)} of ${money(run.budget)}` : ""}${run.outside ? " · outside" : ""}`,
														),
													h.span.attrs(sx(quietList.state)).children(ago(run.createdAt, now)),
													writes &&
														goesOn(run, me, detail) === "retry" &&
														run.endedHow === "failed" &&
														Button(h, {
															size: "sm",
															emphasis: "ghost",
															style: styles.runAbove,
														})
															.attrs({
																disabled: busy ? "" : undefined,
																"aria-label": `Retry run ${run.number}`,
																title:
																	retrySendsAgain(
																		versions.find((version) => version.number === run.version)
																			?.definition.steps,
																	) ?? undefined,
															})
															.on("click", AutomationPageMessage.ClickedRetry({ run: run.id }))
															.children("Retry"),
													writes &&
														run.state !== "ended" &&
														Button(h, {
															size: "sm",
															emphasis: "ghost",
															style: styles.runAbove,
														})
															.attrs({
																disabled: busy ? "" : undefined,
																"aria-label": `Stop run ${run.number}`,
															})
															.on(
																"click",
																AutomationPageMessage.ClickedStop({
																	run: run.id,
																	number: run.number,
																}),
															)
															.children("Stop"),
												),
												run.result !== null &&
													run.result.length > 0 &&
													h.p
														.attrs({
															"aria-label": `What try ${run.number} would have sent`,
															...sx(styles.sentence, styles.runUnder),
														})
														.children(
															run.result
																.map(
																	(each) =>
																		`${capitalized(stepCalled(latest.definition, each.step))}: ${wouldWords(each.would)}`,
																)
																.join(" · "),
														),
												// why it failed, as the host said it, or why it never reached the host
												run.endedHow === "failed" &&
													run.why !== null &&
													RunWhy(
														h,
														runFailed(
															{ why: run.why, inKira: run.inKira },
															versions.find((version) => version.number === run.version)?.definition
																.steps,
														),
													),
												// a run a filter stopped is done: it says where
												((life) =>
													life._tag === "Ended" &&
													life.how === "filtered" &&
													h.p
														.attrs(sx(styles.note, styles.runUnder))
														.children(
															filteredWords(
																versions.find((version) => version.number === run.version)
																	?.definition,
																life.step,
															),
														))(lifeOf(run)),
												// a retry refused, said by the run it was asked of
												model.refused?.run === run.id &&
													h.p
														.attrs({ role: "alert", ...sx(styles.why, styles.runUnder) })
														.children(model.refused.text),
											),
									),
								),
								// the newest are here; the list has them all, and its filters
								h.p.attrs(sx(styles.sentence)).children(
									h.a
										.attrs({
											href: automationRunsHref({ automation: automation.id }),
											...sx(styles.runLink),
										})
										.children("All its runs"),
								),
							),
						],
				...(turned.length > 0
					? [
							h.section
								.attrs(sx(styles.section))
								.children(
									h.h2.attrs(sx(quietList.heading)).children("Did not start"),
									TurnedAwayList(h, turned, now),
								),
						]
					: []),
			]
			/** Every version saved, each to read. */
			const versionsTab = [
				versions.length === 0
					? EmptyState(h, {
							title: "No versions yet",
							hint: "A version is saved from a draft on the Build tab.",
							density: "comfortable",
							art: "statuses",
						})
					: [
							h.section.attrs(sx(styles.section)).children(
								h.h2.attrs(sx(quietList.heading)).children("Versions"),
								h.ol.attrs({ "aria-label": "Versions", ...sx(quietList.list) }).children(
									versions.map((version) =>
										h.li
											.key(String(version.number))
											.attrs(sx(quietList.row))
											.children(
												h.a
													.attrs({
														href: automationVersionHref(automation.id, version.number),
														...sx(styles.runName, styles.runLink),
													})
													.children(`Version ${version.number}`),
												h.span
													.attrs(sx(quietList.title, styles.kind))
													.children(
														`${actorName(actors, { by: version.by })}${version.number === turnedOn ? " · on" : ""}${version.problems.length > 0 ? ` · ${version.problems.length} to fix` : ""}`,
													),
												h.span.attrs(sx(quietList.state)).children(ago(version.at, now)),
											),
									),
								),
							),
						],
			]
			/** Each run's settings, its secrets, and whose it is. */
			const settingsTab = [
				h.section.attrs({ inert, ...sx(styles.section) }).children(
					h.h2.attrs(sx(quietList.heading)).children("Each run"),
					written._tag === "Building"
						? [
								RunsPart(h, {
									form: written.form,
									channels: openChannels(Option.getOrElse(stillOpen(h.queries.channels), () => [])),
									edit: (edit) => AutomationPageMessage.EditedForm({ edit }),
								}),
								h.div.attrs(sx(styles.actions)).children(
									Button(h, { size: "sm", tone: "primary" })
										.attrs({ disabled: busy || outrun ? "" : undefined })
										.on("click", AutomationPageMessage.ClickedSave())
										.children("Save draft"),
									Button(h, { size: "sm", emphasis: "ghost" })
										.on("click", AutomationPageMessage.ClosedEditor())
										.children(model.changed ? "Discard" : "Cancel"),
								),
							]
						: [
								latest !== undefined &&
									h.p
										.attrs(sx(styles.note))
										.children(
											`Runs as ${runsAsWords(actors, latest.definition.bot)} · at most ${money(latest.definition.budget)} a run${atOnceOf(latest.definition) === 1 ? "" : ` · ${atOnceWords(latest.definition)}`}`,
										),
								latest !== undefined &&
									latest.definition.errorLimit !== undefined &&
									h.p
										.attrs(sx(styles.note))
										.children(`Off after ${latest.definition.errorLimit} failed runs in a row`),
								h.p
									.attrs(sx(styles.note))
									.children(turnedOn === null ? "No version is on" : `Version ${turnedOn} is on`),
								writes &&
									h.div.children(
										Button(h, { size: "sm" }).on("click", opened).children("Change in a new draft"),
									),
							],
				),
				// the writer's own keys
				writes && AutomationSecretsSection(h, { key: "secrets" }),
				...(takes !== null && writes
					? [
							h.section.attrs(sx(styles.section)).children(
								h.h2.attrs(sx(quietList.heading)).children("Runs as someone else"),
								h.p
									.attrs(sx(styles.note))
									.children(
										takingOverMeans(takes.from === null ? null : nameOf(actors, takes.from)),
									),
								Button(h, { size: "sm" })
									.attrs({ disabled: busy ? "" : undefined })
									.on("click", AutomationPageMessage.ClickedTurnOn({ backlog: null }))
									.children("Take it over"),
							),
						]
					: []),
				...(writes && detail.runsAs !== null && me !== undefined && latest !== undefined
					? [
							AutomationHandOver(h, {
								key: `hand-over:${automation.id}`,
								props: { id: automation.id, title: automation.title, runsAs: detail.runsAs, me },
							}),
						]
					: []),
			]
			// the tab the address says, Build when none does
			const byTab =
				tab === "runs"
					? runsTab
					: tab === "versions"
						? versionsTab
						: tab === "settings"
							? settingsTab
							: [
									// what the build tab holds, by what the draft stands as
									...(written._tag === "Closed" && model.letGo._tag === "Discarded"
										? [
												h.div
													.attrs(sx(styles.actions))
													.children(
														discardedUndo(h, model.letGo, AutomationPageMessage.UndidDiscard()),
													),
											]
										: []),
									...(written._tag === "Building"
										? editing
										: unbuildable !== null
											? [
													h.section.attrs(sx(styles.section)).children(
														h.h2.attrs(sx(quietList.heading)).children(draftHeading(model.from)),
														InlineNotice(h, { tone: "info", text: UNBUILDABLE_SAYS }),
														h.p.attrs(sx(styles.note)).children(unbuildable.why),
														VersionFlow(h, {
															version: { definition: unbuildable.definition, problems: [] },
															starts: capitalized(
																triggerWords(unbuildable.definition.trigger, nameBy, columnsBy),
															),
															titled: (id: string) =>
																Option.getOrElse(stillOpen(h.queries.automations), () => []).find(
																	(each) => each.id === id,
																)?.title,
															face: (id: string) =>
																BotFace(h, {
																	bot: hosted.find((bot) => bot.id === id) ?? { id, emoji: "" },
																}),
														}),
													),
												]
											: latest === undefined
												? [
														writes
															? EmptyState(h, {
																	title: "No draft yet",
																	hint: "Write one here. Nothing runs until a person turns a version on.",
																	density: "comfortable",
																	actions: Button(h, { size: "sm" })
																		.on("click", opened)
																		.children("Write a draft"),
																})
															: EmptyState(h, {
																	title: "No draft yet",
																	hint: "Nothing runs until the person it runs as saves a draft and turns it on.",
																	density: "comfortable",
																}),
													]
												: shown),
								]
			return Page(
				h,
				{
					// a record's page: its properties beside it, in a container narrow widths are read by
					contained: true,
					trail: [{ label: "Automations", href: automationsHref() }, { label: automation.title }],
					// the title below is the page's heading, typed into to rename it
					heading: false,
					actions: [
						more.some((entry) => entry._tag === "Item") &&
							Menu(h, {
								key: "more",
								props: {
									label: "More",
									iconOnly: true,
									emphasis: "ghost",
									size: "sm",
									align: "end",
									entries: more,
								},
								onEmit: only({ RequestedPick: ({ value }) => morePicked(value) }),
							}),
						...primary,
						sideToggle(h, model.side, AutomationPageMessage.ToggledSide()),
					],
				},
				RecordLayout(h, {
					id: automation.id,
					kind: "issue",
					hidden: model.side === "hidden",
					// archived: put back from here, off
					banner:
						archived &&
						ArchivedBanner(h, {
							what: "automation",
							restore: { pressed: AutomationPageMessage.ClickedRestore(), busy },
						}),
					head: [
						writes
							? h.textarea
									.attrs({ "aria-label": "Title", rows: "1", ...sx(record.field, record.title) })
									.value(model.naming?.words ?? automation.title)
									.ref(TitleField)
									.on("input", ({ value }) => AutomationPageMessage.TypedTitle({ title: value }))
									.on("change", ({ value }) => AutomationPageMessage.ChangedTitle({ title: value }))
									.on("keydown", titleKey, { preventDefault: true })
							: h.h1.attrs(sx(record.field, record.title)).children(automation.title),
						callers === undefined
							? h.p.attrs(sx(styles.note)).children(impact)
							: callers.count > 0 &&
								h.section.attrs(sx(styles.section)).children(
									h.h2
										.attrs(sx(quietList.heading))
										.children(
											`Used by ${plural(callers.count, "live automation", "live automations")}`,
										),
									callers.parents.map((parent) =>
										h.p
											.key(parent.id)
											.attrs(sx(styles.note))
											.children(
												parent.steps.map((step) =>
													h.a
														.key(step)
														.attrs({
															...sx(styles.callerLink),
															href: automationVersionHref(parent.id, parent.version, step),
														})
														.children(`${parent.title} · ${step}`),
												),
											),
									),
									callers.count > callers.parents.length && h.p.children("Showing the first 20."),
								),
						// whom it acts as, whoever runs it, said once, quietly
						!mine &&
							detail.runsAs !== null &&
							h.p
								.attrs(sx(styles.note))
								.children(
									`Runs as ${nameOf(actors, detail.runsAs)}, whoever runs it: it acts and spends as them.${looking ? "" : " Turn it on yourself to make it yours."}`,
								),
						automation.description !== "" &&
							h.p.attrs(sx(styles.note)).children(automation.description),
					],
					main: [
						// SEEN: one the host refused turned itself off at once, and the page said only "Off"
						detail.offWhy !== null && InlineNotice(h, { tone: "danger", text: detail.offWhy }),
						// its host forgot it, and kira made it there again: said for a week
						detail.remadeAt !== null &&
							(now ?? 0) - detail.remadeAt < REMADE_SAID_FOR &&
							InlineNotice(h, { tone: "info", text: remadeWords(detail.remadeAt, now) }),
						// not beside a refusal in the same words: Turn on and Run now say it too
						hostNotice(h.queries.models, needsHost) !== null &&
							!(
								model.asked._tag === "Failed" &&
								model.asked.text === hostNotice(h.queries.models, needsHost)
							) &&
							InlineNotice(h, {
								tone: "info",
								text: hostNotice(h.queries.models, needsHost) ?? "",
							}),
						model.asked._tag === "Failed" &&
							InlineNotice(h, { tone: "danger", text: model.asked.text, comesIntoView: true }),
						outrun &&
							model.asked._tag !== "Failed" &&
							InlineNotice(h, { tone: "warning", text: newerSaved(automation.latest) }),
						// a line about a queued run follows the run: once it starts, its row says how it goes
						model.asked._tag === "Said" &&
							stillTrue(model.about, runs) &&
							InlineNotice(h, { tone: "info", text: model.asked.text }),
						// the page's parts, by the address's tab
						tabRow,
						...byTab,
						ConfirmDialog(h, {
							key: "leave-draft",
							open: model.leaving !== null,
							title: "Leave without saving this draft?",
							description:
								"Its changes go if you leave. The versions already saved stay as they are.",
							confirmLabel: "Leave",
							onCancel: AutomationPageMessage.StayedOnDraft(),
							onConfirm: AutomationPageMessage.LeftDraft(),
						}),
						// Run now on one that is off: turned on, then run, or nothing
						turnOn !== undefined &&
							ConfirmDialog(h, {
								key: "turn-on-and-run",
								open: model.runAsk._tag === "Asking",
								title: `Turn on version ${turnOn.number} and run it now?`,
								description: STAYS_ON,
								confirmLabel: "Turn on and run",
								confirmTone: "accent",
								onCancel: AutomationPageMessage.CanceledTurnOnAndRun(),
								onConfirm: AutomationPageMessage.ConfirmedTurnOnAndRun(),
							}),
						// turning it on makes it act and spend as the reader, where it was someone else's
						ConfirmDialog(h, {
							key: "take-over",
							open: model.taking !== null,
							title: `Turn on ${automation.title} as yours?`,
							description: [
								takingOverMeans(
									takes === null || takes.from === null ? null : nameOf(actors, takes.from),
								),
								...(model.taking?.thenRun === true ? [STAYS_ON] : []),
							].join(" "),
							confirmLabel:
								model.taking?.thenRun === true ? "Turn on and run" : "Turn it on as mine",
							confirmTone: "accent",
							onCancel: AutomationPageMessage.CanceledTakeOver(),
							onConfirm: AutomationPageMessage.ConfirmedTakeOver(),
						}),
						ConfirmDialog(h, {
							key: "confirm-off",
							open: model.confirmOff === true,
							title: `Turn off ${automation.title}?`,
							description: impact,
							confirmLabel: "Turn off",
							onCancel: AutomationPageMessage.CanceledOff(),
							onConfirm: AutomationPageMessage.ConfirmedOff(),
						}),
						ConfirmDialog(h, {
							key: "archive-automation",
							open: model.archiving,
							title: `Archive ${automation.title}?`,
							description: impact === "" ? ARCHIVE_MEANS : ARCHIVE_MEANS + " " + impact,
							confirmLabel: "Archive",
							onCancel: AutomationPageMessage.CanceledArchive(),
							onConfirm: AutomationPageMessage.ConfirmedArchive(),
						}),
					],
					// what it is, as an issue's properties are: where it stands acts, the rest is read
					side: [
						PropertyPickers(h, {
							rows: writes ? [stateRow] : [],
							state: model.picker,
							messages: {
								opened: () => AutomationPageMessage.OpenedState(),
								closed: AutomationPageMessage.ClosedState(),
								typed: (query) => AutomationPageMessage.TypedState({ query }),
								picked: (value) => AutomationPageMessage.PickedState({ value }),
							},
							look: "rows",
							after: [
								// what turning it on will do, quiet under the state that does it
								...(written._tag === "Closed" && turnable && outward.length === 0
									? [
											h.p
												.key("turning-on")
												.attrs(sx(styles.stateNote))
												.children("None of its steps reach outside kira."),
										]
									: []),
								// off, with a version to turn on: no Run now until it is, and a step can be tried before
								...(turnedOn === null && turnOn !== undefined
									? [
											h.p
												.key("test-without-on")
												.attrs(sx(styles.stateNote))
												.children(TEST_WITHOUT_TURNING_ON),
										]
									: []),
								...facts.map((fact) => PropertyFact(h, fact, "rows")),
							],
						}),
						// what turning it on decides, by the state control and the page's action that do it
						written._tag === "Closed" &&
							turnable &&
							(outward.length > 0 || asksBacklog) &&
							h.section.attrs({ "aria-label": "Turning it on", ...sx(styles.side) }).children(
								outward.length > 0 &&
									h.p
										.attrs(sx(styles.note))
										.children(
											"Each step that reaches outside: let every run go ahead, or have each run wait for approval.",
										),
								outward.map((each) =>
									h.div
										.key(each.step)
										.attrs(sx(styles.outward))
										.children(
											h.span.attrs(sx(styles.stepWords)).children(
												h.span
													.attrs({
														title: `${capitalized(stepCalled(latest.definition, each.step))} · ${each.kind}`,
														...sx(styles.stepName),
													})
													.children(
														`${capitalized(stepCalled(latest.definition, each.step))} · ${each.kind}`,
													),
												h.span
													.attrs(sx(styles.note))
													.children(
														each.fixed
															? "Nothing is filled in at run time"
															: "Some inputs are filled in at run time",
													),
											),
											Select(h, { size: "sm" })
												.attrs({ "aria-label": `${nameWords(each.step)}: each run` })
												.value(policyOf(each.step, each.fixed))
												.on("change", ({ value }) =>
													AutomationPageMessage.PickedPolicy({
														step: each.step,
														policy: Schema.is(OutwardPolicy)(value) ? value : "ask",
													}),
												)
												.children(
													...OutwardPolicy.literals.map((policy) =>
														h.option
															.key(policy)
															.attrs({
																value: policy,
																selected:
																	policyOf(each.step, each.fixed) === policy ? "" : undefined,
															})
															.children(POLICY_WORDS[policy]),
													),
												),
											!each.fixed && policyOf(each.step, each.fixed) === "always"
												? InlineNotice(h, {
														tone: "danger",
														text: "Always allow sends it even when its words came from outside kira, with nobody asked.",
													})
												: h.div.attrs({ hidden: "" }),
										),
								),
								asksBacklog &&
									// the column beside the automation is narrow: one answer under the other
									h.div.attrs(sx(styles.backlog)).children(
										h.p
											.attrs(sx(styles.state))
											.children(
												`${plural(matching, "record matches", "records match")} its queue now.${matching > queueMostOf(latest.definition) ? ` That is more than ${queueMostOf(latest.definition)}, so only new ones are worked unless you say so.` : ""}`,
											),
										Button(h, {
											size: "sm",
											emphasis: matching > queueMostOf(latest.definition) ? "ghost" : "solid",
										})
											.attrs({ disabled: busy ? "" : undefined })
											.on("click", AutomationPageMessage.ClickedTurnOn({ backlog: "work" }))
											.children(
												`Turn on and work ${matching === 1 ? "this one" : `these ${matching}`} too`,
											),
										Button(h, {
											size: "sm",
											emphasis: matching > queueMostOf(latest.definition) ? "solid" : "ghost",
										})
											.attrs({ disabled: busy ? "" : undefined })
											.on("click", AutomationPageMessage.ClickedTurnOn({ backlog: "only_new" }))
											.children("Turn on for only new ones from now"),
									),
							),
					],
				}),
			)
		}),
	})
	.pipe(Component.provide(keptDraftLayer))
