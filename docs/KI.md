# Gegner-KI

## Streckenmodell und Regler

Die geschlossene Catmull-Rom-Kurve wird im Abstand von etwa 2 m nach Bogenlänge abgetastet. Wegpunkte enthalten Tangente, Höhe, Krümmung, Idealversatz und Überholfreigabe. Die Sollgeschwindigkeit folgt lokal einem Querbeschleunigungslimit; zwei rückwärts laufende Passagen propagieren die maximal bremsbare Geschwindigkeit vor Kurven über den Start-Ziel-Übergang.

Auf der [Nordschleife](NORDSCHLEIFE.md) nutzt [Track](../src/track/track.ts) die Krümmung am Fahrzeug und jeweils 36 m davor und dahinter für Einlenken, Scheitel und Ausgang. Die Betonmulde zieht die Linie nach innen. Kuppen reduzieren die Zielgeschwindigkeit; eine stützende Querneigung erhöht sie. Bergab wird mit weniger verfügbarer Verzögerung geplant, bergauf mit mehr. [Driver](../src/ai/driver.ts) skaliert die Zielgeschwindigkeit zusätzlich mit der Quadratwurzel der örtlichen Wetterhaftung.

Die KI wählt Verhalten bei 15 Hz. Ein räumlicher Hash mit 34-m-Zellen liefert lokale Fahrzeuge. Ein Pure-Pursuit-Regler mit geschwindigkeitsabhängiger Vorschau und Schlupfkorrektur lenkt bei 120 Hz. Ein begrenzter PI-Regler mit gedämpftem D-Anteil verteilt das Geschwindigkeitssignal auf Gas und Bremse. Die Physik verwendet dieselbe Eingabestruktur wie der Spieler. Es gibt keine positionsabhängige Tempoanpassung an den Spieler.

## Rennentscheidungen

Der Zustandsautomat unterscheidet Normalfahrt, Anbremsen, Kurvenfahrt, Beschleunigen, Verfolgen, Überholen links/rechts, Verteidigen, Kollisionsvermeidung, Rückkehr zur Linie, Fehlerkorrektur und Befreiung aus Stillstand. Der Entscheidungsprozess betrachtet Abstand, seitliche Position, relative Geschwindigkeit und Richtung. Zeit und Abstand zur nächsten Annäherung ergeben eine Kollisionsprognose. Ein seitlicher Korridor wird vor Überholen, Verteidigen und Rückkehr gegen benachbarte Fahrzeuge geprüft, auch wenn sie seitlich oder von hinten aufschließen. Zielsprünge werden durch Haltezeiten und interpolierte Spurziele geglättet.

Zu Beginn halten Fahrzeuge die beiden Startspuren, statt unmittelbar gleichzeitig zur Mitte zu ziehen. Vor engen Kurven ist Überholen eingeschränkt. Nach Stillstand versucht das Fahrzeug zunächst rückwärts auszuweichen. Bleibt es zu lange neben der Strecke oder stark verdreht, kann die Rennleitung es als Notfall auf gleicher Fortschrittsdistanz ausrichten.

Auf der Nordschleife muss ein Überholmanöver auch 45 und 90 m voraus zulässig sein. Bremszonen, starke Kuppen und die Betonmulden sind gesperrt. Die Spurwahl orientiert sich an der aktuellen und der vorausliegenden Fahrbahnbreite. Ausgeschiedene Fahrzeuge bleiben in der Wertung, blockieren aber weder Fahrlinie noch Rücksetzposition.

## Persönlichkeiten und Reproduzierbarkeit

Aggressivität, Reaktionsrate, Risiko, Bremshorizont, Überholneigung, Konstanz, Kurventempo und Wahrscheinlichkeit kleiner Lenkabweichungen werden pro Fahrer aus einem eigenen Zufallsstrom erzeugt. Rookie, Professional und Expert ändern den gefahrenen Anteil am Streckenprofil, nicht die Antriebskraft oder Haftung. Derselbe Seed, dieselben Einstellungen und dieselbe Eingabefolge ergeben dieselben Simulationsresultate. Renderer, Partikel und Sound verändern den Rennzustand nicht.

## Prüfen

`F3` zeigt Reglerzustand, Zielgeschwindigkeit und Leistungsdaten. Die zehn schaltbaren Ebenen sind Ideallinie, Wegpunkte, Vorschau, Bremszonen, Fahrzeugziele, Kollisionsprognosen, Mittellinie, Leitplanken, Checkpoints und Terrain-Chunks. Auf der Nordschleife kommen Höhenprofil mit Positionsmarker, Längs- und Querneigung, Wetterhaftung und Fahrwerkszustand hinzu.

`node tests/nordschleife-endurance.ts` und `node tests/nordschleife-endurance.ts --rain` fahren mit Seed 201 jeweils zehn Experten über drei Runden. Anders als im Acht-Wagen-Zuschauermodus steuert die KI hier alle zehn Plätze über den Serverpfad ohne menschliche Eingaben. Das Skript meldet Zeiten, Kontakte, Ausritte und Schrittbudgets als JSON und schlägt u. a. bei fehlenden Runden, Stillständen, Rücksetzungen, ungültigen Positionen oder verpassten Checkpoints fehl.
