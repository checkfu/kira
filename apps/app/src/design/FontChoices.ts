import { searchFold } from "@kira/board/SearchTerms"
import type { ChoicePickerItem } from "../ui/uicontext/components/ChoicePicker.core.ts"
import { fontStack } from "./Fonts.ts"

// What a font menu offers for what is typed in it: the design's own fonts, those every computer
// has, Google's, and those on this computer, in that order, each saying where it is from.

/**
 * The fonts a text layer may pick: stacks every browser can draw without fetching anything,
 * so what is drawn here is what an export shows. Inter is the app's own.
 */
export const FONTS = [
	"Inter, system-ui, sans-serif",
	"system-ui, sans-serif",
	"ui-sans-serif, Helvetica, Arial, sans-serif",
	"ui-serif, Georgia, serif",
	"ui-rounded, system-ui, sans-serif",
	"ui-monospace, Menlo, monospace",
	"Georgia, serif",
	'"Times New Roman", serif',
	'"Courier New", monospace',
] as const

/** What a generic family is called on screen: CSS's own names say nothing to a designer. */
const PLAIN = new Map([
	["system-ui", "System"],
	["ui-sans-serif", "System sans"],
	["ui-serif", "System serif"],
	["ui-rounded", "System rounded"],
	["ui-monospace", "System mono"],
])

/** What a font is called: the first its stack names. */
export const fontName = (stack: string): string => {
	const [first = ""] = stack.split(",")
	const family = first.trim().replaceAll(/^["']|["']$/gu, "")
	return PLAIN.get(family) ?? family
}

/** How many of Google's, and of this computer's, are drawn at once: typing finds the rest. */
const SHOWN = 30

/** Asks the browser for this computer's fonts; in a menu where they are not listed yet. */
const ASK_COMPUTER = "computer:"

/** A choice's value: where the font is from, then what names it there. */
const valued = (from: "stack" | "google" | "computer", name: string) => `${from}:${name}`

type FontChoice =
	| { readonly _tag: "Stack"; readonly stack: string }
	| { readonly _tag: "Google"; readonly family: string }
	| { readonly _tag: "Computer"; readonly family: string }
	| { readonly _tag: "AskComputer" }

/** What a choice is, read back from its value. */
export const choiceOf = (value: string): FontChoice => {
	const at = value.indexOf(":")
	const name = value.slice(at + 1)
	switch (value.slice(0, at)) {
		case "google":
			return { _tag: "Google", family: name }
		case "computer":
			return name === "" ? { _tag: "AskComputer" } : { _tag: "Computer", family: name }
		default:
			return { _tag: "Stack", stack: name }
	}
}

export const fontChoices = (options: {
	readonly query: string
	/** the stack the text has now */
	readonly now: string
	/** the families the design carries */
	readonly carried: ReadonlyArray<string>
	readonly google: ReadonlyArray<string>
	/** this computer's, once the browser has told them; null where it can't, or hasn't been asked */
	readonly computer: ReadonlyArray<string> | null
	/** whether the browser can be asked for this computer's */
	readonly asks: boolean
}): ReadonlyArray<ChoicePickerItem> => {
	const typed = searchFold(options.query.trim())
	const matches = (name: string) => searchFold(name).includes(typed)
	const has = new Set(options.carried.map((family) => family.toLowerCase()))
	const apart = (family: string) => !has.has(family.toLowerCase()) && matches(family)
	const stacks = [
		...options.carried.map((family) => ({ stack: fontStack(family), hint: "In this design" })),
		...FONTS.flatMap((stack) =>
			has.has(fontName(stack).toLowerCase()) ? [] : [{ stack, hint: "" }],
		),
	]
	// a font written some other way stays a choice, so opening the menu does not lose it unseen
	const other =
		options.now === "" || stacks.some(({ stack }) => stack === options.now)
			? []
			: [{ stack: options.now, hint: "Now" }]
	return [
		...[...other, ...stacks].flatMap(({ stack, hint }) =>
			matches(fontName(stack))
				? [
						{
							value: valued("stack", stack),
							label: fontName(stack),
							hint,
							checked: stack === options.now,
						},
					]
				: [],
		),
		...options.google
			.filter(apart)
			.slice(0, SHOWN)
			.map((family) => ({ value: valued("google", family), label: family, hint: "Google" })),
		...(options.computer ?? [])
			.filter(apart)
			.slice(0, SHOWN)
			.map((family) => ({
				value: valued("computer", family),
				label: family,
				hint: "This computer",
			})),
		...(options.asks && options.computer === null
			? [{ value: ASK_COMPUTER, label: "Show fonts on this computer…" }]
			: []),
	]
}
