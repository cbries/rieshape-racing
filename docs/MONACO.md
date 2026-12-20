# Monaco – Streets of Monte Carlo

Technischer Bericht zur **inoffiziellen, spielbaren Rekonstruktion** des Straßenkurses. Strecken-ID `monaco`, Datenrevision `799cd7b90ae8`, Stadtmodell `c1645b28cc8c`. Die Umsetzung ist weder eine offizielle Simulation noch eine Vermessung der realen Fahrbahn.

## Streckendaten und Herkunft

| Merkmal | Umsetzung |
|---|---|
| Referenz | [OpenStreetMap-Relation 148194](https://www.openstreetmap.org/relation/148194), Version 61 beim Erzeugen der Daten |
| Nennlänge | 3.337 m, wie in der Relation angegeben |
| Laufzeitdaten | 1.669 Mittellinienpunkte im Abstand von rund 2 m; dieselbe Linie speist Straße, Kollisionsprofil, KI, Zeitmessung, Karte und Höhenprofil |
| Streckenführung | Geordnete OSM-Wege mit expliziter Fahrtrichtung; der Generator prüft Anschluss und geschlossene Runde |
| Geometriebereinigung | Einzelne OSM-Knoten mit mehr als 60° Richtungswechsel (Kreuzungsversatz, etwa der Anschluss von der Avenue d'Ostende auf die Avenue de Monte-Carlo vor Massenet) entfernt der Generator. Danach glättet er die Linie lokal, bis kein Radius unter 9 m bleibt, damit Fahrbahnrand und innere Leitplanke in engen Kurven nicht zurückklappen. Die schmalere Fahrbahn zwischen Fairmont Hairpin und Mirabeau Bas (4,30 → 3,85 m halbe Breite) läuft über 16 m ein und aus statt in einer Stufe |
| Horizontale Skalierung | Die zusammengesetzte Linie maß vor der Skalierung rund 3.306,5 m und wird mit Faktor `1.0092221` auf die Nennlänge gebracht |
| Abschnitte | 15 benannte Einträge von Start/Ziel über Sainte-Dévote, Fairmont Hairpin und Tunnel bis Antony Noghès |
| Tunnel | Modellierter Bereich von Station 1.465 bis 1.882 m |

Die Streckenmitte ist aus den OSM-Straßengeometrien abgeleitet und keine amtlich vermessene Asphaltmitte. OSM enthält für diese Relation keine Höhendaten: Das Höhenprofil ist eine ausdrücklich **ungefähre Annahme**, keine DEM-Auswertung. Der Generator legt 15 Stützhöhen auf die Abschnittsanfänge, unter anderem Start/Ziel 3 m, Massenet 43 m, Casino Square 46 m, Fairmont Hairpin 30 m, Portier 13 m und Piscine 4 m. Dazwischen interpoliert er monoton kubisch nach Fritsch–Carlson, also ohne Über- oder Unterschwinger. Damit steigt die Strecke rund 43 m vom Hafen zum Casino. Die steilste Rampe liegt mit etwa 9 % in Beau Rivage, das stärkste Gefälle mit etwa 9,5–9,8 % zwischen Casino Square und Mirabeau Haute. Das entspricht der Größenordnung öffentlich beschriebener Werte (gut 40 m Höhenunterschied, bis etwa 12 % Steigung), ist aber keine Messung. Auch Fahrbahnbreiten und Tunnelgeometrie sind für die Spielbarkeit angenähert.

Die lokalen Daten liegen in [`src/track/monaco.json`](../src/track/monaco.json). [`scripts/generate-monaco.py`](../scripts/generate-monaco.py) verwendet ausschließlich die Python-Standardbibliothek und ruft zum erneuten Erzeugen die OSM-API ab:

```bash
python3 scripts/generate-monaco.py
```

Spielen und Bauen lesen die eingecheckten Daten lokal und benötigen dafür keine externe API-Verbindung.

**Datenlizenz und Quellenangabe:** Streckenverlauf und Stadtmodell © [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Herkunft und Lizenz stehen auch in beiden Datendateien. Die ODbL ist keine Markenfreigabe; eine offizielle Freigabe für Namen oder Streckensilhouette wird nicht behauptet.

## Stadtmodell

Die Umgebung stammt ebenfalls aus OpenStreetMap. [`scripts/generate-monaco-city.py`](../scripts/generate-monaco-city.py) fragt Gebäude, Küstenlinie, Hafenanlagen, Straßen, Grünflächen, Pools und Einzelbäume über die Overpass-API ab. Das Skript nutzt nur die Python-Standardbibliothek und richtet alles an der Strecke aus. Es liest dafür `src/track/monaco.json` und muss nach einer neuen Streckenrevision erneut laufen:

```bash
python3 scripts/generate-monaco-city.py
python3 scripts/generate-monaco-city.py --cache /tmp/monaco-osm.json  # Rohantwort speichern bzw. wiederverwenden
```

Das Ergebnis [`src/track/monaco-city.json`](../src/track/monaco-city.json) umfasst rund 316 KB, gzip-komprimiert rund 107 KB, und wird mit dem Spiel ausgeliefert. [`src/rendering/monaco.ts`](../src/rendering/monaco.ts) baut daraus zur Laufzeit:

| Element | Umsetzung |
|---|---|
| Gebäude | 2.015 OSM-Grundrisse als Baukörper mit prozeduralen Fassaden: Lochfenster, Balkonbänder, Glasfassaden, Fensterläden und Läden mit Schildern im Erdgeschoss. Nachts leuchten Fenster. Höhen stammen aus `height` oder `building:levels`; fehlen sie, gilt eine deterministische Schätzung nach Grundfläche. Casino, Hôtel de Paris, Fairmont, Fürstenpalast, Kathedrale und Ozeanographisches Museum haben feste Höhen, weil ihre OSM-Angaben fehlen oder nur den Sockel beschreiben |
| Wasser | Küstenlinie und Hafenbecken aus OSM mit bewegter Wasseroberfläche, Kaimauern, Felsküste und Strand. Dazu kommen 35 Stege und Molen, 334 Yachten in drei Größen mit leichtem Wellengang und 121 Pools |
| Stadtboden | Gepflasterte Flächen mit 800 eingezeichneten OSM-Straßenzügen sowie Gehwege und Bordsteine entlang der Strecke. Grün gibt es nur in den 141 OSM-Park-, Garten- und Waldflächen. Die 3.126 Bäume (Palmen, Kiefern, Laubbäume) stammen aus OSM-Einzelbäumen und Grünflächen. Im 80-m-Streifen um die Strecke sind rund 12 % der Landfläche grün |
| Gelände | Angenähertes Relief aus Streckenhöhen und Abstand zum Meer, der Rocher von Monaco-Ville nach den OSM-Felskanten und ein Hinterland mit ansteigenden Hängen |
| Überbauung | Zwei reale Gebäude überspannen die Fahrbahn: das Haus bei Portier (Station 1.415,5–1.439,6 m) und eines am Tunnelausgang (1.881,4–1.887,5 m). Ihre Teile über der Strecke liegen auf Durchfahrtshöhe; beide Durchfahrten haben eine Betondecke mit Lampen. Ihre Länge richtet sich nach der ganzen Fahrbahnbreite, nicht nur nach der Mittellinie. Der Tunnel hat Lampenreihen und eine Grundhelligkeit |
| Tribüne | Steht hafenseitig auf freier Kaifläche an der Piscine (Station 2.791–2.837 m), rund 2 m von der Leitplanke entfernt. Eine Sperrzone hält OSM-Gebäude und Bäume fern; Boxengebäude und Boxengasse bei Start/Ziel haben eigene Sperrzonen |

Das Relief und fehlende Gebäudehöhen sind Annahmen. Die Grundrisse, Wasserflächen, Parks und Bäume folgen dem OSM-Stand vom 20.12.2026.

## Spielintegration

Monaco ist als reguläre Strecke registriert und in der Offline-Auswahl, der Streckenvorschau mit Höhenprofil, der Rennanzeige und den Streckendaten-Downloads berücksichtigt. Die Streckenrevision trennt lokale Bestzeiten von späteren Datenständen. Startaufstellung, 3D-Straßenreaktion, KI-Lenkbereich, Rundenfortschritt und Kontrollpunkte berücksichtigen die engen und räumlich nahen Streckenabschnitte. Der Fortschritt wird bei der Projektion zusätzlich an die vorherige Station gebunden, damit parallele oder benachbarte Straßen nicht beliebig als Streckenfortsetzung gewählt werden.

Mehrspieler und Replays verwenden dieselbe zentrale Strecken-ID und Versionskennung wie die übrigen Strecken. Die lokale Testreihe prüft keine vollständige Live-Mehrspieler-Sitzung auf Monaco-spezifischen Servern; diese Integration ist daher nicht mit einem eigenständigen Ende-zu-Ende-Mehrspielertest gleichzusetzen.

## Darstellung und Fahrversuch

Die Strecke verläuft durch das Stadtmodell aus dem vorigen Abschnitt. Die Fairmont-Haarnadel liegt bei etwa 1.138 m; der getestete Wegpunkt ist rund 3,91 m halbbreit, hat eine Krümmung von etwa `−0,063 m⁻¹` und ein KI-Zieltempo von rund 11,5 m/s.

Ein reproduzierbarer Headless-Lauf mit acht Professional-KI-Fahrzeugen, Seed 42 und einer Runde dauerte 19.124 Simulationstakte. Alle acht Fahrzeuge beendeten die Runde nach **151,975–159,367 s**; es gab **0 Resets, 0 ungültige Runden und 0 übersprungene Kontrollpunkte**, außerdem 4 Kontakte und 0 Übergänge abseits der Strecke. Das ist ein einzelner Regressionstest, keine statistische Aussage über alle Seeds oder Fahrerstärken.

## Validierung und Grenzen

- `npm run build`: TypeScript-Prüfung und Produktionsbuild erfolgreich. Vite meldet weiterhin den großen JavaScript-Chunk als Warnung.
- `npm test`: 13 Testdateien und 64 Tests erfolgreich. Die Monaco-Tests prüfen Routendaten, Fahrbahnrand und Leitplanken ohne Rückwärtsfalte oder Breitensprung, das Höhenprofil (Casino über dem Hafen, keine Rampe über 12 %), das Stadtmodell und ein reproduzierbares Acht-Fahrzeuge-Rennen. Beim Stadtmodell geht es um Häuser über der Fahrbahn nur an überdachten Stellen, die Tribüne außerhalb von Gebäuden auf trockenem Kai, Hafenwasser jenseits der Leitplanke und den Grünanteil.
- `npm run test:browser`: 24 Tests bestanden, 6 übersprungen, 2 fehlgeschlagen. Alle Firefox-Tests bestehen. Die zwei Chromium-Fehlschläge betreffen die bestehenden Tests „rendert WebGL …“ und „speichert Einstellungen …“, die nicht auf Monaco fahren. Unter dem Software-Renderer SwiftShader meldet Three.js dort Shader-Validierungsfehler. Beide Tests schlagen auf dem unveränderten Stand ohne Monaco genauso fehl.
- Monaco im Browser: Zeitrennen mit dem Vite-Entwicklungsserver in Chromium (ANGLE) und Firefox, jeweils ohne Konsolenfehler. Geometrien und Texturen bleiben über drei Neustarts gleich (295 und 36). Tag, Nacht, Tunnel, Portier und Hafen wurden zusätzlich anhand von Screenshots geprüft. Ein eigener Monaco-Browsertest ist nicht Teil der Suite.
- Nicht enthalten sind vermessene Höhendaten für Strecke und Gelände, gemessene Gebäudehöhen dort, wo OSM keine angibt, detaillierte Einzelmodelle bekannter Gebäude und eine offizielle Lizenz- oder Markenfreigabe.
