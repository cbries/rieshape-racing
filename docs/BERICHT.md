# Abschlussbericht – Apex Ridge

## Funktionsumfang

Apex Ridge bietet vier Spielmodi, acht Fahrzeuge, drei Schwierigkeitsgrade und sechs Kameraperspektiven. Der 1,28-km-Kurs besitzt eine Schikane, Höhenwechsel, eine Startaufstellung und eine visuelle Boxengasse. Die Überarbeitung ergänzt lokale 1K-PBR-Texturen (Farbe, Normalen, Rauheit und AO), HDRI-Reflexionen, atmosphärische Himmelsfarben, sechs gespeicherte Tageszeit-/Wetterprofile, Regen und nasse Fahrbahn sowie Scheinwerfer, Bremsscheiben und Bremssättel. Fünf Grafikstufen passen Auflösung, Schatten und Effekte an. Der Regen-/Nacht- und Oberflächenwechsel bleibt rein visuell; Physik, KI, Rennen und Steuerung wurden nicht geändert. Die Quellen, CC0-Lizenzen und Prüfsummen stehen in [ASSETS.md](../ASSETS.md) und [manifest.json](../public/assets/manifest.json); Assets werden nur lokal geladen.

## Headless-Rennen

`npm run simulate`: **Seeds 1–100**, jeweils **acht autonome Fahrer und drei Runden**, Schwierigkeitsgrade im Wechsel, 120-Hz-Simulation ohne Rendering. Ein Rennen zählt nur als abgeschlossen, wenn alle acht Fahrer innerhalb von 300 Simulationssekunden genau drei Runden beendet haben.

| Messgröße | Ergebnis |
|---|---:|
| Abgeschlossene Rennen | **100 von 100 (100 %)** |
| Gezählte Runden | 2.400 |
| Durchschnittliche Rundenzeit | 60,174 s |
| Kollisionen | 612 insgesamt; 6,12 pro Rennen |
| Erfasste Festfahrereignisse | 0 |
| Automatische Resets | 0 |
| Übergänge von Asphalt zu Kies oder Gras | 6 |
| Erkannte fehlerhafte Rundenzählungen | 0 |
| Simulierte Laufzeit / reale Laufzeit | 18.713,625 s / 20,119 s |

Die erste 100-Rennen-Serie nach Abstimmung des Querreglers hatte ebenfalls 100 % Abschlussquote, aber 25,28 Kontakte pro Rennen. Die längere Spurhaltung beim Start und die vorausschauende Korridorprüfung für Rückkehr und Überholen reduzierten die Kontaktrate auf 6,12 pro Rennen, rund **76 % weniger** bei denselben Seeds. Gezählt werden stärkere Kontakte, nicht alle Berührungsframes.

## Validierung

- **Produktionsbuild:** TypeScript im Strict Mode und Vite erfolgreich. Der minifizierte JavaScript-Bundle umfasst 616,26 kB, 163,48 kB gzip. Vite weist auf die Chunkgröße hin.
- **Vitest:** 8 Tests erfolgreich. Geprüft wurden Physik, Eingabe, Rennen und reproduzierbarer Neustart.
- **Playwright:** 4 Tests erfolgreich, je zwei in Chromium 149 und Firefox 151. Sie prüfen WebGL 2, Fahrbarkeit, Eingaben, Speichern/Laden der Grafik- und Umgebungsauswahl, Regen-/Nachtwechsel, acht Fahrer und stabile GPU-Ressourcen nach Neustarts. Keine Browser- oder Konsolenfehler.
- **Rennsimulation:** 100 von 100 Rennen abgeschlossen, 2.400 korrekt gezählte Runden, keine Festfahrereignisse oder Resets.
- **Sichtprüfung bei Full HD:** Baseline, klarer Tag, Regen und Nacht wurden direkt im Chromium-Browser verglichen.

## Browser-Performance

Messung im geöffneten Desktop-Chromium 149 über den lokalen Vite-Server. Profil **Medium**, Zuschauermodus mit acht Fahrzeugen, Viewport **1920 × 1080**, Geräte-Pixelverhältnis 1. Gezählt wurden `requestAnimationFrame`-Intervalle in einem 10-Sekunden-Fenster nach dem Countdown; Grafikfehler: keine. Draw Calls und sichtbare Objekte sind Stichproben, keine Mittelwerte. Für den Vergleich wurden dieselben Browser-, GPU-, Auflösungs- und Rennbedingungen benutzt.

