import type { Layer } from "effect"
import "./ui/uicontext/app-setup/webmcp.ts"
import "@fontsource-variable/inter"
import "./inter.css"
// a whiteboard's three: Hand-drawn, Normal and Code. A browser fetches a file only once words use it
import "@fontsource/comic-neue"
import "@fontsource-variable/nunito"
import "@fontsource/comic-mono"
import "./base.css"
import { app } from "./app.ts"
import { Services } from "./services.ts"

// index.html's placeholder (the background and the name, shown while this file loads) goes as
// the app starts: mounting adds to #app, it does not empty it
document.querySelector("#app > .boot")?.remove()

// `run` takes exactly what the pages and the shell ask for: a screen that needs a service
// `Services` lacks does not compile here.
app.run(Services)
type Wanted = Parameters<typeof app.run>[0] extends Layer.Layer<infer N> ? N : never
type Given = typeof Services extends Layer.Layer<infer N> ? N : never
export const missing: { readonly want: Exclude<Wanted, Given> } = { want: 0 }
