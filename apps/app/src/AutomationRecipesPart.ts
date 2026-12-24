import * as stylex from "@stylexjs/stylex"
import { PRIORITY_WORDS } from "@kira/board/FieldWords"
import { columnIn } from "@kira/board/RowEvents"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type { Names } from "./AutomationNames.ts"
import { blanksLeft, RECIPE_GROUPS, RECIPES } from "./AutomationRecipes.ts"
import { chatHref, docsHref } from "./routes.ts"
import type { Filled, Recipe, RecipeBlank, RecipeGroup } from "./AutomationRecipes.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { field as kit, Select } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// The recipes a new automation can start from, by app: a line of choices for each, then what the
// one picked does and the blanks it leaves to the person.

const PHONE = "@media (max-width: 639px)"

const styles = stylex.create({
	gallery: { display: "flex", flexDirection: "column", gap: space.md },
	group: { display: "flex", flexDirection: "column", gap: space.xs },
	groupName: { margin: 0, fontSize: font.meta, color: color.muted },
	// on a phone each app's are one line that scrolls sideways to the screen's edge: one to a line,
	// the form below them began a screen and a half down
	choices: {
		display: "flex",
		flexWrap: { default: "wrap", [PHONE]: "nowrap" },
		gap: space.sm,
		overflowX: { default: "visible", [PHONE]: "auto" },
		scrollbarWidth: "none",
		marginInline: { default: 0, [PHONE]: `calc(-1 * ${space.xl})` },
		paddingInline: { default: 0, [PHONE]: space.xl },
		scrollPaddingInline: space.xl,
	},
	says: { margin: 0, fontSize: font.sm, color: color.muted },
	blanks: {
		display: "grid",
		gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 12rem), 1fr))",
		alignItems: "end",
		gap: space.sm,
	},
	actions: { display: "flex", gap: space.sm },
	nothing: { margin: 0, fontSize: font.sm, color: color.muted },
	link: { color: color.fg, textDecoration: "underline" },
})

const isGroup = (group: string): group is RecipeGroup => group in RECIPE_GROUPS
const GROUPS = Object.entries(RECIPE_GROUPS).flatMap(([group, name]) =>
	isGroup(group)
		? [{ group, name, recipes: RECIPES.filter((recipe) => recipe.group === group) }]
		: [],
)

/** Each recipe by its app, drawn by `choice`: a button where one is picked, a link elsewhere. */
export const RecipeGallery = <M>(
	h: Html.H<M>,
	choice: (recipe: Recipe) => View.Content<M>,
): View.Content<M> =>
	h.div.attrs({ role: "group", "aria-label": "Start from", ...sx(styles.gallery) }).children(
		GROUPS.map(({ group, name, recipes }) =>
			h.div
				.key(group)
				.attrs(sx(styles.group))
				.children(
					h.p.attrs(sx(styles.groupName)).children(name),
					h.div.attrs(sx(styles.choices)).children(recipes.map((recipe) => choice(recipe))),
				),
		),
	)

/** What a blank is picked from. A channel is posted in by its name; the rest are kept by id. */
const choicesFor = (
	{ of, in: within }: RecipeBlank,
	filled: Filled,
	names: Names,
): ReadonlyArray<readonly [value: string, words: string]> => {
	switch (of) {
		case "priority":
			return Object.entries(PRIORITY_WORDS)
		case "column":
			// a line of words goes in a column of text
			return (names.columns?.get(filled[within ?? ""] ?? "") ?? []).flatMap((column) => {
				const id = column.kind === "text" ? columnIn(column.field) : undefined
				return id === undefined ? [] : [[id, column.label] as const]
			})
		case "table":
		case "channel":
		case "label":
		case "person":
			return (names[of] ?? []).flatMap((each) =>
				each.stands ? [[each.id, each.name] as const] : [],
			)
	}
}

/** What a recipe does and needs, in a line. */
export const RecipeSays = <M>(h: Html.H<M>, recipe: Recipe): View.Content<M> =>
	h.p.attrs(sx(styles.says)).children(recipe.says)

/** What the recipe picked does, and a field for each blank it leaves; used once all are filled. */
export const RecipeFill = <M>(
	h: Html.H<M>,
	recipe: Recipe,
	filled: Filled,
	names: Names,
	on: {
		readonly fill: (key: string, value: string) => M
		readonly use: M
		readonly cancel: M
	},
): View.Content<M> =>
	h.section.attrs({ "aria-label": recipe.name, ...sx(styles.gallery) }).children(
		RecipeSays(h, recipe),
		h.div.attrs(sx(styles.blanks)).children(
			recipe.blanks.map((blank) => {
				const picked = filled[blank.key] ?? ""
				return h.label
					.key(blank.key)
					.attrs(sx(kit.label))
					.children(
						blank.label,
						Select(h)
							.attrs({ "aria-label": blank.label })
							.on("change", ({ value }) => on.fill(blank.key, value))
							.children(
								[["", "Pick one"] as const, ...choicesFor(blank, filled, names)].map(
									([value, words]) =>
										h.option
											.key(value)
											.attrs({ value, selected: value === picked ? "" : undefined })
											.children(words),
								),
							),
					)
			}),
		),
		// a blank with nothing to pick from would leave "Use this" off with no word why
		names.channel !== undefined &&
			recipe.blanks.some(
				(blank) => blank.of === "channel" && choicesFor(blank, filled, names).length === 0,
			)
			? h.p
					.attrs({ role: "status", ...sx(styles.nothing) })
					.children(
						"There are no channels yet. ",
						h.a.attrs({ href: chatHref(), ...sx(styles.link) }).children("Make one in Chat"),
						", then come back to pick it.",
					)
			: null,
		names.table !== undefined &&
			recipe.blanks.some(
				(blank) => blank.of === "table" && choicesFor(blank, filled, names).length === 0,
			)
			? h.p
					.attrs({ role: "status", ...sx(styles.nothing) })
					.children(
						"There are no tables yet. ",
						h.a.attrs({ href: docsHref(), ...sx(styles.link) }).children("Make one in Docs"),
						", then come back to pick it.",
					)
			: null,
		h.div.attrs(sx(styles.actions)).children(
			Button(h, { size: "sm" })
				.attrs({ disabled: blanksLeft(recipe, filled).length === 0 ? undefined : "" })
				.on("click", on.use)
				.children("Use this"),
			Button(h, { size: "sm", emphasis: "ghost" }).on("click", on.cancel).children("Cancel"),
		),
	)
