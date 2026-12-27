import type { Failure } from "./kira/Client.ts"
import { Html, HtmlCommand } from "effect/ui/html"
import { FILE_KEYS, fileKey } from "./FileKey.ts"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import { BotId } from "@kira/board/Bots"
import { Estimate } from "@kira/board/Issues"
import type { IssueTemplate } from "@kira/board/IssueTemplates"
import { Day, TITLE_MOST } from "@kira/board/Values"
import { Command, Component, Router } from "effect/ui"
import {
	notSent,
	stillUploading,
	uploaded,
	uploadsAtRest,
	withUploading,
} from "./PastedPictures.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import type { DialogOptions } from "./ui/uicontext/components/Dialog.ts"
import { Dialog } from "./ui/uicontext/components/Dialog.ts"
import { Switch } from "./ui/uicontext/components/Switch.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import type { Person } from "./Issue.ts"
import { insertNamed } from "./ui/uicontext/components/Mention.ts"
import { pastedNamed } from "./ui/uicontext/components/upload/Receive.ts"
import { MentionMenu, namingField } from "./ui/uicontext/components/MentionMenu.ts"
import { menuMoved, NameMenu, namingWith, OFFERED_FIRST, offeredIn } from "./Naming.ts"
import type { NamingReads } from "./Naming.ts"
import { prefixShown, valueOr } from "./kira/Selectors.ts"
import type { IssuePages, Loaded } from "./kira/Selectors.ts"
import { issueKey, Priority, Status, Email, ProjectId } from "./Issue.ts"
import type { BotChoice, CycleListed, Label, MilestoneListed } from "./Kira.ts"
import {
	CreateLabel,
	ArchiveIssueTemplate,
	failureText,
	SaveIssueTemplate,
	SetIssueLabels,
	UploadPasted,
} from "./Kira.ts"
import type { Project } from "./Project.ts"
import { onToastAction, showToast } from "./ui/uicontext/components/Toast.ts"
import { AskRepeat } from "./RepeatAsked.ts"
import { AppRoute } from "./routes.ts"
import type { LabelToMake, PickerKey } from "./IssuePickers.ts"
import {
	closedPicker,
	IssuePickers,
	labelPick,
	labelSent,
	labelSettled,
	NewLabel,
	noNewLabel,
	PickerState,
	pickedChange,
} from "./IssuePickers.ts"
import { templatePick, TemplatesMenu } from "./IssueTemplatesMenu.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import type { PageKey } from "./ui/uicontext/components/PageKeys.ts"
import { failedToast } from "./Toasts.ts"

/**
 * What filing is followed by: nothing; Create more, the dialog there again for the next one; or
 * Repeat, the dialog that makes the one just filed repeat.
 */
export const Then = Schema.Literals(["close", "more", "repeat"])
export type Then = typeof Then.Type

/** A parent supplies the project while selected. Older drafts only kept its id and label. */
const ParentChoice = Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	project: Schema.NullOr(ProjectId).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
type ParentChoice = typeof ParentChoice.Type

const Form = {
	title: Schema.String,
	description: Schema.String,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
	/** the bot it is given to as it is filed; none in a draft from before */
	delegate: Schema.NullOr(BotId).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	project: Schema.NullOr(ProjectId),
	milestone: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** the cycle it is planned in, if any; none in a draft from before */
	cycle: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** the labels it is filed with, by id */
	labels: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** the day it is due, if any; none in a draft from before */
	due: Schema.NullOr(Day).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** its points, if any; none in a draft from before */
	estimate: Schema.NullOr(Estimate).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** the issue it is filed under, with its key and title as shown; none in a draft from before */
	parent: Schema.NullOr(ParentChoice).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** what follows once it is filed */
	then: Then.pipe(Schema.withDecodingDefaultKey(Effect.succeed("close" as const))),
}

/** The caret in a description (null at its end), and the list of what is named there. */
export const NamingAt = Schema.Struct({ caret: Schema.NullOr(Schema.Int), menu: NameMenu })
export type NamingAt = typeof NamingAt.Type
const noNaming: NamingAt = { caret: null, menu: OFFERED_FIRST }

export const DraftSchema = Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	Schema.TaggedStruct("Writing", {
		...Form,
		picker: PickerState,
		/** a label typed into its labels menu, on its way to the board; none in a draft from before */
		making: NewLabel.pipe(Schema.withDecodingDefaultKey(Effect.succeed(noNewLabel))),
		/** where the caret is in its description, and the list an "@" or "#" there offers */
		naming: NamingAt.pipe(Schema.withDecodingDefaultKey(Effect.succeed(noNaming))),
		error: Schema.NullOr(Schema.String),
	}),
	Schema.TaggedStruct("Saving", Form),
	/** closed, holding what was written: the next open takes it up again, until filed or discarded */
	Schema.TaggedStruct("Kept", Form),
])
export type Draft = typeof DraftSchema.Type
export type Writing = Extract<Draft, { readonly _tag: "Writing" }>
export type Saving = Extract<Draft, { readonly _tag: "Saving" }>
type Kept = Extract<Draft, { readonly _tag: "Kept" }>

