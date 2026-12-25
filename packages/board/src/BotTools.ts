import { Schema } from "effect"

/**
 * What a bot that lives in kira has beside kira itself and the apps connected to it, each of which its
 * person can turn off:
 * - "web": searching the web and reading its pages;
 * - "browser": a browser it drives;
 * - "computer": running commands and programs, and writing files. Reading files stays: its skills, its
 *   saved files and what is attached for it are files;
 * - "pictures": asking for pictures, which the workspace's own key pays for. Without that key no bot
 *   makes any, whatever is turned on (BotPictures.ts).
 */
export const BotTool = Schema.Literals(["web", "browser", "computer", "pictures"])
export type BotTool = typeof BotTool.Type

/** The ones turned off, each once. */
export const ToolsOff = Schema.Array(BotTool).check(
	Schema.makeFilter((tools) => new Set(tools).size === tools.length || "Each tool is listed once"),
)
export type ToolsOff = typeof ToolsOff.Type

/** One of them turned on or off, as its person's switch says: the others stay as they are. */
export const ToolSwitch = Schema.Struct({ tool: BotTool, on: Schema.Boolean })
/** What is off once these are switched. */
export const switched = (
	off: ToolsOff,
	switches: ReadonlyArray<typeof ToolSwitch.Type>,
): ToolsOff => {
	const now = new Set(off)
	for (const { tool, on } of switches) {
		if (on) {
			now.delete(tool)
		} else {
			now.add(tool)
		}
	}
	return [...now]
}

const ToolsOffJson = Schema.fromJsonString(ToolsOff)
/** They as a bot's row keeps them, in one spelling. */
export const toolsOffText = (tools: ToolsOff): string =>
	JSON.stringify(BotTool.literals.filter((each) => tools.includes(each)))
/** The same read back; a row that can't be read says all are off, which gives a bot no more than it was. */
export const toolsOffOf = (text: string): ToolsOff => {
	const read = Schema.decodeOption(ToolsOffJson)(text)
	return read._tag === "Some" ? read.value : BotTool.literals
}
/** The field of a bot's record that holds them. */
export const ToolsOffText = Schema.String.check(
	Schema.makeFilter((text: string) => Schema.decodeOption(ToolsOffJson)(text)._tag === "Some"),
)
