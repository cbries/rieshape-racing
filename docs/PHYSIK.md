# Fahrzeugphysik

Die Simulation verwendet Meter, Sekunden und Kilogramm. Die Rendering-Schleife sammelt Zeit; `Race.step` integriert in Schritten von 1/120 s. Bei verzögerten Frames werden mehrere Schritte nachgeholt, aber pro Bild höchstens 100 ms akkumuliert. Die sichtbare Pose interpoliert zwischen den letzten beiden Zuständen. Pause stoppt die Rennuhr; versteckte Tabs pausieren automatisch.

Die sichtbare Radrotation folgt der vorzeichenbehafteten Längsgeschwindigkeit und wird ebenfalls zwischen den Simulationsschritten interpoliert. Die Vorderräder lenken am Radträger; das Rad selbst rollt weiterhin um seine eigene Achse.

Das Fahrzeug ist ein planares, dynamisches Arcade-Modell mit Radstand 2,64 m und Nennmasse 1.200 kg. Die Y-Position kommt aus dem Streckenspline. Die Geschwindigkeit wird in Vorwärts- und Queranteile zerlegt. Antriebskraft wird durch Masse geteilt; Rollwiderstand und quadratischer Luftwiderstand werden abgezogen. Das Bremspedal verzögert bis zum Stillstand und schaltet bei weiter gehaltenem Pedal auf Rückwärtsfahrt. Der Rückwärtsgang gleicht unter Last den höheren Rollwiderstand von Kies und Gras aus; beim Loslassen bremst der Untergrund wieder normal. Gang und Drehzahl werden aus Geschwindigkeit und Last nachgebildet; es gibt keine manuelle Schaltung.

Geschwindigkeit reduziert den maximalen Lenkeinschlag. Der Lenkeinschlag bestimmt die Ziel-Gierrate, die verzögert erreicht und abhängig von Querbeschleunigung und Oberflächenhaftung begrenzt wird. Die Gierbewegung dreht nicht sofort den gesamten Geschwindigkeitsvektor mit. Dadurch entsteht Schlupf, den die Reifen exponentiell abbauen. Die Handbremse senkt die seitliche Dämpfung und erlaubt ein schnelleres Eindrehen. Asphalt hat volle Haftung; Kies und Gras reduzieren Haftung, Antrieb und Bremswirkung und erhöhen den Rollwiderstand.

Rechteckige Fahrzeughüllen werden mit dem Separating-Axis-Test geprüft. Bei Kontakt werden Überdeckungen massengewichtet aufgelöst und Impulse entlang der Kollisionsnormalen ausgetauscht. Die äußere Streckenbegrenzung reflektiert den nach außen gerichteten Geschwindigkeitsanteil mit Dämpfung. Telemetrie zählt stärkere Kontakte mit einem kurzen Cooldown, nicht jedes Simulationsbild innerhalb desselben Stoßes.

Rennfortschritt ist vorzeichenbehaftete projizierte Distanz über die geschlossene Strecke hinweg. Rückwärtsfahrt ergibt keinen zusätzlichen Rundenzähler. Die erste Startlinienüberfahrt startet die Rundenzeit; danach werden Nettofortschritt und Zielüberfahrten gewertet. Zeitabstände werden an gemeinsamen Zeitmesspunkten verglichen. Ein manueller oder automatischer Reset richtet das Auto am aktuellen Streckenfortschritt aus und vergibt keine zusätzliche Distanz.

Das Modell simuliert keine einzelnen Radaufhängungen, Schäden, Reifenabnutzung oder Sprünge. Diese Vereinfachungen halten das Fahrverhalten und den Headless-Test reproduzierbar.