export const closedDraft: Draft = { _tag: "Closed" }

/** Said when a dialog comes back from history while its save was on its way. */
export const MAY_BE_FILED =
	"This may have been filed already. Look in the list before filing it again."

/** A draft being filed, open again to write in, saying why. */
export const writingAgain = (draft: Saving, error: string): Writing => ({
	...draft,
	_tag: "Writing",
	picker: closedPicker,
	making: noNewLabel,
	naming: noNaming,
	error,
})

/** Whether filing was asked for with Repeat on: how it repeats is asked next (`askRepeat`). */
export const repeatsNext = (draft: Draft): boolean =>
	draft._tag === "Saving" && draft.then === "repeat"

/** Opens the dialog that makes an issue repeat. */
export const askRepeat = (id: string, title: string) =>
	Command.asNoop(AskRepeat.make({ issue: { id, title } }))

/** What is filed from a draft: what it holds, without its open picker, label on its way or error. */
export const savingOf = (draft: Writing): Saving => {
	const { picker: _, making: __, naming: ____, error: ___, ...form } = draft
	return { ...form, _tag: "Saving" }
}

/**
 * The draft after Back, forward or a reload: one that was being filed is open again, saying it may
 * be filed; a label that was on its way has no answer coming, so none is, and a picture that was
 * is said as unsent.
 */
export const draftAtRest = (draft: Draft): Draft => {
	switch (draft._tag) {
		case "Saving":
			return writingAgain(draft, MAY_BE_FILED)
		case "Writing":
			return { ...draft, description: uploadsAtRest(draft.description), making: noNewLabel }
		case "Kept":
			return { ...draft, description: uploadsAtRest(draft.description) }
		case "Closed":
			return draft
	}
}

/** What is being named at the caret of the draft's description, while its list is not put away. */
export const namingIn = (draft: Draft) =>
	draft._tag === "Writing"
		? namingWith(draft.naming.menu, draft.description, draft.naming.caret)
		: null

/** The draft with its description typed in: what an "@" or "#" at the caret names is offered. */
export const describedAs = (
	draft: Writing,
	description: string,
	caret: number | null,
): Writing => ({
	...draft,
	description,
	naming: { caret, menu: OFFERED_FIRST },
})

/** What a paste of pictures is told apart from the others by: its place among the page's pastes. */
const pasteNamed = (paste: number) => `paste${paste}`

/** The draft with pictures pasted at its caret: each a line that says it is uploading. */
export const picturesPasted = (
	draft: Writing,
	paste: number,
	pictures: ReadonlyArray<File>,
): Writing => {
	const { text, caret } = withUploading(
		draft.description,
		draft.naming.caret ?? draft.description.length,
		pasteNamed(paste),
		pictures.map(({ name }, index) => ({ index, name })),
	)
	return describedAs(draft, text, caret)
}

/** One pasted picture's upload, over: the id it is stored under, or null when it did not go. */
export const PictureAnswer = Schema.Struct({
	paste: Schema.Int,
	index: Schema.Int,
	name: Schema.String,
	id: Schema.NullOr(Schema.String),
})
export type PictureAnswer = typeof PictureAnswer.Type

/** Sends each pasted picture up, under no record: the issue takes them as it is filed. */
export const uploadPictures = <M>(
	paste: number,
	pictures: ReadonlyArray<File>,
	done: (answer: PictureAnswer) => M,
) =>
	pictures.map((file, index) =>
		UploadPasted.make({ file }).pipe(
			Command.match({
				onSuccess: (id) => done({ paste, index, name: file.name, id }),
				onFailure: () => done({ paste, index, name: file.name, id: null }),
			}),
		),
	)

/**
 * The draft once one of its pictures is answered, written in or closed meanwhile: the line it has
 * now becomes the picture, or says it wasn't sent.
 */
export const pictureAnswered = (draft: Draft, { paste, index, name, id }: PictureAnswer): Draft =>
	draft._tag === "Writing" || draft._tag === "Kept"
		? {
				...draft,
				description:
					id === null
						? notSent(draft.description, pasteNamed(paste), index, name)
						: uploaded(draft.description, pasteNamed(paste), index, { id, name }),
			}
		: draft

/** Whether a draft holds anything the person wrote or picked, beyond where it was opened from. */
export const written = (draft: Writing | Kept): boolean =>
	draft.title.trim() !== "" ||
	draft.description.trim() !== "" ||
	draft.labels.length > 0 ||
	draft.priority !== "none" ||
	draft.assignee !== null ||
	draft.delegate !== null ||
	draft.due !== null ||
	draft.estimate !== null ||
	draft.parent !== null

