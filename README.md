# Rieshape Racing

[![Rieshape Racing – animierter Gameplay-Trailer ohne Ton](public/rieshape-trailer.webp)](public/rieshape-trailer.mp4)

[Trailer in voller Auflösung ansehen](public/rieshape-trailer.mp4)

3D-Arcade-Rennspiel für aktuelle Browser mit WebGL 2. Die 1,28 km lange Bergstrecke führt durch eine prozedurale Landschaft mit verzweigten Nadelbäumen und geschichteten Bergkämmen. Lokal gebündelte PBR-Oberflächen, HDRI-Beleuchtung und sechs Tageszeit-/Wetterprofile verfeinern die Szene. Offline wird kein Backend benötigt; Mehrspieler läuft auf einem eigenen Dedicated Server ohne externe Dienste.

[RiesApps-Startseite](https://riesapps.de/) · [Rieshape Racing spielen](http://37.120.186.227:11337/) · [GitHub Sponsors](https://github.com/sponsors/cbries)

Die RiesApps-Startseite auf GitHub Pages stellt Rieshape Racing mit einem Gameplay-Trailer ohne Ton vor und verlinkt auf den [Testserver](http://37.120.186.227:11337/). Dort läuft das Spiel mit Einzel- und Mehrspieler im Browser. Der Testserver verwendet derzeit unverschlüsseltes HTTP; Chat, Passwörter und Gast-Token können mitgelesen werden. Der MP4-Export bleibt einer lokal betriebenen Instanz vorbehalten.

## Spielen

Mit Node.js 22.18 oder neuer:

```bash
npm ci
npm run dev
```

Die von Vite ausgegebene Adresse öffnen (normalerweise `http://127.0.0.1:5173`). Für einen statischen Offline-Produktionsbuild `npm run build` ausführen; `npm run preview` serviert das erzeugte `dist/` lokal. Für Mehrspieler anschließend `npm run serve` statt `npm run preview` verwenden.

Alternativ:

```bash
docker compose up --build
```

Das Spiel inklusive Mehrspieler ist dann unter `http://127.0.0.1:8080` erreichbar. Der Container läuft ohne Root-Rechte; `docker compose down` beendet ihn, ohne Ergebnisse zu löschen. Für LAN, HTTPS, Administration und Backups siehe [Mehrspieler und Serverbetrieb](docs/MEHRSPIELER.md).

## GitHub Pages und Testserver

1. In GitHub unter **Settings → Pages → Build and deployment** als Quelle **GitHub Actions** wählen. Der [Pages-Workflow](.github/workflows/pages.yml) prüft das Spiel und veröffentlicht die statische [RiesApps-Startseite](pages/index.html) bei Änderungen auf `main`. Er lässt sich auf `main` auch manuell starten.
2. `riesapps.de` unter **Settings → Pages → Custom domain** eintragen und die DNS-Einträge bei Netcup nach der [GitHub-Anleitung für eigene Domains](https://docs.github.com/de/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site) setzen. Die [CNAME-Datei](pages/CNAME) wird mit veröffentlicht. Nach erfolgreicher DNS- und Zertifikatsprüfung HTTPS für Pages aktivieren. Den DNS-Eintrag für den Testserver bzw. andere bestehende Dienste dabei berücksichtigen.
3. Der Link **Spiel öffnen** führt zum Testserver unter `http://37.120.186.227:11337/`. Das Spiel selbst wird nicht auf GitHub Pages betrieben. Falls sich die Serveradresse ändert, den Link auf der Startseite und die Verweise in dieser Anleitung und der Mehrspieler-Dokumentation aktualisieren.
4. Optional für geteilte GitHub-Links: Unter **Settings → General → Social preview** [`public/social-preview.png`](public/social-preview.png) hochladen. Die [SVG-Vorlage](.github/social-preview.svg) und das [quadratische Logo](public/favicon.svg) liegen im Repo.

Öffentlicher Serverbetrieb (HTTPS/WSS, `PUBLIC_ORIGIN`, Betrieb und Datenschutz) ist in der [Mehrspieler-Dokumentation](docs/MEHRSPIELER.md) beschrieben. Die [Funding-Konfiguration](.github/FUNDING.yml) verweist auf `cbries`; GitHub zeigt das Sponsoring entsprechend der Verfügbarkeit des Sponsors-Profils an.

## Spielmodi

- **Einzelrennen:** 1, 3, 5 oder 8 Runden mit bis zu sieben Gegnern. Rookie, Professional und Expert fahren mit derselben Physik.
- **Zeitrennen:** Ohne Gegner auf persönliche Bestzeit fahren.
- **Freies Training:** Beliebig viele Runden, mit oder ohne Gegner.
- **Zuschauen:** Acht autonome Fahrzeuge. Die automatische Regie bevorzugt Überholvorgänge und Kontakte und wechselt zwischen Kameras.
- **Mehrspieler:** Im Hauptmenü **Mehrspieler** öffnen, einen Raum erstellen oder beitreten und **Bereit** wählen. Bis zu 16 menschliche oder KI-Fahrer teilen sich eine Startampel. Neben Sprints gibt es Rennwochenenden mit Qualifying, Training und reine KI-Übertragungen. Rangrennen liefern getrennte Gesamt- und Saison-Elo-Wertungen. Im laufenden Online-Rennen öffnet Pause nur das lokale Rennmenü.
- **Zuschauen und Replays:** Laufende Online-Rennen per Raumliste oder Einladung beobachten. Aufgezeichnete Rennen herunterladen und später per **Replay öffnen** ohne Multiplayer-Verbindung ansehen.
- **Replay als Video:** Ein gespeichertes Replay öffnen und **Als MP4 speichern** wählen. Das Spiel nimmt die 3D-Ansicht und den Spielton in Echtzeit auf. Der lokale Docker-Server konvertiert mit FFmpeg zu streamtauglichem **1080p/30 fps** und legt die MP4 in `./videos/` ab. Dort bleibt sie auch nach einem Container-Neustart. Im Abschlussdialog lässt sich das Video zusätzlich herunterladen.

Unter **Rennstrecke (Offline)** stehen **Ridge Circuit** (1,28 km, Alpenkurs), **Pine Loop** (1,22 km, enge Waldkurven) und **Summit Run** (1,35 km, schnelle Bögen mit Steigung und Gefälle) zur Wahl. Die Auswahl gilt für Einzelrennen, Zeitrennen, freies Training und Zuschauen. Mehrspielerrennen und deren Replays bleiben auf dem Ridge Circuit.

**Kinoansicht** zeigt das Starterfeld der gewählten Strecke von vorn in der goldenen Stunde. Die Ansicht läuft in Echtzeit und lässt sich mit **Zurück** oder `Esc` schließen, ohne die gespeicherte Umgebung zu ändern. Wer mit diesem Licht fahren möchte, wählt **Sonnenuntergang** unter **Einstellungen → Umgebung**. Die Schatten bleiben auf **Low** deaktiviert.

Unter **Einstellungen** lassen sich der **Fahrername** und eine direkte **HTTPS-Profilbild-URL** speichern. Das eigene Bild wird beim Öffnen des Spiels für die Vorschau vorgeladen; ohne Bild erscheinen Initialen. Im Mehrspieler werden Name und URL beim Erstellen oder Beitreten übertragen. Die Bestenliste übernimmt beide aus dem letzten gespeicherten Ergebnis der jeweiligen Wertung. Andere Fahrerbilder werden erst mit **Profilbilder anderer Fahrer laden** abgerufen. Bilder werden ohne Referrer direkt vom Anbieter geladen.

Streckenauswahl, Einstellungen, Bestzeiten je Strecke, die letzten 20 gewerteten Ergebnisse und freigeschaltete Lackierungen werden pro Browser-Ursprung gespeichert. **Lagoon** wird nach einem selbst gefahrenen gewerteten Rennen freigeschaltet, **Ember** nach einem selbst gefahrenen Sieg mit Gegnern. Mit Autopilot gefahrene Rennen schalten keine Farben und keine persönliche Bestzeit frei.

## Steuerung

| Aktion | Tastatur | Standard-Gamepad | Touch |
|---|---|---|---|
| Lenken | `A`/`D` oder `←`/`→` | Linker Stick | Linke Pfeiltasten |
| Gas / Bremse / nach Stillstand rückwärts | `W`/`S` oder `↑`/`↓` | Rechter / linker Trigger | Rechte Pfeiltasten |
| Handbremse | `Leertaste` | A / Kreuz | Quadrat neben Bremse |
| Kamera wechseln | `C` | Y / Dreieck | KAMERA |
| Eigenes Auto auf die Strecke setzen | `R` | X / Quadrat | — |
| Pause / Fortsetzen | `P` oder `Esc` | Start / Options | Pause |
| Autopilot / automatische Regie umschalten | `T` | Back / Share | AUTO (nur Fahrmodi) |
| Entwicklermodus | `F3` | — | — |

Zum Rückwärtsfahren `S` oder `↓` bis über den Stillstand hinaus halten; der Tacho zeigt `R`. Das funktioniert auch auf Kies und Gras. Auf losem Untergrund wirbeln die Reifen Staub auf, auf trockenem Asphalt rauchen sie beim Driften und starken Bremsen. Bei Regen entsteht Sprühnebel statt trockenem Staub. Die Effekte bleiben auch auf Grafikstufe **Low** aktiv, mit weniger Partikeln.

Unter **Einstellungen → Design** stehen das dunkle **Rieshape Motorsport** und das helle **GTK · Hell** mit cyanfarbenen Akzenten zur Wahl. Im GTK-Hauptmenü bleibt die Rennvorschau auch hinter dem durchscheinenden Menü sichtbar. Die Wahl wird im Browser gespeichert und verändert weder die 3D-Szene noch die Fahrphysik. **Automatisches Gas** ist für neue Spielstände standardmäßig an. Du kannst es in den Einstellungen abschalten; eine gespeicherte Wahl bleibt erhalten. Das Menü bietet außerdem Lenksensitivität, Sound, Vollbild, fünf Grafikstufen und sechs Umgebungen.

Die Ampel am Startbanner schaltet beim Countdown nacheinander drei rote Lichter ein. Grün und „LOS!“ geben den Start frei. Auch im hellen GTK-Design liegt der Countdown auf einer dunklen, leicht durchscheinenden Fläche, damit er vor hellem Asphalt lesbar bleibt. Für einen Drift vor der Kurve bremsen, einlenken, die Handbremse kurz antippen, dann lösen und bei Bedarf gegenlenken. Der Tipp steht auch im Pausenmenü. Die Verfolgerkamera bleibt bei Tempo näher am Auto und senkt sich; Tacho, Fahrphysik und Streckenmaßstab ändern sich dadurch nicht. Wer im Betriebssystem reduzierte Bewegung aktiviert hat, fährt ohne das zusätzliche Absenken, die dynamische FOV-Erweiterung der Fahrkameras und die Randstreifen.

## Entwicklung und Prüfen

```bash
npm test                         # Vitest: Simulation ohne WebGL
npm run simulate                  # 100 vollständige Rennen, Seeds 1–100
npm run build                    # TypeScript Strict Mode und Produktionsbuild
npx playwright install chromium firefox
npm run test:browser             # Playwright gegen den vorab erstellten Build
npm run test:server              # Räume, SQLite-Neustart/Restore und Administration
npm run test:netem               # Linux: Latenz, Jitter, Verlust im isolierten Netzwerk-Namespace
npm run measure:server           # 8, 16, 32, 64, 128 und 256 Headless-Netzwerkclients
```

Die Browser-Messung mit 1920 × 1080 und Screenshots lässt sich mit laufendem Server und `HEADED=1 npm run measure:browser -- http://127.0.0.1:5173` wiederholen. Ohne `HEADED=1` läuft Chromium headless. `ANGLE_VULKAN=1` wählt optional das Vulkan-Backend; die Messausgabe nennt den tatsächlich verwendeten Renderer.

- [Implementierungsplan](docs/PLAN.md)
- [Fahrzeugphysik](docs/PHYSIK.md)
- [Gegner-KI](docs/KI.md)
- [Abschlussbericht mit Messdaten](docs/BERICHT.md)
- [Grafikassets und Lizenzen](ASSETS.md)
