export const githubLabels = {
	"settings.github.title": "GitHub",
	"settings.github.lede":
		"Pull requests and their checks show on the issues and sessions they belong to.",
	"settings.github.what": "the GitHub connection",
	"settings.github.makes":
		"kira makes an app of this workspace's own on GitHub, and nobody else's service is in between. GitHub shows you what it may do before it is made, then asks which repositories it is for.",
	"settings.github.organization": "Organization",
	"settings.github.organizationHint":
		"Whose repositories it is for. Leave it empty for your own account.",
	"settings.github.badOrganization": "That isn't an organization's name on GitHub.",
	"settings.github.connect": "Connect GitHub",
	"settings.github.leaving": "Going to GitHub…",
	"settings.github.notConnected": "Not connected.",
	"settings.github.connected":
		"Connected by {name}. Pull requests and their checks reach kira as they change.",
	"settings.github.lost":
		"GitHub no longer has this app, or this deployment can't open its key. Pull requests don't reach kira by it. Disconnect it here, then connect again.",
	"settings.github.noRepos": "It isn't on any repository yet. Choose them on GitHub.",
	"settings.github.choose": "Choose repositories",
	"settings.github.disconnect": "Disconnect",
	"settings.github.you": "You on GitHub",
	"settings.github.signInHint":
		"Sign in as yourself, so what you write on a pull request from kira is posted under your name and never the app's.",
	"settings.github.signedIn":
		"Signed in as {name}. What you write on a pull request from kira is posted under this name.",
	"settings.github.signIn": "Sign in",
	"settings.github.signOut": "Sign out",
	"settings.github.used": "A project is on it.",
	"settings.github.unused":
		"No project is on it, so its pull requests aren't kept. Give a project this repository.",
	"settings.github.byHand":
		"Webhooks set up by hand with the deployment's own secret are heard as well.",
	"settings.github.forget": "Disconnect GitHub?",
	"settings.github.forgetHint":
		"kira deletes the app's key and everyone's own sign-in, and stops hearing from its repositories. A key to its repository that a project already has can work for up to an hour more. Pull requests kira knows stay as they are. The app itself stays on GitHub until its owner deletes it there.",
} as const