/**
 * The draft as the dialog closes (Escape, a press outside, its trigger): what was written is kept
 * for the next open; an empty one is let go. One being filed stays as it is.
 */
export const closeDraft = (draft: Draft): Draft => {
	if (draft._tag !== "Writing") {
		return draft
	}
	const { picker: _, making: __, naming: ____, error: ___, ...form } = draft
	return written(draft) ? { ...form, _tag: "Kept" } : closedDraft
}

/** The draft as the dialog opens: what was kept is taken up again; with none, `fresh`. */
export const openDraft = (draft: Draft, fresh: Writing): Draft =>
	draft._tag === "Closed"
		? fresh
		: draft._tag === "Kept"
			? {
					...draft,
					_tag: "Writing",
					picker: closedPicker,
					making: noNewLabel,
					naming: noNaming,
					error: null,
				}
			: draft

/** Whether the dialog shows: its draft is being written or saved. */
export const draftShown = (draft: Draft): draft is Writing | Saving =>
	draft._tag === "Writing" || draft._tag === "Saving"

/**
 * Cmd/Ctrl+Enter files from anywhere in the open form. The form hears it itself, but only from an
 * element with no keydown handler of its own: a menu's trigger (Templates) takes every keydown.
 */
export const fileFromAnywhere = <M>(draft: Draft, submitted: M): ReadonlyArray<PageKey<M>> =>
	draft._tag === "Writing"
		? [{ key: "Enter", mod: true, whileTyping: true, whileModal: true, message: submitted }]
		: []

/** The draft once the dialog's Discard is pressed: let go, and the dialog closes. */
export const discardDraft = (draft: Draft): Draft => (draft._tag === "Saving" ? draft : closedDraft)

export const writing = (
	status: Status = "backlog",
	project: ProjectId | null = null,
	then: Then = "close",
): Writing => ({
	_tag: "Writing",
	title: "",
	description: "",
	status,
	priority: "none",
	assignee: null,
	delegate: null,
	project,
	milestone: null,
	cycle: null,
	labels: [],
	due: null,
	estimate: null,
	parent: null,
	then,
	picker: closedPicker,
	making: noNewLabel,
	naming: noNaming,
	error: null,
})

/** What Open on a filed issue's notice sends, with the issue's key, to the page that takes C there. */
const OPEN_FILED = "issue:open-filed"

/**
 * The notice of an issue just filed, "Filed KIR-n", with Open to go to it: on a list sorted so the
 * issue is not at the top it is the way there, so it stays as long as any notice with an action.
 */
export const filedToast = (id: string, key: string, title: string) =>
	showToast({
		id: `filed:${id}`,
		title: `Filed ${key}`,
		description: title,
		variant: "success",
		action: { label: "Open", event: OPEN_FILED, detail: [key] },
	})

/** The notice of a copy just made, "Copied to KIR-n", with Open to go to it: heard as Open on a filed one is. */
export const copiedToast = (id: string, key: string, title: string) =>
	showToast({
		id: `filed:${id}`,
		title: `Copied to ${key}`,
		description: title,
		variant: "success",
		action: { label: "Open", event: OPEN_FILED, detail: [key] },
	})

/**
 * Hears Open on a filed issue's notice: one listener a page, by whichever files issues there (the
 * list's own New issue, or the shell's C everywhere else), so a press goes there once.
 */
export const onOpenFiled = <M>(message: (key: string) => M) =>
	onToastAction(OPEN_FILED, ([key]) => (key === undefined ? undefined : message(key)))

/** Goes to an issue's page by its key, as Open on its notice does. */
export const openFiled = (key: string) =>
	Router.push(AppRoute, AppRoute.IssueByKey({ params: { key } })).pipe(Command.asNoop)

/** Whether the dialog is there again once this draft is filed: Create more was on. */
export const writesMore = (draft: Draft): boolean =>
	draft._tag === "Saving" && draft.then === "more"

/**
 * What follows a filed issue: the dialog closes, or with Create more on it's there again, empty,
 * for the next one, keeping what was picked for this one (its status, priority, assignee, bot,
 * project and labels).
 */
export const afterFiled = (draft: Draft): Draft =>
	draft._tag === "Saving" && draft.then === "more"
		? {
				...writing(draft.status, draft.project, "more"),
				milestone: draft.milestone,
				cycle: draft.cycle,
				priority: draft.priority,
				assignee: draft.assignee,
				delegate: draft.delegate,
				labels: draft.labels,
				estimate: draft.estimate,
				parent: draft.parent,
			}
		: closedDraft

/** What the board files from the dialog: its labels go on in the same change that files it. */
/**
 * Whether labels picked for a new issue are missing from the issue the board answered with. A
 * board from before labels went on with the issue (a page meeting one mid-deploy) files the issue
 * and drops them, saying nothing.
 */
export const labelsMissed = (
	picked: ReadonlyArray<string>,
	answered: ReadonlyArray<string>,
): boolean =>
	picked.length > 0 &&
	(picked.length !== answered.length || picked.some((label) => !answered.includes(label)))

