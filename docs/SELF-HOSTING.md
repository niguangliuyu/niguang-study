# Self-hosted delivery

[中文部署](DEPLOYMENT-OPTIONS.md) · [Privacy and security](../SECURITY.md)

The plugin sends a package to your relay. A paired receiver downloads it into the local library. The app works without a relay and never needs an OpenAI key for reading or delivery.

## Prepare the host

Use a host you administer with Python 3.12, Docker Engine and Docker Compose v2. Run the commands from `deploy/` inside a complete checkout. Keep the adjacent `relay/` directory and the root `.dockerignore`. The relay uses SQLite with one worker. The reverse proxy is the only service with published ports.

**Read before exposing a server.** Registration is open to anyone who can reach the endpoint. Pairing protects access to another user's packages, but it does not prevent unrelated people from creating accounts and using storage. Packages are readable by the server administrator. For personal use, restrict API access at your network boundary and plan for certificate validation. Review quotas, backups and logs before use.

Choose one route. In these examples replace the host and email with your own. Configuration commands only write local settings. Use `--overwrite` only when deliberately replacing them.

### Domain

Point the DNS records to the host. Make TCP ports 80 and 443 available to Caddy.

```sh
python3 manage.py configure-domain --hostname sync.example.com
python3 manage.py config domain
python3 manage.py up domain
python3 manage.py logs domain
python3 manage.py health domain
```

### Public IP

Use a stable, public IPv4 or IPv6 address under your control. Replace the placeholders with actual values. TCP 80 and 443 are used by default. If a different service owns port 80, append `--keep-http` to the configuration command. This uses TLS-ALPN validation on 443 and leaves port 80 untouched.

```sh
python3 manage.py configure-ip --ip YOUR_PUBLIC_IP --email owner@example.com
python3 manage.py config ip
python3 manage.py up ip
python3 manage.py logs ip
python3 manage.py health ip
```

The IP route requests short-lived certificates. Keep Caddy running, preserve its volumes and check renewal logs. The `--staging` CA is for diagnostics only. If Docker Hub is unreachable, run `python3 manage.py registry ip ecr` before starting, substituting `domain` for the domain route. Python dependencies must still be reachable at build time.

Wait for a trusted HTTPS response with `service` set to `codexview`. Use the same HTTPS origin on both devices, with no path or query. A browser hosted on another origin also needs an explicit `CODEXVIEW_CORS_ORIGINS` entry in the relay environment. Never disable certificate validation.

## Pair and send

1. In the Android app open **Sync** and register a receiver account. Use 3–32 ASCII letters, digits or underscores for the username and a password of 12–128 characters.
2. On Windows, run `python plugin/skills/codexview/scripts/desktop_manager.py` from the repository root. Use Python with Tk. Register a separate sender account. Windows stores the protected session under the signed-in user's profile. Do not copy this profile to another machine.
3. In the app select **Get a pairing code**. Enter the receiver ID and the one-time code in the manager within ten minutes, then choose **Pair and add**. Repeat for additional receivers.
4. Upload a non-sensitive sample with the manager first. The app checks on return and every 15 seconds while open. Use **Sync now** for an immediate check. Existing files can be downloaded again while authorized.
5. Invoke `$codexview` in Codex to export and send a new reply. It goes to the current paired list. Request local-only export to skip sending. To retry a file explicitly, run `python plugin/skills/codexview/scripts/upload.py notes.codexview`.

Other desktop platforms can use a temporary `CODEXVIEW_SERVER_URL` and `CODEXVIEW_TOKEN` for a previously paired sender. Both must be set. Do not paste tokens into prompts, source files or shell history. The Windows manager is the supported graphical setup path.

## Backups and migration

`python3 manage.py status ip` shows service state. Replace `ip` with `domain` when appropriate. Stop writes with `python3 manage.py down ip` before a consistent backup. Preserve the complete `codexview_files` volume, including `relay.sqlite3` and the file payloads. Keep the matching `.env.ip` or `.env.domain` configuration and Caddy data/config volumes in separate protected backups. With the default Compose project name, volume names are prefixed with `codexview_`. Never commit them or run a volume-removing teardown during migration.

Restore the data with its original ownership, update the endpoint configuration if the host changes, start one route and check health before signing in again. Verify delivery with a test package. Code archives alone do not contain accounts, pairings or files. Removing a receiver cannot erase a downloaded copy.
