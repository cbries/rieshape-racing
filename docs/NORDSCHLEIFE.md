# Nürburgring Nordschleife – Green Hell

Technischer Bericht zur **inoffiziellen Rekonstruktion** in Rieshape Racing. Strecken-ID `nordschleife`, Datenrevision `1768d472ed88`.

Die Strecke ist die vollständige **20,832-km-Runde im Uhrzeigersinn ab T13**. Der südlich anschließende Grand-Prix-Kurs der Referenzkarte gehört nicht zu dieser Runde. Das frühere Oval ist ersetzt: Fahrbahn, Kollisionen, KI, Kameras, Vorschau, Höhenprofil und Minikarte verwenden dieselbe geografische Linie. Die Karte ist nach Norden ausgerichtet und kein eingebundenes Bild.

## Spielen

- **Rennstrecke (Offline) → Nürburgring Nordschleife** zeigt die Karte, Fahrtrichtung, das Höhenprofil und die persönliche Bestzeit. Einzelrennen, Zeitrennen und Zuschauen unterstützen 1, 2, 3, 5 und 8 Runden. Freies Training läuft ohne Rundengrenze.
- **Challenge** startet eine Runde gegen sieben Experten. Für den Sieg zählen Platz eins und eine Fahrt ohne Autopilot, Kinderfahrmodus oder Zurücksetzen.
- **Zeitrennen** zeigt nach der ersten selbst gefahrenen Bestzeit ab T13 einen kollisionsfreien Ghost. Gespeichert werden Position entlang der Strecke, seitlicher Versatz, Ausrichtung und Höhe mit 10 Hz, maximal 40 Minuten pro Runde. Bei einer neuen Streckenrevision entfallen nur die veralteten Nordschleifen-Zeiten, Ergebnisse und Ghost-Daten.
- Unter **Mehrspieler → Erstellen → Rennstrecke** wählt die Raumleitung den Kurs. Die Schaltfläche **Rangliste** auf der Streckenkarte öffnet die Nordschleifen-Wertung auf dem verbundenen Server. Online-Rennen und Replays ändern die gespeicherte Offline-Strecke nicht.
- **F3** zeigt u. a. Mittellinie, KI-Linie, Bremszonen, Messpunkte, Leitplanken und Geländekacheln. Die Telemetrie enthält das Höhenprofil mit Positionsmarker, Längs- und Querneigung, Haftung, Kompression, Flugzeit, Zielgeschwindigkeit, Bildzeiten und Speicherobjekte. Ohne F3 bleiben die Hilfslinien ausgeblendet.

## Herkunft und Nutzungsrechte

