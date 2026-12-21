# nginx/tls

Certificate material for the opt-in HTTPS server in `nginx/nginx-tls.conf`.
No certificate material is committed: `*.pem`, `*.crt` and `*.key` (at any
depth) are gitignored.

Place the Let's Encrypt files here on the server:

| file | what it is |
| --- | --- |
| `fullchain.pem` | `cert.pem` + `chain.pem` |
| `privkey.pem` | the certificate private key |

`docker-compose.yml` mounts this directory read-only at `/etc/nginx/tls`.
Enable TLS with `NGINX_CONF_FILE=nginx-tls.conf` in the shell or the root `.env`
(optionally `NGINX_TLS_PORT` for the published HTTPS port), then set
`COOKIE_SECURE=true`.
Full runbook, smoke checks and rollback: `docs/06-infrastructure/nginx.md`.
