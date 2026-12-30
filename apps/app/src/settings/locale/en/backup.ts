export const backupLabels = {
	"settings.backup.title": "Backup",
	"settings.backup.lede":
		"Your personal backup excludes direct conversations you’re not part of and other people’s chats with bots. What was said in coding sessions and in your chats with bots is in it. Uploaded files are not in it. Keep the file somewhere safe. The whole workspace is also backed up every day, for whoever deploys it to recover from.",
	"settings.backup.download": "Download a backup",
	"settings.backup.docs": "Download all docs",
	"settings.backup.docsHint": "As Markdown, in folders as they are here, with the files they name.",
	"settings.backup.export": "Export workspace",
	"settings.backup.exportHint":
		"What you can read here, for other tools: docs and channels as Markdown, tables and issues as CSV, and the files they name.",
	"settings.backup.exportButton": "Export",
	"settings.backup.daily": "Last daily backup",
	"settings.backup.none": "None yet",
	"settings.backup.last": "{when}, {size}",
	"settings.backup.second": "Second backup copy",
	"settings.backup.unknown": "Copy status is unknown for this backup.",
	"settings.backup.unconfirmed": "No second copy has been confirmed.",
	"settings.backup.copied": "The latest backup was copied to the second bucket.",
	"settings.backup.behind":
		"The latest backup’s second copy is unconfirmed. The last confirmed copy was for the backup from {when}.",
	"settings.backup.waiting": "Pending file checks",
	"settings.backup.waitingHint":
		"{count} pending. kira checks new uploads and retries failed checks.",
	"settings.backup.missing": "Missing files",
	"settings.backup.missingHint":
		"{count} of the uploaded files can’t be found: tell whoever runs this workspace.",
	"settings.backup.database": "Database",
	"settings.backup.size": "{size} of {most}",
	"settings.backup.sizeFull":
		"{size} of {most}. When it is full, nothing more can be saved: tell whoever runs this workspace.",
} as const
