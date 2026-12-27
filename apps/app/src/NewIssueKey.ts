import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { NEW_ISSUE_KEY } from "./issue/Keys.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import { Command, UiSchema } from "effect/ui"
import { docsNamed, issuesNamed } from "./Naming.ts"
import { Html } from "effect/ui/html"
import { Effect, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Day, issueKey } from "./Issue.ts"
import { closedPicker, openPicker, PickerKey } from "./IssuePickers.ts"
import {
	ALL_LABELS,
	Bots,
	botsOf,
	Docs,
	FileIssue,
	HostedBots,
	IssueTemplatesOf,
	Issues,
	GetMe,
	LabelsOf,
	liveProjectsOf,
	People,
	peopleOf,
	prefixShown,
	CyclesOf,
	MilestonesOf,
	Projects,
} from "./Kira.ts"
import {
	afterFiled,
	writesMore,
	askRepeat,
	repeatsNext,
	Then,
	closeDraft,
	discardDraft,
	openDraft,
	fileable,
	savingOf,
	writingAgain,
	filedToast,
	onOpenFiled,
	openFiled,
	LabelAnswer,
	dueOn,
	labelAnswered,
	labelsMissed,
	putPickedLabels,
	closedDraft,
	DraftSchema,
	NewIssueDialog,
	makeLabel,
	filingFailure,
	newIssueOf,
	parentChoices,
	pick,
	draftProject,
	draftShown,
	fileFromAnywhere,
	writing,
	toDescription,
	caretInDescription,
	describedAs,
	draftAtRest,
	PictureAnswer,
	pictureAnswered,
	picturesPasted,
	uploadPictures,
	NamingAt,
	namingIn,
	NewIssueTitle,
	onUndoTemplate,
	pickTemplate,
	restoreTemplate,
	TemplateAnswer,
	templateToast,
} from "./NewIssue.ts"
import type { Writing } from "./NewIssue.ts"
import { PickerSearch } from "./PropertyPickers.ts"
import { ownPresses } from "./ui/uicontext/components/OwnKeys.ts"
import { focusOpened, pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import type { AppRoute } from "./routes.ts"
import { onNewIssueAsked } from "./NewIssueAsked.ts"
import { ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { failedToast } from "./Toasts.ts"
import { labelsOf } from "./ActionsPalette.ts"

// C, pressed anywhere outside a text field, starts a new issue over the page that is open, as the
// New issue button does on the issue list. Inside a project, the issue goes in that project.

const NewIssueKeyMessage = UiSchema.TaggedEnum({
	Pressed: {},
	/** Open on a filed issue's notice: its key */
	OpenedFiled: { key: Schema.String },
	ChangedOpen: { open: Schema.Boolean },
	TypedTitle: { title: Schema.String },
	TypedDescription: { description: Schema.String, caret: Schema.NullOr(Schema.Int) },
	PastedPictures: { pictures: Schema.Array(Schema.instanceOf(globalThis.File)) },
	/** a pasted picture went up, or didn't */
	AnsweredPicture: { answer: PictureAnswer },
	/** the caret moved in the new issue's description, or the list of what is named there did */
	MovedNaming: { at: NamingAt },
	/** one was taken from that list: its words are in the description, the caret after them */
	TookName: { description: Schema.String, caret: Schema.Int },
	EnteredTitle: {},
	OpenedPicker: { key: PickerKey },
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	Picked: { value: Schema.String },
	/** a due day picked in the date picker, or null when it was cleared */
	PickedDue: { day: Schema.NullOr(Day) },
	/** a pick in the Templates menu: one to fill the form from, keeping the form as one, or removing one */
	PickedTemplate: { value: Schema.String },
	/** the board's answer to a template kept or removed */
	AnsweredTemplate: { answer: TemplateAnswer },
	/** Undo on a removed template's notice */
	UndoneTemplate: { id: Schema.String, name: Schema.String },
	/** the board's answer to a label typed into the labels menu and made for the draft */
	AnsweredLabel: { answer: LabelAnswer },
	Submitted: {},
	PickedThen: { then: Then },
	Discarded: {},
	Filed: {
		id: Schema.String,
		number: Schema.Int,
		title: Schema.String,
		/** the labels the issue was answered with */
		labels: Schema.Array(Schema.String),
	},
	/** the picked labels, put on an issue that was filed without them; why not, or null */
	LabelsPut: { key: Schema.String, reason: Schema.NullOr(Schema.String) },
	Refused: { reason: Schema.String },
})

/**
 * The pages that are an issue list: there the list's own New issue takes C, so the row it files
 * is marked where it lands (IssuesPage `fresh`), as its button's is.
 */
const LISTS_TAKE_C: ReadonlySet<(typeof AppRoute.Type)["_tag"]> = new Set([
	"Issues",
	"MyIssues",
	"Triage",
	"ProjectIssues",
	"View",
])

/**
 * Whether C, on a page, is the shell's: everywhere but the canvases, which keep their single keys,
 * and the issue lists, whose own New issue takes it.
 */
export const shellTakesC = (page: (typeof AppRoute.Type)["_tag"]): boolean =>
	page !== "Whiteboard" && page !== "Design" && page !== "DesignPlay" && !LISTS_TAKE_C.has(page)

/** Listens for C and holds the issue being written. It shows only its dialog. */
export const NewIssueKey = Html.component({
	name: "NewIssueKey",
	reads: { looking: lookingSource },
	model: Schema.Struct({
		draft: DraftSchema,
		/** how many times pictures were pasted into its description: tells one paste's uploads from another's */
		pastes: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
	}),
	props: Schema.Struct({ project: Schema.NullOr(Schema.String) }),
	message: NewIssueKeyMessage,
	restore: (model) => ({ ...model, draft: draftAtRest(model.draft) }),
	queries: {
		preferences: ownKeysQuery,
		me: { query: GetMe, args: () => ({}) },
		// what an "@" or "#" in a new issue's description names
		mentioned: {
			query: Issues,
			args: ({ model }) => issuesNamed(namingIn(model.draft)?.query ?? null),
			debounce: "150 millis",
		},
		docs: {
			query: Docs,
			args: ({ model }) => docsNamed(namingIn(model.draft)?.query ?? null),
		},
		people: { query: People, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		// what the parent picker offers: issues whose title or key holds what was typed
		candidates: {
			query: Issues,
			args: ({ model }) =>
				model.draft._tag === "Writing" && model.draft.picker?.key === "parent"
					? { filter: { text: model.draft.picker.query }, order: "newest" as const }
					: undefined,
		},
		// read while the dialog is open: who can do it, and what it can be filed with
		bots: {
			query: Bots,
			args: ({ model }) => (draftShown(model.draft) ? {} : undefined),
		},
		hosted: {
			query: HostedBots,
			args: ({ model }) => (draftShown(model.draft) ? {} : undefined),
		},
		milestones: {
			query: MilestonesOf,
			args: ({ model }) => {
				const project = draftShown(model.draft) ? draftProject(model.draft) : null
				return project === null ? undefined : { project }
			},
		},
		cycles: {
			query: CyclesOf,
			args: ({ model }) => (draftShown(model.draft) ? {} : undefined),
		},
		templates: {
			query: IssueTemplatesOf,
			args: ({ model }) => (draftShown(model.draft) ? {} : undefined),
		},
		labels: {
			query: LabelsOf,
			args: ({ model }) =>
				model.draft._tag === "Writing" || model.draft._tag === "Saving" ? ALL_LABELS : undefined,
		},
	},
}).make({
	init: () => ({ draft: closedDraft, pastes: 0 }),
	// the page keys' rule: not while typing, where it is a letter, nor while a dialog or menu holds
	// the page
	subscriptions: ($) => [
		pageKeys(
			ownPresses(ownKeysOf($), [
				{ ...NEW_ISSUE_KEY, message: NewIssueKeyMessage.Pressed() },
				...fileFromAnywhere($.model.draft, NewIssueKeyMessage.Submitted()),
			]),
		),
		onOpenFiled((key) => NewIssueKeyMessage.OpenedFiled({ key })),
		onUndoTemplate((id, name) => NewIssueKeyMessage.UndoneTemplate({ id, name })),
		// Search's New issue: as C
		onNewIssueAsked(NewIssueKeyMessage.Pressed()),
	],
	update: ($, message) => {
		const writes = (change: (d: Writing) => Writing) =>
			$.evolve({ draft: (d) => (d._tag === "Writing" ? change(d) : d) })
		// the dialog opens with the caret in its title, in this same turn (`focusOpened`)
		const opens = () => {
			const opened = $.evolve({ draft: (d) => openDraft(d, writing("backlog", $.props.project)) })
			return draftShown($.model.draft) ? opened : opened.run(focusOpened(NewIssueTitle))
		}
		return NewIssueKeyMessage.match(message, {
			Pressed: () => (lookingOf($) ? $.model : opens()),
			ChangedOpen: ({ open }) => (open ? opens() : $.evolve({ draft: closeDraft })),
			Discarded: () => $.evolve({ draft: discardDraft }),
			TypedTitle: ({ title }) => writes((d) => ({ ...d, title })),
			TypedDescription: ({ description, caret }) =>
				writes((d) => describedAs(d, description, caret)),
			PastedPictures: ({ pictures }) => {
				if ($.model.draft._tag !== "Writing") {
					return $.model
				}
				const pastes = $.model.pastes + 1
				const draft = picturesPasted($.model.draft, pastes, pictures)
				return $.evolve({ draft, pastes }).run(
					caretInDescription(draft.naming.caret ?? draft.description.length),
					...uploadPictures(pastes, pictures, (answer) =>
						NewIssueKeyMessage.AnsweredPicture({ answer }),
					),
				)
			},
			AnsweredPicture: ({ answer }) => $.evolve({ draft: (d) => pictureAnswered(d, answer) }),
			MovedNaming: ({ at }) => writes((d) => ({ ...d, naming: at })),
			TookName: ({ description, caret }) =>
				writes((d) => describedAs(d, description, caret)).run(caretInDescription(caret)),
			EnteredTitle: () => $.run(toDescription()),
			OpenedPicker: ({ key }) =>
				writes((d) => ({ ...d, picker: openPicker(key) })).run(focusOpened(PickerSearch)),
			ClosedPicker: () => writes((d) => ({ ...d, picker: closedPicker })),
			TypedQuery: ({ query }) =>
				writes((d) => ({ ...d, picker: d.picker === null ? null : { ...d.picker, query } })),
			Picked: ({ value }) => {
				const d = $.model.draft
				if (d._tag !== "Writing") {
					return $.model
				}
				const picked = pick(d, value, labelsOf($.queries.labels), parentChoices($.queries))
				const drafted = $.evolve({ draft: picked.draft })
				return picked._tag === "Make"
					? drafted.run(
							makeLabel(picked.label, (answer) => NewIssueKeyMessage.AnsweredLabel({ answer })),
						)
					: drafted
			},
			PickedDue: ({ day }) => $.evolve({ draft: (d) => dueOn(d, day) }),
			PickedTemplate: ({ value }) => {
				const d = $.model.draft
				if (d._tag !== "Writing") {
					return $.model
				}
				const picked = pickTemplate(
					d,
					value,
					AsyncResult.isSuccess($.queries.templates) ? $.queries.templates.value : [],
					{ projects: liveProjectsOf($.queries.projects), labels: labelsOf($.queries.labels) },
					(answer) => NewIssueKeyMessage.AnsweredTemplate({ answer }),
				)
				return $.evolve({ draft: picked.draft }).run(...picked.commands)
			},
			AnsweredTemplate: ({ answer }) => $.send(ToastProvider, templateToast(answer)),
			UndoneTemplate: ({ id, name }) =>
				$.run(
					restoreTemplate(id, name, (answer) => NewIssueKeyMessage.AnsweredTemplate({ answer })),
				),
			AnsweredLabel: ({ answer }) => $.evolve({ draft: (d) => labelAnswered(d, answer) }),
			PickedThen: ({ then }) => writes((d) => ({ ...d, then })),
			Submitted: () => {
				const d = fileable($.model.draft)
				if (d === undefined) {
					return $.model
				}
				return $.evolve({ draft: savingOf(d) }).run(
					FileIssue.make({
						issue: newIssueOf(d),
					}).pipe(
						Command.match({
							onSuccess: (issue) =>
								NewIssueKeyMessage.Filed({
									id: issue.id,
									number: issue.number,
									title: issue.title,
									labels: issue.labels,
								}),
							onFailure: (failure) =>
								NewIssueKeyMessage.Refused({ reason: filingFailure(failure) }),
						}),
					),
				)
			},
			Filed: ({ id, number, title, labels }) => {
				const key = issueKey(prefixShown($.queries.me), { number })
				const picked = $.model.draft._tag === "Saving" ? $.model.draft.labels : []
				const told = $.evolve({ draft: afterFiled }).send(ToastProvider, filedToast(id, key, title))
				// with Create more on, the caret is back in the title, for the next one
				const again = writesMore($.model.draft) ? told.run(focusOpened(NewIssueTitle)) : told
				const filed = repeatsNext($.model.draft) ? again.run(askRepeat(id, title)) : again
				// filed without the labels picked: they go on now, or it says so
				return labelsMissed(picked, labels)
					? filed.run(
							putPickedLabels({ id, number, labels }, picked, (reason) =>
								NewIssueKeyMessage.LabelsPut({ key, reason }),
							),
						)
					: filed
			},
			OpenedFiled: ({ key }) => $.run(openFiled(key)),
			LabelsPut: ({ key, reason }) =>
				reason === null
					? $.model
					: $.send(
							ToastProvider,
							failedToast(`labels:${key}`, `Filed ${key} without its labels`, reason),
						),
			Refused: ({ reason }) =>
				$.evolve({
					draft: (d) => (d._tag === "Saving" ? writingAgain(d, reason) : d),
				}),
		})
	},
	view: (h, model) =>
		model.draft._tag !== "Writing" && model.draft._tag !== "Saving"
			? // nothing to show, and nothing that takes a place: on a phone the shell's bottom bar
				// lays out every box it holds, and an empty one pushed its buttons aside
				h.span.attrs({ hidden: "" })
			: NewIssueDialog(
					h,
					model.draft,
					peopleOf(h.queries.people),
					botsOf(h.queries.bots, h.queries.hosted),
					liveProjectsOf(h.queries.projects),
					labelsOf(h.queries.labels),
					{
						opened: (open) => NewIssueKeyMessage.ChangedOpen({ open }),
						typedTitle: (title) => NewIssueKeyMessage.TypedTitle({ title }),
						typedDescription: (description, caret) =>
							NewIssueKeyMessage.TypedDescription({ description, caret }),
						pasted: (pictures) => NewIssueKeyMessage.PastedPictures({ pictures }),
						naming: (at) => NewIssueKeyMessage.MovedNaming({ at }),
						named: (description, caret) => NewIssueKeyMessage.TookName({ description, caret }),
						enteredTitle: NewIssueKeyMessage.EnteredTitle(),
						openedPicker: (key) => NewIssueKeyMessage.OpenedPicker({ key }),
						closedPicker: NewIssueKeyMessage.ClosedPicker(),
						typedQuery: (query) => NewIssueKeyMessage.TypedQuery({ query }),
						picked: (value) => NewIssueKeyMessage.Picked({ value }),
						pickedDue: (day) => NewIssueKeyMessage.PickedDue({ day }),
						pickedTemplate: (value) => NewIssueKeyMessage.PickedTemplate({ value }),
						submitted: NewIssueKeyMessage.Submitted(),
						pickedThen: (then) => NewIssueKeyMessage.PickedThen({ then }),
						discarded: NewIssueKeyMessage.Discarded(),
					},
					h.queries,
				),
})
