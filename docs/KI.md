# Gegner-KI

## Streckenmodell und Regler

Die geschlossene Catmull-Rom-Kurve wird im Abstand von etwa 2 m nach Bogenlänge abgetastet. Wegpunkte enthalten Tangente, Höhe, Krümmung, Idealversatz und Überholfreigabe. Die Sollgeschwindigkeit folgt lokal einem Querbeschleunigungslimit; zwei rückwärts laufende Passagen propagieren die maximal bremsbare Geschwindigkeit vor Kurven über den Start-Ziel-Übergang.

Die KI wählt Verhalten bei 15 Hz. Ein räumlicher Hash mit 34-m-Zellen liefert lokale Fahrzeuge. Ein Pure-Pursuit-Regler mit geschwindigkeitsabhängiger Vorschau und Schlupfkorrektur lenkt bei 120 Hz. Ein begrenzter PI-Regler mit gedämpftem D-Anteil verteilt das Geschwindigkeitssignal auf Gas und Bremse. Die Physik verwendet dieselbe Eingabestruktur wie der Spieler. Es gibt keine positionsabhängige Tempoanpassung an den Spieler.

## Rennentscheidungen

Der Zustandsautomat unterscheidet Normalfahrt, Anbremsen, Kurvenfahrt, Beschleunigen, Verfolgen, Überholen links/rechts, Verteidigen, Kollisionsvermeidung, Rückkehr zur Linie, Fehlerkorrektur und Befreiung aus Stillstand. Der Entscheidungsprozess betrachtet Abstand, seitliche Position, relative Geschwindigkeit und Richtung. Zeit und Abstand zur nächsten Annäherung ergeben eine Kollisionsprognose. Ein seitlicher Korridor wird vor Überholen, Verteidigen und Rückkehr gegen benachbarte Fahrzeuge geprüft, auch wenn sie seitlich oder von hinten aufschließen. Zielsprünge werden durch Haltezeiten und interpolierte Spurziele geglättet.

Zu Beginn halten Fahrzeuge die beiden Startspuren, statt unmittelbar gleichzeitig zur Mitte zu ziehen. Vor engen Kurven ist Überholen eingeschränkt. Nach Stillstand versucht das Fahrzeug zunächst rückwärts auszuweichen. Bleibt es zu lange neben der Strecke oder stark verdreht, kann die Rennleitung es als Notfall auf gleicher Fortschrittsdistanz ausrichten.

## Persönlichkeiten und Reproduzierbarkeit

Aggressivität, Reaktionsrate, Risiko, Bremshorizont, Überholneigung, Konstanz, Kurventempo und Wahrscheinlichkeit kleiner Lenkabweichungen werden pro Fahrer aus einem eigenen Zufallsstrom erzeugt. Rookie, Professional und Expert ändern den gefahrenen Anteil am Streckenprofil, nicht die Antriebskraft oder Haftung. Derselbe Seed, dieselben Einstellungen und dieselbe Eingabefolge ergeben dieselben Simulationsresultate. Renderer, Partikel und Sound verändern den Rennzustand nicht.

In F3 lässt sich neben dem Reglerzustand und der Zielgeschwindigkeit jede der sechs Navigations- und Kollisionsschichten einzeln einblenden.
