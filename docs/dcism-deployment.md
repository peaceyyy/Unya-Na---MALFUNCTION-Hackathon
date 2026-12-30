# Unya na on DCISM

One PM2 process serves the Vite build from `dist/` and handles `POST /api/assistant` on the
same port. The demo starts in mock mode. Replies use the app's existing topic-specific
fallbacks, and the gateway makes no model requests. Reels plays three original silent
clips from `public/reels/` in the production build. Vite copies the clips and `feed.json`
into `dist/reels/`. The existing Python service supports Instagram in local development.
The Subway player uses YouTube.

## Prepare the release

Use the project root, which contains `package.json`. The DCISM host needs Node.js 22.12+
and PM2. Node 24 is recommended. The production process uses Node's built-in modules.

1. Obtain the assigned port, HTTPS hostname and reverse proxy target from DCISM. Route the
   site root and `/api/*` to the same process. The camera feature needs HTTPS on the public
   site. [Browser camera requirements](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
2. After review and verification approval, use a clean checkout of the approved source.
   Keep source on `main` and package the build on `prod`. Create `prod` from `main` for the
   first release. For updates, switch to `prod` and merge the approved `main`.
3. Build locally with `bun install --frozen-lockfile` and `bun run build`. Stage the generated
   bundle with `git add -f -- dist/`. Check the staged files for stale assets and confirm
   that `dist/index.html` and its referenced assets are present. Commit the bundle and push
   `prod` when authorized.
4. On DCISM, check out `prod` and pull updates with `git pull --ff-only origin prod`.
   For the first deployment, copy `.env.example` to `.env` in the project root. Keep this
   file on the host. The gateway reads it on each restart.

| Setting | Value for the first deployment |
| --- | --- |
| `PORT` | Required. Use the assigned DCISM port. |
| `HOST` | `127.0.0.1` for a proxy on the same machine. Use the interface assigned by DCISM if the proxy connects over a network. |
| `PUBLIC_ORIGIN` | Set the public HTTPS origin, such as `https://unya.example.org`, without a trailing slash. |
| `ASSISTANT_MODE` | `mock` |
| `OLLAMA_BASE_URL`, `OLLAMA_MODEL` | Used only in `ollama` mode. |

Run `bash deploy-prod.sh` from the checkout. It checks the bundle and configuration before
starting or restarting `unya-na` and saving the PM2 process list. [PM2 configuration](https://pm2.keymetrics.io/docs/usage/application-declaration/)

## Connect another machine running Ollama

The browser always sends questions to the DCISM site. The gateway decides where to get
the answer. Only the model machine needs the GPU and the downloaded weights.

```text
Browser  ->  DCISM HTTPS /api/assistant  ->  Node gateway
                                               |-- mock replies
                                               +-- private network or tunnel -> Ollama /api/chat
```

Run `ollama pull llama3.2:3b` on the model machine. Ollama normally listens at
`127.0.0.1:11434`. That address always refers to the machine making the connection.
The local Ollama API accepts requests without authentication. Keep its port private.
[Ollama network settings](https://docs.ollama.com/faq#how-can-i-expose-ollama-on-my-network)
[Local API authentication](https://docs.ollama.com/api/authentication)

- **Shared private network or VPN.** Give the model machine a stable private address.
  For example, if that address is `10.20.0.8`, configure `OLLAMA_HOST=10.20.0.8:11434`
  on the model machine and restart Ollama. Allow only the DCISM gateway's private
  address through the firewall. Use `OLLAMA_BASE_URL=http://10.20.0.8:11434` on DCISM.
  Use an encrypted VPN or HTTPS for traffic across untrusted networks.
- **Separate networks.** If DCISM permits SSH forwarding, start a reverse tunnel from
  the model machine. Keep Ollama on loopback. This example uses an available loopback
  port `11435` on DCISM. Replace the SSH destination with the assigned login.

  ```bash
  ssh -NT -o ExitOnForwardFailure=yes -R 127.0.0.1:11435:127.0.0.1:11434 user@dcism-host
  ```

  Set `OLLAMA_BASE_URL=http://127.0.0.1:11435` on DCISM. The tunnel must stay connected.
  On a shared host, other local users may reach that port. Use an isolated host or an
  authenticated private proxy if that matters. [OpenSSH remote forwarding](https://man.openbsd.org/ssh#R)

Set `ASSISTANT_MODE=ollama` and `OLLAMA_MODEL=llama3.2:3b` in the DCISM `.env`.
Run `bash deploy-prod.sh` to apply the change. Switching back to `mock` uses the same
restart. Both modes use the same frontend bundle. A failed live request returns an error
so the user can retry their question.

## API and access

The gateway accepts JSON with up to eight `user` or `assistant` messages ending in a user
message. Each message has a 1,000-character limit. The Reels client sends a separate
`reel` object and up to three recent comments. Both return `{"reply":"..."}`. The server
sets the persona, model, and generation options and checks replies before returning them.
[Ollama chat API](https://docs.ollama.com/api/chat)

The demo login is client-side. Anyone who can reach the site can use the assistant.
`PUBLIC_ORIGIN` filters browser origins. It provides no user authentication. Live mode
allows two concurrent requests and times out after 30 seconds. For a public live demo,
rate-limit `POST /api/assistant` at the DCISM proxy or restrict access to the demo audience.

## Checks after approval

- `pm2 status` should show `unya-na` online. Use `pm2 logs unya-na --lines 30 --nostream` for startup errors.
- `GET /api/health` should return `{"status":"ok","assistant":"mock"}` or the configured
  `ollama` mode. This checks the web process. A chat request checks model connectivity.
- Send a question to the assigned port from the DCISM host. Replace `PORT` with its number.

  ```bash
  curl -fsS http://127.0.0.1:PORT/api/assistant \
    -H 'Content-Type: application/json' \
    -d '{"messages":[{"role":"user","content":"How does the calendar work?"}]}'
  ```

  Expect a short reply about the calendar. An unknown `/api/` path should return JSON
  with status 404. A request with a `system` message should return 400.
- Check `GET /reels/feed.json` for the three mock items. A request for `/reels/break.mp4`
  with `Range: bytes=0-1023` should return status 206 and 1,024 bytes.
- With separate browser approval, open the public HTTPS site and check the dashboard,
  assistant, camera permission, Subway player, mock Reels playback and assistant comments.

For rollback, revert the affected release commits on `prod`, including the matching
bundle, then pull the corrected release and rerun the deployment script. For a model
outage, switch to mock mode and restart the process.
