# Eat & Evolve

Browser game: start as an ant, eat smaller creatures, avoid bigger ones, evolve into a T-Rex.

- `docs/` is the game (static HTML, served by GitHub Pages and Netlify)
- `netlify/functions/` is the leaderboard API (`/api/board`, `/api/start`, `/api/submit`)

## Configuration

Set these in Netlify (Site configuration > Environment variables). Nothing secret lives in this repo.

| Variable | Value |
| --- | --- |
| `FIREBASE_SERVICE_ACCOUNT` | Full JSON of a Firebase service account key |
| `ALLOWED_ORIGINS` | Comma-separated sites allowed to call the API |

The API checks a one-time run token for every score, rejects impossible scores, rate limits per IP, and keeps one best score per name.
