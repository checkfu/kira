import * as stylex from "@stylexjs/stylex"
import { lookingOf, lookingSource, membersOnly } from "./Looking.ts"
import { keptDrawn } from "./Drawn.ts"
import { firstRunsAs, runsAsChoices } from "./RunsAs.ts"
import type { RunsAsChoice } from "./RunsAs.ts"
import { openChannels } from "./AutomationTells.ts"
import {
	AutomationSecretsOf,
	HostedBots,
	BotNames,
	Bots,
	ConnectionsOf,
	Channels,
	Docs,
	CreateAutomation,
	failureText,
	MakeAutomationHook,
	People,
	TablesOf,
	SaveAutomationDraft,
	AutomationActionsOf,
} from "./Kira.ts"
import {
	automationNodeCountOf,
	Definition,
	startingPolicies,
	Trigger,
} from "@kira/board/Automations"
import { Select } from "./ui/uicontext/components/FormControls.ts"
import { AppCommand } from "./AppCommand.ts"
import { readTemplate, TEMPLATE_BYTES, TOO_LARGE } from "./AutomationTemplate.ts"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlCommand, HtmlFiles } from "effect/ui/html"
import {
	Asked,
	askedAtRest,
	BUSY,
	ended,
	failureOf,
	IDLE,
	isBusy,
	withoutFailure,
} from "./Asked.ts"
import {
	Builder,
	focusAfter,
	StepCard,
	stepDrag,
	openChatBotOf,
	openToolConnectionOf,
} from "./AutomationBuilder.ts"
import { BackupModels } from "./CodeRun.ts"
import { CatalogEntryOf } from "./bots/ConnectApp.ts"
import { onlyMovesCaret } from "./AutomationPillField.ts"
import { VersionFlow } from "./AutomationVersionFlow.ts"
import { queuePeople } from "./AutomationQueuePart.ts"
import { madeAddressSource, MadeAddressKey, MadeAddressMessage } from "./MadeAddress.ts"
import { GetDoor } from "./settings/Door.ts"
import {
	definitionOf,
	edited,
	FormEdit,
	formOf,
	savedOf,
	STARTER,
	stepAfter,
	Draft,
} from "./AutomationForm.ts"
import { CyclesOf } from "./kira/Cycles.ts"
import { LabelsOf } from "./kira/Labels.ts"
import { Projects } from "./kira/Issues.ts"
import { AutomationsOf } from "./kira/Automations.ts"
import { actorsOf, peopleOf, projectsOf } from "./kira/Selectors.ts"
import { UNTITLED, docsNamed, namesFrom } from "./AutomationNames.ts"
import { recipeDefinition, recipeOf, withBlank } from "./AutomationRecipes.ts"
import { RecipeFill, RecipeSays } from "./AutomationRecipesPart.ts"
import { UNBUILDABLE_SAYS } from "./AutomationPageWording.ts"
import { triggerWords } from "./AutomationPageWords.ts"
import { capitalized } from "./ScheduleWords.ts"
import { AppRoute, automationsHref, botsYoursHref } from "./routes.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { BotFace } from "./bots/Face.ts"
import { Button, buttonStyle } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { leavePrompt } from "./SaveAfterPause.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { readerTimeZone } from "./ui/uicontext/components/domain/Time.ts"
import { sx, visuallyHidden } from "./ui/uicontext/components/Sx.ts"
import { record } from "./RecordPage.ts"
import { color, density, font, space, weight } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// A new automation, before it is one: its name and its first draft, written in the builder or by a
// bot from plain words. Nothing is made until it is saved, or a bot is asked to draft it, so one
// opened and left is never made at all.

/** What the builder is headed: what the automation does, from what starts it to its last step. */
const BUILDER_HEADING = "What it does"

