export const hostHookLabels = {
	"settings.hostHook.title": "Hear from the agent service at once",
	"settings.hostHook.reading": "Reading…",
	"settings.hostHook.off":
		"kira asks the agent service about each running session every minute. Press to have it tell kira the moment a session stops or asks for you.",
	"settings.hostHook.waiting":
		"Registered. kira hasn't heard from the agent service yet, so it still asks every minute.",
	"settings.hostHook.hearing":
		"The agent service tells kira as sessions move. kira asks only every five minutes, as a backup.",
	"settings.hostHook.missed":
		"A session moved and no call came, so kira asks every minute again until the agent service calls.",
	"settings.hostHook.local":
		"This workspace has no public address (a local stage), so the agent service has nowhere to call.",
	"settings.hostHook.start": "Hear at once",
	"settings.hostHook.registering": "Registering…",
	"settings.hostHook.stop": "Stop",
	"settings.hostHook.lacks": "What this agent service can't do yet",
	"settings.hostHook.lacksUntil": "This works once the agent service is updated.",
} as const
