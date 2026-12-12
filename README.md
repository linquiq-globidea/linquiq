# Networking Engagement: Information Capture and Aggregation - Phase 3: Enhanced Capture and Search

## Project Description
Networking at conferences and expos is effective if information is captured, organized, and followed up on. This requires aggregating and cleaning information that is collected verbally, across multiple media and channels, and by multiple collaborators. Current contact management apps and customer relationship management systems (CRM) may have lots of features, but they can only be as good as the information that is captured and connected digitally. If the moment is not captured before it's gone, or information collected by multiple people remains disaggregated, it may not be found or actionable.

The I2G team participates in events, conferences, and trade shows, and also hosts exhibitor booths. Investing in an application tailored for these environments makes networking and booth participation significantly more valuable. Linquiq addresses this problem across mobile and web by combining automated speech-to-text transcription, OCR for badges and business cards, and a graph database model that links interactions together so they can be easily searched and navigated.

## Overview
In Phase 1, a Capstone team developed a back-end system and web app with the core functionality of Linquiq. In Phase 2, a mobile app was developed for event attendees to quickly document networking information at events and sync it to the back-end and web. **In Phase 3, we improved the efficiency at which information is recorded and retrieved by expanding the intelligence of the application.** This was achieved by migrating to a graph database to better store and organize networks of information, and implementing AI-powered features including Speech-to-Text (STT), Optical Character Recognition (OCR), hybrid semantic search, and local GraphRAG.

### Goals
We help people attending fast-paced networking events capture and organize their information instantly without losing the context of their conversations. In Phase 3, Linquiq moved beyond passive file storage by automatically transcribing voice memos with Speech-to-Text, extracting readable contact details from badges and business cards using OCR, and connecting these items into an associative knowledge graph. Users can quickly search and navigate across people, topics, and conversations to make post-event follow-up significantly more actionable. Many of these mobile features run on-device with offline-first storage, allowing full use even when disconnected from the internet.

### Features
- [x] Backend migrated to graph database technology (ArangoDB)
- [x] OCR technology automatically extracts physical text from badges and business cards (on-device & web)
- [x] STT automatically transcribes real-world conversations and voice memos
- [x] Hybrid semantic search and local GraphRAG for navigating files and connections
- [x] Suggested Linking to automatically surface related contacts, notes, and media
- [x] Interactive Graph View to visually explore relationships across events and people
- [x] Offline-first mobile SQLite storage with background sync

### Software Stack / Technologies Used
- **Languages:** TypeScript, JavaScript
- **Frontend Frameworks:** Next.js 15, React Native (Expo), NativeWind
- **Backend:** Next.js API Routes, Node.js
- **Database & Storage:** ArangoDB, SQLite (mobile offline-first), AWS S3
- **Authentication:** Clerk
- **AI / ML:** `Tesseract.js`, `expo-text-extractor`, `Transformers.js` (`all-MiniLM-L6-v2`, `SmolLM2`), Speech-to-Text

## Quickstart
- [Link to “API Overview” Wiki Page](https://github.com/cse120-ucm/F26-CSE-402/wiki/API-Overview)
- [Link to “Setup, Build, and Test” Wiki Page](https://github.com/cse120-ucm/F26-CSE-402/wiki/Setup,-Build,-and-Test)

> **Note:** Before running locally, make sure you have configured your `.env` files with the required credentials (Clerk, ArangoDB, and AWS S3). See the **Setup, Build, and Test** wiki page for full environment variable details.

### Run Web
In your terminal from the root directory, run:
```bash
cd Linquiq/Web
npm install
npm run dev
```
- Local app: `http://localhost:3000`
- API base (local): `http://localhost:3000/api`
- Production example: `https://linquiq.com`

### Run Mobile
In your terminal from the root directory, run:
```bash
cd Linquiq/MobileApp
npm install
npx expo run:ios # or npx expo run:android
```
- Because the mobile app uses native modules (such as `expo-text-extractor`), use a dedicated development build (`npx expo run:ios` or `npx expo run:android`) rather than Expo Go.
- Once built, you can start the Metro bundler with `npx expo start --dev-client` and press `i` for iOS simulator or `a` for Android emulator.
- The mobile app communicates with the Web API via `API_BASE` in `MobileApp/api/client.ts`.
- Default production base: `https://linquiq.com` (no trailing slash).

## Structure
`Linquiq/MobileApp/`: Expo React Native Client (Offline-first SQLite & Sync)
- `api/`: network request clients
- `components/`: mobile UI components
- `db/`: local SQLite repositories and schema
- `hooks/`: core state orchestrators
- `sync/`: offline sync engine
- `utils/`: helpers, caching
- `assets/`: icons, images, and local models

`Linquiq/Web/`: Next.js Web App & API Backend (Monorepo Server)
- `src/app/`: Next.js App Router
  - `(pages)/dashboard/`: main web dashboard and client state
  - `(pages)/preview/`: shareable file and linq preview pages
  - `api/`: backend API routes
  - `privacy/`, `terms/`: static policy pages
- `db/`: ArangoDB connection instance and schemas
- `lib/`:
  - `server/`: server actions, S3 integration, query helpers (particularly for ArangoDB)
  - `client/`: browser utilities
- `middleware.ts`: Clerk authentication middleware

## Coding & Collaboration Conventions
- Use semantic commit messages (see `CONTRIBUTING.md` for full details).
- Open an Issue for every distinct unit of work (lab task, feature, bug, refactor, research).
- Create branches from `main` named after the Issue: `<type>/short-kebab` (e.g., `feat/scheduler-phase1`).
- Commit changes incrementally with semantic commit messages.
- Open a Pull Request early (draft) and link the Issue.
- Request peer review (if required) before merging.
- Squash merge or rebase to keep `main` linear (unless told otherwise).
- Comments should be descriptive and explain purpose and context.
- Error handling should include an error message or console log that describes where and how a process went wrong.