const styles = stylex.create({
	column: {
		paddingBlock: space.xl,
		paddingInline: space.md,
		display: "flex",
		flexDirection: "column",
		gap: space.lg,
	},
	section: { display: "flex", flexDirection: "column", gap: space.sm },
	// the file input is in the label and not drawn: the label shows where the keyboard is
	picks: {
		alignSelf: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-within": `2px solid ${color.focusRing}` },
		outlineOffset: -1,
	},
	/** a part's name, as a form's field label reads */
	heading: { margin: 0, fontSize: font.sm, fontWeight: weight.medium, color: color.fg },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	/** its name as the New issue dialog's title: the field is the words, with no frame */
	// SEEN across the apps: a new one's name is drawn as its record's title will be (record.title);
	// these keep it a bare field with a muted placeholder
	name: {
		borderStyle: "none",
		boxShadow: "none",
		minBlockSize: { default: null, "@media (pointer: coarse)": density.control },
		"::placeholder": { color: color.muted },
	},
	actions: { display: "flex", gap: space.sm },
})

/**
 * A draft in the builder that names no bot of the person's starts as a new one does: on the first
 * of theirs that can run one, or on none ("No bot can run it") when none can. Nothing moves before
 * their bots are read (`read`). SEEN: a person who typed before their bots were read was left on
 * "Pick a bot", though one of theirs could run it; and a copy of a teammate's automation kept the
 * teammate's bot, shown by its id, so her first save was refused.
 */
const onBot = <D extends Draft>(draft: D, choices: ReadonlyArray<RunsAsChoice>, read: boolean): D =>
	draft._tag === "Building" && read && !choices.some((each) => each.id === draft.form.bot)
		? { ...draft, form: { ...draft.form, bot: firstRunsAs(choices) } }
		: draft

/** A copied draft as it opens: in the builder, or read-only when the builder can't show it. */
const copied = (definition: Definition): Draft => {
	const shown = formOf(definition)
	return "form" in shown
		? { _tag: "Building", form: shown.form }
		: { _tag: "Unbuildable", definition, why: shown.why }
}

/** The starter, begun with what starts it where the page was opened for that. */
const starterOn = (bot: string, trigger: Trigger | undefined): Definition =>
	trigger === undefined ? STARTER(bot) : { ...STARTER(bot), trigger }

/**
 * The project it is listed in: the one it was begun from, while its trigger still says so. One
 * begun elsewhere is in no project until a person says, as ever.
 */
const projectOf = (begun: Trigger | undefined, now: Trigger): { readonly project?: string } =>
	begun?.kind === "event" &&
	now.kind === "event" &&
	begun.project !== undefined &&
	now.project === begun.project
		? { project: begun.project }
		: {}

/** A recipe picked, by its id, with its blanks as far as they are filled. */
const PickedRecipe = Schema.Struct({
	id: Schema.String,
	zone: Schema.String,
	filled: Schema.Record(Schema.String, Schema.String),
})

const BACK = { href: automationsHref(), label: "Back to Automations" }

const NewAutomationMessage = UiSchema.TaggedEnum({
	PickedTemplate: { file: Schema.instanceOf(globalThis.File) },
	ReadTemplate: { text: Schema.NullOr(Schema.String) },
	TypedTitle: { value: Schema.String },
	EditedForm: { edit: FormEdit },
	/** a step's settings opened beside the path, or (null) closed */
	OpenedStep: { step: Schema.NullOr(Schema.String) },
	/** one of the opened recipe's blanks, filled */
	FilledBlank: { key: Schema.String, value: Schema.String },
	/** its blanks are filled: it goes in the draft's place */
	UsedRecipe: {},
	CanceledRecipe: {},
	ClickedSave: {},
	Created: {
		id: Schema.NullOr(Schema.String),
		/** its newest version as made: 0 from a board that took it without its draft */
		latest: Schema.Int,
		/** the draft that went with it, to save to one made without it */
		definition: Definition,
		error: Schema.NullOr(Schema.String),
	},
	Saved: { id: Schema.String, error: Schema.NullOr(Schema.String) },
	/** a webhook's first address made for the one just made, or null where it could not be */
	MadeAddress: { id: Schema.String, address: Schema.NullOr(Schema.String) },
	ClickedCancel: {},
	/** a move away while the draft holds changes: held, to ask first */
	Leaving: { attempt: Router.Attempt },
	StayedOnDraft: {},
	LeftDraft: {},
})

