import { Acts, decode } from "./DoorSchemas.ts"
import type { Command } from "./DoorSchemas.ts"
import type { MachineAsk } from "./MachineActs.ts"

/** The door's commands that act on a person's own computer. */
type MachineCommand = Extract<Command, "MachineRead" | "MachineWrite" | "MachineRun">

export const isMachineCommand = (command: Command): command is MachineCommand =>
	command === "MachineRead" || command === "MachineWrite" || command === "MachineRun"

/** What a command's words ask a computer for. */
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
