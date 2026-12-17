import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { AppCommand } from "./AppCommand.ts"
import { Kept } from "./Kept.ts"
import type { KeptValue } from "./Kept.ts"
import { buttonStyle } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"

// Opening a machine's folder in its person's own editor. Each editor answers an address of its own
// on the computer it is installed on, and nowhere else: so this is for the machine's owner, and
// says which machine. kira can't tell whether the browser is on that machine, or the editor there.

const Editor = Schema.Literals(["vscode", "cursor", "windsurf", "zed"])
type Editor = typeof Editor.Type

const NAMES: Readonly<Record<Editor, string>> = {
	vscode: "VS Code",
	cursor: "Cursor",
	windsurf: "Windsurf",
	zed: "Zed",
}

/**
 * The address that opens `path` in an editor: `<editor>://file/<path>`. Each name in the path is
 * escaped, so one with a "?" or a "#" in it is still that folder; a Windows path has its slashes
 * turned. It ends in a slash, which says it is a folder.
 */
export const editorHref = (editor: Editor, path: string): string => {
	const names = path
		.replaceAll("\\", "/")
		.split("/")
		.filter((name) => name !== "")
	// a drive keeps its colon, as editors read it
	const escaped = names.map((name, at) =>
		at === 0 && /^[a-z]:$/iu.test(name) ? name : encodeURIComponent(name),
	)
	return `${editor}://file/${escaped.join("/")}/`
}

/** The editor this person chose last, kept by their browser. */
const EDITOR: KeptValue<Editor, null> = {
	key: "code-editor",
	where: "browser",
	as: Editor,
	otherwise: null,
}

export class ReadEditor extends AppCommand.Service<ReadEditor>()("code/ReadEditor", {
	args: {},
	success: Schema.NullOr(Editor),
}) {
	static readonly layer = this.toLayer(
		Effect.map(Effect.service(Kept), (kept) => () => kept.read(EDITOR)),
	)
}

/** Keeps the editor for next time, and opens the folder in it. */
export class OpenInEditor extends AppCommand.Service<OpenInEditor>()("code/OpenInEditor", {
	args: { editor: Editor, path: Schema.String },
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(kept) =>
				({ editor, path }) =>
					Effect.andThen(
						kept.keep(EDITOR, editor),
						// the browser hands it to the editor, and this page stays
						Effect.sync(() => {
							location.assign(editorHref(editor, path))
						}),
					),
		),
	)
}

const styles = stylex.create({
	root: { display: "inline-flex", alignItems: "center", gap: space.xxs, flexShrink: 0 },
	link: { textDecoration: "none" },
})

const OpenInMessage = UiSchema.TaggedEnum({
	ReadEditor: { editor: Schema.NullOr(Editor) },
	Picked: { editor: Editor },
})

/** "Open in", beside a machine's folder: a link to the editor chosen last, and a menu of them all. */
export const OpenIn = Html.component({
	name: "OpenIn",
	props: Schema.Struct({ path: Schema.String, machine: Schema.String }),
	model: Schema.Struct({ editor: Schema.NullOr(Editor) }),
	message: OpenInMessage,
}).make({
	init: ($) =>
		$.set({ editor: null }).run(
			ReadEditor.make({}).pipe(Command.map((editor) => OpenInMessage.ReadEditor({ editor }))),
		),
	update: ($, message) =>
		OpenInMessage.match(message, {
			ReadEditor: ({ editor }) => $.evolve({ editor }),
			Picked: ({ editor }) =>
				$.evolve({ editor }).run(
					OpenInEditor.make({ editor, path: $.props.path }).pipe(Command.asNoop),
				),
		}),
	view: (h, { editor }) =>
		h.span.attrs(sx(styles.root)).children(
			editor !== null &&
				h.a
					.attrs({
						href: editorHref(editor, h.props.path),
						title: `Opens on ${h.props.machine} only`,
						...sx(...buttonStyle({ size: "sm", emphasis: "ghost" }), styles.link),
					})
					.children(`Open in ${NAMES[editor]}`),
			Menu(h, {
				key: "editors",
				props: {
					label: editor === null ? "Open in" : "Open in another editor",
					...(editor === null ? {} : { iconOnly: true, icon: "chevron" }),
					size: "sm",
					emphasis: "ghost",
					quiet: true,
					closeOnPick: true,
					entries: [
						{ _tag: "Label", label: `Opens on ${h.props.machine} only` },
						{
							_tag: "Radio",
							group: "editor",
							value: editor,
							options: Editor.literals.map((value) => ({ value, label: NAMES[value] })),
						},
					],
				},
				onEmit: only({
					RequestedPickRadio: ({ value }) =>
						Schema.is(Editor)(value) ? OpenInMessage.Picked({ editor: value }) : undefined,
				}),
			}),
		),
})