const OpenTemplate = AppCommand.make(
	"Automation/OpenTemplate",
	{ args: { file: Schema.instanceOf(globalThis.File) } },
	({ file }) =>
		HtmlFiles.readAsText(file).pipe(
			Effect.orElseSucceed(() => null),
			Effect.map((text) => NewAutomationMessage.ReadTemplate({ text })),
		),
)
/** Its name, above all the rest. */
const NameField = Html.ref("AutomationNewPage.name", "input")

/** A step dragged to another place in its list: the same edit the keys make. */
const StepDrag = stepDrag<typeof NewAutomationMessage.Type>("AutomationNewPage.StepDrag", (edit) =>
	NewAutomationMessage.EditedForm({ edit }),
)

export const AutomationNewPage = Html.component({
	name: "AutomationNewPage",
	props: Schema.Struct({
		/** What it begins as, when it is a copy of another: which, its name and that one's newest draft. */
		copy: Schema.optional(
			Schema.Struct({ of: Schema.String, title: Schema.String, definition: Definition }),
		),
		/** A recipe picked before the page opened, by its id: it opens ready to fill in. */
		from: Schema.optional(Schema.String),
		/** What starts it, picked before the page opened: the starter begins with it. */
		trigger: Schema.optional(Trigger),
	}),
	model: Schema.Struct({
		imported: Schema.Boolean,
		reading: Schema.Boolean,
		title: Schema.String,
		/**
		 * The draft, one way at a time: the starter until it is first changed, then in the builder;
		 * a copy the builder can't hold is read as it stands.
		 */
		draft: Schema.Union([Schema.TaggedStruct("Starter", {}), Draft]),
		asked: Asked,
		/** the recipe the page was opened for, once its blanks are filled, by its id */
		picked: Schema.NullOr(Schema.String),
		/** whether the draft was changed since the page opened */
		edited: Schema.Boolean,
		/** the step whose settings are open beside the path, by its id; none when null */
		step: Schema.NullOr(Schema.String),
		/** a move away held while the draft holds changes, until the person says to leave or stay */
		leaving: Schema.NullOr(Router.Attempt),
		/** the recipe picked whose blanks are being filled; null when none is */
		filling: Schema.NullOr(PickedRecipe),
		/**
		 * Whether a save here has made one yet. WithoutItsDraft: made, but its draft didn't go with
		 * it, as can happen while a deploy is under way, when a board from before takes the
		 * automation and drops its draft. A save goes to that one rather than make another. Made: with
		 * its draft, and its page is on the way. SEEN: on a loaded machine this page stood for seconds
		 * after its save, and a second press would have made a second automation: it opens that one.
		 */
		made: Schema.Union([
			Schema.TaggedStruct("NotYet", {}),
			Schema.TaggedStruct("WithoutItsDraft", { id: Schema.String }),
			Schema.TaggedStruct("Made", { id: Schema.String }),
		]),
	}),
	message: NewAutomationMessage,
	restore: (model) => ({ ...model, reading: false, asked: askedAtRest(model.asked) }),
	queries: {
		// what a tool step may call, each with the actions confirmed on it
		connections: { query: ConnectionsOf, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		hosted: { query: HostedBots, args: () => ({}) },
		channels: { query: Channels, args: () => ({}) },
		// whom and what a condition or a queue names, each picked by its name
		people: { query: People, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
		tables: { query: TablesOf, args: () => ({ archived: true, inDocs: true }) },
		docs: {
			query: Docs,
			args: ({ props, model }) =>
				docsNamed(model.draft._tag === "Building" ? model.draft.form.trigger : props.trigger),
		},
		secrets: { query: AutomationSecretsOf, args: () => ({}) },
		// where a webhook is delivered: its first address is made on the public door
		door: { query: GetDoor, args: () => ({}) },
		cycles: { query: CyclesOf, args: () => ({}) },
		labels: { query: LabelsOf, args: () => ({ archived: true }) },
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
	reads: { looking: lookingSource, locale: localeSource, made: madeAddressSource },
}).make({
	init: ($) => {
		const recipe = $.props.from === undefined ? undefined : recipeOf($.props.from)
		const rest = {
			reading: false,
			imported: false,
			title: $.props.copy?.title ?? "",
			draft:
				$.props.copy === undefined
					? ({ _tag: "Starter" as const } as const)
					: copied($.props.copy.definition),
			asked: IDLE,
			picked: null,
			edited: false,
			filling: null,
			step: null,
			leaving: null,
			made: { _tag: "NotYet" as const },
		}
		if (recipe === undefined) {
			return rest
		}
		const zone = readerTimeZone()
		// with blanks to fill, it waits for them; without, it is the draft at once (as a pick was)
		if (recipe.blanks.length > 0) {
			return { ...rest, filling: { id: recipe.id, zone, filled: {} } }
		}
		const shown = formOf(recipeDefinition(recipe, "", zone, {}))
		if (!("form" in shown)) {
			throw new Error(shown.why)
		}
		return {
			...rest,
			title: rest.title === "" ? recipe.name : rest.title,
			picked: recipe.id,
			draft: { _tag: "Building" as const, form: shown.form },
		}
	},
	// a draft changed since it opened is only here until it is saved: leaving asks first, in the app
	// and in the browser (a reload, Back, a closed tab)
	subscriptions: ($) =>
		$.model.edited
			? [
					Router.blocked("automation-new", (attempt) => NewAutomationMessage.Leaving({ attempt })),
					Subscription.make("automation-new-leave", "", () => leavePrompt),
				]
			: [],
	update: ($, message) => {
		// the first of theirs that can run one: never one a save would refuse
		const theirs = () =>
			runsAsChoices(
				Option.getOrElse(stillOpen($.queries.bots), () => []),
				Option.getOrElse(stillOpen($.queries.hosted), () => []),
			)
		const firstBot = () => firstRunsAs(theirs())
		/** The draft as it stands: the starter, on the first bot, until it is changed. */
		const draft = (): Draft => {
			if ($.model.draft._tag !== "Starter") {
				return $.model.imported
					? $.model.draft
					: onBot($.model.draft, theirs(), Option.isSome(stillOpen($.queries.bots)))
			}
			const shown = formOf(starterOn(firstBot(), $.props.trigger))
			if (!("form" in shown)) {
				throw new Error(shown.why)
			}
			return { _tag: "Building", form: shown.form }
		}
		/** Its save is sent, or done: the draft is not turned or put over any more. */
		const sent = isBusy($.model.asked) || $.model.made._tag === "Made"
		/** The recipe in the draft's place, named for it unless named otherwise. */
		const started = ({ id, zone, filled }: typeof PickedRecipe.Type) => {
			const picked = recipeOf(id)
			if (picked === undefined) {
				return $.evolve({ filling: null })
			}
			const shown = formOf(recipeDefinition(picked, firstBot(), zone, filled))
			if (!("form" in shown)) {
				throw new Error(shown.why)
			}
			const title = $.model.title.trim()
			return $.evolve({
				title:
					title === "" || title === recipeOf($.model.picked ?? "")?.name
						? picked.name
						: $.model.title,
				draft: { _tag: "Building", form: shown.form },
				picked: picked.id,
				edited: false,
				filling: null,
				asked: IDLE,
			}).run(
				// opened for a thing that starts it: the page goes back up to its name
				...($.props.trigger === undefined
					? []
					: [HtmlCommand.Focus.make({ ref: NameField }).pipe(Command.asNoop)]),
			)
		}
		/** The recipe opened with, put in the draft's place once its blanks are filled. */
		const use = (picked: typeof PickedRecipe.Type) => (sent ? $.model : started(picked))
		/** Saves the draft as the first version of one already made. */
		const saveTo = (id: string, definition: Definition) =>
			SaveAutomationDraft.make({ id, was: 0, definition }).pipe(
				Command.match({
					onSuccess: () => NewAutomationMessage.Saved({ id, error: null }),
					onFailure: (failure) => NewAutomationMessage.Saved({ id, error: failureText(failure) }),
				}),
			)
		/** Opens the one made, its draft saved, in this page's place: Back is not to a draft already saved. */
		const opened = (id: string) =>
			// saved: nothing is left to lose, so the move to it is not held
			$.evolve({ asked: IDLE, edited: false, made: { _tag: "Made", id } }).run(
				Router.replace(AppRoute, AppRoute.Automation({ params: { id } })).pipe(Command.asNoop),
			)
		return NewAutomationMessage.match(message, {
			PickedTemplate: ({ file }) => {
				if (sent || $.model.reading || $.model.draft._tag !== "Starter") {
					return $.model
				}
				if (file.size > TEMPLATE_BYTES) {
					return $.evolve({ asked: ended(TOO_LARGE) })
				}
				return $.evolve({ reading: true, asked: IDLE }).run(OpenTemplate.make({ file }))
			},
			ReadTemplate: ({ text }) => {
				if (!$.model.reading) {
					return $.model
				}
				if (text === null) {
					return $.evolve({ reading: false, asked: ended("This file could not be read.") })
				}
				const result = readTemplate(text)
				if (!result.definition) {
					return $.evolve({ reading: false, asked: ended(result.error) })
				}
				return $.evolve({
					reading: false,
					imported: true,
					draft: copied(result.definition),
					edited: true,
					step: null,
					asked: IDLE,
				})
			},
			TypedTitle: ({ value }) => $.evolve({ title: value }),
			EditedForm: ({ edit }) => {
				const now = draft()
				if (now._tag !== "Building") {
					return $.model
				}
				const form = edited(now.form, edit)
				// the caret moving is no change to the draft
				return (
					onlyMovesCaret(edit)
						? $.evolve({ draft: { _tag: "Building", form } })
						: $.evolve({
								draft: { _tag: "Building", form },
								step: stepAfter(edit, now.form, form, $.model.step),
								edited: true,
								// a save on its way stays on its way, so no press sends another
								asked: withoutFailure($.model.asked),
							})
				).run(...focusAfter(now.form, form, edit))
			},
			// closed: focus goes back to the step's card
			OpenedStep: ({ step }) =>
				step === null && $.model.step !== null
					? $.evolve({ step: null }).run(
							HtmlCommand.Focus.make({ ref: StepCard.at($.model.step) }).pipe(Command.asNoop),
						)
					: $.evolve({ step }),
			FilledBlank: ({ key, value }) =>
				$.model.filling === null
					? $.model
					: $.evolve({
							filling: {
								...$.model.filling,
								filled: withBlank(recipeOf($.model.filling.id), $.model.filling.filled, key, value),
							},
						}),
			UsedRecipe: () => ($.model.filling === null ? $.model : use($.model.filling)),
			CanceledRecipe: () => $.evolve({ filling: null }),
			ClickedSave: () => {
				if ($.model.reading || isBusy($.model.asked)) {
					return $.model
				}
				if ($.model.made._tag === "Made") {
					return opened($.model.made.id)
				}
				// an untouched starter is saved as it stands, on the first bot of theirs that can run one
				const standing = draft()
				if (standing._tag !== "Building") {
					return $.model
				}
				// the first of theirs that can run one, in the place of a bot that isn't: a copy keeps
				// the bot it was saved with until its person saves it as theirs
				if ($.model.imported && !theirs().some((bot) => bot.runs && bot.id === standing.form.bot)) {
					return $.evolve({ asked: ended("Choose who this draft runs as.") })
				}
				const saved = savedOf(standing.form)
				if ("refused" in saved) {
					return $.evolve({ asked: ended(saved.refused) })
				}
				const { definition } = saved
				if ($.model.made._tag === "WithoutItsDraft") {
					return $.evolve({ asked: BUSY }).run(saveTo($.model.made.id, definition))
				}
				// made by its first save, with that save as its first version, in one change
				return $.evolve({ asked: BUSY }).run(
					CreateAutomation.make({
						automation: {
							title: $.model.title.trim() === "" ? UNTITLED : $.model.title.trim(),
							definition,
							...($.props.copy === undefined ? {} : { copyOf: $.props.copy.of }),
							...projectOf($.props.trigger, definition.trigger),
						},
					}).pipe(
						Command.match({
							onSuccess: (made) =>
								NewAutomationMessage.Created({
									id: made.id,
									latest: made.latest,
									definition,
									error: null,
								}),
							onFailure: (failure) =>
								NewAutomationMessage.Created({
									id: null,
									latest: 0,
									definition,
									error: failureText(failure),
								}),
						}),
					),
				)
			},
			Created: ({ id, latest, definition, error }) => {
				if (id === null) {
					return $.evolve({ asked: ended(error) })
				}
				// made without its draft, by a board from before: the draft is saved to it here
				if (latest === 0) {
					return $.evolve({ made: { _tag: "WithoutItsDraft", id } }).run(saveTo(id, definition))
				}
				// one started by its webhook gets its address now, made the once and shown on its page;
				// it is built on the door's, so unread, the page is left to offer to make it
				const door = Option.getOrUndefined(stillOpen($.queries.door))
				if (definition.trigger.kind === "webhook" && door !== undefined) {
					return $.run(
						MakeAutomationHook.make({
							id,
							takes: { _tag: "Webhook", door: door.url },
						}).pipe(
							Command.match({
								onSuccess: (address) => NewAutomationMessage.MadeAddress({ id, address }),
								onFailure: () => NewAutomationMessage.MadeAddress({ id, address: null }),
							}),
						),
					)
				}
				return opened(id)
			},
			Saved: ({ id, error }) => (error === null ? opened(id) : $.evolve({ asked: ended(error) })),
			// not made, its page offers to make one
			MadeAddress: ({ id, address }) =>
				address === null
					? opened(id)
					: opened(id).send(MadeAddressKey, MadeAddressMessage.Made({ automation: id, address })),
			ClickedCancel: () =>
				$.run(Router.push(AppRoute, AppRoute.Automations()).pipe(Command.asNoop)),
			Leaving: ({ attempt }) => $.evolve({ leaving: attempt }),
			StayedOnDraft: () => $.evolve({ leaving: null }),
			// let go of, the draft no longer holds the move, and it goes on
			LeftDraft: () =>
				$.model.leaving === null
					? $.model
					: $.evolve({ edited: false, leaving: null }).run(
							Router.Retry.make({ attempt: $.model.leaving }).pipe(Command.asNoop),
						),
		})
	},
	head: () => [Head.title("New automation")],
	view: keptDrawn((h, model) => {
		if (lookingOf(h)) {
			return membersOnly(h, "make an automation", BACK)
		}
		const bots = Option.getOrElse(stillOpen(h.queries.bots), () => [])
		const labels = Option.getOrElse(stillOpen(h.queries.labels), () => [])
		const choices = runsAsChoices(
			bots,
			Option.getOrElse(stillOpen(h.queries.hosted), () => []),
		)
		const starter = formOf(starterOn(firstRunsAs(choices), h.props.trigger))
		// the form in the builder: the starter until the draft is first changed
		const shown =
			model.draft._tag === "Building"
				? model.imported
					? model.draft.form
					: onBot(model.draft, choices, Option.isSome(stillOpen(h.queries.bots))).form
				: model.draft._tag === "Starter" && "form" in starter
					? starter.form
					: null
		// a copy the builder can't hold, read as it stands
		const unbuildable = model.draft._tag === "Unbuildable" ? model.draft : null
		const failed = failureOf(model.asked)
		const unwritten = shown !== null && failed !== null ? definitionOf(shown) : null
		// the steps a version of this draft comes to on the host, said once it nears the most
		const written = shown !== null ? definitionOf(shown) : null
		const nodes =
			written !== null && "definition" in written
				? automationNodeCountOf(written.definition, startingPolicies(written.definition))
				: null
		const busy = isBusy(model.asked)
		const made = model.made._tag === "Made"
		// what is typed once its save is sent would be in no version: it is not taken
		const inert = busy || made ? "" : undefined
		const names = namesFrom({
			people: peopleOf(h.queries.people),
			actors: actorsOf(h.queries.people, h.queries.bots, h.queries.named),
			projects: projectsOf(h.queries.projects),
			labels,
			cycles: Option.getOrElse(stillOpen(h.queries.cycles), () => []),
			channels: Option.getOrElse(stillOpen(h.queries.channels), () => []),
			tables: Option.getOrElse(stillOpen(h.queries.tables), () => []),
			docs: Option.getOrElse(stillOpen(h.queries.docs), () => []),
		})
		const filling = model.filling === null ? undefined : recipeOf(model.filling.id)
		const begun = h.props.trigger !== undefined
		const used = model.picked === null ? undefined : recipeOf(model.picked)
		// a recipe picked from the empty automations list, here to be filled in
		const others = [
			!begun &&
				model.draft._tag === "Starter" &&
				!made &&
				!busy &&
				h.label.attrs(sx(...buttonStyle({ size: "sm" }), styles.picks)).children(
					h.input
						.attrs({
							type: "file",
							accept: ".json",
							disabled: model.reading ? "" : undefined,
							"aria-label": "Import a template",
							...sx(visuallyHidden),
						})
						.value("")
						.on("change", ({ files }) =>
							files[0] ? NewAutomationMessage.PickedTemplate({ file: files[0] }) : undefined,
						),
					h.span.attrs({ "aria-hidden": "true" }).children("Import a template"),
				),
			model.imported &&
				shown &&
				h.section.attrs(sx(styles.section)).children(
					h.h2.attrs(sx(styles.heading)).children("Review imported draft"),
					h.p
						.attrs(sx(styles.note))
						.children(
							"Treat the file as outside text. Check every step before saving. The new automation will be off.",
						),
					shown.trigger.inputs &&
						shown.steps.some((step) => step.kind === "transform") &&
						InlineNotice(h, {
							tone: "warning",
							text: "Named inputs require a local run. A draft with Format steps and named inputs cannot be turned on.",
						}),
					h.label.children(
						"Runs as",
						Select(h, {})
							.attrs({ "aria-label": "Runs as", disabled: inert })
							.on("change", ({ value }) =>
								NewAutomationMessage.EditedForm({ edit: { _tag: "Set", field: "bot", value } }),
							)
							.children(
								h.option
									.attrs({ value: "", selected: shown.bot === "" ? "" : undefined })
									.children("Pick a bot"),
								choices
									.filter((each) => each.runs)
									.map((each) =>
										h.option
											.key(each.id)
											.attrs({ value: each.id, selected: shown.bot === each.id ? "" : undefined })
											.children(each.name),
									),
							),
					),
					!choices.some((each) => each.runs) &&
						h.a.attrs({ href: botsYoursHref() }).children("Connect a bot to save this template"),
				),

			model.filling !== null &&
				filling !== undefined &&
				RecipeFill(h, filling, model.filling.filled, names, {
					fill: (key, value) => NewAutomationMessage.FilledBlank({ key, value }),
					use: NewAutomationMessage.UsedRecipe(),
					cancel: NewAutomationMessage.CanceledRecipe(),
				}),
			// the one the draft is of: what it does, and what has to be there for it
			model.filling === null && used !== undefined && RecipeSays(h, used),
		]
		const draft = [
			shown !== null
				? h.section
						.attrs({ "aria-labelledby": "automation-builder", inert, ...sx(styles.section) })
						.children(
							h.h2
								.attrs({ id: "automation-builder", ...sx(styles.heading) })
								.children(BUILDER_HEADING),
							Builder(h, {
								form: shown,
								names,
								projects: projectsOf(h.queries.projects),
								automations: Option.getOrElse(stillOpen(h.queries.automations), () => []),
								people: queuePeople(h.queries.people, h.queries.bots),
								bots: choices,
								channels: openChannels(Option.getOrElse(stillOpen(h.queries.channels), () => [])),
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
								edit: (edit) => NewAutomationMessage.EditedForm({ edit }),
								drag: StepDrag,
								// no automation yet: the card says the address is made when the draft is saved
								webhook: { saved: false, made: false, address: null },
								open: model.step,
								onOpen: (step) => NewAutomationMessage.OpenedStep({ step }),
							}),
						)
				: unbuildable !== null
					? h.section.attrs({ inert, ...sx(styles.section) }).children(
							h.h2.attrs(sx(styles.heading)).children(BUILDER_HEADING),
							InlineNotice(h, { tone: "info", text: UNBUILDABLE_SAYS }),
							h.p.attrs(sx(styles.note)).children(unbuildable.why),
							VersionFlow(h, {
								version: { definition: unbuildable.definition, problems: [] },
								starts: capitalized(triggerWords(unbuildable.definition.trigger)),
								titled: (id) =>
									Option.getOrElse(stillOpen(h.queries.automations), () => []).find(
										(each) => each.id === id,
									)?.title,
								named: (id) =>
									Option.getOrElse(stillOpen(h.queries.hosted), () => []).find(
										(bot) => bot.id === id,
									)?.name,
								face: (id) =>
									BotFace(h, {
										bot: Option.getOrElse(stillOpen(h.queries.hosted), () => []).find(
											(bot) => bot.id === id,
										) ?? { id, emoji: "" },
									}),
							}),
						)
					: null,
			// beside what was pressed. SEEN: above the builder, it was off a 390 screen and Save looked dead
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
			h.div.attrs(sx(styles.actions)).children(
				// SEEN across the apps: a view's one main act is filled in the accent
				unbuildable === null &&
					Button(h, { size: "sm", tone: "primary" })
						.attrs({
							disabled:
								busy ||
								(model.imported && !choices.some((each) => each.runs && each.id === shown?.bot))
									? ""
									: undefined,
						})
						.on("click", NewAutomationMessage.ClickedSave())
						.children(made ? "Opening…" : busy ? "Saving…" : "Save draft"),
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", NewAutomationMessage.ClickedCancel())
					.children("Cancel"),
			),
		]
		return Page(
			h,
			{
				trail: [{ label: "Automations", href: automationsHref() }, { label: "New automation" }],
				// the record layout's narrow rule answers to the page's own width
				contained: true,
			},
			PageColumn(
				h,
				{ width: "reading", style: [styles.column, record.alone] },
				// its name leads, as a new issue's title does
				h.input
					.ref(NameField)
					.attrs({
						"aria-label": "Name",
						placeholder: UNTITLED,
						readonly: inert,
						...sx(record.field, record.title, styles.name),
					})
					.value(model.title)
					.on("input", ({ value }) => NewAutomationMessage.TypedTitle({ value })),
				// opened from a thing, what that filled in comes first; else the ways to begin do
				// while a recipe's blanks are open its draft is not drawn: it would show a blank start and an
				// empty step beside what the recipe says it does, and Save would save it
				...(model.reading
					? [...others, h.p.children("Reading template…")]
					: model.filling !== null
						? others
						: begun
							? [...draft, ...others]
							: [...others, ...draft]),
				ConfirmDialog(h, {
					key: "leave-draft",
					open: model.leaving !== null,
					title: "Leave without saving?",
					description:
						"This automation isn't made until its draft is saved: what you wrote goes if you leave.",
					confirmLabel: "Leave",
					onCancel: NewAutomationMessage.StayedOnDraft(),
					onConfirm: NewAutomationMessage.LeftDraft(),
				}),
			),
		)
	}),
})
