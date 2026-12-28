import { isServerName, BotProgramRuns } from "@kira/board/ToolServers"
import { Schema } from "effect"
import type { Html } from "effect/ui/html"
import { FormField, Input, Textarea } from "./ui/uicontext/components/FormControls.ts"

// A program of a person's machine, as a form asks for one: what a project gives its sessions
// (ProjectTools.ts) and what a person gives a bot of theirs (bots/Programs.ts). A secret is never asked
// for, only the name of the variable that holds it there.

/** What such a form holds as it is typed. */
export const TypedProgram = Schema.Struct({
	name: Schema.String,
	command: Schema.String,
	args: Schema.String,
	values: Schema.String,
})
export type TypedProgram = typeof TypedProgram.Type

export const linesOf = (text: string): ReadonlyArray<string> =>
	text.split("\n").flatMap((line) => (line.trim() === "" ? [] : [line.trim()]))

const validCommand = Schema.is(BotProgramRuns.fields.command)
const validArgs = Schema.is(BotProgramRuns.fields.args)
const validVariables = Schema.is(BotProgramRuns.fields.values)

/** The program typed, or what is wrong with it, in words. */
export const programFrom = (typed: TypedProgram): typeof BotProgramRuns.Type | string => {
	const program = {
		name: typed.name.trim(),
		command: typed.command.trim(),
		args: linesOf(typed.args),
		values: linesOf(typed.values).map((line) => {
			const at = line.indexOf("=")
			return at < 0
				? { name: line, from: line }
				: { name: line.slice(0, at).trim(), from: line.slice(at + 1).trim() }
		}),
	}
	if (!isServerName(program.name)) {
		return "Use up to 40 lowercase letters, digits, hyphens or underscores. Start and end with a letter or digit. The name “kira” is reserved."
	}
	if (program.command === "") {
		return "Say which program to run."
	}
	if (!validCommand(program.command)) {
		return "Use at most 500 characters for the program, without tabs or line breaks."
	}
	if (!validArgs(program.args)) {
		return "Use at most 50 arguments, one per line, with up to 1,000 characters each and no tabs."
	}
	return validVariables(program.values)
		? program
		: "Name one variable on each line, like DATABASE_URL, or DATABASE_URL=SHOP_DB to read it from another. Never the secret itself."
}

/** The fields for one. */
export const programFields = <M, T extends TypedProgram>(
	h: Html.H<M>,
	typed: T,
	changed: (typed: T) => M,
	saving = false,
) => [
	FormField(h, { id: "tool-name", label: "Name" }, (attrs) =>
		Input(h)
			.attrs({
				...attrs,
				disabled: saving ? "" : undefined,
				placeholder: "database",
				autocomplete: "off",
				spellcheck: "false",
			})
			.value(typed.name)
			.on("input", ({ value }) => changed({ ...typed, name: value })),
	),
	FormField(h, { id: "tool-command", label: "Program" }, (attrs) =>
		Input(h)
			.attrs({
				...attrs,
				disabled: saving ? "" : undefined,
				placeholder: "npx",
				autocomplete: "off",
				spellcheck: "false",
			})
			.value(typed.command)
			.on("input", ({ value }) => changed({ ...typed, command: value })),
	),
	FormField(h, { id: "tool-args", label: "Arguments", description: "One on each line." }, (attrs) =>
		Textarea(h)
			.attrs({ ...attrs, disabled: saving ? "" : undefined, rows: "3", spellcheck: "false" })
			.value(typed.args)
			.on("input", ({ value }) => changed({ ...typed, args: value })),
	),
	FormField(
		h,
		{
			id: "tool-values",
			label: "Variables",
			description:
				"One name on each line, or NAME=OTHER to read it from another variable of the machine. Never write the secret here.",
		},
		(attrs) =>
			Textarea(h)
				.attrs({
					...attrs,
					disabled: saving ? "" : undefined,
					rows: "2",
					spellcheck: "false",
					placeholder: "DATABASE_URL",
				})
				.value(typed.values)
				.on("input", ({ value }) => changed({ ...typed, values: value })),
	),
]
