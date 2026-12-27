# Dopamine Tunes Party audit

## Scope and exposure

Reviewed the fresh clone of xfuzzx/Dopamine-Tunes-Party, main at e1e74c1. The clone has two commits, one remote branch and no stashes. Original-machine stashes, unpushed branches, deleted remote refs, forks and hosting logs were unavailable. The clone's Git object check found no unreachable objects.

The author email is present in both commits and the committer email in the latest commit. Treat it as personal information if you intended to use a private address. The project metadata and HTML also contain a personal author attribution. The historical README contains a public GitHub attachment UUID. The credential match in `.env.example` is a placeholder. No actual keys, private keys, webhook URLs or local paths matched the heuristic scan. This does not establish that no secrets exist. Binary files were skipped by the text scanner and encoded or unusual secrets can evade patterns.

The existing ignore rules cover `.env*` except the example, dependencies, logs and build output. Added `uploads/` and `*.tsbuildinfo`. Uploaded audio should remain outside Git. No history was rewritten and no remote changes were made.

## Remediation

If a real credential is found in another clone or deployment, revoke and rotate it first. Remove it from current files, use environment variables and add an ignore rule. For an already tracked environment file, substitute its actual path:

```powershell
git rm --cached -- .env
git add .gitignore
git commit -m "Stop tracking local environment file"
```

Changing past author addresses rewrites commit IDs. Only do this after reviewing the impact with collaborators and making a private backup. Set `$privateAddress` to your GitHub-provided no-reply address. Run from a separate clone with git-filter-repo installed.

```powershell
$old = (git log -1 --format=%ae).Trim()
$privateAddress = Read-Host "GitHub no-reply address"
"xfuzzx <$privateAddress> <$old>" | Set-Content -Encoding utf8 ../mailmap.txt
git filter-repo --mailmap ../mailmap.txt
git log --all --format="%h %an <%ae> %cn <%ce>"
```

For a sensitive file that must be removed from every commit, use a separate fresh clone and substitute its exact repository path:

```powershell
git filter-repo --path path/to/secret-file --invert-paths
```

Filter-repo may remove the origin remote as a safety measure. After verifying the result, restore the remote if needed and coordinate a force push with all collaborators. Branch protection may prevent it. These commands overwrite remote history and require explicit approval:

```powershell
git remote add origin https://github.com/xfuzzx/Dopamine-Tunes-Party.git
git fetch origin
git push --force-with-lease origin --all
git push --force-with-lease origin --tags
```

Check all refs and leases before pushing. Existing forks, caches and old clones may retain the data. Re-clone after a rewrite and contact GitHub support if sensitive cached content remains.

## Structure and findings

- `src/main.tsx` mounts `App`, which coordinates room state and renders the deck, chat, queue and voice controls.
- `App → WebSocketService → server.ts` carries room events. `VoiceService` uses WebRTC and WebSocket signaling. The deck uses HTML audio or the YouTube iframe API. Search panels call the server's search and stream routes.
- `server.ts` combines Express routes, uploads, provider adapters, WebSocket handlers, room state and the playback clock. State is process-local and cannot be shared across replicas. The server serves Vite middleware in development and `dist` in production.
- The AI Studio environment template and Gemini dependency are unused by the current application. They remain for compatibility. The large server file makes authorization and lifecycle changes difficult to review.
- Fixed client-selected full access and host impersonation by binding room identities to browser-held secrets. Uploads now require an active matching session and server-derived uploader identity. A second tab takes over the same identity.
- Fixed malformed byte ranges, unsafe upload MIME selection and filename generation. Added WebSocket payload and browser-origin checks, basic input validation and upload ignore rules.
- Removed an unused direct esbuild dependency that conflicted with Vite's optional peer requirement during npm installation. Updated the Bun lock's workspace declaration.

## Verification

Commands below were run in the clone unless noted. Node's directory was added to PATH in the verification shell.

| Command | Result |
| --- | --- |
| `git log --all --oneline --decorate -20`, `git branch -a`, `git stash list`, `git ls-files` | Passed |
| `git fsck --full --no-reflogs --unreachable` | Passed, no unreachable objects |
| `python audit_scan.py` from workspace parent | 53 reachable object entries and working files scanned, placeholder and public UUID matches |
| `python audit_scan.py --build-only` from workspace parent | No text-pattern matches in build output |
| `npm install --no-package-lock --ignore-scripts --no-audit --no-fund` | Initially failed on esbuild peer conflict, passed after removing the unused direct dependency |
| `npm.cmd run lint` | Passed TypeScript checks |
| `npm.cmd test` | Passed local HTTP/WebSocket smoke test for sessions, permissions, playback sync, upload and audio ranges |
| `npm.cmd run build` | Passed Vite production build |
| `git diff --check` | Passed |

No separate lint rules or pre-existing test suite were configured. The smoke test exercises streaming and synchronization at the protocol level. Audible playback, real microphone permissions, mobile browsers, external music providers and multi-device drift still need manual verification.

## Remaining risks

- Deploy behind HTTPS/WSS. Browser storage contains the session credential and is exposed to same-origin script compromise. Room codes are not passwords. Anyone knowing a code can join, and the first participant becomes host.
- Rooms, identity bindings, caches and upload files lack production quotas and lifecycle management. Add rate limits, disk quotas, cleanup and monitoring before public deployment. The 500 MB upload limit is substantial.
- Audio URLs are publicly accessible to anyone with the URL. Add access-controlled streaming if rooms must be private. Validate uploaded file contents and scan files before serving in a public deployment.
- Client-supplied track metadata and signaling require stronger schema validation. External provider terms, availability and cross-device voice connectivity need review. STUN alone cannot connect every network.
- Verify the original machine's other refs and stashes separately. Keep deployment secrets out of client builds.
