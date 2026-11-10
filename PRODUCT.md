# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Users

- **Passengers / customers:** everyone in Ушарал and the Алакольский район — young people, adults and older residents alike. Most are on inexpensive Android phones, and mobile internet is patchy in places. Many are not used to app-based ordering.
- **Drivers:** local residents with their own car (or bike / on foot for courier work). One driver profile can take city taxi, delivery (courier and food) and intercity trips; each service is switched on separately.
- **Merchants:** local cafés and shops that receive food orders in the app and confirm items and price.
- **Operator (the founder):** runs the web admin panel — approves drivers, credits driver balances by hand, watches orders.

## Product Purpose

Zhetysu Go is the one place in the village to get a ride, food, a delivery or a seat to the city, without calling around or writing in WhatsApp. Success is a passenger in Ушарал opening the app instead of phoning a driver they know, and a driver seeing enough orders to keep going online.

## Positioning

The real alternative today is a phone call: people call or message a taxi driver they know, and order food by calling the café (or go themselves). Big ride-hailing and delivery apps are not what we compete with. Zhetysu Go wins by being as quick and personal as that phone call, while showing who is coming, where they are and what it costs — local drivers and local places, in one app.

## Operating Context

- Single small town plus its district; distances are short, addresses are often informal (landmarks, "у рынка").
- Passengers order on the go, often outdoors, on low-end Android devices with weak signal; the app must stay usable through reconnects.
- Drivers keep the app open during a shift, frequently glancing at it while driving or waiting; offers expire on a timer.
- Payment happens outside the app: cash or Kaspi transfer directly to the driver or merchant. The app sells no digital goods.
- Drivers pay the service commission from a prepaid balance. They top it up by Kaspi transfer with their phone number in the transfer comment; the operator credits it by hand in the admin panel. Automated Kaspi «Платежи» integration is deferred until the founder has an ИП/ТОО and a contract.
- Sign-in is by phone number confirmed through a Telegram bot; three fixed demo accounts exist for App Store / Google Play review.

## Capabilities and Constraints

- Services: city taxi, courier delivery, food ordering from local merchants (merchant can deliver with own courier or the app's drivers), intercity trips (driver posts a trip, passengers book seats or post a request).
- Roles in one app: passenger, driver (taxi / courier / intercity), merchant. Admin is a separate web panel.
- Stack is fixed: React Native + Expo (one codebase for iOS and Android), NestJS + Prisma + Postgres backend on Render, Vite + React admin.
- Live in the App Store and Google Play since 2026-10-28.
- Interface language: Russian only. Kazakh is not planned.
- Driver document scans are currently optional (`DRIVER_DOCUMENTS_REQUIRED=false`); going online needs admin approval, a positive balance, and a car for taxi/car-courier.

## Brand Commitments

- Name: **Zhetysu Go**. Store subtitle: «Такси, еда и курьер в селе».
- Logo: map pin containing a house and a winding road, orange/amber with a blue road dashes, on a near-black square (`mobile/assets/icon.png`, `mobile/assets/adaptive-icon.png`).
- Voice: plain, friendly Russian; short sentences; no jargon or corporate tone (see `docs/store-metadata-ru.md`).

## Evidence on Hand

- Store copy: `docs/store-metadata-ru.md`. Places strategy ideas: `docs/venue-strategy.md`. Legal pages: `docs/privacy-policy.html`, `docs/terms.html`, `docs/support.html`.
- Store screenshots and promo videos: `store-screenshots/`.
- No real user base yet (test accounts were wiped 2026-11-09), no testimonials, no ride or order statistics, no partner merchants beyond the demo «Дастархан». Do not invent any of these; do not show third-party trademarks without consent.

## Product Principles

1. **Faster than a phone call.** Every core flow (order a taxi, accept an offer, order food) must take fewer steps and less thought than calling someone.
2. **Show who and where.** Trust comes from seeing the real driver, car, position and price — not from ratings theatre.
3. **Works on a cheap phone with bad signal.** Performance, small downloads and graceful reconnects outrank visual effects.
4. **Plain for everyone.** An older resident who has never used a taxi app should understand each screen without help.
5. **Local, not corporate.** It should feel like the village's own service, not a franchise of a big-city app.

## Accessibility & Inclusion

- Audience includes older and less tech-confident users: large readable text, clear labels, generous touch targets (≥44 pt iOS / 48 dp Android), respect for system font size and Reduce Motion.
- Must perform acceptably on low-end Android devices.
