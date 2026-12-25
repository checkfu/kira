export const doorLabels = {
	"settings.door.reading": "Reading this workspace's address…",
	"settings.door.unread": "Couldn't read this workspace's address. Reload the page to try again.",
	"settings.door.unknown":
		"This workspace hasn't said where AI apps connect. Ask whoever set it up for the address.",
	"settings.door.localPrinted":
		'This kira runs on this machine. "bun run dev" printed a line with app and door: the door address in it is where AI apps connect.',
	"settings.door.localSets":
		'Set KIRA_DOOR_URL to that address and start "bun run dev" again, and this page shows it from then on.',
} as const