| Quelle | Verwendung und Genauigkeit |
|---|---|
| [Streckenbetreiber](https://nuerburgring.de/info/nuerburgring/race-tracks/nordschleife?locale=de) und [Streckenpläne](https://www.nordschleife1927.de/nuerburgring/streckenplan) | Vergleich von Länge, Richtung, Kurvenzahl und Höhenprofil. Die mitgelieferte Karte diente zum visuellen Vergleich. Keine Kartengrafik wurde übernommen. |
| [OpenStreetMap, Relation 38566](https://www.openstreetmap.org/relation/38566) | 53 verbundene Wege, 1.067 unterschiedliche Positionen, Namen, Breiten und Brückenkennzeichen. Relation v60, Zeitstempel `2026-11-30T19:03:17Z`. Punktabstände ca. 0,5–544 m; keine garantierte Vermessungsgenauigkeit. Die [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) bietet eine alternative Abfrage derselben Daten. Für die bekannte Relation genügt die [OSM-API mit allen Mitgliedern](https://api.openstreetmap.org/api/0.6/relation/38566/full.json). |
| [Rheinland-Pfalz DGM1](https://geoshop.rlp.de/opendata-dgm1.html) · [Produkt](https://geoshop.rlp.de/files/anpassungen/hvd/products/dgm1.json) · [Metadaten bei T13](https://geobasis-rlp.de/data/dgm1/current/metadata/dgm1_32_354_5578_1_rp_2025_meta.xml) | 56 GeoTIFF-Kacheln des Jahrgangs 2025, jeweils 1 km² mit 1-m-Gitter, aus Bodenpunkten der Laserscanbefliegung. ETRS89 / UTM 32N (EPSG:25832), Höhen über NHN (DHHN2016). Bei geringem Bewuchs nennt das Land ±10 cm plus 5 % der Gitterweite in flachem, plus 20 % in steilem Gelände. Das ist die Produktangabe, nicht die Genauigkeit der rekonstruierten Straße. |
| [Copernicus DEM](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM) | Geprüft, nicht verwendet. GLO-30/90: 30/90 m, freie Lizenz mit Quellenpflicht, absolute vertikale Genauigkeit unter 4 m bei 90 % (LE90). EEA-10: eingeschränkter Zugang. Das Oberflächenmodell enthält auch Baumkronen und Bauwerke. |
| [USGS SRTM 1 Arc-Second Global](https://www.usgs.gov/centers/eros/science/usgs-eros-archive-digital-elevation-shuttle-radar-topography-mission-srtm-1) | Geprüft, nicht verwendet. Offen verteilte Radardaten, nominell ca. 30 m, nördlich von 50° auf 2 × 1 Bogensekunden abgetastet. [Missionsziel](https://www.usgs.gov/centers/eros/science/usgs-eros-archive-digital-elevation-srtm-mission-summary): absolut 16 m vertikal bei 90 %. Wie Copernicus zu grob für das Querprofil einer 7–12 m breiten Straße. |

**Streckenverlauf:** © [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Der [reduzierte Quellstand](../scripts/nordschleife-osm.json) und die [bearbeitete Stationsdatenbank](../src/track/nordschleife.json) stehen unter ODbL 1.0. Letztere ist im Spiel unter **Quellen & Lizenzen → Bearbeitete Streckendaten** herunterladbar.

**Höhendaten:** [DGM1](https://geoshop.rlp.de/opendata-dgm1.html) © GeoBasis-DE / LVermGeoRP 2026, [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0), [www.lvermgeo.rlp.de](https://www.lvermgeo.rlp.de/) [Daten bearbeitet]. Bei Weitergabe beide Quellenvermerke und die jeweiligen Lizenzbedingungen beachten.

**Grafik:** Asphalt 024 A, Gravel 023 und Grass 001 von ambientCG sowie das HDRI Kloofendal 48d Partly Cloudy von Greg Zaal / Poly Haven sind lokal mitgelieferte CC0-Assets. [Quellen und Lizenzen](../ASSETS.md) und [Prüfsummen](../public/assets/manifest.json) dokumentieren die Einzeldateien. Die Nürburg ist ein eigenes Turm- und Mauermodell am [ungefähren Standort](https://de.wikipedia.org/wiki/N%C3%BCrburg_(Burg)). Vegetation, Streckeneinrichtung, Betonplatten, Beschilderung und Fantexte entstehen prozedural. Keine offiziellen Logos, Sponsorenmotive oder aus anderen Rennspielen extrahierten Inhalte.

**Vor einer Veröffentlichung:** Die offenen Datenlizenzen erteilen keine Markenrechte. Der [Betreiber](https://nuerburgring.de/business/vip-business/licensing?locale=de) weist insbesondere auf den Schutz der Logos und Streckensilhouetten hin. Die Zulässigkeit der vorgesehenen öffentlichen oder kommerziellen Verwendung von Namen und Silhouette ist gesondert mit dem Rechteinhaber zu klären. Es liegt keine offizielle Freigabe vor.

## Geodaten reproduzieren

Spielen, Bauen und Docker benötigen **weder Python noch externe Geodaten-APIs**. Nur zum erneuten Erzeugen der lokalen Daten aus dem Repository-Stamm (getestet mit Python 3.15.2):

```bash
python3 -m venv /tmp/rieshape-nord-venv
/tmp/rieshape-nord-venv/bin/python -m pip install numpy==2.5.5 Pillow==12.3.0 utm==0.8.1
/tmp/rieshape-nord-venv/bin/python scripts/generate-nordschleife.py
```

Der [Generator](../scripts/generate-nordschleife.py) verwendet standardmäßig den mitgelieferten OSM-Stand. Fehlende 2025er Höhenkacheln lädt er in `.asset-cache/nordschleife/` (hier ca. 89 MiB; von Git und Docker ausgeschlossen). Für eine spätere bitgleiche Wiederholung die Kacheln aufbewahren: Der [Landesindex](https://geobasis-rlp.de/data/dgm1/current/meta4/dgm1_tif_07.meta4) verweist auf den jeweils aktuellen Bestand. `--import-osm <Dateipfad>` importiert die vollständige Relation aus einer lokalen JSON-Datei; `--import-osm latest` **ersetzt** den Quellstand durch einen neuen API-Abruf. Änderungen vor einer Übernahme erneut prüfen.

1. **Import:** Die Endknoten der Einbahn-Wege müssen zusammenpassen und genau eine geschlossene Runde ohne Verzweigung ergeben. Ausgangspunkt ist T13, OSM-Knoten `65385934` (50,3382678° N, 6,9498572° E). Der Generator prüft außerdem Gebiet, Stützpunktabstände, Breiten, Rasterlage, Höhenwerte und Gesamtlänge.
2. **Lokale Koordinaten:** OSM-Breiten und -Längen werden in UTM-Zone 32N projiziert. Vor der Längennormierung gilt in Metern `x = Ost − 355000`, `z = 5580000 − Nord`, `y = Höhe`. Norden ist damit oben auf dem Bildschirm. Der Abgleich mit dem ETRS89-Gitter ist keine geodätische Feintransformation mit Bezugsepoche.
3. **Linie und Höhen:** Eine nach Sehnenlänge parametrisierte Hermite-Interpolation berücksichtigt die ungleichen Punktabstände. Die Abtastung erfolgt zunächst etwa meterweise. Das DGM wird bilinear an den Zellzentren ausgewertet. Bei den fünf markierten Brücken (Beginn bei 77, 1.817, 7.948, 17.839 und 20.689 m) ersetzt eine Interpolation zwischen den Zufahrten den Talboden. Die Querneigung folgt aus der Höhendifferenz 2 m beiderseits der Mittellinie, begrenzt auf ±9 % vor der Modellierung der Karussells. Periodische Gaußfilter: Lage σ 4 m, Höhe 5 m, Querneigung 10 m, Breite 14 m.
4. **Länge und Export:** Die geglättete 3D-Linie maß zunächst 20.815,10 m. Nur die horizontalen Koordinaten werden mit `1,000833165` skaliert (rund +0,083 %). Die Höhen bleiben unverändert. Gespeichert werden 2.604 Stationen alle 8 m: Ost-, Höhen- und Südwerte in mm, volle Breite in cm und Querneigung in Promille. Die ersten zwölf Hexstellen des SHA-256 über Stationen, Abschnitte und Brücken bilden die Revision. Das separate [Umgebungsraster](../src/track/eifel.json) enthält 200 × 175 Höhen in Dezimetern über 8 × 7 km, etwa alle 40 m.
5. **Laufzeit:** Die periodische Catmull-Rom-Interpolation in [Track](../src/track/track.ts) liefert 10.416 Punkte im Nennabstand von 2 m. Daraus entstehen die Straßen- und Kollisionsprofile, die Ideallinie, die Zeitmessung sowie beide Karten und das Höhenprofil. Nur sichtnahe Meshes werden aufgebaut; die Simulation wartet nicht auf den Grafik-Worker.

Der erneute Import des vollständigen OSM-Datensatzes und die Erzeugung aus dem lokalen Quellstand lieferten dieselben Dateien:

| Datei | Byte | SHA-256 |
|---|---:|---|
| `scripts/nordschleife-osm.json` | 28.873 | `4cb0870b1cb1adf1ed98023aa46f9b8f11fdb5adce97e33c0e894cb5f2ba8dd1` |
| `src/track/nordschleife.json` | 102.059 | `b571834977a64e10bf18999172e79674203250dd3fc0b3ffe0521cc36fab0c7a` |
| `src/track/eifel.json` | 176.437 | `b093c501971b113407f7da4390e0f9927ffc790a95f426bad6a9fc4b08134e01` |

## Vergleich mit der realen Strecke

Für **alle 1.067 OSM-Positionen** wurde der nächste Punkt auf einem horizontal projizierten Segment der fertigen Linie gesucht, einschließlich des Schlusssegments. Der Median des Abstands beträgt **1,687 m**, das 95. Perzentil **2,590 m**, das Maximum **3,191 m**. Die Stationen durchlaufen die Runde in korrekter Reihenfolge, ohne Rücksprung. Das misst die Übereinstimmung mit OSM an dessen Stützstellen, keine garantierte Abweichung von der realen Asphaltmitte.

Der Generator prüft die gerundeten Exportdaten mit derselben Interpolation und bricht bei einem Abstand ab 5 m, Nullsegmenten oder falscher Reihenfolge ab. Gegenproben mit vertauschten und rückwärts angeordneten Punkten, genau 5 m Versatz und einem Nullsegment wurden abgewiesen; ein anderer Startindex einer korrekten Runde blieb zulässig. Eine unabhängige Prüfung direkt an den TypeScript-Punkten ergab dieselben Abstände. Der [Regressionstest](../tests/nordschleife.test.ts) prüft zusätzlich neun UTM-Landmarken, Umlaufsinn, Anschluss an T13 und die Gerade.

| Merkmal | Ergebnis im Spiel | Einordnung |
|---|---|---|
| Länge | 20.831,94 m über alle 3D-Segmente einschließlich Schluss; Segmentlängen 1,968–2,020 m | Soll und Zeitmessung 20.832 m |
| Kurven und Abschnitte | 43 benannte Abschnittseinträge; T13 liegt beiderseits der Linie | Die Zahl von 73 Kurven stammt vom Betreiber, nicht aus einer automatischen Zählung von Krümmungsextrema. |
| Höhe | 334,83 m bei Station 8.028 bis 627,47 m bei 112; Differenz 292,64 m | Betreiberangabe rund 300 m; Tiefpunkt bei Breidscheid/Ex-Mühle, Hochpunkt nach T13 |
| Breite | ca. 7–12 m | Aus OSM je Weg, mit geglätteten Übergängen; keine Einzelvermessung der Fahrbahnränder |
| Steigung/Gefälle | −14,25 bis +15,52 % bezogen auf die Horizontale; −14,10 bis +15,34 % bezogen auf den Stationsabstand der Simulation | Steilster Anstieg bei 12.844 m Richtung Hohe Acht, stärkstes lokales Gefälle bei 15.756 m am Sprunghügel. Der Betreiber nennt bis zu +18 %, die Streckenpläne +17 % und jeweils −11 % in der Fuchsröhre (Spiel dort −11,81 % nach Stationsabstand). |

Die Neigungswerte sind lokale Differenzen über zwei 2-m-Schritte. Raster, Linienlage und Glättung beeinflussen lokale Spitzen. Die Höhen wurden nicht nachträglich auf die veröffentlichten Extremwerte verzerrt.

### Orientierung auf der Runde

Die folgende Auswahl gibt den **Beginn** der jeweiligen OSM-Abschnitte an, nicht den Kurvenscheitel. Alle Einträge einschließlich Zwischenabschnitten stehen im Feld `sections` der [Streckendaten](../src/track/nordschleife.json).

| Ab T13 | Abschnitt | Höhe am Beginn | Charakteristik der Umsetzung |
|---:|---|---:|---|
| 0 m | T13 | 624 m | Startaufstellung, Ampel, Messlinie, Kontrollgebäude |
| 691 m | Hatzenbach | 585 m | Kurvenfolge nach der Sabine-Schmitz-Kurve, weiter über Hocheichen und Quiddelbacher Höhe |
| 2.218 m | Flugplatz | 577 m | Kuppe vor Schwedenkreuz und Aremberg |
| 4.058 m | Fuchsröhre | 514 m | Gefälle bis rund 449 m, Kompression, Gegenanstieg zum Adenauer Forst |
| 6.137 m | Kallenhard | 458 m | Nach Metzgesfeld über Wehrseifen hinunter nach Breidscheid und Ex-Mühle |
| 8.834 m | Bergwerk | 360 m | Anstieg über Kesselchen, Mutkurve und Klostertal |
| 11.963 m | Caracciola-Karussell | 557 m | Betonmulde mit Plattenfugen und höherer, befahrbarer Asphaltlinie; kleinster modellierter Radius ca. 31 m |
| 12.115 m | Hohe Acht | 558 m | Weiter bergauf, dann über Hedwigshöhe, Wippermann und Eschbach |
| 14.135 m | Brünnchen | 554 m | Zuschauer und Camping am Streckenrand |
| 14.809 m | Pflanzgarten | 561 m | Senken, Sprunghügel und Stefan-Bellof-S vor Schwalbenschwanz |
| 16.767 m | Kleines Karussell | 550 m | Zweite, flachere Betonmulde, danach Galgenkopf |
| 17.867 m | Döttinger Höhe | 554 m | Schnelle Gerade mit Windschatten, weiter über Antoniusbuche und Tiergarten |
| 20.302 m | Hohenrain | 596 m | Schikane, ab 20.710 m wieder T13 |

## Fahrverhalten und Wertung

**Fahrbahn.** Die [Physik](PHYSIK.md) läuft mit 120 Hz. Schwerkraft wirkt längs und quer; Lastverlagerung, Kompression und Entlastung ändern die nutzbaren Reifenkräfte. Bei negativer Radlast fliegt das Fahrzeug ballistisch bis zur Landung. Die Haftungsfaktoren vor Wetter und Radlast sind 1,00 auf Asphalt, 0,92 auf Beton, 0,62 auf Kies und 0,48 auf Gras. Die gedrehte Fahrzeughülle trifft die Leitplanken an der örtlichen halben Straßenbreite plus 4,60 m.

Die Karussells sind modellierte Querschnitte: von 11.960–12.124 m bzw. 16.900–17.016 m mit je 22 m weichem Ein- und Auslauf. Der Betonbereich liegt zwischen −1,25 und +3,50 m seitlichem Versatz. Der zusätzliche Neigungsanteil beträgt maximal 0,47 bzw. 0,23. Zusammen mit der Grundneigung wurden auf der Innenlinie etwa −56 % bzw. −31 % beobachtet. Rendering und Kontaktberechnung verwenden dieselbe Höhenfunktion.

**Fahrversuche.** Mit Vollgas aus 10 m/s ergaben sich nach einer Sekunde bergab bei 4.480 m 20,59 m/s und bergauf bei 12.840 m 18,16 m/s. Bei 49 m/s in der Fuchsröhre erreichte die normierte Kompression 0,52. Mit absichtlich hohen 69 m/s am Sprunghügel betrug die maximale Bodenfreiheit über der Kontaktfläche ca. 2,5 cm; nach einer Sekunde stand das Fahrzeug wieder auf der Fahrbahn. Die Experten-KI hob im Dauertest nicht ab. Auf der Döttinger Höhe erreichte ein Verfolger aus 58 m/s nach einer Sekunde bei 12 m Abstand 60,25 m/s, ohne Windschatten 59,65 m/s. Bei 3 m Spurversatz oder 35 m Abstand entfiel der Vorteil.

**Gegner.** Die [KI](KI.md) berücksichtigt die Krümmung am Fahrzeug sowie 36 m davor und dahinter. Kuppen, Querneigung, Gefälle und Nässe beeinflussen das Tempo. Zwei rückwärts laufende Durchgänge übertragen Bremsgrenzen über T13 hinweg. Die KI überholt nur bei freier Spur und wenn das Manöver auch 45 und 90 m weiter erlaubt ist. Die Fahrer unterscheiden sich u. a. in Reaktion, Risikobereitschaft, Bremspunkt und Lenkfehlern. Bei Stillstand versuchen sie zunächst selbst, sich zu befreien.

**Wetter.** Klarer Tag, Morgendämmerung, Sonnenuntergang, Nacht, Bewölkung, Regen und Nebel stehen offline und im Raum zur Wahl. Nebel verkürzt die Sicht bei trockener Fahrbahn. Bei Regen berechnen Server und Clients aus Station und Rennuhr dieselbe [Schauerstärke](../src/game/rules.ts). Der Haftungsfaktor ist `1 − 0,26 × Schauerstärke`. Damit wechseln nasse und abtrocknende Bereiche kontinuierlich über T13 hinweg. Fahrbahnglanz, Sicht, Tropfen und Sprühnebel richten sich nach dem Bereich des beobachteten Autos.

**Zeitmessung.** Fortschritt ist vorzeichenbehaftete Distanz entlang der Straße, nicht die Luftlinie zum Ziel. Nach dem ersten Überfahren der Messlinie werden 2.315 aufeinanderfolgende Kontrollpunkte im Abstand von ca. 9 m geprüft. Die drei Sektoren enden bei ca. 6.947, 13.885 und 20.832 m. Grenzübertritte werden innerhalb eines Physikschritts interpoliert. Rückwärtsfahrt vergibt keine doppelten Zeiten. Sprünge über 3 m pro Schritt und übersprungene Kontrollpunkte entwerten die Runde; Zurücksetzen schenkt keine Distanz. Im Test ergaben sowohl die 43 Abschnittszeiten als auch die drei Sektorzeiten jeweils die Rundenzeit.

**Online.** Der [Server](MEHRSPIELER.md) simuliert den gewählten Kurs für bis zu 16 Autos. Eingaben kommen vom Client, Position, Zeiten und Zieleinlauf vom Server. Raum und Startaufstellung enthalten die Kursrevision. Ausgeschiedene Fahrer bleiben als DNF in den Ergebnissen und im Replay, ohne KI oder Kollisionen zu beeinflussen. Das Standardbudget beträgt 1.320 s pro Nordschleifenrunde, im Training 1.800 s; nach dem ersten Zieleinlauf verbleiben höchstens 360 s.

Frontend und Server gemeinsam aktualisieren (Protokoll 3, Simulation 4). SQLite-Schema 5 trennt freie Rangliste, Gesamt- und Saison-Elo sowie Profilverlauf nach Kurs und Revision. Vorhandene Ergebnisse bleiben Ridge Circuit, Revision `1`, zugeordnet. Vor einem Update [Backup erstellen](MEHRSPIELER.md#backup-restore-und-update). Replay v2 enthält Strecke, Revision, seitliche Position, Federung, Flug, Zeiten und Ausfälle. Die Aufzeichnung erfolgt mit höchstens 10 Hz und bei langen Rennen in größeren Intervallen, damit sie in 32 MiB passt. Die Interpolation folgt auch dann der Straße. Alte Ridge-Replays (v1) bleiben lesbar.

## Rendering und Messwerte

Die Fahrbahn ist in Abschnitte von 96 Wegpunkten (ca. 192 m) aufgeteilt. Der unmittelbar benötigte Bereich wird synchron erzeugt, weitere Abschnitte nach Sichtweite und Geschwindigkeit über mehrere Bilder verteilt. Die Kollisionsdaten bleiben vollständig im Speicher. Ein bei Streckenwahl gestarteter Worker erzeugt Gelände und Vegetationspositionen mit maximal drei offenen Aufträgen und überträgt die Arrays ohne Kopie. Der Worker ist im Browser-Bundle eingebettet, damit ein bereits geöffnetes Spiel auch offline erstmals ein Nordschleifen-Replay laden kann.

Die 192-m-Geländekacheln haben 6 m Gitterweite in der Nähe und 24 m in der Ferne. Böschungen gehen in das vereinfachte Umgebungsmodell über. Die Basisradien betragen 365/500/620/770 m für Low bis Ultra, 910 m für Cinematic. Entfernte Kacheln werden freigegeben, außerhalb des Sichtfelds liegende Objekte verworfen. Nadel- und Laubbäume, Unterholz, Leitplanken und Streckeneinrichtung nutzen Instancing. Die Pflanzpositionen sind je Kachel deterministisch und liegen auf den tatsächlich gezeichneten Dreiecken.

Straßenbänder werden je Material zusammengefasst. Schilder und Graffiti teilen einen Texturatlas. PBR-Materialien mit Normal-, Rauheits- und AO-Karten, HDRI, Gummispuren, Reparaturstellen, Randsteine und ab Medium dynamische Schatten ergänzen die Strecke. Fangzäune, Streckenposten, Entfernungsschilder, Überführungen und Zuschauerbereiche sind stilisiert, keine Inventur der realen Anlage.

### Bewegte Browsermessungen

Linux, Intel Core Ultra 9 285H, Chromium 149.0.7827.55 headless, `ANGLE (Intel, Mesa Intel(R) Graphics (ARL), OpenGL 4.6)`. Produktionsbuild, 1.920 × 1.080 CSS-Pixel, Skalierungsfaktor des Geräts 1, acht fahrende KI-Autos. Je Profil rund 20 s ab kurz nach dem Start, etwa 1.201 Intervalle. Gemessen wurden Abstände der `requestAnimationFrame`-Zeitstempel (rAF) und zusätzlich die realen Abstände der Callback-Aufrufe mit `performance.now()`. Beides sind keine GPU-Zeitmessungen.

| Profil | Menü / erster Bildinhalt (ms) | Interner Puffer | FPS | rAF Ø / P95 / Max. (ms) | Callback P95 / Max. (ms) | JS-Heap (MiB) |
|---|---:|---:|---:|---:|---:|---:|
| Low | 4.534 / 3.588 | 1.324 × 745 | 60,00 | 16,67 / 16,7 / 16,8 | 18,0 / 28,8 | 16,91 |
| Medium | 4.445 / 3.544 | 1.612 × 907 | 60,00 | 16,67 / 16,7 / 16,8 | 18,0 / 31,0 | 13,77 |
| High | 4.356 / 3.436 | 1.612 × 907 | 60,00 | 16,67 / 16,8 / 16,8 | 18,0 / 33,1 | 24,84 |
| Ultra | 4.511 / 3.584 | 1.612 × 907 | 60,00 | 16,67 / 16,8 / 16,8 | 18,3 / 31,3 | 16,47 |
| Medium, F3 durchgehend | 4.435 / 3.532 | 1.459 × 820 | 60,00 | 16,67 / 16,8 / 16,8 | 19,3 / 30,7 | 26,94 |

In diesen Kurzläufen lag kein rAF-Intervall über 33,43 ms. Die F3-Stichproben nach der Messung zeigten von Low bis Ultra 81/103/124/152 Draw Calls, 8/9/9/11 Straßenabschnitte und 23/34/48/68 geladene Geländekacheln. Direkt beim Einschalten von F3 trat einmal eine Anzeige von 35,2 FPS auf; die Werte stabilisierten sich nach etwa 1,5 s. Deshalb die separate Messung mit durchgehendem F3.

Beim Kaltstart dauerte allein der erste WebGL-Kontext 2.574 ms mit der Nordschleife zuerst bzw. 2.601 ms mit Ridge zuerst. Ein zweiter Kontext benötigte 14–15 ms. Der aktuelle Build umfasst 1.077,63 kB JavaScript (347,83 kB gzip), einschließlich des Workers. Vite warnt vor der Chunkgröße über 500 kB. Die zusätzlich als Download ausgelieferte Stationsdatei wurde über HTTP bytegenau geprüft.

### Vollständige Runde mit WebGL

Eine zusätzliche Messung auf demselben Rechner lief im Modus **Zuschauen**, eine Runde, acht Experten, klarer Tag, Medium, feste Verfolgerkamera auf dem ersten Startplatz. Vom Ausblenden des Startsignals bis zum Ergebnis wurden in **595,576 s** insgesamt **35.735 Bildintervalle** gemessen: im Mittel **60,00 FPS** bei einem internen Puffer von **1.612 × 907**. Alle 43 Abschnittseinträge erschienen in der richtigen Reihenfolge. Alle acht Fahrer kamen ins Ziel (Rundenzeiten 9:36,994 bis 9:54,164). Keine Browserfehler und kein Verlust des WebGL-Kontexts.

| Messung | Ø (ms) | P95 (ms) | P99 (ms) | Max. (ms) | Über 33,43 ms |
|---|---:|---:|---:|---:|---:|
| rAF-Zeitstempel | 16,67 | 16,7 | 16,8 | 33,3 | 0 |
| Reale Callback-Abstände | 16,67 | 18,1 | 19,2 | 54,7 | 4 |

Der längste Callback-Abstand trat nach 302,538 s im Kesselchen auf. Aus der Messung lässt sich nicht ableiten, ob das Nachladen die Ursache war. Die zehn Heap-Stichproben im Minutenabstand lagen bei 26,78–42,55 MiB, ohne erzwungene Speicherbereinigung. Die mittlere Bildrate schließt einzelne Verzögerungen also nicht aus.

### Streckenwechsel

Sechs Wechsel Ridge → Nordschleife → Ridge bei Regen, Medium, 1.280 × 800, F3. Für vergleichbare Stichproben wurde immer dieselbe Startansicht pausiert; die rotierende Menükamera zeigte je nach Blickrichtung andere Objekte. Alle sechs Worker wurden beim Verlassen beendet. Auf der Nordschleife waren jeweils 8 Straßenabschnitte und 34/34 Geländekacheln geladen. Nebel und Materialglanz wurden beim Wechsel wiederhergestellt.

| Nach Aufwärmen | Geometrien / Texturen (Three.js) | WebGL-Puffer / -Texturen | JS-Heap nach Speicherbereinigung |
|---|---:|---:|---:|
| Ridge | 156 / 35 | 673 / 39 | 10,89–11,26 MiB |
| Nordschleife | 88 / 30 | 393 / 34 | 11,63–12,01 MiB |

Die Objektzahlen blieben bei gleicher Perspektive stabil. Der Heap nahm leicht zu. Diese Stichproben belegen weder allgemeine Leckfreiheit noch den gesamten Prozess- oder GPU-Speicherverbrauch.

## Tests und Befunde

### Automatisches KI-Rennen

[Dauertest](../tests/nordschleife-endurance.ts), Node.js 22.23.4, ohne Grafik, Seed 201. Zehn Experten fahren über den Serverpfad ohne menschliche Eingaben jeweils drei Runden. Kontakte zählen stärkere Stöße mit Sperrzeit, Ausritte die Übergänge von befestigter zu loser Oberfläche.

| Messgröße | Trocken | Lokale Regenschauer |
|---|---:|---:|
| Gewertete Runden | 30/30 | 30/30 |
| Kontakte / Ausritte | 0 / 0 | 1 / 4 |
| Festgefahren / zurückgesetzt / fehlerhafte Positionen | 0 / 0 / 0 | 0 / 0 / 0 |
| Verpasste Messpunkte / ungültige Runden | 0 / 0 | 0 / 0 |
| Schnellste / mittlere / langsamste Runde (s) | 588,817 / 592,066 / 598,260 | 609,830 / 629,674 / 640,478 |
| Höchstgeschwindigkeit (km/h) | 231,37 | 230,90 |
| Simulierte Zeit / reale Laufzeit (s) | 1.786,933 / 3,649 | 1.904,242 / 3,930 |
| Initialisierung / Physik / KI (ms) | 54,51 / 2.479,70 / 983,49 | 66,53 / 2.685,25 / 1.045,30 |
| Schritt Ø / Max. (ms) | 0,0170 / 1,638 | 0,0172 / 1,656 |
| Schritte über 8,33 ms | 0 | 0 |
| JS-Heap am Ende (MiB) | 19,96 | 29,76 |

Das Skript gibt zusätzlich alle Einzelzeiten als JSON aus. Im ersten Durchgang waren 18 Kontakte und 99 Ausritte aufgefallen. Engere Spurziele, größere Überholmargen und die angepasste Geschwindigkeitsplanung senkten die Werte. Die Ergebnisse gelten für diese Einstellungen, nicht für jeden Seed.

### Integration und Regression

| Prüfung | Ergebnis |
|---|---|
| Produktion und Vitest | TypeScript und Vite erfolgreich; 56/56 Tests in 12 Dateien. Darunter Geometrie, Karussell, Leitplanken, Landung, Windschatten, Kinderfahrhilfe bei Regen, Abkürzung, Rückwärtsfahrt, Zeiten, Ghost, Wettervorhersage, Replay und Datenmigration. |
| Browser | 32/32 Fälle in Chromium und Firefox einschließlich FFmpeg-Export, Fahrt ab T13, Challenge, Ranglisten, Offline-Replay, Layouts und vorhandener Spielmodi. Nach Ergänzung des Nebels erneut 10/10 gezielte Fälle in beiden Browsern bestanden, darunter die Fahrt ab T13 bei Nebel mit trockener Haftung. |
| Server | 5/5 Integrationsfälle mit isolierten Datenverzeichnissen: Nordschleife, reguläres Rennen, Administration/Neustart, Räume mit Zuschauern und Chat, Rennwochenende. Zwei Clients am T13-Start, Wiederverbindung des ersten, Ausstieg des zweiten, vollständige Runde mit automatisierter Eingabe: **590,507 s**, 5.956 Replay-Frames. Bestzeit, getrennte Rangliste, Ausfallstatus und heruntergeladenes Replay geprüft. |
| Zweite Wetterprüfung im Netz | Vollständige Wiederholung des T13-Tests mit Nebel: **590,556 s**, 5.955 Replay-Frames. Beide Clients, die wiederhergestellte Startaufstellung und das heruntergeladene Replay enthielten dasselbe Wetterprofil. |
| Langstrecken-Stresstest | 16 Experten × 8 Runden trocken, 128 gewertete Runden, mindestens 166.656 m je Auto. Keine Kontakte, Ausritte, Resets, verpassten Messpunkte oder ungültigen Runden. In 4.761,817 simulierten Sekunden 3.286 Zustände durch Netzwerkformat und Replay-Codec geschickt, 6.825.852 Byte unkomprimiert. Kein acht Runden langes Echtzeit-WebSocket-Rennen. |
| Bisherige Strecken | Ridge: 100/100 Rennen, 2.400 Runden, Mittel 60,174 s, 612 Kontakte, 6 Ausritte, keine Stillstände, Resets oder ungültigen Runden. Kursspezifische Tests für Ridge, Pine und Summit bleiben aktiv. |
| Gelände | Je Detailstufe 2.990.912 Proben im Raster 0,50 m längs × 0,25 m quer. Kein Durchdringen der Fahrbahn; kleinster Abstand 0,616 m nah / 1,285 m fern. Bei 85.811 geprüften Pflanzpositionen mindestens 4,01 m außerhalb der Leitplankenlinie. |
| Docker | Bestehendes [Dockerfile](../Dockerfile) gebaut, isolierter Container als UID 1000, kein Rohdaten-Cache im Image. Healthcheck, HTML, Skript und JSON erfolgreich; Datendateien identisch. Ein WebSocket-Client eröffnete ein privates Regen-Training an T13. Kein öffentliches Deployment. |

**Sicht- und Bedienprüfung:** Kartenvergleich mit der Vorlage, Startfeld, Fuchsröhre, Breidscheid, beide Karussells, Brünnchen, Pflanzgarten, Döttinger Höhe und Hohenrain. Dazu Aufzeichnungen bei klarem Tag, Regen, Nacht und Nebel, Sprünge zwischen Wiedergabepositionen sowie schmale Ansichten mit 320 und 360 Pixeln in beiden Designs. Im Nebel-Replay waren bei Fuchsröhre, Karussell und Döttinger Höhe jeweils 50/50 Geländekacheln geladen. Die Sichtweite nahm gegenüber dem klaren Tag ab, der Wetterfaktor für die Haftung blieb bei 1,00.

**Gefundene und behobene Fehler:** Gelände schnitt zunächst durch die Betonmulde. Eine tiefere Trasse und die Auswertung der tatsächlichen Geländedreiecke korrigierten das sowie schwebende Vegetation. Regentropfen bleiben auch bei langen Läufen im Kamerabereich. Das Einbetten des Workers behebt fehlendes Gelände beim ersten Offline-Replay in Firefox. Die UI serialisiert Ranglistenabfragen, ignoriert veraltete Antworten und trennt Zeiten, Meldungen und Replay-Regler auf kleinen Bildschirmen. Der Einstellungsdialog passt bei 1.100 × 620 ohne vertikalen Überlauf. Ein ausgeschiedener Starter blockierte die KI kurz vor dem Ziel; der Ausfallstatus schließt ihn jetzt aus der Verkehrssuche aus. Die SQLite-Bereitschaftsmeldung konnte beim Neustart verloren gehen; der Worker startet nun direkt vor der Registrierung der Ereignisbehandlung.

### Wiederholen

Mit installierten Projektabhängigkeiten, Playwright-Browsern und für den Videoexport FFmpeg/FFprobe:

```bash
npm run build
npm test
node tests/nordschleife-endurance.ts
node tests/nordschleife-endurance.ts --rain
npm run simulate
RACE_TEST_RING=1 npm run test:server
RACE_TEST_VIDEO=1 RACE_TEST_VIDEO_GL=1 npm run test:browser -- --reporter=dot
```

Ohne `RACE_TEST_RING=1` endet der Nordschleifen-Servertest kurz nach der Wiederverbindung und dem Start. Für die 20-s-Grafikmessung im ersten Terminal `npm run preview` starten, im zweiten die ausgegebene URL verwenden:

```bash
RACE_TRACK=nordschleife RACE_QUALITY=High ANGLE_GL=1 npm run measure:browser -- http://127.0.0.1:4173
```

`RACE_QUALITY` wählt das Profil, `MEASURE_DEBUG=1` lässt F3 aktiviert. Den tatsächlich ausgegebenen Renderer und die internen Auflösungen mitprotokollieren. Die zusätzlichen Vollstrecken-, Ressourcen- und Sichtprüfungen sind separate Abnahmemessungen, keine Bestandteile des kurzen Benchmarks.

## Geänderte Dateien nach Bereich

| Bereich | Dateien |
|---|---|
| Daten und Geometrie | Neu: [Generator](../scripts/generate-nordschleife.py), [OSM-Quelle](../scripts/nordschleife-osm.json), [Stationen](../src/track/nordschleife.json), [Gelände](../src/track/eifel.json). Integration in [track.ts](../src/track/track.ts). |
| Simulation | [race.ts](../src/game/race.ts), [rules.ts](../src/game/rules.ts), neu [ghost.ts](../src/game/ghost.ts), [physics.ts](../src/physics/physics.ts), [car.ts](../src/vehicles/car.ts), [driver.ts](../src/ai/driver.ts) |
| Eifel und Darstellung | Neu: [Streaming](../src/rendering/eifel.ts), [Worker](../src/rendering/eifel-worker.ts), [Geländebau](../src/rendering/eifel-terrain.ts), [Straßenbau](../src/rendering/eifel-road.ts). Angepasst in [rendering](../src/rendering/): `atmosphere.ts`, `circuit.ts`, `effects.ts`, `garage.ts`, `landscape.ts`, `view.ts`; außerdem [director.ts](../src/cameras/director.ts) und [overlay.ts](../src/debug/overlay.ts). |
| Bedienung | [index.html](../index.html), [Startseite](../pages/index.html), [main.ts](../src/main.ts), neu [track-map.ts](../src/ui/track-map.ts); in [ui](../src/ui/): `hud.ts`, `online.ts`, `storage.ts`, `style.css` |
| Netzwerk und Speicherung | In [net](../src/net/): `protocol.ts`, `remote-race.ts`, `replay.ts`; in [server](../server/): `index.ts`, `maintenance.ts`, `replays.ts`, `results.ts` |
| Prüfungen | Neu: [Streckentests](../tests/nordschleife.test.ts), [Dauertest](../tests/nordschleife-endurance.ts). In [tests](../tests/): `browser-benchmark.ts`, `game.spec.ts`, `multiplayer.spec.ts`, `server-check.ts`, `child-assist.test.ts`, `effects.test.ts`, `landscape.test.ts`, `simulation.test.ts`, `remote-race.test.ts`, `replay.test.ts`, `results.test.ts`. |
| Dokumentation | [README](../README.md), [Assets](../ASSETS.md), [Physik](PHYSIK.md), [KI](KI.md), [Mehrspieler](MEHRSPIELER.md) und dieser Bericht |

## Grenzen

- Die geografische Mittellinie ist rekonstruiert, die Fahrbahn nicht als Rennstrecke laservermessen. Brückendecks, Querprofile, Betonmulden, Randsteine, Auslaufzonen und Bebauung sind Näherungen. Die Umgebung ist bewusst stilisiert.
- Das Fahrwerk simuliert das Auto als Ganzes, keine vier unabhängigen Radaufhängungen. Die Regenfunktion bildet wandernde Feuchtigkeit ab, keine Wasseransammlung, Entwässerung oder durch einzelne Reifen getrocknete Spuren. Der Nebel ist nicht volumetrisch.
- Es gibt nur die vollständige T13-Variante, kein separates Bridge-to-Gantry, keinen Touristenverkehr, keinen eigenen Langstreckenmodus und keinen kontinuierlichen Tag-Nacht-Zyklus. Replays über 15 Minuten sind abspielbar, aber nicht als MP4 exportierbar.
- Die Bildrate wurde auf einem einzelnen System bei **adaptiver interner Auflösung** gemessen. Daraus folgen weder native 1080p bei 60 FPS noch eine Zusage für andere Geräte. 120 FPS und mindestens 30 FPS auf schwacher Hardware sind nicht nachgewiesen. Die mobilen Layouttests ersetzen keinen Test auf einem physischen Mobilgerät.
