import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { BranchReview, ReviewKey } from "@kira/wire/Machine"
import { ReadBranch } from "./CodeRun.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

const Message = UiSchema.TaggedEnum({
	Open: {},
	Read: { review: BranchReview },
	Failed: { error: Schema.String },
	Close: {},
	Confirm: {},
})
const Events = UiSchema.TaggedEnum({ Publish: { snapshot: ReviewKey } })
const styles = stylex.create({
	body: { maxBlockSize: "50vh", overflowY: "auto", fontSize: font.sm, overflowWrap: "anywhere" },
	section: { marginBlock: space.md },
	summary: { cursor: "pointer", paddingBlock: space.xs },
	patch: { overflowX: "auto", padding: space.sm },
	note: { color: color.muted },
})
const closed = { open: false, review: null, error: null }
export const BranchReviewDialog = Html.component({
	name: "BranchReviewDialog",
	props: Schema.Struct({
		session: Schema.String,
		label: Schema.String,
		publish: Schema.Boolean,
		disabled: Schema.Boolean,
	}),
	model: Schema.Struct({
		open: Schema.Boolean,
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
			Read: ({ review }) => $.evolve({ review }),
			Failed: ({ error }) => $.evolve({ error }),
			Close: () => closed,
			Confirm: () =>
				$.props.publish && $.model.review !== null
					? $.evolve(closed).emit(Events.Publish({ snapshot: $.model.review.snapshot }))
					: closed,
		}),
	view: (h, { open, review, error }) => {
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
				title: "Review branch changes",
				description:
					error ??
					(review === null
						? "Reading your machine’s worktree…"
						: review.branch +
							" · HEAD " +
							review.head.slice(0, 10) +
							" · base " +
							review.base.slice(0, 10)),
				confirmLabel: publish ? "Push reviewed commits" : "Done",
				confirmDisabled: publish && incomplete,
				onCancel: Message.Close(),
				onConfirm: Message.Confirm(),
				body: review === null ? [] : [DialogBody(h, reviewDetails(h, review))],
			}),
		)
	},
})

const reviewDetails = <M>(h: Html.H<M>, review: BranchReview) =>
	h.div.attrs(sx(styles.body)).children(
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
