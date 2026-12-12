import "./ui/uicontext/app-setup/webmcp.ts"
import "@fontsource-variable/inter"
import "./base.css"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { app } from "./app.ts"
import { CodeModels, MachinesOnline, RefreshCode } from "./Code.ts"
import { KiraLayer } from "./Kira.ts"
import { GetDoor } from "./Settings.ts"

const Services = Layer.mergeAll(
	KiraLayer,
	GetDoor.layer,
	RefreshCode.layer,
	CodeModels.layer,
	MachinesOnline.layer,
).pipe(Layer.provideMerge(FetchHttpClient.layer))

const root = document.querySelector("#app")
if (root === null) {
	throw new Error("index.html has no #app to mount the app into.")
}
Layer.launch(app.layer(root).pipe(Layer.provide(Services))).pipe(Effect.runFork)
