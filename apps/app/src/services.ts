import { SecureRandom } from "effect/crypto"
import { Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { BotChatFiles, HoldForNewChat, SendToBot, WatchBrowser } from "./bots/Chat.ts"
import { CodeAsks, CodeCommands, CodeHostSettings, CodeModels } from "./CodeRun.ts"
import { KiraLayer } from "./Kira.ts"
import { PointAt, Presence, Pulses } from "./PulseLine.ts"
import { GetDoor } from "./settings/Door.ts"
import { filePickerLayer } from "./ui/uicontext/components/FilePicker.core.ts"

/**
 * Every service the app's screens ask for, as the browser provides them. `app.run` takes exactly
 * these: a screen that asks for one more does not compile until it is here.
 */
export const Services = Layer.mergeAll(
	KiraLayer,
	GetDoor.layer,
	// a browser has no system pickers: files come by a drop, a paste or the browser's own file
	// field, and a pick asked for anyway is answered "unavailable" rather than left unanswered
	filePickerLayer({}),
	// the pulse comes over the browser's socket, asked of the board while the socket is down
	Pulses.layer.pipe(Layer.provide(KiraLayer)),
	// who else has a record open, on the same socket
	Presence.layer,
	PointAt.layer.pipe(Layer.provide(Presence.layer)),
	// the models the agents' host can run; asked of the server, which answers none where no host is set up
	CodeModels.layer,
	CodeHostSettings.layer,
	CodeAsks.layer,
	// sending to a session, ending it, starting it again: from its page or a thread
	CodeCommands.pipe(Layer.provide(KiraLayer)),
	// what a person says to their bot in a chat, passed on to its run
	SendToBot.layer.pipe(Layer.provide(KiraLayer)),
	WatchBrowser.layer.pipe(Layer.provide(KiraLayer)),
	BotChatFiles.layer.pipe(Layer.provide(KiraLayer)),
	HoldForNewChat.layer.pipe(Layer.provide(KiraLayer), Layer.provide(SecureRandom.layerWebCrypto)),
).pipe(Layer.provideMerge(FetchHttpClient.layer))
