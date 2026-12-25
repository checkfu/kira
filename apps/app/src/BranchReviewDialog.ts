import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { NO_DRAFT, PullDraft, pullFields, pullWords } from "./PullForm.ts"
import { PullWords, canCommitFile } from "@kira/wire/Machine"
import type { BranchReview } from "@kira/wire/Machine"
import { FormField, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { CommitFiles, ReadBranch, RepoRead, RepoReviewed } from "./CodeRun.ts"
import type { RepoReview } from "./CodeRun.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

const Message = UiSchema.TaggedEnum({
	Open: {},
	Toggle: { repo: Schema.NullOr(Schema.String), path: Schema.String },
	Typed: { text: Schema.String },
	Committed: { head: Schema.String },
	Read: { reads: Schema.Array(RepoRead) },
	Failed: { error: Schema.String },
	Close: {},
	Confirm: {},
	Said: { words: PullDraft },
})
const Events = UiSchema.TaggedEnum({
	/** each repository with commits to push, as it was reviewed */
	Publish: { reviewed: Schema.Array(RepoReviewed), as: Schema.UndefinedOr(PullWords) },
})
const styles = stylex.create({
	body: { maxBlockSize: "50vh", overflowY: "auto", fontSize: font.sm, overflowWrap: "anywhere" },
	section: { marginBlock: space.md },
	summary: { cursor: "pointer", paddingBlock: space.xs },
	patch: { overflowX: "auto", padding: space.sm },
	note: { color: color.muted },
	repo: { margin: 0, fontSize: font.base },
})
const closed = {
	open: false,
	reads: null,
	inRepo: null,
	error: null,
	saving: false,
	selected: [],
	text: "",
	head: null,
	words: null,
}

/** The title a pull request gets by itself: the first line of its first commit, without the commit's name. */
const usualTitle = (review: BranchReview): string =>
	(review.commits[0] ?? "").replace(/^\S+ /u, "").trim().slice(0, 256)

/** The repositories that could be read. */
const reviewsIn = (reads: ReadonlyArray<RepoRead>): ReadonlyArray<RepoReview> =>
	reads.flatMap((each) => ("review" in each ? [each] : []))
/** What can be pushed: each repository with commits of its own, all of them shown. */
const toPublish = (reviews: ReadonlyArray<RepoReview>) =>
	reviews.filter(
		({ review }) => review.commits.length > 0 && review.more === 0 && review.remote !== null,
	)
/** The title there is to change; none where each of several repositories gets its own. */
const titleOf = (reviews: ReadonlyArray<RepoReview>): string => {
	const [first, ...others] = toPublish(reviews)
	return first === undefined || others.length > 0 ? "" : usualTitle(first.review)
}

export const BranchReviewDialog = Html.component({
	name: "BranchReviewDialog",
	props: Schema.Struct({
		session: Schema.String,
		/** the folders of its several repositories; left out for a session with one */
		repos: Schema.optionalKey(Schema.Array(Schema.String)),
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
		/** the repository those files are in: one is committed to at a time */
		inRepo: Schema.NullOr(Schema.String),
		text: Schema.String,
		head: Schema.NullOr(Schema.String),
		/** what was typed of the pull request: kept until there is one, as its push may fail */
		words: Schema.NullOr(PullDraft),
		reads: Schema.NullOr(Schema.Array(RepoRead)),
		error: Schema.NullOr(Schema.String),
	}),
	restore: ({ words }) => ({ ...closed, words }),
	message: Message,
	events: Events,
}).make({
	init: () => closed,
	update: ($, message) =>
		Message.match(message, {
			Open: () =>
				$.evolve({
					...closed,
					open: true,
					words: $.props.words === true ? $.model.words : null,
				}).run(
					ReadBranch.make({ id: $.props.session, repos: $.props.repos ?? [null] }).pipe(
						Command.match({
							onSuccess: (reads) => Message.Read({ reads }),
							onFailure: (error) => Message.Failed({ error }),
						}),
					),
				),
			Read: ({ reads }) => $.evolve({ reads }),
			Said: ({ words }) => $.evolve({ words }),
			Failed: ({ error }) => $.evolve({ error, saving: false }),
			Committed: ({ head }) => $.evolve({ ...closed, head, open: true }),
			Toggle: ({ repo, path }) => {
				const selected = repo === $.model.inRepo ? $.model.selected : []
				return $.evolve({
					inRepo: repo,
					selected: selected.includes(path)
						? selected.filter((name) => name !== path)
						: [...selected, path],
				})
			},
			Typed: ({ text }) => $.evolve({ text }),
			Close: () => ($.model.saving ? $.model : { ...closed, words: $.model.words }),
			Confirm: () => {
				const { selected, reads, inRepo, saving, text } = $.model
				const reviews = reviewsIn(reads ?? [])
				const review = reviews.find(({ repo }) => repo === inRepo)?.review
				if (saving) {
					return $.model
				}
				if ($.props.commit && review && selected.length > 0 && text.trim() && text.length <= 500) {
					return $.evolve({ saving: true, error: null }).run(
						CommitFiles.make({
							id: $.props.session,
							repo: inRepo,
							request: { paths: selected, snapshot: review.snapshot, message: text },
						}).pipe(
							Command.match({
								onSuccess: ({ head }) => Message.Committed({ head }),
								onFailure: (error) => Message.Failed({ error }),
							}),
						),
					)
				}
				return $.props.publish && reads !== null
					? $.evolve({ ...closed, words: $.model.words }).emit(
							Events.Publish({
								reviewed: toPublish(reviews).map(({ repo, review }) => ({
									repo,
									snapshot: review.snapshot,
								})),
								as:
									$.props.words && $.model.words !== null
										? pullWords($.model.words, titleOf(reviews))
										: undefined,
							}),
						)
					: closed
			},
		}),
	view: (h, { open, reads, inRepo, error, saving, selected, text, head, words }) => {
		const committing = selected.length > 0 && h.props.commit
		const { publish, label, disabled } = h.props
		const several = h.props.repos !== undefined
		const reviews = reviewsIn(reads ?? [])
		const [first] = reviews
		const going = toPublish(reviews)
		const nothingToPush = going.length === 0
		// of several repositories, only those with something in them, or that could not be read
		const shown = (reads ?? []).filter(
			(each) =>
				!several ||
				"unread" in each ||
				each.review.files.length > 0 ||
				each.review.commits.length > 0,
		)
		/** One repository: what is in it, and for its owner the files to commit there. */
		const repoReview = ({ repo, review }: RepoReview) => {
			const choices = h.props.commit
				? [
						...new Set(
							review.files.filter((file) => file.side !== "Committed").map((file) => file.path),
						),
					]
				: []
			const picked = repo === inRepo ? selected : []
			return [
				reviewDetails(h, review),
				choices.length > 0 &&
					h.section.attrs(sx(styles.section)).children(
						h.h3.children("Commit whole files"),
						h.p.children(
							"Partially staged files, renames and unavailable patches must be handled on your machine.",
						),
						choices.map((path) =>
							Button(h, {
								size: "sm",
								emphasis: picked.includes(path) ? "solid" : "ghost",
							})
								.key(path)
								.attrs({ "aria-pressed": picked.includes(path) ? "true" : "false" })
								.disabled(saving || review.more > 0 || !canCommitFile(review, path))
								.on("click", Message.Toggle({ repo, path }))
								.children(path),
						),
						picked.length > 0 && [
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
			]
		}
		/** A section of one of several repositories, headed by its name. */
		const inRepository = (repo: string, children: View.Children<typeof Message.Type, never>) =>
			h.section
				.key(repo)
				.attrs({ "aria-label": repo, ...sx(styles.section) })
				.children(h.h2.attrs(sx(styles.repo)).children(repo), ...children)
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
						? several
							? "Open pull requests"
							: "Open a pull request"
						: "Review branch changes",
				description: head
					? "Created " + head.slice(0, 10) + " on this machine. Nothing was pushed."
					: (error ??
						(reads === null
							? "Reading your machine’s worktree…"
							: first === undefined
								? "None of its repositories could be read."
								: several
									? first.review.branch + " · in each repository"
									: standsAt(first.review))),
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
					(publish && nothingToPush),
				confirmTone: "accent",
				onCancel: Message.Close(),
				onConfirm: Message.Confirm(),
				...(reads === null
					? {}
					: {
							body: h.div.attrs(sx(styles.body)).children(
								publish &&
									h.props.words &&
									!nothingToPush &&
									pullFields(h, {
										value: words ?? { ...NO_DRAFT, title: titleOf(reviews) },
										otherwise:
											going.length > 1
												? "Each repository's commits say it if this is empty"
												: "Its commits say it if this is empty",
										onChange: (next) => Message.Said({ words: next }),
									}),
								shown.length === 0 && h.p.children("Nothing changed in its repositories."),
								shown.map((each) =>
									"unread" in each
										? inRepository(each.repo, [h.p.children(each.unread)])
										: each.repo === null
											? h.div.key("only").children(...repoReview(each))
											: inRepository(each.repo, [
													h.p.attrs(sx(styles.note)).children(standsAt(each.review)),
													...repoReview(each),
												]),
								),
							),
						}),
			}),
		)
	},
})

const standsAt = (review: BranchReview): string =>
	`${review.branch} · HEAD ${review.head.slice(0, 10)} · base ${review.base.slice(0, 10)}`

const reviewDetails = <M>(h: Html.H<M>, review: BranchReview) =>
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
