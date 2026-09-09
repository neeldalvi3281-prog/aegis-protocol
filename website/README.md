# Aegis Command Centre

Real-time emergency operations console (Next.js 14 + Supabase + Leaflet).

## Local setup

```bash
npm install
cp .env.example .env.local   # then fill in real keys (never commit .env.local)
npm run dev
```

## Build

```bash
npm run build
npm start
```

## Deploy (Vercel)

1. Import this repo in Vercel (framework preset: Next.js, Node 24.x).
2. Add Environment Variables (Production) in Project Settings:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `OPENROUTESERVICE_API_KEY` (server-only, no `NEXT_PUBLIC_` prefix)
   - `GEMINI_API_KEY` (server-only, no `NEXT_PUBLIC_` prefix)
3. Deploy. See `.env.example` for the full list.