/** Puts the picked labels on an issue just filed without them; `done` hears why not, or null. */
export const putPickedLabels = <M>(
	issue: { readonly id: string; readonly number: number; readonly labels: ReadonlyArray<string> },
	picked: ReadonlyArray<string>,
	done: (reason: string | null) => M,
) =>
	SetIssueLabels.make({ id: issue.id, number: issue.number, was: issue.labels, to: picked }).pipe(
		Command.match({
			onSuccess: () => done(null),
			onFailure: (failure) => done(failureText(failure)),
		}),
	)

export const filingFailure = (failure: typeof Failure.Type) =>
	failure._tag === "Refused"
		? failure.message
		: "Couldn't confirm creation. Your draft is still here. When you're online, press Create issue again."

export const draftProject = ({ project, parent }: Pick<Writing, "project" | "parent">) =>
	parent === null ? project : parent.project

export const newIssueOf = (draft: Writing) => ({
	title: draft.title.trim(),
	description: draft.description,
	status: draft.status,
	priority: draft.priority,
	assignee: draft.assignee,
	...(draft.parent === null ? { project: draft.project } : { parent: draft.parent.id }),
	...(draft.milestone === null || draftProject(draft) === null
		? {}
		: { milestone: draft.milestone }),
	...(draft.cycle === null ? {} : { cycle: draft.cycle }),
	...(draft.delegate === null ? {} : { delegate: draft.delegate }),
	...(draft.labels.length === 0 ? {} : { labels: draft.labels }),
	...(draft.due === null ? {} : { due: draft.due }),
	...(draft.estimate === null ? {} : { estimate: draft.estimate }),
})

/** The title, which has focus as the dialog opens: its owner runs `focusOpened(NewIssueTitle)`. */
export const NewIssueTitle = Html.ref("NewIssue.title", "input")
const DescriptionField = Html.ref("NewIssue.description", "textarea")
const DESCRIPTION_ID = "new-issue-description"
const NAMES_ID = "new-issue-names"

/**
 * Puts the caret in the form's description: what its owner runs when Enter is pressed in the
 * title. One rule with an issue's own page: Enter goes on from the title to the description,
 * and Cmd/Ctrl+Enter files from either field (the dialog's own key).
 */
export const toDescription = () => HtmlCommand.focus(DescriptionField, () => Component.noop)

/** Puts the caret after the words just taken from the description's list. */
export const caretInDescription = (caret: number) =>
	HtmlCommand.select(DescriptionField, () => Component.noop, { start: caret })

/** What the dialog reads: what its description names, and the issues its parent search found. */
interface NewIssueReads extends NamingReads {
	readonly candidates: IssuePages
	/** the workspace's templates, read while the dialog is open */
	readonly templates: Loaded<ReadonlyArray<IssueTemplate>>
	readonly milestones: Loaded<ReadonlyArray<MilestoneListed>>
	readonly cycles: Loaded<ReadonlyArray<CycleListed>>
}

/**
 * The issues the parent search found, as the picker names them: the issues its text matches, each
 * by its key and title. None until the search is read.
 */
export const parentChoices = (reads: {
	readonly me: NamingReads["me"]
	readonly candidates: IssuePages
}): ReadonlyArray<ParentChoice> => {
	const prefix = prefixShown(reads.me)
	return valueOr(reads.candidates, [], ({ items }) => items).map((issue) => ({
		id: issue.id,
		label: `${issueKey(prefix, issue)} ${issue.title}`,
		project: issue.project,
	}))
}

/** The draft with a due day picked (or cleared). */
export const dueOn = (draft: Draft, day: Day | null): Draft =>
	draft._tag === "Writing" ? { ...draft, due: day } : draft

interface DraftMessages<M> {
	readonly opened: (open: boolean) => M
	readonly typedTitle: (title: string) => M
	/** typed, with the caret after it; null where it is not known */
	readonly typedDescription: (description: string, caret: number | null) => M
	/** pictures pasted at the caret. The owner answers with `picturesPasted` and `uploadPictures`. */
	readonly pasted: (pictures: ReadonlyArray<File>) => M
	/** the caret moved, or the list of what is named there did */
	readonly naming: (at: NamingAt) => M
	/** one was taken from that list. The owner keeps the words and answers with `caretInDescription`. */
	readonly named: (description: string, caret: number) => M
	/** Enter in the title: the description is next. The owner answers with `toDescription`. */
	readonly enteredTitle: M
	readonly openedPicker: (key: PickerKey) => M
	readonly closedPicker: M
	readonly typedQuery: (query: string) => M
	readonly picked: (value: string) => M
	/** a due day picked in the date picker, or null when it was cleared */
	readonly pickedDue: (day: Day | null) => M
	/** a pick in the Templates menu: the owner answers with `pickTemplate` */
	readonly pickedTemplate: (value: string) => M
	readonly submitted: M
	readonly pickedThen: (then: Then) => M
	/** Discard, shown while the draft holds something written: it is let go */
	readonly discarded: M
}

