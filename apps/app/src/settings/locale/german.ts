import type { appearanceLabels } from "./en/appearance.ts"
import type { backupLabels } from "./en/backup.ts"
import type { doorLabels } from "./en/door.ts"
import type { generalLabels } from "./en/general.ts"
import type { githubLabels } from "./en/github.ts"
import type { hostHookLabels } from "./en/hostHook.ts"
import type { importLabels } from "./en/import.ts"
import type { labelsLabels } from "./en/labels.ts"
import type { mcpLabels } from "./en/mcp.ts"
import type { mcpClientsLabels } from "./en/mcpClients.ts"
import type { membersLabels } from "./en/members.ts"
import type { menuLabels } from "./en/menu.ts"
import type { modelsLabels } from "./en/models.ts"
import type { notificationsLabels } from "./en/notifications.ts"
import type { ownColorsLabels } from "./en/ownColors.ts"
import type { profileLabels } from "./en/profile.ts"
import type { publicLinksLabels } from "./en/publicLinks.ts"
import type { scriptKeysLabels } from "./en/scriptKeys.ts"
import type { sharedLabels } from "./en/shared.ts"
import type { skillLabels } from "./en/skill.ts"

// kira's words in German: Settings, which is all that has tables so far. Written by an agent and read by
// no one fluent yet. The types ask for every key the English has; German.test.ts, for its placeholders.

type English = typeof appearanceLabels &
	typeof backupLabels &
	typeof doorLabels &
	typeof generalLabels &
	typeof githubLabels &
	typeof hostHookLabels &
	typeof importLabels &
	typeof labelsLabels &
	typeof mcpLabels &
	typeof mcpClientsLabels &
	typeof membersLabels &
	typeof menuLabels &
	typeof modelsLabels &
	typeof notificationsLabels &
	typeof ownColorsLabels &
	typeof profileLabels &
	typeof publicLinksLabels &
	typeof scriptKeysLabels &
	typeof sharedLabels &
	typeof skillLabels

