import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { NO_DRAFT, PullDraft, pullFields, pullWords } from "./PullForm.ts"
import { BranchReview, PullWords, ReviewKey, canCommitFile } from "@kira/wire/Machine"
import { FormField, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { CommitFiles, ReadBranch } from "./CodeRun.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

const Message = UiSchema.TaggedEnum({
	Open: {},
	Toggle: { path: Schema.String },
	Typed: { text: Schema.String },
	Committed: { head: Schema.String },
	Read: { review: BranchReview },
	Failed: { error: Schema.String },
	Close: {},
	Confirm: {},
	Said: { words: PullDraft },
})
const Events = UiSchema.TaggedEnum({
	Publish: { snapshot: ReviewKey, as: Schema.UndefinedOr(PullWords) },
})
const styles = stylex.create({
	body: { maxBlockSize: "50vh", overflowY: "auto", fontSize: font.sm, overflowWrap: "anywhere" },
	section: { marginBlock: space.md },
	summary: { cursor: "pointer", paddingBlock: space.xs },
	patch: { overflowX: "auto", padding: space.sm },
	note: { color: color.muted },
})
const closed = {
	open: false,
	review: null,
	error: null,
	saving: false,
	selected: [],
	text: "",
	head: null,
	words: NO_DRAFT,
}

/** The title a pull request gets by itself: the first line of its first commit, without the commit's name. */
const usualTitle = (review: BranchReview): string =>
	(review.commits[0] ?? "").replace(/^\S+ /u, "").trim()

export const BranchReviewDialog = Html.component({
	name: "BranchReviewDialog",
	props: Schema.Struct({
		session: Schema.String,
		label: Schema.String,
		publish: Schema.Boolean,
		/** what is published is a new pull request, which its person can word */
		words: Schema.optionalKey(Schema.Boolean),
		commit: Schema.optionalKey(Schema.Boolean),
		disabled: Schema.Boolean,
	}),
	model: Schema.Struct({
		open: Schema.Boolean,
		saving: Schema.Boolean,
		selected: Schema.Array(Schema.String),
		text: Schema.String,
		head: Schema.NullOr(Schema.String),
		words: PullDraft,
		review: Schema.NullOr(BranchReview),
		error: Schema.NullOr(Schema.String),
	}),
	restore: () => closed,
	message: Message,
	events: Events,
}).make({
	init: () => closed,
	update: ($, message) =>
		Message.match(message, {
			Open: () =>
				$.evolve({ ...closed, open: true }).run(
					ReadBranch.make({ id: $.props.session }).pipe(
						Command.match({
							onSuccess: (review) => Message.Read({ review }),
							onFailure: (error) => Message.Failed({ error }),
						}),
					),
				),
			Read: ({ review }) =>
				$.evolve({ review, words: { ...NO_DRAFT, title: usualTitle(review).slice(0, 256) } }),
			Said: ({ words }) => $.evolve({ words }),
			Failed: ({ error }) => $.evolve({ error, saving: false }),
			Committed: ({ head }) => $.evolve({ ...closed, head, open: true }),
			Toggle: ({ path }) =>
				$.evolve({
					selected: $.model.selected.includes(path)
						? $.model.selected.filter((name) => name !== path)
						: [...$.model.selected, path],
				}),
			Typed: ({ text }) => $.evolve({ text }),
			Close: () => ($.model.saving ? $.model : closed),
			Confirm: () => {
				const { selected, review, saving, text } = $.model
				if (saving) {
					return $.model
				}
				if ($.props.commit && review && selected.length > 0 && text.trim() && text.length <= 500) {
					return $.evolve({ saving: true, error: null }).run(
						CommitFiles.make({
							id: $.props.session,
							request: { paths: selected, snapshot: review.snapshot, message: text },
						}).pipe(
							Command.match({
								onSuccess: ({ head }) => Message.Committed({ head }),
								onFailure: (error) => Message.Failed({ error }),
							}),
						),
					)
				}
				return $.props.publish && $.model.review !== null
					? $.evolve(closed).emit(
							Events.Publish({
								snapshot: $.model.review.snapshot,
								as: $.props.words
									? pullWords($.model.words, usualTitle($.model.review).slice(0, 256))
									: undefined,
							}),
						)
					: closed
			},
		}),
	view: (h, { open, review, error, saving, selected, text, head, words }) => {
		const committing = selected.length > 0 && h.props.commit
		const { publish, label, disabled } = h.props
		const incomplete =
			review === null || review.more > 0 || review.remote === null || review.commits.length === 0
		return h.div.children(
			Button(h, { size: "sm", emphasis: publish ? "solid" : "ghost" })
				.disabled(disabled || open)
				.on("click", Message.Open())
				.children(label),
			ConfirmDialog(h, {
				key: "review",
				open,
				title: head
					? "Committed locally"
					: publish && h.props.words
						? "Open a pull request"
						: "Review branch changes",
				description: head
					? "Created " + head.slice(0, 10) + " on this machine. Nothing was pushed."
					: (error ??
						(review === null
							? "Reading your machine’s worktree…"
							: review.branch +
								" · HEAD " +
								review.head.slice(0, 10) +
								" · base " +
								review.base.slice(0, 10))),
				confirmLabel: saving
					? "Committing…"
					: committing
						? "Commit selected files locally"
						: publish
							? "Push reviewed commits"
							: "Done",
				confirmDisabled:
					saving ||
					Boolean(committing && (!text.trim() || text.length > 500)) ||
					(publish && incomplete),
				confirmTone: "accent",
				onCancel: Message.Close(),
				onConfirm: Message.Confirm(),
				...(review === null
					? {}
					: {
							body: h.div.attrs(sx(styles.body)).children(
								publish &&
									h.props.words &&
									!incomplete &&
									pullFields(h, {
										value: words,
										otherwise: "Its commits say it if this is empty",
										onChange: (next) => Message.Said({ words: next }),
									}),
								reviewDetails(h, review),
								h.props.commit &&
									commitChoices(h, {
										review,
										picked: selected,
										disabled: saving,
										onToggle: (path) => Message.Toggle({ path }),
									}),
								committing && [
									FormField(h, { id: "commit-message", label: "Commit message" }, (attrs) =>
										Textarea(h)
											.attrs({ ...attrs, rows: "2", maxlength: "500" })
											.value(text)
											.disabled(saving)
											.on("input", ({ value }) => Message.Typed({ text: value })),
									),
									h.p.children(
										"Git will run this repository’s hooks on your computer. Only the selected files will be committed. Nothing will be pushed.",
									),
								],
							),
						}),
			}),
		)
	},
})

/** The files of a worktree that are not committed, each a button that picks it whole; nothing where there are none. */
export const commitChoices = <M>(
	h: Html.H<M>,
	options: {
		readonly review: BranchReview
		readonly picked: ReadonlyArray<string>
		readonly disabled: boolean
		readonly onToggle: (path: string) => M
	},
) => {
	const { review, picked, disabled, onToggle } = options
	const paths = new Set(
		review.files.flatMap((file) => (file.side === "Committed" ? [] : [file.path])),
	)
	return (
		paths.size > 0 &&
		h.section.attrs(sx(styles.section)).children(
			h.h3.children("Commit whole files"),
			h.p.children(
				"Partially staged files, renames and unavailable patches must be handled on your machine.",
			),
			[...paths].map((path) =>
				Button(h, { size: "sm", emphasis: picked.includes(path) ? "solid" : "ghost" })
					.key(path)
					.attrs({ "aria-pressed": picked.includes(path) ? "true" : "false" })
					.disabled(disabled || review.more > 0 || !canCommitFile(review, path))
					.on("click", onToggle(path))
					.children(path),
			),
		)
	)
}

/** What a branch would send, and what stays on its machine. */
export const reviewDetails = <M>(h: Html.H<M>, review: BranchReview) =>
	h.div.children(
		h.p
			.attrs(sx(styles.note))
			.children(
				review.remote === null
					? "Local comparison only. The remote target is unavailable or has moved. Fetch it on your machine and review again."
					: "Compared with origin/" + review.target + " at " + review.remote.slice(0, 10),
			),
		review.more > 0 &&
			h.p.children(
				String(review.more) +
					" additional files or commits omitted. Review the full list on your machine.",
			),
		h.h3.children("Outgoing commits"),
		review.commits.length === 0
			? "No commits to publish."
			: h.ul.children(
					review.commits.map((message, index) => h.li.key(String(index)).children(message)),
				),
		(["Committed", "Staged", "Unstaged", "Untracked"] as const).map((side) => {
			const files = review.files.filter((file) => file.side === side)
			return h.section
				.key(side)
				.attrs(sx(styles.section))
				.children(
					side === "Staged" && h.h3.children("Stays on your machine"),
					h.strong.children(side + " (" + files.length + ")"),
					files.map((file) =>
						h.details
							.key(file.path)
							.children(
								h.summary
									.attrs(sx(styles.summary))
									.children((file.from ? file.from + " → " : "") + file.path + " · " + file.kind),
								file.patch === null
									? h.p.children(file.omitted ?? "No preview")
									: h.pre.attrs(sx(styles.patch)).children(file.patch),
							),
					),
				)
		}),
	)
