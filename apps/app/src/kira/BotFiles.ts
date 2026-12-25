import { BotFileMade, BotFileOf } from "@kira/board/BotFile"
import { Effect, Schema } from "effect"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { saveFile } from "../Download.ts"
import { Failure, held, together, withClient } from "./Client.ts"

// Bots as files: one's own, saved to bring into another workspace.

/** Saves one of the caller's bots, or a group of them, as a file. Answers with what is not in it. */
export class TakeBotFile extends AppCommand.Service<TakeBotFile>()("kira/TakeBotFile", {
	args: {
		of: BotFileOf,
		/** the file's name */
		name: Schema.String,
	},
	success: BotFileMade,
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ of, name }) =>
					UiRpc.wrap(
						Effect.tap(client.BotFileGet({ of }), ({ file }) =>
							saveFile(name, "application/json", `${JSON.stringify(file, null, "\t")}\n`),
						),
					),
		),
	)
}

/** This file's services. */
export const BotFilesData = together(held(TakeBotFile))
