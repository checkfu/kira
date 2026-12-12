import "./ui/uicontext/app-setup/webmcp.ts"
import "@fontsource-variable/inter"
import "./base.css"
import { app } from "./app.ts"
import { Services } from "./services.ts"

// `run` takes exactly what the pages and the shell ask for: a screen that needs a service
// `Services` lacks does not compile here.
app.run(Services)