/**
 * Whether the draft is filed now, by the button, by Enter in a field or by Cmd/Ctrl+Enter: a draft
 * with a title, no picker open, and no label or picture on its way. Enter in an open picker's search is the
 * picker's, though the browser sends the form around it too (a field's Enter submits its form): it
 * never files.
 */
export const fileable = (draft: Draft): Writing | undefined =>
	draft._tag === "Writing" &&
	draft.title.trim() !== "" &&
	draft.picker === null &&
	draft.making._tag === "NoNewLabel" &&
	!stillUploading(draft.description)
		? draft
		: undefined

const projectChoice = (
	draft: Writing,
	project = draft.project,
	milestone = draft.milestone,
	parent = draft.parent,
) => ({
	project,
	parent,
	milestone: draftProject({ project, parent }) === draftProject(draft) ? milestone : null,
})

/** What a pick in the dialog's pickers leaves: the draft, and a new label to make for it first. */
export type Picked =
	| { readonly _tag: "Drafted"; readonly draft: Writing }
	| { readonly _tag: "Make"; readonly draft: Writing; readonly label: LabelToMake }

export const pick = (
	draft: Writing,
	value: string,
	labels: ReadonlyArray<Label>,
	/** the issues the parent search found: a parent picked is named from them */
	issues: ReadonlyArray<ParentChoice> = [],
): Picked => {
	// the labels menu is an issue's page's: a label picked goes on, or comes off when it was there,
	// a name typed is made; the list stays open for more
	if (draft.picker?.key === "labels") {
		const picked = labelPick(draft.labels, value, draft.picker, labels, draft.making)
		return picked._tag === "Make"
			? {
					_tag: "Make",
					draft: { ...draft, ...labelSent(draft.picker, picked.label) },
					label: picked.label,
				}
			: {
					_tag: "Drafted",
					draft: picked._tag === "Toggled" ? { ...draft, labels: picked.to } : draft,
				}
	}
	const change = pickedChange(draft.picker?.key ?? null, value)
	return {
		_tag: "Drafted",
		draft: {
			...draft,
			status: change?.status ?? draft.status,
			priority: change?.priority ?? draft.priority,
			assignee: change?.assignee === undefined ? draft.assignee : change.assignee,
			delegate: change?.delegate === undefined ? draft.delegate : change.delegate,
			...projectChoice(
				draft,
				change?.project,
				change?.milestone,
				change?.parent === undefined
					? draft.parent
					: (issues.find((issue) => issue.id === change.parent) ?? null),
			),
			cycle: change?.cycle === undefined ? draft.cycle : change.cycle,
			estimate: change?.estimate === undefined ? draft.estimate : change.estimate,
			picker: closedPicker,
		},
	}
}

/** What the workspace has now, for a template to be held to: a project or label that has gone is left off. */
interface TemplateLive {
	readonly projects: ReadonlyArray<Project>
	readonly labels: ReadonlyArray<Label>
}

/**
 * The draft with a template's fields filled in: what the template says, and nothing it leaves out.
 * A project or label it names that is gone since is left off, as is one archived.
 */
const usingTemplate = (draft: Writing, template: IssueTemplate, live: TemplateLive): Writing => ({
	...draft,
	title: template.title ?? draft.title,
	description: template.description ?? draft.description,
	status: template.status ?? draft.status,
	priority: template.priority ?? draft.priority,
	assignee: template.assignee === undefined ? draft.assignee : template.assignee,
	...projectChoice(
		draft,
		template.project === undefined ||
			(template.project !== null &&
				!live.projects.some((project) => project.id === template.project))
			? draft.project
			: template.project,
	),
	labels:
		template.labels === undefined
			? draft.labels
			: template.labels.filter((id) =>
					live.labels.some((label) => label.id === id && !label.archived),
				),
	estimate: template.estimate === undefined ? draft.estimate : template.estimate,
	picker: closedPicker,
	error: null,
})

/** A template made of the form as it stands, named by its title. */
const templateOfDraft = (draft: Writing) => ({
	name: draft.title.trim(),
	title: draft.title,
	...(draft.description === "" ? {} : { description: draft.description }),
	status: draft.status,
	priority: draft.priority,
	assignee: draft.assignee,
	project: draftProject(draft),
	...(draft.labels.length === 0 ? {} : { labels: draft.labels }),
	estimate: draft.estimate,
})

/** The board's answer to a template kept or removed from the form's Templates menu. */
export const TemplateAnswer = Schema.Union([
	Schema.TaggedStruct("Saved", { name: Schema.String }),
	Schema.TaggedStruct("Removed", { id: Schema.String, name: Schema.String }),
	Schema.TaggedStruct("Restored", { name: Schema.String }),
	Schema.TaggedStruct("Refused", { reason: Schema.String }),
])
export type TemplateAnswer = typeof TemplateAnswer.Type