| WebGL-Renderer | 3D-Auflösung im Messfenster | Ø FPS | Ø Frame | P95 Frame | Draw Calls |
|---|---|---:|---:|---:|---:|
| Stand | Renderauflösungen im Messfenster | Ø FPS | Ø Frame | P95 Frame | Draw Calls |
|---|---|---:|---:|---:|---:|
| Vorher, ohne F3 | 1.920 × 1.080 | 59,65 | 16,76 ms | 16,80 ms | 176 |
| Nachher, ohne F3, adaptive Renderauflösung | 1.920 × 1.080; 1.843 × 1.036; 1.766 × 993 | **64,00** | **15,63 ms** | 22,80 ms | 193 |

Die adaptive Skalierung hält die durchschnittliche Rate im getesteten Szenario über 60 FPS, indem sie die Renderauflösung bei längeren Frames schrittweise absenkt; die Full-HD-Oberfläche bleibt unverändert. Der P95-Frame zeigt einzelne längere Spitzen, daher sind durchgehend konstante 60 FPS nicht belegt. Draw Calls stiegen durch die zusätzlichen PBR-Materialien und Beleuchtung. Chromium nutzte ANGLE Vulkan auf einer NVIDIA RTX 5070 Laptop GPU; auf diesem Linux-System lief die Browserkomposition separat.

## Einschränkungen

Safari, physische Mobilgeräte und physische Gamepads waren nicht Teil der Browsertestmatrix. Der Benchmark deckt nur eine GPU, ein Profil und eine kurze Zuschauerrunde ab. Gelände, Berge, Bäume und Gebäude bleiben stilisiert/prozedural; es gibt kein Bloom oder Screen-Space-Ambient-Occlusion. Regen wird als Partikel und nasse Materialoberfläche dargestellt, nicht als dynamische Pfützen oder Scheibenwischer. Die Boxengasse ist Dekoration; Fahrzeugphysik und KI-Notfallkorrekturen sind auf Arcade-Spielbarkeit statt auf eine vollständige Fahrsimulation ausgelegt.

## Nachtrag: sichtbare Oberflächen

Die Texturen waren im Browser vorhanden, wirkten aber aus der Fahrkamera zu gleichmäßig. Gras und Kies erhalten jetzt eine einheitliche Texturskalierung in Metern. Asphalt hat eine gröbere Körnung und sichtbaren Gummiabrieb, Felsen und Baumkronen verwenden Farbtexturen, und die Autos haben texturierte Lackstreifen und Reifenprofile. Der aktualisierte Stand wurde im Startmenü und in der Rennansicht geprüft.

Ein erneuter 10-Sekunden-Lauf mit Chromium 149 auf der RTX 5070 Laptop GPU ergab **59,75 FPS** bei 1.920 × 1.080 Viewport und adaptiv 1.612 × 907 interner Renderauflösung (Medium, acht Fahrzeuge, P95: 16,80 ms). Die Messung lief gegen den lokalen Produktionsbuild.

## Nachtrag: Wald und Gebirge

Verzweigte, instanzierte Nadelbäume wachsen in Gruppen; in der Ferne rendert dieselbe Baumgruppe mit einer einfacheren Geometrie. Die Baumpositionen berücksichtigen die tatsächlichen Geländedreiecke und halten Abstand zur Strecke. Ein durchgehendes Höhenmesh ersetzt die einzelnen Felsblöcke. Zwei Bergkämme, Felsbänder, Schneefelder und Dunst staffeln die Landschaft. Die Spielstrecke blieb unverändert. Der neue Stand wurde im Startmenü und in der Rennansicht geprüft.

Der 10-Sekunden-Lauf gegen den lokalen Docker-Build ergab auf derselben RTX 5070 Laptop GPU **59,55 FPS**, bei 1.920 × 1.080 Viewport und 1.612 × 907 interner Renderauflösung (Medium, acht Fahrzeuge, P95: 16,80 ms).
