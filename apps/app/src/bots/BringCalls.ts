import { BotFile, BotFileLooked, BotsBrought, readBotFile } from "@kira/board/BotFile"
import { Effect, Layer, Schema } from "effect"
import { HtmlFiles } from "effect/ui/html"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { withClient } from "../kira/Client.ts"
import { HostedBots } from "../kira/HostedBots.ts"
import { failureText } from "../kira/Selectors.ts"
import { SkillsOf } from "../kira/Skills.ts"
import { BotNames, Bots } from "../kira/Workspace.ts"
import { GroupsOf } from "./GroupCalls.ts"

// What bringing in a file of bots sends: the file read and looked at first, and made only on a yes.

/** Larger than any file kira writes, with room for how another program lays its JSON out. */
const BYTES_MOST = 2 * 1024 * 1024

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/** Reads a file a person picked, and asks what bringing it in would do. Nothing is made. */
export class LookAtBotFile extends AppCommand.Service<LookAtBotFile>()("kira/LookAtBotFile", {
	args: { file: Schema.instanceOf(File) },
	success: Schema.Struct({ file: BotFile, looked: BotFileLooked }),
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ file: picked }) =>
					Effect.gen(function* () {
						if (picked.size > BYTES_MOST) {
							return yield* Effect.fail("That file is too large to be one of bots.")
						}
						const text = yield* Effect.mapError(
							HtmlFiles.readAsText(picked),
							() => "That file couldn't be read.",
						)
						const read = readBotFile(text)
						if ("why" in read) {
							return yield* Effect.fail(read.why)
						}
						const looked = yield* Effect.mapError(
							UiRpc.wrap(client.BotFileLook({ file: read.file, zone: zone() })),
							failureText,
						)
						return { file: read.file, looked }
					}),
		),
	)
}

/** Makes a file's bots the caller's own. Sent again with the same `time`, they are the same bots. */
export class BringBots extends AppCommand.Service<BringBots>()("kira/BringBots", {
	args: { file: BotFile, time: Schema.Int },
	success: BotsBrought,
	error: Schema.String,
	invalidates: () => [HostedBots, Bots, BotNames, SkillsOf, GroupsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ file, time }) =>
					Effect.mapError(
						UiRpc.wrap(client.BotFileBring({ file, time, zone: zone() })),
						failureText,
					),
		),
	)
}

export const BringLayers = Layer.merge(LookAtBotFile.layer, BringBots.layer)
