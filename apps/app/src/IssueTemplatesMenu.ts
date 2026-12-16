import type { IssueTemplate } from "@kira/board/IssueTemplates"
import type { Html } from "effect/ui/html"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"

// The New issue form's Templates menu: the workspace's templates to start from, keeping the form as
// a template, and taking one off the list. Its picks are values; `templatePick` says what one asks.

const USE = "use:"
const REMOVE = "remove:"
const SAVE = "save"
const REMOVING = "removing"

/** What a pick in the Templates menu asks. */
export type TemplatePick =
	| { readonly _tag: "Use"; readonly id: string }
	| { readonly _tag: "Save" }
	| { readonly _tag: "Remove"; readonly id: string }

/** What a pick's value asks; nothing for the submenu's own heading. */
export const templatePick = (value: string): TemplatePick | undefined =>
	value === SAVE
		? { _tag: "Save" }
		: value.startsWith(USE)
			? { _tag: "Use", id: value.slice(USE.length) }
			: value.startsWith(REMOVE)
				? { _tag: "Remove", id: value.slice(REMOVE.length) }
				: undefined

/**
 * The menu: each template by its name, then keeping the form as one (it needs a title, which names
 * it) and, while there are templates, a list to take one off.
 */
export const TemplatesMenu = <M>(
	h: Html.H<M>,
	options: {
		readonly templates: ReadonlyArray<IssueTemplate>
		/** the form has a title to name a template by */
		readonly canSave: boolean
		readonly picked: (value: string) => M
		/** a dialog that is filing takes none */
		readonly disabled?: boolean
	},
) =>
	Menu(h, {
		key: "templates",
		props: {
			label: "Templates",
			icon: "chevron",
			emphasis: "ghost",
			size: "sm",
			closeOnPick: true,
			...(options.disabled === true ? { disabled: true } : {}),
			entries: [
				...(options.templates.length === 0
					? [{ _tag: "Label" as const, label: "No templates yet" }]
					: options.templates.map((template) => ({
							_tag: "Item" as const,
							value: `${USE}${template.id}`,
							label: template.name,
						}))),
				{ _tag: "Separator" as const },
				{
					_tag: "Item" as const,
					value: SAVE,
					label: "Save as template",
					disabled: !options.canSave,
				},
				...(options.templates.length === 0
					? []
					: [
							{
								_tag: "Submenu" as const,
								value: REMOVING,
								label: "Remove template",
								entries: options.templates.map((template) => ({
									_tag: "Item" as const,
									value: `${REMOVE}${template.id}`,
									label: template.name,
									tone: "danger" as const,
								})),
							},
						]),
			],
		},
		onEmit: only({ RequestedPick: ({ value }) => options.picked(value) }),
	})
