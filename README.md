# curfew 🌙

A minimalist, playful mobile-first college web app (PWA) for:
- **Chat (7:00 PM – 4:00 AM IST):** Ephemeral anonymous campus rooms (Joined via 6-digit codes + Public/Private Communities) with rerollable funky aliases, Host Temporary & Permanent Bans, and a clean 4:00 AM message wipe.
- **Cab (24/7):** Boarding-pass ride sharing with live time-buffer matching, visual seat dots, gender filters, and Mutual-Accept contact reveal.
- **Connect (24/7):** Auto-expiring campus events & pickup games with `"I'm In"` RSVPs and a Host-only updates bulletin panel.
- **Food (24/7):** Late-night hostel snack stalls (1 seller = 1 menu card, no room number exposed), block-based delivery filter, stock toggles, and Mutual-Accept order coordination.

## Quick Start (Local Development)

1. Configure `.env` (already pre-created from `.env.example` for local dev):
   - Set `ALLOWED_EMAIL_DOMAIN=@yourcollege.ac.in` when ready for your campus.
   - Leave `DATABASE_URL` and `REDIS_URL` empty locally to automatically use Node SQLite + an in-memory TTL store.
   - In dev mode, OTP codes print to the terminal and appear in a Dev Mode autofill banner.
   - Open **Settings (top-right alias pill)** in dev mode to switch between **Real IST (7 PM–4 AM)**, **Force Open**, and **Force Closed** to preview both the Daytime Sleeping-Moon dial and live Curfew Chat anytime!

2. Run frontend + backend together:
   ```bash
   npm run dev
   ```
   - Web app: `http://localhost:5173`
   - API & Socket.io server: `http://localhost:4000`

## Customizing for Your Campus

Edit [`shared/campusConfig.js`](shared/campusConfig.js) to set your college's:
- `CAMPUS_BLOCKS` (hostel blocks for Food delivery filter & Cab/Food forms)
- `CAB_LOCATIONS` (Airport, Railway Station, Metro, etc.)
- `CAMPUS_VENUES` (Grounds, Auditorium, OAT, etc.)

## Free Cloud Deployment

1. **PostgreSQL:** Create a free DB on [Neon](https://neon.tech) and set `DATABASE_URL`.
2. **Redis:** Create a free Redis instance on [Upstash](https://upstash.com) and set `REDIS_URL` (`rediss://...`).
3. **Email OTP:** Add a free [Resend](https://resend.com) key as `RESEND_API_KEY` + `MAIL_FROM`.
4. **App Hosting (Single Unified Deploy):** Run `npm run build` then `npm start` on Render / Railway / DigitalOcean (GitHub Student Pack). Express automatically serves the built `dist/` frontend alongside `/api` and `/socket.io`.
