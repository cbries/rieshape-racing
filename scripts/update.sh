#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
check_races() {
  if [ -n "$(docker compose ps -q --status running apex-ridge)" ]; then
    docker compose exec -T apex-ridge node --input-type=module -e '
      const response = await fetch("http://127.0.0.1:8080/healthz", { signal: AbortSignal.timeout(3000) });
      if (!response.ok) throw new Error("Healthcheck fehlgeschlagen.");
      const status = await response.json();
      if ((status.activeRaces ?? status.rooms) !== 0) throw new Error("Update abgebrochen: Rennen oder alte Lobby noch aktiv.");
      if (status.videoExport) throw new Error("Update abgebrochen: Videoexport noch aktiv.");
    '
  fi
}
check_races
stamp=$(date -u +%Y%m%dT%H%M%SZ)
docker compose run --rm --no-deps -T apex-ridge node server/maintenance.ts backup "/app/data/pre-update-$stamp"
printf 'Vorab-Sicherung im Datenvolume: pre-update-%s\n' "$stamp"
docker compose build
check_races
docker compose up -d --no-build --wait
docker compose ps apex-ridge