/** What Undo on the notice of a removed template sends, with its id and name, to the page that removed it. */
const UNDO_TEMPLATE = "template:undo-remove"

/** What a template answer tells the person, as a notice: a removal says so, with Undo to bring it back. */
export const templateToast = (answer: TemplateAnswer) => {
	switch (answer._tag) {
		case "Refused":
			return failedToast("template", answer.reason)
		case "Saved":
			return showToast({ id: "template", title: `Saved template “${answer.name}”` })
		case "Restored":
			return showToast({ id: "template", title: `Brought back template “${answer.name}”` })
		case "Removed":
			return showToast({
				id: `template:${answer.id}`,
				title: `Removed template “${answer.name}”`,
				variant: "success",
				action: { label: "Undo", event: UNDO_TEMPLATE, detail: [answer.id, answer.name] },
			})
	}
}

/** Hears Undo on a removed template's notice: one listener a page, by the page that removed it. */
export const onUndoTemplate = <M>(message: (id: string, name: string) => M) =>
	onToastAction(UNDO_TEMPLATE, ([id, name]) =>
		id === undefined ? undefined : message(id, name ?? ""),
	)

/** Brings a removed template back, and says so. */
export const restoreTemplate = <M>(id: string, name: string, done: (answer: TemplateAnswer) => M) =>
	ArchiveIssueTemplate.make({ id, archived: false }).pipe(
		Command.match({
			onSuccess: () => done({ _tag: "Restored", name }),
			onFailure: (failure) => done({ _tag: "Refused", reason: failureText(failure) }),
		}),
	)

/**
 * What a pick in the Templates menu does to the draft, and what it sends to the board: a template
 * fills the form in, Save as template keeps it as one (it needs a title to be named by), Remove
 * takes one off the list.
 */
export const pickTemplate = <M>(
	draft: Writing,
	value: string,
	templates: ReadonlyArray<IssueTemplate>,
	live: TemplateLive,
	done: (answer: TemplateAnswer) => M,
) => {
	const asked = templatePick(value)
	if (asked?._tag === "Use") {
		const template = templates.find((each) => each.id === asked.id)
		const used = template === undefined ? draft : usingTemplate(draft, template, live)
		return {
			draft: used,
			// a template's title is for whoever files to finish ("Bug: "): the caret goes after it
			commands: [
				HtmlCommand.focus(NewIssueTitle, () => Component.noop),
				HtmlCommand.select(NewIssueTitle, () => Component.noop, { start: used.title.length }),
			],
		}
	}
	if (asked?._tag === "Save" && draft.title.trim() !== "") {
		const { name, ...fields } = templateOfDraft(draft)
		return {
			draft,
			commands: [
				SaveIssueTemplate.make({ template: { name, ...fields } }).pipe(
					Command.match({
						onSuccess: () => done({ _tag: "Saved", name }),
						onFailure: (failure) => done({ _tag: "Refused", reason: failureText(failure) }),
					}),
				),
			],
		}
	}
	if (asked?._tag === "Remove") {
		return {
			draft,
			commands: [
				ArchiveIssueTemplate.make({ id: asked.id, archived: true }).pipe(
					Command.match({
						onSuccess: () =>
							done({
								_tag: "Removed",
								id: asked.id,
								name: templates.find((each) => each.id === asked.id)?.name ?? "",
							}),
						onFailure: (failure) => done({ _tag: "Refused", reason: failureText(failure) }),
					}),
				),
			],
		}
	}
	return { draft, commands: [] }
}

/** The board's answer to a label made for a draft: the label it kept, or why it did not. */
export const LabelAnswer = Schema.Union([
	Schema.TaggedStruct("Kept", { id: Schema.String }),
	Schema.TaggedStruct("Refused", { reason: Schema.String }),
])
export type LabelAnswer = typeof LabelAnswer.Type

/**
 * Makes a label typed into the dialog's labels menu: the issue is not filed yet, so the label is
 * made on its own and then picked. Its answer waits for the workspace's labels to be read again, so
 * the label is there by name when the draft picks it.
 */
export const makeLabel = <M>(label: LabelToMake, done: (answer: LabelAnswer) => M) =>
	CreateLabel.make(label).pipe(
		Command.match({
			onSuccess: (made) => done({ _tag: "Kept", id: made.id }),
			onFailure: (failure) => done({ _tag: "Refused", reason: failureText(failure) }),
		}),
		Command.afterRefetch("5 seconds"),
	)

/**
 * The draft once its new label is answered: kept, the board's label is picked in its place; refused,
 * the name goes back in the search, with why.
 */
