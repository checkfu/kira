import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { BranchReview } from "@kira/wire/Machine"
import { commitChoices, reviewDetails } from "./BranchReviewDialog.ts"
import { CommitFiles, PushToPull, PushWork, ReadBranch } from "./CodeRun.ts"
import { openedOnMachine, pushedToPull } from "./CodeSessionState.ts"
import { NO_DRAFT, PullDraft, pullFields, pullWords } from "./PullForm.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { FormField, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// What a session changed in each of its several repositories, and how its owner lands it: a section
// for each, and one press that commits the files picked in them, or opens a pull request in each. Its
// machine does one repository after another, and each says what came of it: one that failed is tried
// again without the others.

const Read = Schema.Union([
	Schema.TaggedStruct("Read", { review: BranchReview }),
	Schema.TaggedStruct("Failed", { error: Schema.String }),
])
const Outcome = Schema.Union([
	Schema.TaggedStruct("Committed", { head: Schema.String }),
	/** its work is on the code host; `url` is its pull request, where one was opened */
	Schema.TaggedStruct("Pushed", { words: Schema.String, url: Schema.NullOr(Schema.String) }),
	Schema.TaggedStruct("Refused", { reason: Schema.String }),
])
type Outcome = typeof Outcome.Type

const Model = Schema.Struct({
	open: Schema.Boolean,
	/** by the repository's name, as are the two below; one not there yet is being read */
	reads: Schema.Record(Schema.String, Read),
	outcomes: Schema.Record(Schema.String, Outcome),
	/** the files picked to commit */
	picked: Schema.Record(Schema.String, Schema.Array(Schema.String)),
	/** the repositories still to land, the one its machine is at first */
	queue: Schema.Array(Schema.String),
	text: Schema.String,
	words: PullDraft,
})
type Model = typeof Model.Type

const Message = UiSchema.TaggedEnum({
	Open: {},
	Close: {},
	Heard: { repo: Schema.String, read: Read },
	Toggle: { repo: Schema.String, path: Schema.String },
	Typed: { text: Schema.String },
	Said: { words: PullDraft },
	Confirm: {},
	Settled: { repo: Schema.String, outcome: Outcome },
})

const CLOSED: Model = {
	open: false,
	reads: {},
	outcomes: {},
	picked: {},
	queue: [],
	text: "",
	words: NO_DRAFT,
}

const styles = stylex.create({
	body: { maxBlockSize: "50vh", overflowY: "auto", fontSize: font.sm, overflowWrap: "anywhere" },
	repo: { marginBlockEnd: space.lg },
	note: { color: color.muted },
})

const reviewOf = ({ reads }: Pick<Model, "reads">, repo: string): BranchReview | undefined => {
	const read = reads[repo]
	return read?._tag === "Read" ? read.review : undefined
}

/** The repositories whose commits can go to the code host, and did not yet. */
const toPublish = (model: Model, repos: ReadonlyArray<string>) =>
	repos.filter((repo) => {
		const review = reviewOf(model, repo)
		return (
			review !== undefined &&
			review.commits.length > 0 &&
			review.remote !== null &&
			review.more === 0 &&
			model.outcomes[repo]?._tag !== "Pushed"
		)
	})
/** The repositories with files picked to commit. */
const toCommit = ({ picked }: Pick<Model, "picked">, repos: ReadonlyArray<string>) =>
	repos.filter((repo) => (picked[repo] ?? []).length > 0)

