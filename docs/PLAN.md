# Implementierungsplan

1. Eigenständiges Vite-Projekt ohne Backend. Strecke und Fahrzeugmodell so trennen, dass kein Browser für Simulationstests nötig ist.
2. Geschlossene Strecke mit Bogenlängentabelle, Fahrkorridor und rückwärts propagiertem Bremsprofil aufbauen. Fahrzeuge bei 120 Hz integrieren; zunächst Beschleunigung, Bremsung, Fortschritt und Kollisionen prüfen.
3. Gegner über dieselben Eingaben fahren lassen. Rennsituationen mit begrenzt häufigen Entscheidungen und lokaler Nachbarsuche bewerten; 100 reproduzierbare Vollrennen messen und die Regelung anhand der Ergebnisse abstimmen.
4. Prozedurale Szene, Kameras, HUD, Menüs, Eingaben, Web Audio und lokale Speicherung mit der Simulation verbinden.
5. Produktionsbuild, Headless- und Browsertests ausführen; tatsächliche Resultate und nicht nachgewiesene Leistungsziele dokumentieren. Eine NGINX-Containeroption mitliefern.
