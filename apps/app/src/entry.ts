import "./ui/uicontext/app-setup/webmcp.ts"
import "@fontsource-variable/inter"
import "./base.css"
import { Effect, Layer } from "effect"
import { app } from "./app.ts"
import { Services } from "./services.ts"

const root = document.querySelector("#app")
if (root === null) {
	throw new Error("index.html has no #app to mount the app into.")
}
Layer.launch(app.layer(root).pipe(Layer.provide(Services))).pipe(Effect.runFork)
