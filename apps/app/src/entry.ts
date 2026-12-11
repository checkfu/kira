import "./ui/uicontext/app-setup/webmcp.ts"
import "@fontsource-variable/inter"
import "./base.css"
import * as Domain from "@alchemy.run/domain"
import { WorkspaceApi } from "@kira/domain/WorkspaceApi.api"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import * as Socket from "effect/socket/Socket"
import { app } from "./app.ts"
import { CodeModels } from "./Code.ts"
import { GetMe, Kira, RefreshTasks } from "./Kira.ts"
import { GetDoor } from "./Settings.ts"

const Connection = WorkspaceApi.layerClient.pipe(
	Layer.provide(Domain.protocolWebSocket(`${location.origin}/api`)),
	Layer.provide(Socket.layerWebSocketConstructorGlobal),
)

const Services = Layer.mergeAll(
	Kira.layer,
	GetMe.layer,
	GetDoor.layer,
	CodeModels.layer,
	RefreshTasks.layer,
).pipe(
	Layer.provide(Connection),
	// Merged too: the pulse subscription asks for the pulse while its socket is down.
	Layer.provideMerge(FetchHttpClient.layer),
)

const root = document.querySelector("#app")
if (root === null) {
	throw new Error("index.html has no #app to mount the app into.")
}
Layer.launch(app.layer(root).pipe(Layer.provide(Services))).pipe(Effect.runFork)
