# Networking Engagement: Information Capture and Aggregation - Phase 3:  Enhanced Capture and Search

## Project Description 

Networking at conferences and expos is effective if information is captured, organized and followed up on. This requires aggregating and cleaning information that is collected verbally, with multiple media and channels, and maybe by multiple collaborators. Current contact management apps and services, and customer relationship management systems (CRM) may have lots of features, but they can only be as good as information that is captured and connected digitally. If the moment is not captured before it's gone, or information by multiple people remains disaggregated, it may not be found or actionable. The I2G team participates in events, conferences and trade shows, and also hosts exhibitor booths, and we realized that investing in such an app would make the investment in networking and a booth significantly more valuable. We want to address this problem by upgrading the existing Linquiq mobile and web app, adding automated speech-to-text transcription, OCR for badges and business cards, and a graph database model that links all of these interactions together so they can actually be searched and navigated.
## Overview
In Phase 1, a Capstone team developed a back-end system and web app with the core functionality of Linquiq. In Phase 2, both the web and mobile app were enhanced to include support for images, videos, and more, as well as having better organization capabilities. In Phase 3, the recording of information will be made easier through the usage of new technologies powered by AI. On top of that, the pivot to using graph databases in the back-end will improve the scalability of this app and future-proof it for an ever-changing world.
### Goals
We aim to help people attending fast-paced networking events capture and organize their information instantly without losing the context of their conversations. Our goal in Phase 3 is to move beyond passive file storage by automatically transcribing voice memos with Speech-to-Text, extracting readable contact details from badges and business cards using OCR, and connecting these items into an associative knowledge graph. This ensures users can quickly search and navigate across people, topics, and conversations to make their post-event follow-up significantly more actionable.
### Features
- [ ] Backend replaced with graph database technology
- [ ] OCR technology automatically transcribes physical text for the user
- [ ] STT automatically transcribes real world conversations for the user
- [ ] Semantic search makes the task of navigating through files easier than ever
### Software Stack / Technologies Used
- Language: JavaScript, TypeScript
- Frontend Frameworks: React-Native, NativeWind
- Backend Frameworks: Express.js, Sequelize, Node.js
- Database: Redis, PostGRES, AWS, s3 Bucket, ArangoDB
## Quickstart
- [Link to “API Overview” Wiki Page](https://github.com/cse120-ucm/F26-CSE-402/wiki/API-Overview)
- [Link to “Setup, Build, and Test” Wiki Page](https://github.com/cse120-ucm/F26-CSE-402/wiki/Setup,-Build,-and-Test)
### Run Web
In terminal while in the root directory, run:
```
cd Web
npm install
npm run dev
```
- Local app: https://localhost:3000 
- API base (local): https://localhost:3000/api
- Production example: https://linquiq.com
### Run Mobile
In terminal while in the root directory, run:
```
cd MobileApp
npm install
npx expo start
```
- Afterward, press `i` for iOS simulator or `a` for Android or scan the QR code with the Expo Go app. 
- The mobile app talks to the Web API via `API_BASE` in `MobileApp/api/client.ts` 
- Default production base: `https://linquiq.com` (no trailing slash) 
## Structure
`MobileApp/`: - Expo React Native Client
- `app/`: screens and navigation
- `components/`: shared UI 
- `services/`: API client, OCR, STT
- `assets/`: images, fonts, icons
- `tests`: tests

`Web/`: Next.js web app and API
- `app/`: pages and routes
- `components/`: shared UI
- `workers/`: Web Workers 
- `lib/`: API client
- `tests`: web tests

`backend/`: Node.js & Express API
- `src/config/`: env, Postgres, Redis, S3, and ArangoDB 
- `src/routes/`: route definitions
- `src/services/`: graph, search, and recommendations
- `src/models/`: sequelize models
- `src/migrations/`: database migrations
- `src/workers/`: matcher worker for link suggestions
- `src/middleware/`: auth, validation, error handling
- `tests/`: backend tests
## Coding & Collaboration Conventions
- Use semantic commit messages (see CONTRIBUTING.md for full details).
- Open an Issue for every distinct unit of work (lab task, feature, bug, refactor, research).
- Create branches from main named after the Issue: <type>/short-kebab (e.g., feat/scheduler-phase1).
- Commit changes incrementally with semantic commit messages.
- Open a Pull Request early (draft) and link the Issue.
- Request peer review (if required) before merging.
- Squash merge or rebase to keep main linear (unless told otherwise).