export const german = {
	"settings.appearance.title": "Darstellung",
	"settings.appearance.lede": "Wie kira für dich aussieht.",
	"settings.appearance.theme": "Farbschema",
	"settings.appearance.themeHint":
		"Hell oder dunkel auf diesem Gerät, oder deine eigenen Farben auf allen",
	"settings.appearance.system": "System",
	"settings.appearance.light": "Hell",
	"settings.appearance.dark": "Dunkel",
	"settings.appearance.own": "Eigenes",
	"settings.appearance.language": "Sprache",
	"settings.appearance.languageHint":
		"Bisher nur in den Einstellungen. Alles andere in kira ist noch auf Englisch.",
	"settings.backup.title": "Sicherung",
	"settings.backup.lede":
		"Deine persönliche Sicherung enthält keine Direktnachrichten, an denen du nicht beteiligt bist, und keine Chats anderer mit Bots. Was in Coding-Sitzungen und in deinen Chats mit Bots gesagt wurde, ist enthalten. Hochgeladene Dateien bleiben in R2. Bewahre die Datei sicher auf. Der ganze Workspace wird außerdem jeden Tag gesichert, damit ihn wiederherstellen kann, wer ihn betreibt.",
	"settings.backup.download": "Sicherung herunterladen",
	"settings.backup.docs": "Alle Dokumente herunterladen",
	"settings.backup.docsHint":
		"Als Markdown, in denselben Ordnern wie hier, mit den Dateien, die darin vorkommen.",
	"settings.backup.export": "Workspace exportieren",
	"settings.backup.exportHint":
		"Was du hier lesen kannst, für andere Werkzeuge: Dokumente und Kanäle als Markdown, Tabellen und Issues als CSV, dazu die Dateien, die darin vorkommen.",
	"settings.backup.exportButton": "Exportieren",
	"settings.backup.daily": "Letzte tägliche Sicherung",
	"settings.backup.none": "Noch keine",
	"settings.backup.last": "{when}, {size}",
	"settings.backup.missing": "Fehlende Dateien",
	"settings.backup.missingHint":
		"{count} der hochgeladenen Dateien sind nicht auffindbar. Sag es der Person, die diesen Workspace betreibt.",
	"settings.backup.database": "Datenbank",
	"settings.backup.size": "{size} von {most}",
	"settings.backup.sizeFull":
		"{size} von {most}. Ist sie voll, kann nichts mehr gespeichert werden. Sag es der Person, die diesen Workspace betreibt.",
	"settings.door.reading": "Die Adresse dieses Workspace wird gelesen…",
	"settings.door.unread":
		"Die Adresse dieses Workspace konnte nicht gelesen werden. Lade die Seite neu, um es noch einmal zu versuchen.",
	"settings.door.unknown":
		"Dieser Workspace hat nicht angegeben, wo sich KI-Apps verbinden. Frag die Person, die ihn eingerichtet hat, nach der Adresse.",
	"settings.door.localPrinted":
		"Dieses kira läuft auf diesem Rechner. „bun run dev“ hat eine Zeile mit app und door ausgegeben: Mit der door-Adresse darin verbinden sich KI-Apps.",
	"settings.door.localSets":
		"Setze KIRA_DOOR_URL auf diese Adresse und starte „bun run dev“ neu. Danach zeigt diese Seite sie an.",
	"settings.general.title": "Allgemein",
	"settings.general.lede": "Der Workspace, in dem hier alle arbeiten.",
	"settings.general.prefix": "Issue-Präfix",
	"settings.general.before": "Steht vor der Nummer jedes Issues, wie in {key}.",
	"settings.general.next": "Das nächste Issue heißt {key}.",
	"settings.general.renames":
		"Eine Änderung benennt alle Issues um. Links mit einem alten Präfix funktionieren weiter.",
	"settings.general.renamesFrom":
		"Eine Änderung benennt alle Issues um. Links mit {prefixes} funktionieren weiter.",
	"settings.general.pause": "Automatisierungen anhalten",
	"settings.general.pauses":
		"Nichts startet, laufende Läufe werden beendet, und eingereihte Läufe warten. Keine Automatisierung wird ausgeschaltet.",
	"settings.general.pausedByYou":
		"Von dir angehalten. Eingereihte Läufe warten, bis dies ausgeschaltet wird.",
	"settings.general.pausedBy":
		"Von {name} angehalten. Eingereihte Läufe warten, bis dies ausgeschaltet wird.",
	"settings.general.stopped": "Beendet: {runs}.",
	"settings.github.title": "GitHub",
	"settings.github.lede":
		"Pull Requests und ihre Prüfungen erscheinen bei den Issues und Sitzungen, zu denen sie gehören.",
	"settings.github.what": "die GitHub-Verbindung",
	"settings.github.makes":
		"kira legt auf GitHub eine App nur für diesen Workspace an, ohne einen fremden Dienst dazwischen. GitHub zeigt dir vorher, was sie darf, und fragt dann, für welche Repositorys sie gilt.",
	"settings.github.organization": "Organisation",
	"settings.github.organizationHint":
		"Wessen Repositorys gemeint sind. Lass das Feld für dein eigenes Konto leer.",
	"settings.github.badOrganization": "So heißt keine Organisation auf GitHub.",
	"settings.github.connect": "GitHub verbinden",
	"settings.github.leaving": "Weiter zu GitHub…",
	"settings.github.notConnected": "Nicht verbunden.",
	"settings.github.connected":
		"Verbunden von {name}. Pull Requests und ihre Prüfungen kommen bei kira an, sobald sie sich ändern.",
	"settings.github.lost":
		"GitHub kennt diese App nicht mehr, oder diese Installation kann ihren Schlüssel nicht öffnen. Pull Requests erreichen kira so nicht. Trenne sie hier und verbinde sie dann neu.",
	"settings.github.noRepos": "Sie gilt noch für kein Repository. Wähle auf GitHub welche aus.",
	"settings.github.choose": "Repositorys auswählen",
	"settings.github.disconnect": "Trennen",
	"settings.github.you": "Du auf GitHub",
	"settings.github.signInHint":
		"Melde dich selbst an, damit unter deinem Namen erscheint, was du aus kira zu einem Pull Request schreibst, und nie unter dem der App.",
	"settings.github.signedIn":
		"Angemeldet als {name}. Was du aus kira zu einem Pull Request schreibst, erscheint unter diesem Namen.",
	"settings.github.signIn": "Anmelden",
	"settings.github.signOut": "Abmelden",
	"settings.github.used": "Ein Projekt nutzt es.",
	"settings.github.unused":
		"Kein Projekt nutzt es, deshalb werden seine Pull Requests nicht gespeichert. Gib einem Projekt dieses Repository.",
	"settings.github.byHand":
		"Von Hand eingerichtete Webhooks mit dem eigenen Geheimnis der Installation kommen ebenfalls an.",
	"settings.github.forget": "GitHub trennen?",
	"settings.github.forgetHint":
		"kira löscht den Schlüssel der App und die Anmeldungen aller und hört nichts mehr von ihren Repositorys. Bekannte Pull Requests bleiben, wie sie sind. Die App selbst bleibt auf GitHub, bis die Person, der sie gehört, sie dort löscht.",
	"settings.hostHook.title": "Sofort vom Agentendienst hören",
	"settings.hostHook.reading": "Wird gelesen…",
	"settings.hostHook.off":
		"kira fragt den Agentendienst jede Minute nach jeder laufenden Sitzung. Schalte dies ein, und er meldet kira sofort, wenn eine Sitzung endet oder dich braucht.",
	"settings.hostHook.waiting":
		"Registriert. kira hat noch nichts vom Agentendienst gehört und fragt deshalb weiter jede Minute.",
	"settings.hostHook.hearing":
		"Der Agentendienst meldet kira, wenn sich bei Sitzungen etwas tut. kira fragt zur Sicherheit nur noch alle fünf Minuten.",
	"settings.hostHook.missed":
		"Bei einer Sitzung hat sich etwas getan, ohne dass eine Meldung kam. kira fragt deshalb wieder jede Minute, bis sich der Agentendienst meldet.",
	"settings.hostHook.local":
		"Dieser Workspace hat keine öffentliche Adresse (er läuft lokal), deshalb kann der Agentendienst ihn nicht erreichen.",
	"settings.hostHook.start": "Sofort hören",
	"settings.hostHook.registering": "Wird registriert…",
	"settings.hostHook.stop": "Beenden",
	"settings.hostHook.lacks": "Was dieser Agentendienst noch nicht kann",
	"settings.hostHook.lacksUntil": "Das geht, sobald der Agentendienst aktualisiert ist.",
	"settings.import.title": "Importieren",
	"settings.import.lede":
		"Hol deine Arbeit aus einem anderen Tracker oder aus einem Export von Dokumenten oder Chats herüber.",
	"settings.labels.title": "Labels",
	"settings.labels.lede":
		"Die Labels, die Issues tragen können. Ein neuer Name oder eine neue Farbe erscheint bei jedem Issue mit dem Label. Ein archiviertes Label bleibt an seinen Issues, steht aber nicht mehr zur Auswahl.",
	"settings.labels.what": "die Labels",
	"settings.labels.empty": "Noch keine Labels.",
	"settings.labels.new": "Neues Label",
	"settings.labels.newName": "Name des neuen Labels",
	"settings.labels.badName": "Der Name eines Labels hat 1 bis 40 Zeichen.",
	"settings.labels.rename": "{name} umbenennen",
	"settings.labels.color": "Farbe",
	"settings.labels.colorOf": "Farbe von {name}",
	"settings.labels.automate": "Issues mit {name} automatisieren",
	"settings.labels.archive": "Archivieren",
	"settings.labels.archiveNamed": "{name} archivieren",
	"settings.labels.restore": "Wiederherstellen",
	"settings.labels.restoreNamed": "{name} wiederherstellen",
	"settings.labels.withColor": "{name} ({color})",
	"settings.labels.withPlace": "{name} ({color}, {place} von {count})",
	"settings.mcp.title": "KI-App verbinden",
	"settings.mcp.lede":
		"Lass eine KI-App diesen Workspace in deinem Namen lesen und ändern. Sie meldet sich als du an. Alles, was sie tut, wird aufgezeichnet und lässt sich rückgängig machen.",
	"settings.mcp.connected": "Verbundene Apps",
	"settings.mcp.connectedLede":
		"Die als Bots verbundenen Apps. Hältst du eine an, werden ihre Aufrufe abgelehnt, während sie angemeldet bleibt. Trennst du sie, endet ihr Zugriff. Was ein Bot schreibt, dem du nicht vertraust, wird als von außen kommend gekennzeichnet.",
	"settings.mcpClients.url": "Server-URL",
	"settings.mcpClients.urlCopied": "Server-URL kopiert",
	"settings.mcpClients.once":
		"Jede App meldet sich beim ersten Verbinden in deinem Browser als du an. Wähle deine aus und füge die Adresse ein.",
	"settings.mcpClients.others": "Andere Apps",
	"settings.mcpClients.fewer": "Weniger Apps",
	"settings.mcpClients.copyFor": "Für {name} kopieren",
	"settings.mcpClients.copiedFor": "Einrichtung für {name} kopiert",
	"settings.mcpClients.claudeCode":
		"In einem Terminal ausführen. In Claude Code meldet dich /mcp an.",
	"settings.mcpClients.codex":
		"Beides in einem Terminal ausführen: Das erste fügt es hinzu, das zweite meldet dich an.",
	"settings.mcpClients.codexFileName": "Codex, Konfigurationsdatei",
	"settings.mcpClients.codexFile":
		"In ~/.codex/config.toml eintragen, dann codex mcp login kira ausführen.",
	"settings.mcpClients.cursor":
		"In ~/.cursor/mcp.json eintragen (oder für ein einzelnes Projekt in .cursor/mcp.json).",
	"settings.mcpClients.vsCode":
		"In einem Projekt in .vscode/mcp.json eintragen, oder für alle Projekte „MCP: Open User Configuration“ ausführen.",
	"settings.mcpClients.gemini":
		"In einem Terminal ausführen. In Gemini CLI meldet dich /mcp auth kira an.",
	"settings.mcpClients.claudeName": "Claude im Web und auf dem Desktop",
	"settings.mcpClients.claude": "Als eigenen Connector hinzufügen.",
	"settings.mcpClients.claudeSteps":
		"1. Öffne „Customize“, dann „Connectors“ (claude.ai/customize/connectors).\n2. Wähle „Add“, dann „Add custom connector“.\n3. Gib die Adresse {address} und den Namen kira ein, dann „Continue“.\n4. Behalte die Anmeldeeinstellungen, die Claude erkennt, dann „Add“.\n5. Wähle „Connect“ und melde dich an.",
	"settings.mcpClients.chatGpt": "Als eigenen MCP-Server hinzufügen.",
	"settings.mcpClients.chatGptSteps":
		"1. Öffne chatgpt.com/plugins, wähle das Pluszeichen, dann „Add custom MCP server“.\n2. Gib den Namen kira und unter „Connection“ die Server-URL {address} ein.\n3. Wähle OAuth zur Anmeldung, bestätige die Warnung, dann „Create as a plugin“.\n4. Installiere es und melde dich an, wenn du gefragt wirst.",
	"settings.mcpClients.anyName": "Jede andere App",
	"settings.mcpClients.any": "Alles, was einen entfernten MCP-Server über seine Adresse hinzufügt.",
	"settings.mcpClients.anySteps":
		"Adresse: {address}\nEs ist ein entfernter MCP-Server über Streamable HTTP mit Anmeldung über OAuth: Die App öffnet deinen Browser, damit du dich anmeldest.",
	"settings.mcpClients.localName": "Eine App, die nur lokale Programme startet",
	"settings.mcpClients.local":
		"In einem Klon von kira ausführen, wie es unter „Machines“ in „Code“ steht. Es meldet dich an und gibt dann den Befehl aus, den die App starten soll.",
	"settings.members.title": "Mitglieder",
	"settings.members.lede": "Lade Leute in diesen Workspace ein und sieh, wer dabei ist.",
	"settings.members.ledeLooking": "Wer in diesem Workspace ist und welche Rolle jede Person hat.",
	"settings.members.what": "die Mitglieder",
	"settings.members.empty": "Noch ist niemand beigetreten.",
	"settings.members.viewer": "Lesend",
	"settings.members.member": "Mitglied",
	"settings.members.admin": "Admin",
	"settings.members.owner": "Inhaber:in",
	"settings.members.roleOf": "Rolle von {name}",
	"settings.members.roles":
		"Wer nur liest, sieht alles und ändert nichts. Ein Mitglied erledigt alle anfallende Arbeit. Ein Admin verwaltet den Workspace.",
	"settings.members.whoNeeds":
		"Wer zu dem Cloudflare-Konto gehört, auf dem kira läuft, tritt ohne Einladung bei. Alle anderen brauchen eine.",
	"settings.members.onlyOwners":
		"Mitglieder können niemanden einladen oder entfernen, keine App für den Workspace verbinden, nichts importieren und nichts endgültig löschen. Mach unten jemanden zum Admin, um das zu teilen.",
	"settings.members.invite": "Einladen",
	"settings.members.inviteSomeone": "Jemanden einladen",
	"settings.members.email": "E-Mail-Adresse für die Einladung",
	"settings.members.inviteRole": "Rolle für die Einladung",
	"settings.members.already": "Diese Person ist bereits Mitglied.",
	"settings.members.invited": "Eingeladen",
	"settings.members.someone": "jemandem",
	"settings.members.invitedBy": "{role}, eingeladen von {name}",
	"settings.members.invitedByWhen": "{role}, eingeladen von {name} {when}",
	"settings.members.inviteNext":
		"kira verschickt keine E-Mails. Schick der Person die Adresse dieses Workspace. Sie tritt bei, indem sie sich dort innerhalb von 7 Tagen mit der eingeladenen E-Mail-Adresse anmeldet.",
	"settings.members.copy": "Einladungslink kopieren",
	"settings.members.copied": "Einladungslink kopiert",
	"settings.members.withdraw": "Zurückziehen",
	"settings.members.withdrawNamed": "Einladung für {email} zurückziehen",
	"settings.members.changes": "Was geändert wurde",
	"settings.members.changesNamed":
		"Was {name} am letzten Tag geändert hat, zum Durchsehen oder Zurücksetzen",
	"settings.members.you": "du",
	"settings.members.lower": "{name} nur noch lesen lassen?",
	"settings.members.lowerHint":
		"Die Person kann alles lesen und nichts ändern. Ihre Agenten und Rechner werden getrennt, ihre laufenden Coding-Sitzungen enden, und ihre Aufgaben, Beobachtungen und Automatisierungen gehen aus. Du wirst gebeten, die Automatisierungen zu übernehmen. Ihr zugewiesene Issues behält sie. Wird sie wieder Mitglied, verbindet sie alles selbst neu und schaltet es selbst wieder ein.",
	"settings.members.makeViewer": "Nur lesen lassen",
	"settings.members.remove": "Entfernen",
	"settings.members.removeNamed": "{name} entfernen",
	"settings.members.removeAsk": "Dieses Mitglied entfernen?",
	"settings.members.removeAskNamed": "{name} entfernen?",
	"settings.members.removeHint":
		"Die Bots der Person werden getrennt, ihre Issues sind niemandem mehr zugewiesen, ihre Projekte haben keine Leitung mehr, und ihre Einladungen werden zurückgezogen. Das Entfernen selbst lässt sich nicht rückgängig machen: Lade die Person neu ein, um sie zurückzuholen. Die Änderungen dabei stehen unter deinem Namen im Verlauf und lassen sich einzeln zurücksetzen.",
	"settings.members.stopsOne":
		"{title} läuft im Namen dieser Person und geht aus. Sie bleibt aus, bis jemand sie mit einem eigenen Bot übernimmt.",
	"settings.members.stops":
		"{count} Automatisierungen laufen im Namen dieser Person und gehen aus: {titles}. Jede bleibt aus, bis jemand sie mit einem eigenen Bot übernimmt.",
	"settings.members.heir": "Um Übernahme bitten",
	"settings.menu.title": "Einstellungen",
	"settings.menu.groupAccount": "Konto",
	"settings.menu.groupWorkspace": "Workspace",
	"settings.menu.groupBots": "Bots",
	"settings.menu.appearance": "Darstellung",
	"settings.menu.profile": "Profil",
	"settings.menu.notifications": "Mitteilungen",
	"settings.menu.workspace": "Allgemein",
	"settings.menu.members": "Mitglieder",
	"settings.menu.labels": "Labels",
	"settings.menu.github": "GitHub",
	"settings.menu.import": "Importieren",
	"settings.menu.backup": "Sicherung",
	"settings.menu.mcp": "KI-App verbinden",
	"settings.menu.models": "KI-Modelle",
	"settings.menu.close": "Einstellungen schließen",
	"settings.menu.closeKey": "Schließen (Esc)",
	"settings.menu.account": "Konto: {name}",
	"settings.models.title": "KI-Modelle",
	"settings.models.lede":
		"Schlüssel verwahrt der Agentendienst, nie kira. kira sieht einen Schlüssel nur, während es ihn speichert.",
	"settings.models.reading": "KI-Modelle werden geladen…",
	"settings.models.unread": "Die KI-Modelle konnten nicht geladen werden.",
	"settings.models.retry": "Noch einmal versuchen",
	"settings.models.connected": "Verbunden",
	"settings.models.set": "hinterlegt {by}",
	"settings.models.serviceKey": "Nutzt den eigenen Schlüssel des Agentendienstes",
	"settings.models.noKey": "Kein Schlüssel",
	"settings.models.fromKira": "Aus kira gespeichert",
	"settings.models.fromService": "Im Agentendienst hinzugefügt",
	"settings.models.key": "Schlüssel",
	"settings.models.keyOf": "{name}-Schlüssel",
	"settings.models.keptWhere":
		"kira behält nichts davon: Der Schlüssel geht an den Agentendienst, der ihn beim Speichern prüft.",
	"settings.models.whereFrom": "Woher bekomme ich ihn?",
	"settings.models.whichZai": "Welches Z.ai",
	"settings.models.zaiGeneral": "Allgemein",
	"settings.models.zaiCoding": "Coding-Tarif",
	"settings.models.zaiLimits":
		"Schlüssel von Z.ai werden ungeprüft übernommen: Ihre Antworten zählen bei einem Ausgabenlimit als ohne Preis, und sie nehmen vorerst nur Text an, ohne Denkstufen.",
	"settings.models.add": "Schlüssel hinzufügen",
	"settings.models.addNamed": "Schlüssel für {name} hinzufügen",
	"settings.models.replace": "Ersetzen",
	"settings.models.replaceNamed": "{name}-Schlüssel ersetzen",
	"settings.models.save": "Speichern",
	"settings.models.saving": "Wird gespeichert…",
	"settings.models.remove": "Entfernen",
	"settings.models.removeNamed": "{name}-Schlüssel entfernen",
	"settings.models.removeAsk": "{name}-Schlüssel entfernen?",
	"settings.models.removeHint":
		"Sitzungen, Bots und Automatisierungen mit Modellen von {name} funktionieren dann nicht mehr, außer der Agentendienst hat einen eigenen {name}-Schlüssel.",
	"settings.models.own": "Ein eigener Anbieter",
	"settings.models.ownMore": "Ein eigener Anbieter…",
	"settings.models.describe": "Einen eigenen Anbieter beschreiben",
	"settings.models.ownHint":
		"Jeder Endpunkt, der eines dieser Formate spricht. Der Agentendienst schickt den Schlüssel dorthin und nirgendwo sonst hin.",
	"settings.models.ownLimits":
		"Für einen hier beschriebenen Anbieter gelten dieselben Grenzen wie für Z.ai: Seine Antworten zählen bei einem Ausgabenlimit als ohne Preis, und er nimmt nur Text an. Seine Adresse steht nach dem Speichern fest. Um sie zu ändern, entferne den Schlüssel und speichere ihn neu.",
	"settings.models.id": "ID",
	"settings.models.idLabel": "ID des Anbieters",
	"settings.models.badId":
		"Die ID besteht aus Kleinbuchstaben, Ziffern und Bindestrichen und beginnt mit einem Buchstaben.",
	"settings.models.knownId": "{name} kennt der Agentendienst schon: Wähle eine eigene ID.",
	"settings.models.name": "Name",
	"settings.models.nameLabel": "Name des Anbieters",
	"settings.models.noName": "Gib ihm einen Namen.",
	"settings.models.url": "Basis-URL",
	"settings.models.badUrl": "Die Adresse muss öffentlich sein und mit https beginnen.",
	"settings.models.format": "Format",
	"settings.models.noFormat": "Wähle das Format, das der Endpunkt spricht.",
	"settings.models.sentAs": "Der Schlüssel wird gesendet als",
	"settings.models.sentAsLabel": "Wie der Schlüssel gesendet wird",
	"settings.models.bearer": "Bearer-Token",
	"settings.models.inHeader": "In einem Header, ohne Zusatz",
	"settings.models.header": "Header",
	"settings.models.headerLabel": "Name des Headers",
	"settings.models.noHeader": "Nenne den Header, in dem der Schlüssel gesendet wird.",
	"settings.notifications.title": "Mitteilungen",
	"settings.notifications.lede":
		"Wie kira dir sagt, dass etwas auf dich wartet, wenn du gerade woanders bist.",
	"settings.notifications.browser": "Browser-Mitteilungen",
	"settings.notifications.browserHint":
		"Nur solange kira in einem Tab im Hintergrund offen ist. Sind alle Tabs geschlossen, kommt nichts.",
	"settings.notifications.blocked":
		"Dieser Browser blockiert Mitteilungen von kira. Erlaube sie in seinen Website-Einstellungen und schalte dies dann ein.",
	"settings.notifications.unsupported": "Dieser Browser kann keine Mitteilungen anzeigen.",
	"settings.notifications.sound": "Ton",
	"settings.notifications.soundHint": "Einen Ton abspielen, wenn etwas Neues auf dich wartet",
	"settings.notifications.device": "Dieses Gerät",
	"settings.notifications.closed": "Wenn kira geschlossen ist",
	"settings.notifications.closedHint":
		"Anfragen, die auf dich warten, Erwähnungen, Direktnachrichten und Arbeit, die fertig wird, scheitert oder dich braucht, auch wenn kira geschlossen ist.",
	"settings.notifications.noKey":
		"Diese Installation hat keinen Schlüssel, um Mitteilungen zu senden. Stelle sie neu bereit, um einen zu erzeugen.",
	"settings.notifications.homeScreen":
		"Füge kira auf einem iPhone oder iPad zuerst zum Home-Bildschirm hinzu: Tippe auf „Teilen“, dann auf „Zum Home-Bildschirm“, und öffne kira von dort. Dafür ist iOS 16.4 oder neuer nötig.",
	"settings.notifications.notClosed":
		"Dieser Browser kann keine Mitteilungen anzeigen, während kira geschlossen ist.",
	"settings.notifications.details": "Sagen, worum es geht",
	"settings.notifications.detailsHint":
		"Zeigt den Text einer Nachricht oder Anfrage, auch auf dem Sperrbildschirm. Eine kurze Anfrage lässt sich direkt in der Mitteilung beantworten.",
	"settings.notifications.others": "Deine anderen Geräte",
	"settings.notifications.since": "An seit {day}",
	"settings.notifications.turnOff": "Ausschalten",
	"settings.notifications.turnOffNamed": "{name} ausschalten",
	"settings.ownColors.title": "Deine Farben",
	"settings.ownColors.ready": "Fertige Farbschemas",
	"settings.ownColors.background": "Hintergrund",
	"settings.ownColors.text": "Text",
	"settings.ownColors.accent": "Akzent",
	"settings.ownColors.backgroundHint": "Hell oder dunkel, je nach Helligkeit",
	"settings.ownColors.textHint": "Daraus ergeben sich die blasseren Texte",
	"settings.ownColors.accentHint": "Schaltflächen, Links und Ausgewähltes",
	"settings.ownColors.pickBackground": "Hintergrundfarbe wählen, {color}",
	"settings.ownColors.pickText": "Textfarbe wählen, {color}",
	"settings.ownColors.pickAccent": "Akzentfarbe wählen, {color}",
	"settings.ownColors.hardToRead":
		"{name} ist auf diesem Hintergrund schwer zu lesen: {ratio} zu 1, gut lesbar ist es ab {enough}.",
	"settings.ownColors.makeReadable": "Lesbar machen",
	"settings.ownColors.paste": "Farbschema einfügen",
	"settings.ownColors.noTheme": "Ein Farbschema nennt drei Farben, zum Beispiel: {theme}",
	"settings.ownColors.copy": "Farbschema kopieren",
	"settings.ownColors.copied": "Farbschema kopiert",
	"settings.profile.title": "Profil",
	"settings.profile.lede": "Du meldest dich bei kira über Cloudflare Access an.",
	"settings.profile.name": "Name",
	"settings.profile.email": "E-Mail",
	"settings.publicLinks.title": "Öffentliche Links",
	"settings.publicLinks.allow": "Öffentliche Links erlauben",
	"settings.publicLinks.allowHint":
		"Ein Mitglied kann einen Link erstellen, der allen, die ihn haben, eine einzelne Sache zeigt. Ausgeschaltet funktioniert kein Link mehr, bis dies wieder an ist.",
	"settings.publicLinks.goneDesign": "Ein Design, das es nicht mehr gibt",
	"settings.publicLinks.goneDoc": "Ein Dokument, das es nicht mehr gibt",
	"settings.scriptKeys.title": "Schlüssel für Skripte",
	"settings.scriptKeys.lede":
		"Ein Skript kann keine Seite zum Anmelden öffnen, also gib ihm einen Schlüssel. Es handelt wie eine verbundene App in deinem Namen und steht unten in derselben Liste: Halte es dort an oder trenne es, und es hört sofort auf. Was es schreibt, wird als von außen kommend gekennzeichnet, bis du ihm vertraust.",
	"settings.scriptKeys.name": "Name des neuen Schlüssels",
	"settings.scriptKeys.placeholder": "Wofür er ist: nächtlicher Build",
	"settings.scriptKeys.badName": "Der Name eines Schlüssels hat 1 bis 200 Zeichen.",
	"settings.scriptKeys.make": "Schlüssel erstellen",
	"settings.scriptKeys.made": "Der Schlüssel für {name}",
	"settings.scriptKeys.once":
		"Kopiere ihn jetzt: kira behält keine Kopie, deshalb wird er nicht noch einmal gezeigt. Wer ihn hat, kann tun, was {name} darf.",
	"settings.scriptKeys.where":
		"Das Skript ruft {address} auf, die Werkzeuge von kira über MCP, mit dem Schlüssel als Bearer-Token. Um ohne MCP mit deinen Bots zu sprechen, ruft es {bots} auf.",
	"settings.archived": "Archiviert",
	"settings.copy": "Kopieren",
	"settings.create": "Anlegen",
	"settings.download": "Herunterladen",
	"settings.loading": "Wird geladen…",
	"settings.skill.title": "Design-Skill",
	"settings.skill.lede":
		"Damit arbeitet ein Coding-Agent nach dem Design-Leitfaden, ohne dass man es ihm sagt: Er schaut zuerst hin, nennt einen Plan und prüft, was er gezeichnet hat. Lade ihn herunter und führe dann den Befehl für deinen Agenten aus.",
	"settings.skill.file": "Der Skill",
	"settings.skill.download": "Design-Skill herunterladen",
	"settings.skill.copy": "Befehl für den Skill in {name} kopieren",
	"settings.skill.copied": "Befehl für {name} kopiert",
	"count.model.one": "{n} Modell",
	"count.model.other": "{n} Modelle",
	"count.person.one": "{n} Person",
	"count.person.other": "{n} Personen",
	"count.run.one": "{n} Lauf",
	"count.run.other": "{n} Läufe",
} as const satisfies Readonly<Record<keyof English | `count.${string}`, string>>
