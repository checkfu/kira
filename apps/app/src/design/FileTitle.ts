import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { EditDoc, failureText } from "../Kira.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { density, space } from "../ui/uicontext/components/tokens.stylex.ts"

// A design's or a whiteboard's name, last in its page's header, renamed where it stands: a click
// on it, or File > Rename, makes it a field holding the name, picked. Enter or leaving the field
// keeps the name typed, Escape leaves it as it was, and an empty name is not kept. The page holds
// where the naming is, so that both ways in open the one field.

/**
 * The name shown, or being typed in its place. The typing holds the name the field opened on:
 * that is the name the person saw and is replacing, whatever the file is called by the time they
 * press Enter. Saved against it, a name someone else gave meanwhile is not written over: the
 * board refuses the change and says so.
 */
export const Naming = UiSchema.TaggedEnum({
	Shown: {},
	Typing: { was: Schema.String, draft: Schema.optional(Schema.String) },
	Saving: { draft: Schema.String },
	Failed: { draft: Schema.String },
})
export type Naming = typeof Naming.Type

/** A page that has not opened its name's field, or holds a model from before it had one. */
export const NAME_SHOWN = Naming.Shown()

/** What happens to the name's field, as the page hears it. */
export const NameStep = UiSchema.TaggedEnum({
	/** the name was clicked, or File > Rename picked: the field opens on this name */
	Opened: { was: Schema.String },
	/** the field took the caret, or was not there to take it */
	Focused: {},
	Typed: { name: Schema.String },
	Named: { name: Schema.String },
	Canceled: {},
	/** Enter in the field: the name is done, changed or not */
	Entered: {},
	/** the caret left the field */
	Left: {},
	/** the board took the change, or said why not */
	Settled: { reason: Schema.NullOr(Schema.String) },
})
export type NameStep = typeof NameStep.Type

/** The field the name is typed in: it is given the caret, its words picked, each time it opens. */
const NameField = Html.ref("FileTitle.name", "input")

/** What the name typed asks: nothing when it is empty or the same, else the new name. */
export const renamed = (was: string, typed: string): string | null => {
	const to = typed.trim()
	return to === "" || to === was ? null : to
}

/**
 * Where a step leaves the naming, what it asks done, and what is said, if anything. The page's
 * own message carries each step: `wrap` makes one of it.
 */
export const stepNaming = <M>(
	naming: Naming,
	step: NameStep,
	id: string,
	wrap: (step: NameStep) => M,
) => {
	const settled = Command.match({
		onSuccess: () => wrap(NameStep.Settled({ reason: null })),
		onFailure: (failure: Parameters<typeof failureText>[0]) =>
			wrap(NameStep.Settled({ reason: failureText(failure) })),
	})
	const at = (next: Naming) => ({ naming: next, commands: [], said: null })
	const submit = (name: string) => {
		if (naming._tag !== "Typing") {
			return at(naming)
		}
		const to = renamed(naming.was, name)
		return to === null
			? at(NAME_SHOWN)
			: {
					naming: Naming.Saving({ draft: name }),
					commands: [EditDoc.make({ id, field: "title", was: naming.was, to }).pipe(settled)],
					said: null,
				}
	}
	const close = () => at(naming._tag === "Typing" ? NAME_SHOWN : naming)
	return NameStep.match(step, {
		// by a command, not the autofocus attribute: a page honours that once, so the second
		// opening would leave the caret on the page. The name is picked: typing replaces it
		Opened: ({ was }) =>
			naming._tag === "Saving"
				? at(naming)
				: {
						naming: Naming.Typing({
							was,
							draft: naming._tag === "Failed" ? naming.draft : undefined,
						}),
						commands: [
							HtmlCommand.focus(NameField, () => wrap(NameStep.Focused())),
							HtmlCommand.select(NameField, () => wrap(NameStep.Focused())),
						],
						said: null,
					},
		Typed: ({ name }) =>
			at(naming._tag === "Typing" ? Naming.Typing({ was: naming.was, draft: name }) : naming),
		Named: ({ name }) => submit(name),
		Canceled: close,
		Entered: () => (naming._tag === "Typing" ? submit(naming.draft ?? naming.was) : at(naming)),
		Left: close,
		Focused: () => at(naming),
		Settled: ({ reason }) =>
			naming._tag === "Saving" && reason !== null
				? {
						naming: Naming.Failed({ draft: naming.draft }),
						commands: [],
						said: reason + " Rename again to recover your draft.",
					}
				: at(NAME_SHOWN),
	})
}

const narrow = "@container (max-width: 639px)"

const styles = stylex.create({
	// the name as the trail draws it, with a button's hover and ring around it
	name: {
		// a finger gets the bar's height to tap, as the trail's links do
		height: { default: "auto", "@media (pointer: coarse)": density.control },
		paddingBlock: 2,
		paddingInline: 4,
		marginInline: -4,
		// SEEN: "Untitled" drawn as "Unti…" with the header empty beside it. The button reaches
		// 4px past each side of the crumb, so a limit of the crumb's own width cut its words short
		maxWidth: "calc(100% + 8px)",
		fontSize: "inherit",
		fontWeight: "inherit",
		letterSpacing: "inherit",
		cursor: "text",
	},
	// SEEN at 390 wide: the crumb leaves its name 47px there, two letters of what was typed. The
	// field lies over the whole row instead, for as long as it is typed in
	field: {
		position: { default: "static", [narrow]: "absolute" },
		insetInline: { default: null, [narrow]: space.md },
		insetBlock: { default: null, [narrow]: 0 },
		marginBlock: { default: null, [narrow]: "auto" },
		width: { default: 240, [narrow]: "auto" },
		maxWidth: "100%",
		boxSizing: "border-box",
		zIndex: 1,
	},
	// SEEN at 390 wide: an archived file's name ran under Restore, cut mid-letter. The crumb
	// leaves its own drawing to cut itself short, so the plain name ends in an ellipsis too
	plain: {
		display: "block",
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
})

/**
 * The file's name for the last crumb of its page's header: a button that opens the field, the
 * field while it is open, or the name alone when the file is archived.
 */
export const FileTitle = <M>(
	h: Html.H<M>,
	options: {
		readonly title: string
		readonly archived: boolean
		readonly naming: Naming
		readonly wrap: (step: NameStep) => M
	},
) => {
	const { title, archived, naming, wrap } = options
	return naming._tag === "Typing" && !archived
		? Input(h, { size: "sm", style: styles.field })
				.key("name")
				.ref(NameField)
				.attrs({ "aria-label": "Name", value: naming.draft ?? naming.was, maxlength: "256" })
				.on("input", ({ value }) => wrap(NameStep.Typed({ name: value })))
				.on("change", ({ value }) => wrap(NameStep.Named({ name: value })))
				.on("blur", wrap(NameStep.Left()))
				.on("keydown", ({ key, composing }) =>
					composing
						? undefined
						: key === "Escape"
							? wrap(NameStep.Canceled())
							: key === "Enter"
								? wrap(NameStep.Entered())
								: undefined,
				)
		: archived
			? h.span
					.key("title")
					.attrs({ title, ...sx(styles.plain) })
					.children(title)
			: Button(h, { size: "sm", emphasis: "ghost", style: styles.name })
					.key("title")
					.disabled(naming._tag === "Saving")
					// a long name is cut short in the header: its whole is here
					.attrs({ title })
					.on("click", wrap(NameStep.Opened({ was: title })))
					.children(title)
}
