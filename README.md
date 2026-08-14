# yt-atomate

Prototype YouTube automation dashboard.

Overview
- Click "Generate Today's Video" to:
  1. Fetch a trending topic (Google Trends RSS).
  2. Call Moonshot (LLM) via an OpenAI-compatible endpoint to generate title, description, tags, and a ~5-minute script.
  3. Extract visual keywords and query Pexels for free stock videos.
  4. Build a Pollinations thumbnail URL using a prompt.
  5. Show all assets; "Approve & Upload" downloads the selected Pexels video and attempts to upload to YouTube.

Security and secrets
- DO NOT commit real API keys. Copy `.env.template` to `.env` and fill the values.
- The server expects:
  - MOONSHOT_BASE_URL and MOONSHOT_API_KEY
  - PEXELS_API_KEY
  - POLLINATIONS_URL (optional)
  - YT_CLIENT_ID, YT_CLIENT_SECRET, YT_REFRESH_TOKEN (for uploads)

Important notes and caveats
- I will not hardcode your API key or any secret into the source.
- The Moonshot provider is accessed using an OpenAI-compatible HTTP call; the model is set to `moonshot-v1-8k`.
- You said you wanted the base URL overridden to an API-key-like string — do NOT put an API key into the base URL. The base URL is the API endpoint (a URL), while the API key belongs in MOONSHOT_API_KEY.
- Full automated YouTube publishing requires a valid refresh token scoped for `https://www.googleapis.com/auth/youtube.upload` and offline access; you must run an OAuth consent flow once to obtain it.
- The upload step downloads the selected Pexels video to a temp file and then uploads. Be mindful of bandwidth and legal usage terms — ensure Pexels license is acceptable for your publishing use-case.

How to run (local)
1. Copy `.env.template` to `.env` and fill fields.
2. npm install
3. npm run dev
4. Open http://localhost:3000

If you want, I can:
- Create a new branch and push these files to the repo for you (I will never push secrets).
- Add a small server-side queue or combine multiple Pexels clips into a single video (requires ffmpeg on server).
- Provide a helper script to run the OAuth flow and produce a refresh token.
