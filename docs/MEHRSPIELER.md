# Rieshape Racing: Mehrspieler und Dedicated Server

## Einsteigen

Für einen ersten Mehrspielertest das Spiel auf dem [öffentlichen Testserver](http://37.120.186.227:11337/) öffnen und dort **Mehrspieler** wählen. Die RiesApps-Startseite auf GitHub Pages verlinkt auf diesen Server; das Spiel selbst läuft dort nicht. Die Verbindung zum Testserver ist derzeit unverschlüsselt: Chat, Passwörter und Gast-Token können mitgelesen werden.

Für einen eigenen Server:

1. `docker compose up -d --build --wait` aus dem Projektordner starten. Alternativ: Node.js 22.18+, `npm ci`, `npm run build`, `npm run serve`.
2. `http://127.0.0.1:8080/` öffnen. Das Einzelrennen funktioniert weiterhin mit einem statischen Build und ohne Serververbindung.
3. **Mehrspieler → Beitreten** trennt den Einstieg per Einladungscode von der Liste öffentlicher Räume mit Schnellbeitritt und Filtern. Ein Einladungslink öffnet diesen Schritt direkt und trägt den Code ein; **Beitreten** bestätigt den Beitritt. Für Mitspieler muss der Link die LAN- oder öffentliche Serveradresse enthalten, nicht `127.0.0.1`. **Mehrspieler → Erstellen** schlägt einen öffentlichen Rang-Sprint mit einer Runde, bis zu acht menschlichen Fahrern, klarem Tag und Replay-Aufzeichnung mit Fahrernamen vor. Rangwertung, Einladungsmodus und Replay-Aufzeichnung stehen direkt bei der Raumübersicht; **Rennregeln anpassen** öffnet die weiteren Optionen. **Nur per Einladung** schaltet die Rangwertung automatisch aus. Wer **Rangrennen** erneut aktiviert, erstellt wieder einen öffentlichen Raum. KI ist nur ohne Rangwertung verfügbar.
4. Alle Fahrer wählen **Bereit**; der Browser wartet auf Streckentexturen und HDRI, bevor er dies bestätigt. Danach startet die Raumleitung. **Quick Match** tritt einer freien, öffentlichen Sprint-Lobby ohne Passwort bei oder eröffnet ein Rennen über eine Runde mit drei KI-Fahrern.

Bis zu **16 Fahrzeuge pro Raum**. Schwierigkeit, Runden, Feldgröße, KI-Anzahl, automatisches KI-Auffüllen, Wetter/Tageszeit und Fahrzeugkontakt sind Raumoptionen. Einladungsräume haben einen zufälligen, nicht gelisteten Code. Zusätzlich lassen sich offene oder private Räume mit einem Passwort (8–64 Zeichen) schützen. Das Passwort gilt auch für Zuschauer, erscheint nicht im Link und wird nur als gesalzener scrypt-Hash im laufenden Server gehalten. **Anderer Server** öffnet die gewünschte HTTP(S)-Adresse, ohne Token zwischen Servern zu übertragen. Favoriten und zuletzt geöffnete Adressen bleiben lokal je Browser-Origin gespeichert.

**Strecke:** Unter **Erstellen → Rennstrecke** stehen Ridge Circuit, Pine Loop, Summit Run und die [Nürburgring Nordschleife](NORDSCHLEIFE.md) zur Wahl. Ist offline die Nordschleife ausgewählt, wird sie auch für neue Räume, Rangliste und Profil vorgeschlagen, sonst Ridge Circuit. Bei einem Beitritt gilt der Kurs des Raums. Quick Match kann einer passenden Lobby auf jedem Kurs beitreten; neue Quick-Match-Räume starten auf Ridge. Die Online-Wahl überschreibt die lokale Streckenauswahl nicht.

Die Mehrspieler-Übersicht hat vier Registerkarten: **Server** für Adresse und Favoriten, **Chat** für den Lobby-Chat, **Rangliste** und **Profil** für die eigenen Kennzahlen und die Rennhistorie. Ohne gespeicherte Online-Ergebnisse zeigt das Profil einen Hinweis statt einer leeren Tabelle. Mit den Pfeiltasten lässt sich zwischen fokussierten Registerkarten wechseln.

Die Online-Zahl zählt aktuell verbundene Gastprofile, auch wenn sie in der Lobby sind oder zuschauen. Sie wird mit dem Verbindungscheck alle zwei Sekunden aktualisiert.

**Gastprofil in diesem Browser behalten** speichert auf Wunsch das vom Server signierte Gast-Token auch nach Schließen des Tabs. Ohne diese Option bleibt das Token nur im laufenden Browser-Tab erhalten und übersteht dessen Neuladen. Ein Gastprofil kann nicht in zwei Tabs zugleich fahren. Für zwei Testfahrer zwei Browserprofile oder getrennte Browser verwenden. Ein Anzeigename allein identifiziert niemanden.

**Rennablauf:** Lobby mit Bereitschaft → serverseitige Startaufstellung und vier Sekunden Countdown → Rennen → Ergebnis → erneute Bereitschaft im selben Raum. Das Format **Rennwochenende** schaltet vor dem Start ein Aufwärmen und ein kontaktloses Einrunden-Qualifying. Aus den Qualifying-Zeiten ergibt sich die Startreihenfolge der menschlichen Fahrer; KI fährt dahinter. Qualifying und Training zählen nicht zur Rangliste. **Training** beginnt auch allein. **KI-Übertragung** lässt nur Bots fahren; die Raumleitung beobachtet. `Esc` öffnet nur ein lokales Menü; serverseitiger Neustart, Zurücksetzen und Autopilot sind für Fahrer deaktiviert. Kontakt und Regenhaftung sind Teil der Online-Regeln, nicht der lokalen Grafikeinstellung.

**Teams:** Freie Rennen können Menschen gegen KI oder zwei menschliche Teams mit optionalen KI-Plätzen austragen. Der Raum weist menschliche Fahrer beim Beitritt in Teams ein. Bei der Endabrechnung erhalten nur Zielankünfte Punkte (`Feldgröße − nullbasierter Platz`); bei gleicher Summe endet die Teamwertung unentschieden. Einzelresultate bleiben separat sichtbar. Rangrennen sind öffentlich, ohne Passwort, ohne Teams und ohne KI.

**Chat:** Server, Lobby, Rennraum, Team und Zuschauer sind getrennte Kanäle. Der kompakte HUD-Chat bietet Schnellnachrichten; neue Meldungen zählen je Kanal. Die Historie hat maximal 40 abrufbare Nachrichten je Kanal/Team, bleibt nur im RAM und verfällt nach `CHAT_MINUTES`. Texte werden nicht als HTML gerendert. Ein kompromittiertes LAN ohne HTTPS kann Passwörter, Gast-Token und Chat mitlesen.

**Zuschauen und Replays:** In aktiven Räumen **Zuschauen** wählen. Fahrer wechseln, Kameras durchschalten oder die Regie aktivieren; Zuschauer können keine Fahrbefehle senden. Pro Raum sind 16 Zuschauerplätze vorgesehen. Die beim Erstellen aktivierte Aufnahme speichert den Rennabschnitt (bzw. das Training) als komprimierte versionierte Snapshot-Datei inklusive Anzeigenamen. Die Ergebnisansicht bietet den Download nur aktuellen Gästen im passenden Raum. Nach dem Download spielt **Replay öffnen** die Datei lokal ab, auch ohne Server. Replays werden nicht in Ranglisten oder Offline-Bestzeiten übernommen.

Das [Replay-Format](../src/net/replay.ts) v2 enthält Kurs und Revision, seitlichen Versatz, Flug- und Federungszustand, Abschnitts- und Sektorzeiten sowie den Ausfallstatus. Alte Ridge-Aufzeichnungen (v1) bleiben lesbar. Die Aufnahme erfolgt mit höchstens 10 Hz. Bei großen Feldern und langen Zeitbudgets sinkt die Abtastrate, damit die Aufzeichnung in das Limit von 32 MiB passt. Der Leser begrenzt sowohl die Datei als auch den entpackten Inhalt auf 32 MiB. Auf der Nordschleife folgt die Interpolation zwischen zwei Bildern der Straße statt einer geraden Verbindung durch die Kurve. Replays dürfen länger als 15 Minuten sein; das folgende Zeitlimit betrifft nur die Videokonvertierung.

**Replay als MP4:** Ein heruntergeladenes Replay öffnen und während der Wiedergabe oder im Ergebnis **Als MP4 speichern** wählen. Firefox oder Chromium nimmt das ganze Replay ab Anfang in Echtzeit mit der gewählten Kamera bzw. Regie auf. Aufgenommen werden nur die 3D-Szene und der eingestellte Spielton, nicht HUD, Chat, Desktop oder Mikrofon. Den Tab sichtbar lassen. Wenn zu wenige Bilder gerendert werden, bricht der Export ab; dann die Hardwarebeschleunigung im Browser aktivieren oder die Grafikqualität senken. Danach kodiert das mitgelieferte FFmpeg das Video als H.264 (1920 × 1080, 30 fps) mit AAC und MP4-Faststart, damit die Wiedergabe beim Abrufen beginnen kann. Es wird nicht live gestreamt. Es ist jeweils ein Export möglich, bis zu 15 Minuten Replay und 1 GiB Aufnahmedaten.

Der fertige Export liegt standardmäßig im Bind-Mount `./videos/` und lässt sich zusätzlich im Browser herunterladen. Für einen anderen Speicherort `VIDEO_OUTPUT` in `.env` auf einen eigenen Host-Ordner für Videos setzen. Der Ordner muss schon existieren und für die Container-UID 1000 beschreibbar sein. Auf SELinux-Systemen kennzeichnet Compose dieses Verzeichnis für den Containerzugriff. Fertige Videos bleiben erhalten; sie sind nicht Teil des Datenbank-Backups. Ohne Docker kann man einen direkt an Loopback gebundenen Node-Server mit installiertem FFmpeg (`libx264` und AAC), `VIDEO_DIR=./videos` und `VIDEO_ORIGIN=http://127.0.0.1:8080` starten.

Der Export ist nur bei lokaler Bindung und ohne `PUBLIC_ORIGIN` aktiv. Bei LAN- oder Proxy-Betrieb bleibt der Replay-Download verfügbar, der FFmpeg-Export jedoch deaktiviert. Replays können anschließend auf einer lokalen Instanz als MP4 gespeichert werden. Die Export-Routen nicht über einen Reverse Proxy oder Portweiterleitungen veröffentlichen.

## Bereitstellung

- **Ein Rechner:** Die Standardbindung ist `127.0.0.1`; keine Firewallfreigabe erforderlich. `docker compose down` erhält das Volume. Nicht mit `-v` herunterfahren, wenn Daten erhalten bleiben sollen.
- **LAN:** In einer lokalen Kopie von [.env.example](../.env.example) als `.env` `RACE_BIND` auf die lokale LAN-IP des Docker-Hosts setzen (bei mehreren Netzen nicht pauschal alle Schnittstellen freigeben). Oder `HOST=192.168.1.25 npm run serve` mit der tatsächlichen Adresse verwenden. TCP 8080 nur aus dem gewünschten Netz zulassen. Browser der Mitspieler öffnen die LAN-IP des Servers. Für untrusted Netze HTTPS nutzen; LAN-HTTP verschlüsselt auch Gast-Token und Chat nicht.
- **Internet:** Docker-Port nur intern bzw. an Loopback belassen. HTTPS/WSS über einen Reverse Proxy. `PUBLIC_ORIGIN=https://rennen.example.net` muss die echte Browser-Origin sein, ohne Slash. Bei einer öffentlichen Domain DNS und TLS konfigurieren; bei NAT die HTTPS-Ports zum Proxy weiterleiten. Unter CGNAT funktioniert klassisches Portforwarding oft nicht; für private Gruppen kann ein eigenes VPN mit erreichbarem Endpunkt eine Alternative sein. Diese Anleitung setzt keine öffentliche Veröffentlichung voraus.
- **Linux, VPS, VM, Pi und NAS:** Dasselbe Compose-Projekt verwenden, sofern Docker Compose, ein passendes Node-22-Image und persistenter lokaler Speicher verfügbar sind. Der Server rendert nichts und braucht keine GPU. Nur Linux/AMD64 wurde hier gemessen. ARM64, Raspberry Pi und Synology sind nicht validiert; Leistung und Volume-Berechtigungen separat prüfen.

Beispiel für einen lokal auf dem Docker-Host laufenden Caddy:

```caddyfile
rennen.example.net {
    @verwaltung path /admin
    respond @verwaltung 404
    reverse_proxy 127.0.0.1:8080
}
```

Port 443 und, je nach Zertifikatsverfahren, 80 zum Proxy erlauben. Caddy reicht den WebSocket-Upgrade weiter. Bei einem Proxy in Docker statt Loopback den Dienstnamen im selben Compose-Netz verwenden und keinen zusätzlichen internen Dienst veröffentlichen. Proxy-Idle-Timeouts für die WebSocket-Route oberhalb des Heartbeat-Intervalls lassen. SQLite hat keinen Netzwerkport.

### Konfiguration

| Variable | Standard | Bedeutung |
|---|---|---|
| `RACE_BIND` / `RACE_PORT` | `127.0.0.1` / `8080` | Adresse und veröffentlichter Port in Compose |
| `VIDEO_OUTPUT` | `./videos` | Vorhandener Host-Ordner für MP4-Exporte in Compose |
| `HOST` / `PORT` | `127.0.0.1` / `8080` | Direkter Node-Start; Compose bindet intern `0.0.0.0:8080` |
| `RACE_DATA` | `data` direkt, `/app/data` in Docker | SQLite und serverseitiger Signaturschlüssel |
| `PUBLIC_ORIGIN` | leer | Andernfalls genau diese HTTP(S)-Origin akzeptieren; ohne Einstellung wird die HTTP-Host-Origin erwartet |
| `MAX_ROOMS` | `24` | 1–24 Räume; bis zu 256 aktive WebSockets je Prozess |
| `SERVER_NAME` | `Rieshape Racing` | Anzeigename im Browser (maximal 48 Zeichen) |
| `SNAPSHOT_HZ` | `20` | 20 oder 30 Snapshots/s; Physik läuft fest mit 120 Hz |
| `RECONNECT_SECONDS` | `45` | 10–300 Sekunden Reservierung nach erkanntem Verbindungsabbruch |
| `SECONDS_PER_LAP` | `110` | Basis 30–240 s; je Nordschleifenrunde `max(1200, 12 × Basis)` s, sonst Basis. Zusätzlich 10 s für Countdown/Start. Nach der ersten Zielankunft im Rennen bleiben höchstens 360 s auf der Nordschleife, sonst 45 s. |
| `WARMUP_SECONDS` / `TRAINING_SECONDS` | `15` / `180` | Aufwärmen (5–120 s) bzw. Training (30–600 s) nach Startsignal. Nordschleifen-Training: `max(Rundenbudget, 10 × TRAINING_SECONDS)` s. |
| `TRAINING_ROOM` | `0` | Mit `1` einen permanenten öffentlichen Trainingsraum bereitstellen. Beitritt in der Lobby; nach Verlassen aller Fahrer öffnet sich die Lobby erneut. |
| `RACE_SEASON` | UTC-Jahr beim Start | Optionale Saison-ID aus 1–24 Buchstaben, Zahlen und Bindestrichen |
| `REPLAY_DAYS` | `14` | Aufbewahrung der Replay-Dateien (1–180 Tage), zusätzlich mengenbegrenzt |
| `CHAT_MINUTES` | `20` | RAM-Verlauf (0–120 Minuten, `0` nur Live-Chat) |
| `ADMIN_SECRET_FILE` | nicht gesetzt | Optionaler Pfad zum Passwort, nicht der Passworttext |

`GET /healthz` meldet Versionsnummern, Räume, Verbindungen, Uptime, Prozess-RSS, Tick und Zähler für Snapshots, abgelehnte Nachrichten, verworfene Snapshots und Überlastungen. Container-Status: `docker compose ps`; Protokoll: `docker compose logs -f apex-ridge`. Das Docker-Image läuft mit `uid=1000`, enthält Frontend und Server und verwendet ein eigenes Datenvolume.

### Administration

`/admin` ist ohne Passwortdatei deaktiviert (`404`). Für den direkten, nur lokal gebundenen Node-Server einen zufälligen Passwortwert aus 32–128 Zeichen aus `A–Z a–z 0–9 _ -` in eine geschützte Datei schreiben und deren Pfad per `ADMIN_SECRET_FILE` setzen. Anmeldung als `race-admin` mit diesem Passwort. Für Compose die Datei außerhalb des Buildkontexts ablegen und bei Bedarf per lokalem Override schreibgeschützt in den Container einbinden; der Node-Benutzer benötigt Leserechte. Für externe Bindung braucht der Server `PUBLIC_ORIGIN` mit HTTPS. Die Route auch am Proxy auf ein Verwaltungsnetz oder VPN beschränken.

Die Administration zeigt Live-Zähler, Räume, Gäste, CPU, RSS, Durchsatz, Loop-Lag, mittlere Loop-Arbeit sowie mittlere, P95- und P99-WebSocket-RTT. Sie kann Teilnehmer entfernen, Gastidentitäten persistent sperren oder entsperren, Räume abbrechen, Chatverläufe leeren und Servernachrichten senden. Der Wartungsschalter verhindert neue Räume und Starts, laufende Rennen fahren weiter. Admin-Änderungen verlangen dieselbe Origin und werden protokolliert. Eine dauerhafte Sperre greift auch nach Neustart, aber nur für das Gast-Token: Ein neues Gastprofil kann die Sperre nicht erben.

### Backup, Restore und Update

Das Backup umfasst SQLite (einschließlich Ranglisten und Sperren) und `session.key`, nicht Chatverlauf, laufende Räume oder Replay-Dateien. Der Schlüssel ist vertraulich: Wer ihn kopiert, kann Gast-Token signieren; den Sicherungsordner nicht ins Webroot, Git oder in einen öffentlichen Speicher legen. Bereits heruntergeladene Replays separat aufbewahren.

```bash
# Lokal: konsistente SQLite-Online-Sicherung in einen noch nicht vorhandenen Ordner
RACE_DATA=./data node server/maintenance.ts backup /sicherer/pfad/apex-backup

# Nur in ein leeres Ziel; laufende/alte Daten werden nicht überschrieben
RACE_DATA=./data-restored node server/maintenance.ts restore /sicherer/pfad/apex-backup
RACE_DATA=./data-restored PORT=8081 npm run serve
```

Für Docker analog im Image ausführen. Den Sicherungs-Elternordner für UID 1000 zugänglich machen und als `/backups` in einen einmaligen `docker compose run` mounten:

```bash
docker compose run --rm --no-deps -v "$PWD/backups:/backups" apex-ridge \
  node server/maintenance.ts backup /backups/apex-backup
docker compose -p apex-restored run --rm --no-deps -v "$PWD/backups:/backups:ro" apex-ridge \
  node server/maintenance.ts restore /backups/apex-backup
RACE_PORT=8081 docker compose -p apex-restored up -d --wait
```

Nach erfolgreicher Restore-Prüfung die Instanz umschalten. Für automatische Backups den obigen `backup`-Aufruf mit datiertem Ziel per Systemtimer oder Cron planen, z. B. als `/backups/apex-$(date -u +%Y%m%dT%H%M%SZ)`, und alte Kopien nach eigener Aufbewahrungsregel entfernen. Keine laufende SQLite-Datei einzeln kopieren; der Worker verwendet WAL. Vor einem Update erst Wartung aktivieren bzw. Fahrer informieren und laufende Rennen abwarten. `sh scripts/update.sh` erstellt mit dem vorhandenen Image eine Vorab-Sicherung im Datenvolume, baut das neue Image und wartet auf den Healthcheck. Beim ersten Start ist kein Update-Skript nötig. Ein Neustart erhält bestätigte Ergebnisse und den Signaturschlüssel, **keine** laufenden Räume oder Rennen.

Schema 5 ergänzt in `races` die Spalten `track` und `revision`. Vorhandene Ergebnisse werden Ridge Circuit, Revision `1`, zugeordnet; bisherige Profilbild-URLs und Ridge-Elo bleiben erhalten. Für einen Rückwechsel das Vorab-Backup in ein leeres Volume wiederherstellen, nicht die migrierte DB mit der alten Version öffnen. Frontend und Server gemeinsam aktualisieren, da sich auch das Nachrichtenformat geändert hat.

## Architektur und Protokoll

Die Offline-Simulation bleibt der gemeinsame Kern: `Race`/`Track`/`Car`, KI, Eingaben und 120-Hz-Physik sind frei von DOM und WebGL. Der Dedicated Server erzeugt je Raum ein eigenes Rennen, nutzt dieselbe Strecke und integriert ausschließlich validierte Eingaben und seine KI. Der Browser rendert Snapshots und nutzt den Integrator nur für die Vorschau des eigenen Fahrzeugs. SQLite-Schreiben und Ranglistenabfragen laufen in einem Worker.

| Richtung | Nachrichten (JSON, `/race-socket`) |
|---|---|
| Client → Server | `hello` mit `protocol: 3`, `simulation: 4`, optional `token`; `list`; `create` mit Raumname, Fahrername und Regeln (`track`, Format, Wertung, Feld, KI, Kontakt, Umgebung, Teams, Passwort, Aufnahme); `quick` mit `name`; `join` mit `room`, `name`, optional `watch` und `password`; `leave`; `ready` mit `value`; `start`; `chat` mit `text` und `channel`; `history` mit `channel`; `ranks` mit `board` und optional `track`; `profile` mit optional `track`; `ping` mit `time` |
| Client → Server, Steuerung | `input` mit Renn-`id`, monotoner `seq` und `controls`: `throttle`/`brake` in `[0,1]`, `steer` in `[-1,1]`, `handbrake` als Boolean; normal mit 40 Updates/s |
| Server → Client | `welcome` mit `token`, letzter `seq`, `snapshotHz`; `rooms` mit Servername, Anzahl verbundener Gäste und öffentlichen Räumen; `room` mit Regelwerk, Revision, Status, Mitgliedern und Zuschauerrolle oder `null`; `grid` mit Renn-`id`, `track`, `revision`, `slot`, `count`, `laps`, `seed`, `watching`, `environment`, `contact`, `stage` und optional `teams`, `avatars`; `chat`, `history`, `chatCleared`, `notice`; `ranks` und `profile` mit Kurs; `pong`; `saved` und `replay` mit `id`, `ok`; `error` mit `message` |
| Server → Client, Zustand | `state` mit `id`, `tick`, `ack`, `countdown`, `clock`, `finished`, kompakten Fahrzeugarrays `cars`, Platzierungsreihenfolge `order` und beim Rennen optionalen Abständen `gaps` (Sekunden in Platzierungsreihenfolge; `null` ohne vergleichbaren Messpunkt) |

Die genauen Formen und Feldgrenzen stehen in [protocol.ts](../src/net/protocol.ts). `tick` zählt Simulationsschritte seit Serverstart. `ack` bestätigt die jüngste vom Server verwendete Eingabesequenz. Die Array-Position ist die feste Fahrzeug-ID. Es folgen Name, Lackierung, Masse, Bestzeit, Zielzeit, Untergrundcode, Eingaben, Streckenprojektion, Vorposition und numerischer Simulationszustand. Für kontinuierliche Fahrzeugwerte werden maximal fünf Nachkommastellen übertragen; Best- und Zielzeit bleiben ungerundet bzw. `null`, solange sie fehlen. Die Frames benötigen keinen vorherigen Snapshot und bleiben auch nach Verlust eines Frames oder einem Reconnect unabhängig lesbar.

Die IDs sind `ridge`, `pine`, `summit` und `nordschleife`. Ohne Kursangabe bei Erstellung oder Datenabfrage gilt `ridge`. Die Startaufstellung muss zur lokalen Streckenrevision passen; fehlen **beide** Felder in einem älteren Grid, gilt Ridge. Der Server hält die Geometrie je Kurs einmal vor. Auf der Nordschleife startet das Feld an T13, fährt durch 2.315 Messpunkte und wird nach projiziertem Streckenfortschritt bzw. Zieleinlauf gewertet. Das Zeitlimit im Protokoll beträgt 24.000 s, das höchste konfigurierbare Rennbudget 23.050 s. Lokale Schauer hängen von Station und Rennuhr ab; der Client verwendet dieselbe Funktion wie der Server.

Der erweiterte Fahrzeugzustand enthält Vertikalgeschwindigkeit, Flugzeit, Kompression, Windschatten und Zwischenzeiten, am Ende des Arrays das Boolean `retired`. Erst ein endgültig ausgeschiedener Fahrer zählt als DNF ohne physisches Fahrzeug: Er bleibt im Ergebnis und im Replay vermerkt, blockiert aber die KI und die Zielgerade nicht.

Der Server besitzt Fahrzeugzustände, Kollisionen, Fortschritt, Runden- und Zielzeit sowie Rangfolge. Ein Browser kann diese Werte nicht setzen. Der Client korrigiert aus Snapshots, spielt unbestätigte Schritte begrenzt erneut ab und blendet kleine Positionskorrekturen aus; starke Abweichungen werden übernommen. Andere Fahrzeuge werden zwischen Snapshots interpoliert, bei kurzen Lücken maximal 75 ms weitergerechnet. Für den Yaw-Winkel wird der kürzere Drehweg verwendet. Lokale Kollisionen mit anderen Fahrzeugen werden nicht vorhergesagt, sondern erst durch den Serverzustand bestätigt.

Bei fehlender frischer Eingabe bremst der Server ein vorwärts rollendes Fahrzeug ab; nach Ablauf der Reservierung zählt es als ausgeschieden. Wiederverbindung nutzt den letzten Rennslot und einen vollen Snapshot. Die UI misst Ping/Jitter; Wiederholungsversuche verwenden Backoff mit zufälliger Streuung. Bei mehr als 128 KiB im WS-Sendepuffer werden Snapshots übersprungen; dauerhaft blockierte Clients werden getrennt. TCP kann bereits gesendete Zustände bei Paketverlust verzögern (Head-of-Line-Blocking); der lokale Puffer kann das nicht aufheben.

**Grenzen gegen Missbrauch:** Gleichursprungsprüfung, Gast-Token ohne Klarnamen, keine Doppelanmeldung, Rennen/Sequenz für Inputs, maximale Payload 2 KiB, 100 Nachrichten je Sekunde, Chat-Drosselung und Textausgabe ohne HTML. Keine automatische Fahrbot-Erkennung und kein Schutz gegen Lastspitzen außerhalb dieses Prozesses (für öffentliche Hosts Limits am Proxy oder Firewall vorsehen). Private Codes nur an eingeladene Personen schicken.

**Rangliste:** Freie Rennen zählen nur in der freien Liste (Siege, dann schnellste Runde). Rangrennen zählen nur im Gesamt- und im jeweiligen Saison-Elo. Jeder Teilnehmer beginnt je Wertung bei 1.500 Punkten. Aktualisierung je Fahrer: `32 × Mittelwert(Beobachtung − Erwartung)` über alle anderen menschlichen Teilnehmer, wobei `Erwartung = 1/(1+10^((Gegner-Elo−eigenes Elo)/400))`. Zielankünfte schlagen DNF, gleich gewertete Zeiten und mehrere DNF teilen sich die Paarwertung. Ohne Zielankunft ändert sich kein Elo. Eine Bestzeit zählt nur aus einem Rennen mit Zieleinlauf des Fahrers. Rennen, Positionen, Rating und Ratinghistorie werden in einer Transaktion mit eindeutiger Renn-ID gespeichert; ein wiederholter Schreibauftrag zählt nicht doppelt. Die UI bestätigt die Speicherung erst nach dem Commit. Das Gastprofil zeigt außerdem die letzten 20 Online-Rennen, Zieleinläufe, DNF, Podien und geschätzte Fahrzeit/Strecke. Offline-Ergebnisse und Lackierungsfreischaltungen bleiben getrennt.

Die freie Rangliste, die beiden Elo-Wertungen und der Profilverlauf beziehen sich jeweils auf den ausgewählten Kurs und die aktuelle Revision. Andere Kurse nutzen eigene Elo-Schlüssel. Die Rangliste ist serverlokal; es gibt keine Zusammenführung verschiedener Server. Der [Nordschleifenbericht](NORDSCHLEIFE.md) beschreibt die aktuelle Abnahme einschließlich Reconnect, vollständiger Runde, Speicherung und Replay.

Für zusätzliche Modi zuerst Regeln und erforderliche Optionen im headless Kern ergänzen, dann serverseitige erlaubte Übergänge und Speicherung, zuletzt Lobby und UI. Kompatible Protokollerweiterungen explizit dokumentieren; bei inkompatiblen Formen die Protokollversion, bei geänderter Fahrphysik die Simulationsversion erhöhen.

## Historische Lastmessung und Abnahme

Stand: Protokoll 2 / Simulation 2, vor der Streckenauswahl. Die folgenden Zahlen sind keine Lastmessung des neuen Protokolls. Gemessen auf Linux AMD64 mit Node.js 22.23.4 und Intel Core Ultra 9 285H. Die Messung läuft auf einem Rechner, Server und Headless-Clients teilen sich CPU; währenddessen liefen keine Browser-Tests. Keine Kapazitätsgarantie für andere Hardware oder Internetanbindungen.

| Fahrer | Räume | Physik-Ticks/s | Snapshots/s je Client | Server-RSS | Snapshot-/Nachrichtenlast je Client |
|---:|---:|---:|---:|---:|---:|
| 8 | 1 | 120,04 | 19,99 | 130,1 MiB | 42,8 KiB/s |
| 16 | 1 | 119,82 | 19,87 | 121,7 MiB | 82,4 KiB/s |
| 32 | 2 | 120,00 | 19,98 | 139,8 MiB | 83,1 KiB/s |
| 64 | 4 | 120,01 | 19,97 | 140,1 MiB | 83,3 KiB/s |
| 128 | 8 | 120,00 | 19,99 | 162,9 MiB | 83,6 KiB/s |
| 256 | 16 | 119,98 | 19,90 | 170,1 MiB | 84,2 KiB/s |

Je Laststufe rund zehn Sekunden, keine ausgelassenen Snapshots und keine gemeldeten Tick-Überläufe im Messintervall. Bei 256 Clients sank die Nachrichtenlast gegenüber der ersten Version von 261,6 auf 84,2 KiB/s je Client (**rund 68 % weniger**, ohne TCP/TLS-Overhead). Das ist keine belastbare Produktionsgrenze. Ein einzelner Raum ist weiterhin auf 16 Fahrzeuge begrenzt; 32 Fahrer wurden über zwei Räume gemessen.

- Offline-Benchmark: **100/100** Rennen, **2.400** Runden, **612** stärkere Kontakte, **0** festsitzende Fahrzeuge, **0** ungültige Runden.
- Produktionsbuild und **17 Vitest-Tests** erfolgreich. Darunter Prediction, Reconciliation, begrenzte Extrapolation, schemaerhaltende Migration, idempotente Elo-Transaktionen, Replay-Dekodierung und ein Byte-Limit-Test für Snapshots mit 16 Fahrzeugen.
- **8 Playwright-Tests** in Chromium und Firefox vor der kompakten Netzkodierung, anschließend die **4 Multiplayer- und Replay-Fälle auf dem finalen Build** erneut bestanden. Zwei unabhängige Browser-Kontexte je Multiplayer-Fall, mit privater Einladung, Passwort, blockierter Asset-Bereitschaft, Chat als Text, KI, Fahrt, Wiederaufnahme nach Neuladen und anschließendem Zuschauerbeitritt samt Schnellnachricht. Offline-Steuerung und persistenter Designwechsel wurden separat geprüft.
- **4 Server-Integrationstests** auf dem finalen Stand. Isolierte Räume mit 16er-Feld, verworfene ungültige Eingaben und falsche Renn-ID, Reconnect mit gleichem Slot, vollständiges freies Rennen (**68,21 s**, beste Runde **56,65 s**), Rangrennen mit 1.516/1.484 Elo nach Zieleinlauf gegen DNF, gespeichertes Ergebnis nach Neustart, autorisierter Replay-Download, Backup/Restore, Gastsperre über Neustart, Passwort/Team-/Zuschauer-Isolation sowie Aufwärmen → Qualifying → Rennstart.
- Linux `netem` auf **isoliertem** Loopback: 10, 30, 60, 100, 200 und 400 ms Ziel-RTT mit bis zu 30 ms Jitter je Richtung und 0–5 % Paketverlust. Fünf Ping-/Ack-Paare pro Stufe; Median-RTT **21,0 / 31,2 / 61,9 / 102,9 / 206,2 / 431,7 ms**. Maximal **761,0 ms** im 400-ms-/5-%-Fall. Nach vollständiger Unterbrechung blieb der Rennslot bei Wiederverbindung erhalten. Bei **1 Mbit/s**, 60 ms Soll-RTT und 16 Fahrzeugen wurden **12 von 12** geprüften Inputs bestätigt; gemessen **91,0 KiB/s** Netto-Downstream. Kein Browser-Fahrbarkeitstest unter `netem`.
- Docker-Backup und Update-Skript live ausgeführt: Container `healthy`, Frontend geladen, Admin ohne Konfiguration nicht zugänglich, WebSocket-Handshake und kompakte Trainingszustände geprüft. Integrität und Ergebnisanzahl auf dem bestehenden Volume und in der Vorab-Sicherung stimmen überein; die Migration mit vorhandenen Ergebnissen wurde im separaten Datenbanktest geprüft.

## Aktuelle Grenzen

Vier Strecken und eine Fahrzeugklasse, keine über mehrere Veranstaltungen laufende Turnierverwaltung und kein öffentliches Serververzeichnis. Gäste statt lokaler Konten; kein automatischer Safety Score, keine privaten Nachrichten und keine zeitversetzte Übertragung. Chat ist nicht neustartfest; Raumzustand und nicht beendete Rennen werden nach einem Serverneustart nicht wiederhergestellt. Es gibt keine automatische Anonymisierung alter Ergebnisdaten. Kein 24-Stunden-Dauertest, kein öffentlicher TLS-Praxistest und keine ARM64-/NAS-Abnahme. Autos werden mit kompakten vollständigen JSON-Snapshots statt Binärdeltas synchronisiert.