export const labelAnswered = (draft: Draft, answer: LabelAnswer): Draft =>
	draft._tag !== "Writing"
		? draft
		: answer._tag === "Kept"
			? {
					...draft,
					...labelSettled(draft.picker, draft.making, true),
					labels: draft.labels.includes(answer.id) ? draft.labels : [...draft.labels, answer.id],
					error: null,
				}
			: { ...draft, ...labelSettled(draft.picker, draft.making, false), error: answer.reason }

const styles = stylex.create({
	body: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		paddingBlock: "18px 14px",
		paddingInline: 18,
	},
	dialog: { alignSelf: "start", marginBlockStart: "14vh" },
	footer: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: space.sm,
		rowGap: space.md,
		paddingBlockStart: space.md,
	},
	// the pills have a line of their own above Create, so one never falls to a second line alone
	pills: { flexBasis: "100%", minWidth: 0 },
	// at the start of Create's line, its words on one line; Discard and Create are at the end
	create: {
		marginInlineEnd: "auto",
		display: "flex",
		flexWrap: "wrap",
		gap: space.md,
		flexShrink: 0,
		whiteSpace: "nowrap",
	},
	// Discard with nothing to let go: its place is kept, unseen, so the row never moves
	held: { visibility: "hidden" },
	title: {
		borderWidth: 0,
		borderStyle: "none",
		outline: "none",
		boxShadow: "none",
		backgroundColor: "transparent",
		color: color.fg,
		fontSize: font.xl,
		fontWeight: 500,
		padding: 0,
	},
	description: {
		borderWidth: 0,
		borderStyle: "none",
		outline: "none",
		boxShadow: "none",
		backgroundColor: "transparent",
		color: color.fg,
		font: "inherit",
		fontSize: font.prose,
		minHeight: 96,
		resize: "none",
		padding: 0,
	},
})

