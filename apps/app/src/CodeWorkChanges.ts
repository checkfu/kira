import { SessionWork } from "@kira/board/MachineWords"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { ReadPatch } from "./CodeRun.ts"
import { Opened, openedOf, openedWords, WorkFiles, workKindWords } from "./CodeWork.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Diff } from "./ui/uicontext/components/Diff.ts"
import { languageOfPath } from "./ui/uicontext/components/domain/Syntax.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

const styles = stylex.create({
	path: {
		flex: "1 1 auto",
		minWidth: 0,
		fontFamily: family.mono,
		fontSize: font.sm,
		color: color.fg,
		overflowWrap: "anywhere",
	},
	kind: { flexShrink: 0, fontSize: font.xs, color: color.muted },
	file: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	fileHead: { display: "flex", alignItems: "center", gap: space.md, minWidth: 0 },
	unread: { display: "flex", flexDirection: "column", gap: space.xs, minWidth: 0 },
	said: { margin: 0, fontSize: font.sm },
})

const WorkChangesMessage = UiSchema.TaggedEnum({
	ClickedFile: { path: Schema.String },
	Read: { path: Schema.String, opened: Opened },
	ClickedBack: {},
})

/**
 * A machine session's changed files, and the one its person opened. The list shows until a
 * file is opened; an opened file takes the list's place, full width, with a way back to it,
 * so on a phone the change is read across the whole screen.
 */
export const WorkChanges = Html.component({
	name: "WorkChanges",
	props: Schema.Struct({
		/** the session whose work this is */
		session: Schema.String,
		work: SessionWork,
		/** the reader is the person whose session and machine it is: only they open a file */
		mine: Schema.Boolean,
		/** a session on the agents' host: any member opens a file, read from what the host saved */
		hosted: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({ opened: Opened }),
	message: WorkChangesMessage,
}).make({
	init: () => ({ opened: { _tag: "Closed" } }),
	update: ($, message) =>
		WorkChangesMessage.match(message, {
			ClickedFile: ({ path }) =>
				$.props.mine || $.props.hosted === true
					? $.evolve({ opened: { _tag: "Loading", path } }).run(
							ReadPatch.make({
								id: $.props.session,
								path,
								...($.props.hosted === true ? { hosted: true } : {}),
							}).pipe(
								Command.match({
									onSuccess: (patch) =>
										WorkChangesMessage.Read({ path, opened: openedOf(path, patch) }),
									onFailure: (why) =>
										WorkChangesMessage.Read({ path, opened: { _tag: "Failed", path, why } }),
								}),
							),
						)
					: $.model,
			// an answer for a file no longer waited on (another was opened, or the list) goes nowhere
			Read: ({ path, opened }) =>
				$.model.opened._tag === "Loading" && $.model.opened.path === path
					? $.evolve({ opened })
					: $.model,
			ClickedBack: () => $.evolve({ opened: { _tag: "Closed" } }),
		}),
	view: (h, model) => {
		const opened = model.opened
		if (opened._tag === "Closed") {
			return WorkFiles(
				h,
				h.props.work,
				h.props.mine || h.props.hosted === true
					? (path) => WorkChangesMessage.ClickedFile({ path })
					: undefined,
			)
		}
		const file = h.props.work.files.find((each) => each.path === opened.path)
		const words = openedWords(opened, h.props.hosted === true)
		return h.section
			.attrs({ "aria-label": `The change to ${opened.path}`, ...sx(styles.file) })
			.children(
				h.div
					.attrs(sx(styles.fileHead))
					.children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", WorkChangesMessage.ClickedBack())
							.children("Back to the files"),
						file !== undefined && h.span.attrs(sx(styles.kind)).children(workKindWords(file)),
					),
				opened._tag === "Shown"
					? Diff(h, {
							key: `patch:${opened.path}`,
							props: {
								id: `${h.props.session}:${opened.path}`,
								agentId: `code-patch:${h.props.session}`,
								before: opened.before,
								after: opened.after,
								title: opened.path,
								language: languageOfPath(opened.path),
								layout: "unified",
							},
						})
					: h.div.attrs(sx(styles.unread)).children(
							h.span.attrs(sx(styles.path)).children(opened.path),
							h.p
								.attrs({
									role: opened._tag === "Failed" ? "alert" : "status",
									...sx(styles.kind, styles.said),
								})
								.children(words),
						),
			)
	},
})
