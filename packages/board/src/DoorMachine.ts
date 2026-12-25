import { cardOf, runWritten, unseenWritten } from "./Approvals.ts"
import type { Board } from "./Board.ts"
import { linesOf } from "./ApprovalWords.ts"
import { Acts, decode } from "./DoorSchemas.ts"
import type { Command, DoorCall } from "./DoorSchemas.ts"
import type { MachineAsk } from "./MachineActs.ts"

// A bot's reads, writes and commands in the folders its person gave it on their own computer
// (MachineActs.ts): what each command asks for, and the card its person says yes on.

type MachineCommand = Extract<Command, "MachineRead" | "MachineWrite" | "MachineRun">
export const isMachineCommand = (command: Command): command is MachineCommand =>
	command === "MachineRead" || command === "MachineWrite" || command === "MachineRun"

/** What a command's input asks a computer for. */
export const machineAsked = (command: MachineCommand, input: unknown): MachineAsk => {
	switch (command) {
		case "MachineRead": {
			const { folder, machine, path, from } = decode(Acts.MachineRead.input, input)
			return { folder, machine, act: { _tag: "Read", path: path ?? "", from: from ?? 1 } }
		}
		case "MachineWrite": {
			const { folder, machine, path, text } = decode(Acts.MachineWrite.input, input)
			return { folder, machine, act: { _tag: "Write", path, text } }
		}
		case "MachineRun": {
			const { folder, machine, command: line } = decode(Acts.MachineRun.input, input)
			return { folder, machine, act: { _tag: "Run", command: line } }
		}
	}
}

/** A path as it is, whole: a card draws spaces as one, and two files may differ in nothing else. */
const exactly = (path: string): string =>
	unseenWritten(path).replaceAll(/^\s+|\s+$|\s{2,}|[^\S ]/gu, (spaces) =>
		[...spaces]
			.map(
				(each) => `⟨U+${(each.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}⟩`,
			)
			.join(""),
	)

/** Where an act is, as its card says it. */
const folderField = ({ folder, machine }: { readonly folder: string; readonly machine: string }) =>
	["Folder", `${folder} on ${machine}`] as const

/** What a card says of an act and its held input does not: its folder is held by its ids. */
export const machineRests = (
	board: Pick<Board, "machineActs">,
	command: MachineCommand,
	input: unknown,
	actor: DoorCall["actor"],
): ReadonlyArray<string> =>
	linesOf(cardOf([folderField(board.machineActs.where(machineAsked(command, input), actor))])).head

/** A question to a bot's person: the command's input as it will run, what it asks to do, and the card's words. */
interface MachineHeld {
	readonly input: string
	readonly does: string
	readonly shown: string
}

/** What its person is asked first; undefined where they said they need not be, or it was asked for already. */
export const machineHeld = (
	board: Pick<Board, "machineActs">,
	command: MachineCommand,
	input: unknown,
	{ actor }: Pick<DoorCall, "actor">,
	key: string,
): MachineHeld | undefined => {
	const asked = machineAsked(command, input)
	if (board.machineActs.has(key, asked)) {
		return undefined
	}
	const plan = board.machineActs.plan(asked, actor)
	if (!plan.asks) {
		return undefined
	}
	const { act } = asked
	const { folder, machineId, project } = plan
	const where = folderField(plan)
	// where it is by id: a machine may have another name by the time they answer
	const at = { folder: project, machine: machineId }
	switch (act._tag) {
		case "Read":
			return {
				input: JSON.stringify({ ...at, path: act.path, from: act.from }),
				does: `read in ${folder} on your computer`,
				shown: cardOf([
					where,
					["File", act.path === "" ? "the list of its files" : exactly(act.path)],
					["From line", act.from === 1 ? null : String(act.from)],
				]),
			}
		case "Write":
			return {
				input: JSON.stringify({ ...at, path: act.path, text: act.text }),
				does: `write a file in ${folder} on your computer`,
				shown: cardOf([where, ["File", exactly(act.path)]], runWritten(act.text)),
			}
		case "Run":
			return {
				input: JSON.stringify({ ...at, command: act.command }),
				does: `run a command in ${folder} on your computer`,
				shown: cardOf([where], runWritten(act.command)),
			}
	}
}