export const NewIssueDialog = <M>(
	h: Html.H<M>,
	draft: Draft,
	people: ReadonlyArray<Person>,
	/** the bots it can be given to as it is filed */
	bots: ReadonlyArray<BotChoice>,
	projects: ReadonlyArray<Project>,
	/** the workspace's labels, to file it with */
	labels: ReadonlyArray<Label>,
	messages: DraftMessages<M>,
	/** what an "@" or "#" in the description can name besides people */
	reads: NewIssueReads,
	/** the button that opens it; none where a key opens it (C, from anywhere) */
	trigger?: DialogOptions<M, []>["trigger"],
) => {
	const form = draftShown(draft) ? draft : writing()
	const project = draftProject(form)
	const saving = draft._tag === "Saving"
	// what an "@" or "#" in the description offers: Up and Down move, Enter or Tab takes the one lit
	const at = draft._tag === "Writing" ? draft.naming : noNaming
	const naming = namingIn(draft)
	const offered = offeredIn(reads, people, naming)
	const lit = at.menu._tag === "Offered" ? Math.min(at.menu.active, offered.length - 1) : 0
	const take = (index: number) => {
		const next = insertNamed(form.description, at.caret, offered[index]?.text ?? "")
		return messages.named(next.text, next.caret)
	}
	return Dialog(h, {
		key: "new-issue",
		open: draftShown(draft),
		onOpenChange: messages.opened,
		title: "New issue",
		hideTitle: true,
		size: "lg",
		style: styles.dialog,
		...(trigger === undefined ? {} : { trigger }),
		onSubmit: messages.submitted,
		children: h.div.attrs(sx(styles.body)).children(
			h.input
				.attrs({
					name: "title",
					placeholder: "Issue title",
					"aria-label": "Issue title",
					maxlength: String(TITLE_MOST),
					autofocus: "",
					...sx(styles.title),
				})
				.ref(NewIssueTitle)
				.attrs({ readonly: saving ? "" : undefined })
				.value(form.title)
				.on("input", ({ value }) => messages.typedTitle(value))
				// Enter goes on to the description; it does not file (Cmd/Ctrl+Enter does, anywhere)
				.on(
					"keydown",
					// this field's handler is the one that hears its keys, so Cmd/Ctrl+Enter is answered
					// here too: the form's own shortcut does not hear a key this handler was given
					({ key, shift, composing, meta, ctrl }) =>
						key !== "Enter" || shift || composing
							? undefined
							: meta || ctrl
								? messages.submitted
								: messages.enteredTitle,
					{ preventDefault: true },
				),
			h.textarea
				.ref(DescriptionField)
				.attrs({
					name: "description",
					placeholder: "Add description…",
					"aria-label": "Description",
					id: DESCRIPTION_ID,
					...namingField(NAMES_ID, offered.length, lit),
					...sx(styles.description),
				})
				.attrs({ readonly: saving ? "" : undefined })
				.value(form.description)
				.on("input", ({ value, selectionStart }) =>
					messages.typedDescription(value, selectionStart),
				)
				.on("selectionchange", ({ selectionStart }) =>
					selectionStart === at.caret
						? undefined
						: messages.naming({ caret: selectionStart, menu: at.menu }),
				)
				// left for another field: the list goes with the caret
				.on("blur", () =>
					offered.length > 0
						? messages.naming({ caret: at.caret, menu: { _tag: "Dismissed" } })
						: undefined,
				)
				// a picture pasted is named at the caret at once, then is the picture
				.on(
					"paste",
					({ files }) => {
						const pictures = files.filter((file) => file.type.startsWith("image/"))
						// words are the browser's to paste, as ever
						return pictures.length === 0 || saving
							? undefined
							: messages.pasted(pictures.map(pastedNamed))
					},
					{ preventDefault: true },
				)
				// a name is picked with Enter or Tab while people are offered; this field's handler is
				// the one that hears its keys, so Cmd/Ctrl+Enter that files is answered here too
				.on(
					"keydown",
					({ key, composing, meta, ctrl }) => {
						if (key === "Enter" && (meta || ctrl)) {
							return messages.submitted
						}
						if (offered.length === 0 || composing) {
							return undefined
						}
						switch (key) {
							case "ArrowDown":
							case "ArrowUp": {
								const by = key === "ArrowDown" ? 1 : -1
								return messages.naming({
									caret: at.caret,
									menu: menuMoved(at.menu, by, offered.length),
								})
							}
							case "Enter":
							case "Tab": {
								return take(lit)
							}
							// puts the list away; the dialog's own Escape is the next one
							case "Escape": {
								return messages.naming({ caret: at.caret, menu: { _tag: "Dismissed" } })
							}
							default: {
								return undefined
							}
						}
					},
					{ preventDefault: true },
				),
			naming !== null &&
				offered.length > 0 &&
				MentionMenu(h, {
					id: NAMES_ID,
					field: DESCRIPTION_ID,
					from: naming.from,
					items: offered,
					active: lit,
					pick: take,
				}),
			h.div.attrs(sx(styles.footer)).children(
				h.div.attrs(sx(styles.pills)).children(
					IssuePickers(h, {
						status: form.status,
						priority: form.priority,
						assignee: form.assignee,
						delegation: { delegate: form.delegate, bots },
						project,
						milestones: {
							milestone: form.milestone,
							of: valueOr(reads.milestones, [], (all) =>
								all.filter((item) => item.project === project),
							),
						},
						cycles: { cycle: form.cycle, of: valueOr(reads.cycles, [], (all) => all) },
						estimate: form.estimate,
						due: { day: form.due, standing: "none", picked: messages.pickedDue },
						related: {
							parent: form.parent,
							candidates: parentChoices(reads),
						},
						labelling: {
							held: form.labels,
							labels,
							making: form._tag === "Writing" ? form.making : noNewLabel,
						},
						people,
						projects,
						state: form._tag === "Writing" ? form.picker : closedPicker,
						messages: {
							opened: messages.openedPicker,
							closed: messages.closedPicker,
							typed: messages.typedQuery,
							picked: messages.picked,
						},
						look: "chips",
					}),
					TemplatesMenu(h, {
						templates: valueOr(reads.templates, [], (kept) => kept),
						canSave: form.title.trim() !== "",
						picked: messages.pickedTemplate,
						disabled: saving,
					}),
				),
				h.span.attrs(sx(styles.create)).children(
					Switch(h, {
						key: "create-more",
						checked: form.then === "more",
						disabled: saving,
						size: "sm",
						label: "Create more",
						onToggle: (on) => messages.pickedThen(on ? "more" : "close"),
					}),
					Switch(h, {
						key: "repeat",
						checked: form.then === "repeat",
						disabled: saving,
						size: "sm",
						label: "Repeat…",
						onToggle: (on) => messages.pickedThen(on ? "repeat" : "close"),
					}),
				),
				// what was written is kept when the dialog closes: Discard lets it go. With nothing
				// to let go it keeps its place, unseen and out of reach, so the chips and Create never
				// move under the pointer as the first letter is typed
				form._tag === "Writing" && written(form)
					? Button(h, { emphasis: "ghost", type: "button" })
							.key("discard")
							.on("click", messages.discarded)
							.children("Discard")
					: Button(h, { emphasis: "ghost", type: "button", style: styles.held })
							.key("discard")
							.attrs({ "aria-hidden": "true", inert: "", tabindex: "-1" })
							.children("Discard"),
				Button(h, { tone: "primary", type: "submit" })
					.attrs({ "aria-keyshortcuts": FILE_KEYS() })
					// a label or a picture on its way is waited for: the issue is filed with it
					.disabled(
						saving ||
							form.title.trim() === "" ||
							(form._tag === "Writing" && form.making._tag === "LabelOnItsWay") ||
							stillUploading(form.description),
					)
					.children(saving ? "Creating…" : "Create issue", !saving && fileKey(h)),
			),
			form._tag === "Writing" &&
				form.error !== null &&
				InlineNotice(h, { tone: "danger", text: form.error }),
		),
	})
}