export const ReposReviewDialog = Html.component({
	name: "ReposReviewDialog",
	props: Schema.Struct({
		session: Schema.String,
		/** its repositories by name, the first first */
		repos: Schema.Array(Schema.String),
		label: Schema.String,
		/** what the press does: opens the pull requests, or commits picked files where `commit` says it may */
		publish: Schema.Boolean,
		commit: Schema.Boolean,
		/** the pull request its first repository started from, which its work there goes onto */
		onto: Schema.NullOr(Schema.Int),
	}),
	model: Model,
	restore: () => CLOSED,
	message: Message,
}).make({
	init: () => CLOSED,
	update: ($, message) => {
		const { session, repos, publish, commit, onto } = $.props
		const read = (repo: string) =>
			ReadBranch.make({ id: session, repo }).pipe(
				Command.match({
					onSuccess: (review) => Message.Heard({ repo, read: { _tag: "Read", review } }),
					onFailure: (error) => Message.Heard({ repo, read: { _tag: "Failed", error } }),
				}),
			)
		const settled = (repo: string, outcome: Outcome) => Message.Settled({ repo, outcome })
		const refused = (repo: string) => (reason: string) => settled(repo, { _tag: "Refused", reason })
		/** Has its machine land one repository, as it was shown; nothing for one that was not read. */
		const land = (repo: string | undefined) => {
			const review = repo === undefined ? undefined : reviewOf($.model, repo)
			if (repo === undefined || review === undefined) {
				return []
			}
			const { snapshot } = review
			if (!publish) {
				return [
					CommitFiles.make({
						id: session,
						request: { snapshot, message: $.model.text, paths: $.model.picked[repo] ?? [] },
						repo,
					}).pipe(
						Command.match({
							onSuccess: ({ head }) => settled(repo, { _tag: "Committed", head }),
							onFailure: refused(repo),
						}),
					),
				]
			}
			return onto !== null && repo === repos[0]
				? [
						PushToPull.make({ id: session, snapshot }).pipe(
							Command.match({
								onSuccess: ({ left }) =>
									settled(repo, { _tag: "Pushed", words: pushedToPull(left), url: null }),
								onFailure: refused(repo),
							}),
						),
					]
				: [
						PushWork.make({ id: session, snapshot, as: pullWords($.model.words), repo }).pipe(
							Command.match({
								onSuccess: ({ left, url }) =>
									settled(repo, { _tag: "Pushed", words: openedOnMachine(left), url }),
								onFailure: refused(repo),
							}),
						),
					]
		}
		return Message.match(message, {
			// closed while its machine was at it, it shows what came of that when it is opened again
			Open: () =>
				$.model.queue.length > 0 || Object.keys($.model.outcomes).length > 0
					? $.evolve({ open: true })
					: $.evolve({ ...CLOSED, open: true }).run(...repos.map(read)),
			Close: () => ($.model.queue.length > 0 ? $.evolve({ open: false }) : CLOSED),
			Heard: ({ repo, read: heard }) =>
				$.evolve({ reads: (reads) => ({ ...reads, [repo]: heard }) }),
			Toggle: ({ repo, path }) =>
				$.evolve({
					picked: (picked) => {
						const its = picked[repo] ?? []
						return {
							...picked,
							[repo]: its.includes(path) ? its.filter((each) => each !== path) : [...its, path],
						}
					},
				}),
			Typed: ({ text }) => $.evolve({ text }),
			Said: ({ words }) => $.evolve({ words }),
			Confirm: () => {
				if ($.model.queue.length > 0) {
					return $.model
				}
				const queue = publish
					? toPublish($.model, repos)
					: commit && $.model.text.trim() !== "" && $.model.text.length <= 500
						? toCommit($.model, repos)
						: []
				return queue.length === 0 ? CLOSED : $.evolve({ queue }).run(...land(queue[0]))
			},
			Settled: ({ repo, outcome }) => {
				const queue = $.model.queue.filter((each) => each !== repo)
				const next = $.evolve({
					queue,
					outcomes: (outcomes) => ({ ...outcomes, [repo]: outcome }),
					// one that failed keeps its files picked, to be tried again
					...(outcome._tag === "Committed" ? { picked: { ...$.model.picked, [repo]: [] } } : {}),
				})
				// it has a commit more, or was refused for having changed: it is shown as it is now
				return outcome._tag === "Pushed"
					? next.run(...land(queue[0]))
					: next.run(...land(queue[0]), read(repo))
			},
		})
	},
	view: (h, model) => {
		const { repos, publish, commit, label, onto } = h.props
		const { open, reads, outcomes, picked, queue, text, words } = model
		const working = queue.length > 0
		const reading = repos.some((repo) => reads[repo] === undefined)
		const publishing = publish ? toPublish(model, repos) : []
		const committing = !publish && commit && toCommit(model, repos).length > 0
		const failed = publishing.some((repo) => outcomes[repo]?._tag === "Refused")
		const untouched = repos.filter((repo) => {
			const review = reviewOf(model, repo)
			return (
				review !== undefined &&
				outcomes[repo] === undefined &&
				review.commits.length === 0 &&
				review.files.length === 0
			)
		})
		const confirmLabel = working
			? publish
				? "Pushing…"
				: "Committing…"
			: committing
				? "Commit selected files locally"
				: publishing.length === 0
					? "Done"
					: failed
						? "Try again"
						: onto !== null
							? "Push reviewed commits"
							: publishing.length === 1
								? "Open a pull request"
								: `Open ${publishing.length} pull requests`
		return h.div.children(
			Button(h, { size: "sm", emphasis: publish ? "solid" : "ghost" })
				.disabled(open)
				.on("click", Message.Open())
				.children(working ? "Working…" : label),
			ConfirmDialog(h, {
				key: "review",
				open,
				title: publish ? "Open pull requests" : "Review branch changes",
				description: reading
					? "Reading your machine’s worktrees…"
					: publish
						? "Each repository with commits gets a pull request of its own, and they name each other."
						: "What this session changed in each of its repositories.",
				confirmLabel,
				confirmDisabled:
					working ||
					(publish && reading) ||
					(committing && (text.trim() === "" || text.length > 500)),
				confirmTone: "accent",
				cancelLabel: working ? "Close" : "Cancel",
				onCancel: Message.Close(),
				onConfirm: Message.Confirm(),
				body: h.div.attrs(sx(styles.body)).children(
					publishing.length > 0 &&
						!working &&
						pullFields(h, {
							value: words,
							otherwise: "Each repository’s commits say it if this is empty",
							onChange: (next) => Message.Said({ words: next }),
						}),
					repos.flatMap((repo) => {
						const read = reads[repo]
						const outcome = outcomes[repo]
						if (read === undefined || untouched.includes(repo)) {
							return []
						}
						return [
							h.section
								.key(repo)
								.attrs({ "aria-label": repo, ...sx(styles.repo) })
								.children(
									h.h3.children(repo),
									queue[0] === repo &&
										h.p
											.attrs({ role: "status", ...sx(styles.note) })
											.children("Its machine is at it…"),
									outcome !== undefined &&
										queue[0] !== repo &&
										h.p.attrs({ role: outcome._tag === "Refused" ? "alert" : "status" }).children(
											outcome._tag === "Refused"
												? outcome.reason
												: outcome._tag === "Committed"
													? `Created ${outcome.head.slice(0, 10)} on this machine. Nothing was pushed.`
													: outcome.words,
											outcome._tag === "Pushed" &&
												outcome.url !== null && [
													" ",
													h.a
														.attrs({
															href: outcome.url,
															target: "_blank",
															rel: "noopener noreferrer",
															"data-outside": "",
														})
														.children("Open it on GitHub"),
												],
										),
									read._tag === "Failed"
										? h.p.children(read.error)
										: [
												reviewDetails(h, read.review),
												!publish &&
													commit &&
													commitChoices(h, {
														review: read.review,
														picked: picked[repo] ?? [],
														disabled: working,
														onToggle: (path) => Message.Toggle({ repo, path }),
													}),
											],
								),
						]
					}),
					untouched.length > 0 &&
						h.p.attrs(sx(styles.note)).children(`Nothing changed in ${untouched.join(", ")}.`),
					committing && [
						FormField(h, { id: "commit-message", label: "Commit message" }, (attrs) =>
							Textarea(h)
								.attrs({ ...attrs, rows: "2", maxlength: "500" })
								.value(text)
								.disabled(working)
								.on("input", ({ value }) => Message.Typed({ text: value })),
						),
						h.p.children(
							"Git will run each repository’s hooks on your computer. Only the selected files will be committed, with this message in each repository. Nothing will be pushed.",
						),
					],
				),
			}),
		)
	},
})
