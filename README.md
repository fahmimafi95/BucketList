# BucketList

Personal savings-goals app (installable PWA). One savings pool fills your life goals by priority; share progress to WhatsApp as an image.

See [DESIGN.md](DESIGN.md) for the agreed design.

## Run on this PC
```
npm install
npm run dev
```
Then open http://localhost:5173/BucketList/

## Other commands
- `npm test` — engine, data and share-card tests
- `npm run build` — production build into `dist/`

Data is stored on this device (IndexedDB) until Milestone 2 adds cloud sync. Use Settings → Export backup to keep a copy.
