# Deploy PropertyApp na Proxmox

Ten repozytoryjny skrypt wykonuje powtarzalny deploy do `CT 109 propertyapp`.

## Wymagania lokalne

- Windows PowerShell
- `git`, `ssh`, `scp`, `npm`
- alias SSH `proxmox` skonfigurowany w `C:\Users\micha\.ssh\config`
- czysty working tree przed deployem

## Standardowy deploy

Z katalogu repo:

```powershell
$env:GROQ_API_KEY="gsk_..."
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-proxmox.ps1
```

Domyślnie skrypt:

- sprawdza czystość repozytorium,
- uruchamia sekwencyjnie pełny zestaw: smoke, auth, model najmu, seed safety, finanse i Playwright,
- sprawdza dostępną przestrzeń przez `/usr/local/sbin/pve-guard deploy` na hoście i tworzy `git archive` aktualnego commita,
- kopiuje archiwum na host `proxmox`,
- robi zweryfikowany online backup SQLite (bez ryzyka WAL), archiwum uploads/konfiguracji i backup katalogu aplikacji,
- robi snapshot kontenera,
- po kontroli stanu usługi zachowuje dwie migawki wdrożeniowe (`-SnapshotKeep`) i dwie kopie katalogu aplikacji (`-AppBackupKeep`),
- aktualizuje `/etc/propertyapp/auth.env`, jeśli podano `GROQ_API_KEY`,
- wdraża pliki do `/opt/propertyapp/app`,
- wykonuje `npm ci --omit=dev`,
- uruchamia migrację na właściwej bazie `DB_FILE=/opt/propertyapp/data/property.db`,
- restartuje `propertyapp.service`,
- instaluje oraz aktywuje codzienny timer `propertyapp-backup.timer` (03:00, 3 ostatnie zestawy bazy i plików łącznie z kopiami z wdrożeń),
- sprawdza `/health` i publiczny endpoint.

## Przydatne warianty

Deploy bez ponownego ustawiania Groq key:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-proxmox.ps1
```

Deploy wymagający obecności klucza:

```powershell
$env:GROQ_API_KEY="gsk_..."
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-proxmox.ps1 -RequireGroqKey
```

Szybki deploy bez lokalnych testów, tylko gdy testy były już uruchomione:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-proxmox.ps1 -SkipTests
```

Podgląd komend bez wykonania:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-proxmox.ps1 -DryRun
```

## Rollback

Skrypt wypisuje nazwy backupów po deployu. Typowe ścieżki:

- baza: `/opt/propertyapp/data/backups/property-YYYY-MM-DDTHH-MM-SS.db`
- app: `/opt/propertyapp/backups/app-predeploy-YYYYMMDD-HHMMSS/app.tar`
- snapshot: `predeploy-propertyapp-YYYYMMDD-HHMMSS`

W pierwszej kolejności wycofaj wyłącznie kod. Przywrócenie całego kontenera z migawki cofa też produkcyjne wpłaty i dokumenty. Zachowaj bieżącą spójną kopię i porównaj stan danych w izolowanej instancji.

Rollback samego katalogu aplikacji:

```bash
pct exec 109 -- bash -lc "cd /opt/propertyapp/app && tar -xf /opt/propertyapp/backups/app-predeploy-YYYYMMDD-HHMMSS/app.tar -C /opt/propertyapp/app && chown -R propertyapp:propertyapp /opt/propertyapp/app && systemctl restart propertyapp.service"
```

Naprawy danych wykonuj na serwerze po porównaniu aktualnej bazy z osobno otwartą kopią. Przywracaj wyłącznie potwierdzone brakujące wpisy w transakcji, zachowując późniejsze operacje. Sprawdź `integrity_check`, `foreign_key_check` i salda.

## Diagnostyka po deployu

```bash
pct exec 109 -- systemctl status propertyapp.service --no-pager
pct exec 109 -- journalctl -u propertyapp.service -n 120 --no-pager
pct exec 109 -- curl http://127.0.0.1:8090/health
pct exec 101 -- caddy validate --config /etc/caddy/Caddyfile
curl -I https://propertyapp.familyos.pl
```

Dyktowanie głosowe w pasku AI wymaga, aby Caddy dla `propertyapp.familyos.pl` zwracał:

```text
Permissions-Policy: camera=(), geolocation=(), microphone=(self)
```

Jeśli przeglądarka nie pokazuje monitu o mikrofon, najpierw sprawdź ten nagłówek przez `curl -I https://propertyapp.familyos.pl`.
