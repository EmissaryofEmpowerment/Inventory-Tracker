# Shared Inventory Tracker — Netlify deployment

This package keeps the existing HTML/CSS/JavaScript interface and changes storage from browser `localStorage` to one shared JSON document stored in Netlify Blobs.

## Files

- `index.html` — inventory webpage
- `inventory_tracker.css` — styling
- `inventory_tracker.js` — browser application
- `netlify/functions/api.mjs` — server-side API and administrator verification
- `netlify.toml` — Netlify publish/function routing configuration
- `package.json` — Netlify Blobs dependency

## Deploy

1. Create a free account at https://app.netlify.com/.
2. Create a new Git repository and upload the contents of this folder, or use Netlify's Git-based deployment.
3. In Netlify, open **Site configuration → Environment variables** and add:
   - `ADMIN_PASSWORD` — choose a strong, unique administrator password.
   - `SESSION_SECRET` — a long, random secret (at least 32 random characters).
4. Ensure the site builds with the included `package.json` and `netlify.toml`. Netlify installs dependencies and deploys the function.
5. After deployment, open the site URL. The first request initializes an empty shared inventory.
6. Sign in as administrator and add your inventory items, or import a JSON backup from the previous browser-based version.
7. Enter the published URL in the QR-code section and create the QR code.

## Migrating existing browser data

On the old version, sign in as administrator and choose **Export saved data (JSON)**. On the new deployed version, sign in and use **Import an existing JSON backup**. Import replaces the shared inventory, so export a backup first.

The import feature accepts the application's existing `{ "items": [], "entries": [] }` format. Legacy item fields `item` and `name` are normalized to the current `description` and `brand` fields.

## Access and security

- Anyone with the public site URL can view inventory and submit/update today's quantity entry for an item.
- Only requests with a valid server-signed administrator session can add, delete, or import items.
- Set `ADMIN_PASSWORD` and `SESSION_SECRET` in Netlify environment variables. Do not put either secret in browser JavaScript.
- The previous demo password `1234` is not used.
- Administrator sessions expire after eight hours.
- Netlify Blobs stores the single JSON document durably; it is not a normal deploy-folder JSON file.

## Important limitations

This is a lightweight shared JSON-file design, not a transactional database. If two people update the exact same item/date at almost the same moment, one update may overwrite the other. The app refreshes the shared list every 15 seconds, but this does not provide a strict multi-user locking system.

Inventory entries are currently one record per item per date, matching the original app's behavior: a later save for the same item and date replaces the earlier entry.

The app stores optional images as base64 data inside the JSON document. Keep images small. For a large inventory or many photos, object storage for images would be preferable.

The API is public for ordinary inventory submissions. Consider adding user sign-in, rate limiting, and organization-specific access controls if the inventory contains sensitive information.
