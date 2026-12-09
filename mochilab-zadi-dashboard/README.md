# ZADI & JO Dashboard

The Umbrel gateway publishes port **18083**. It forwards requests to the Node
service on its Docker network. Cloudflare Access supplies the JWT, and the Node
service checks the issuer, audience, signature, expiry, owner email and host
before serving dashboard pages, assets and APIs. Set up an Access policy for
one owner and use the public HTTPS address. Keep the standard Umbrel proxy
auth disabled for this app so it can forward requests from the tunnel.

## LAN sales totals

`GET /api/summary/sales` accepts an `Authorization: Bearer <token>` header.
Generate a random 32-byte token encoded as hex and store it in the client's
private token file. Put the SHA-256 hash of the token text (without its final
newline) in `/Apps/mochilab-zadi-dashboard/data/sales-summary-token.sha256`.
Store the hash as a single hex line, owned and readable by UID 1000 (mode 600).
The server reads the hash on each request.

The response contains `today` and `month_to_date`, each with
`product_sales_thb`, `orders` and `units`. Both periods end on the current
Bangkok date. `data_updated_at` is the upload timestamp of the latest
completed sales import recorded in upload history, or `null` if none exists.
The Cloudflare Access policy still covers all requests to the public hostname.

## Install and seed the database

1. Verify the public GHCR image pulls anonymously by its Compose digest.
2. Install **ZADI & JO Dashboard** from the Mochilab Umbrel Store. The app
   returns HTTP 403 until it has both Access settings and a database.
3. Copy a verified, standalone `zadi.sqlite` snapshot into the app's `data`
   folder using Umbrel Files or a host-side file copy. The path in Umbrel
   Files is `/Apps/mochilab-zadi-dashboard/data/zadi.sqlite`, mapped to
   `/data/zadi.sqlite` in the container. The file must be readable and writable
   by UID 1000. Keep the snapshot private and do not rename over a live database.
4. Use the existing Cloudflare Tunnel. Configure the public HTTPS hostname to
   forward to the Umbrel LAN address on port 18083. Keep the public hostname
   in the origin Host header. Apply a Cloudflare Access self-hosted app with
   an Allow policy for the owner's email across every path.
5. Open **App Settings → Advanced → Environment Variables** in Umbrel.
   Set `ZADI_ACCESS_ISSUER` to the team HTTPS URL, `ZADI_ACCESS_AUDIENCE` to the
   Access application audience, `ZADI_OWNER_EMAIL` to the approved email, and
   `ZADI_APP_HOST` to the public hostname. Save and restart the app.
6. Open the public HTTPS hostname in a private browser session. Confirm the
   Access sign-in prompt, then sign in as the owner and check all seven pages.
   Confirm a direct LAN request without a JWT returns 403.

Keep the DB and backups in the app data folder so Umbrel Backups can cover
them. The app takes an online SQLite snapshot at 03:00 Asia/Bangkok and keeps
30 days under `data/backups`. Stop the app before a data restore and verify
the restored database before restarting it.

## First release and rollback

The store CI tests the container and publishes a code-only image by commit.
Use the CI manifest digest in Compose. GitHub defaults new packages to private.
A maintainer must make this code-only package public and verify an anonymous pull
before enabling the store manifest. [GitHub Container registry docs](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry)

If you need to cut external access, remove this app's hostname route from the
existing tunnel. Keep the Access policy in place until the hostname is offline.
If Umbrel or the home internet is unavailable, the public URL cannot reach the
app. Keep the app data and snapshots when you roll back the image.
