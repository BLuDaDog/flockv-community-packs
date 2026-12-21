# FlockV Community Packs

Optional, unsealed (`.flock.json`) domain packs for [FlockV Core](https://github.com/BLuDaDog/flockv).

## Using the Pack Registry in FlockV

1. In FlockV Enterprise Portal, open **Administration → Settings** (or Catalog Browser) and set `system.pack_registry_url` to:
https://raw.githubusercontent.com/BLuDaDog/flockv-community-packs/main/index.json

2. Open **Administration → Packs & Backups → Pack Registry**.
3. Click **Fetch & Preview** on any pack to verify its SHA-256 hash and inspect the dry-run diff before applying.

> **Static UI Portals (`household`, `news`):** Packs that include a `www/` directory expect those static files under `${FLOCK_HOST_ROOT}/packs/<pack_id>/www/` before launching their gateway worker.
