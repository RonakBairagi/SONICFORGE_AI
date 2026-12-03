# SonicForge AI — Wellbeing Companion, Voice & SonicPod Peripheral Guide

> **Scope Note:** SonicForge AI keeps all existing creative labs (AI Music Studio, Custom Songwriter, Sound Effects Studio, Neural Stem Lab, Sonic Loop Lab, and Music Learning Tools) unchanged. The Wellbeing Companion (`/companion`), SonicPod Hub (`/sonicpod`), and Phone Companion Display (`/sonicpod/display`) are additive features inside SonicForge AI.

---

## 1. Architecture Overview

1. **Frontend Workspaces (`/companion`, `/sonicpod`, `/sonicpod/display`)**
   - `/companion`: Multilingual music discovery (Bengali, Hindi, English, regional languages, era parsing such as `1990s`, misspelled artist normalization), spoken language picker (`en-IN`, `bn-IN`, `hi-IN`, `en-US`), optional Server Whisper fallback, opt-in privacy controls, crisis safety banners, 30s preview playback, honest metadata validation notices, and optional original music composer.
   - `/sonicpod`: Voice & hardware peripheral bridge supporting `audioinput` enumeration (Bluetooth `WS-858` mic), `HTMLMediaElement.setSinkId()` output routing (`MZ WS-857` USB speaker), optional opt-in media-key PTT mapping, and live Phone Companion pairing.
   - `/sonicpod/display`: Mobile-friendly screen synced over SSE (`/api/sonicpod/display?stream=1`) + polling fallback showing track info, progress, connection status, Disconnect control, and legitimate LRCLIB lyrics.

2. **Server-Side API Routes**
   - `POST /api/companion/recommend` & `POST /api/sonicpod/command` share `runSharedRecommendationService()`:
     1. Evaluates distress/crisis language (`assessSafetyAndSupport`). Crisis phrases prioritise **Tele-MANAS (`14416` / `1800-891-4416`)** and **Emergency (`112`)** while keeping music discovery suppressed unless needed.
     2. Extracts normalized preferences (`extractMusicPreferences`): Unicode script detection, Romanized Bengali/Hindi (`-er` / `-ke` / `gaan` / `koro`), fuzzy artist normalization (`Arjit Singh` → `Arijit Singh`), mixed-language lists, eras (`1990s`), exclusions (`no remixes`, `without vocals`), and action intents (`recommend`, `generate_original`, `open_tool`, `play_existing`).
     3. Searches real catalogues (`searchGlobalCatalog`): Apple iTunes Search, MusicBrainz WS/2 (including year-range `firstreleasedate` & artist queries), and optional Spotify Web API.
     4. Hard-validates constraints (`validateAndRankCatalogTracks`): blocks Hindi/Bollywood results when strict Bengali was requested, enforces fuzzy artist & era verification, and surfaces `validation.unverifiedNotice` honestly if verified results are sparse.
   - `GET` & `POST /api/companion/transcribe`: Provider-independent STT adapter supporting optional `GROQ_API_KEY` (`whisper-large-v3-turbo`), `OPENAI_API_KEY` (`whisper-1`), or `DEEPGRAM_API_KEY` (`nova-2`). Returns clear `503 STT_NOT_CONFIGURED` when unconfigured so Browser Voice + text continue cleanly.
   - `GET` & `POST /api/companion/lyrics`: Looks up legitimate reference lyrics via `LRCLIB` (`https://lrclib.net/api/get` and `/api/search`) and marks `synchronized: true` ONLY when full-track timing applies (never claiming sync on 30-second preview clips).
   - `POST` / `GET` / `DELETE /api/sonicpod/pair` & `GET` / `POST /api/sonicpod/display`: Manages 6-character phone pairing sessions, LAN IP detection (`os.networkInterfaces()`), QR SVG generation (`qrcode`), SSE live updates, and disconnect cleanup.

---

## 2. Connecting Hardware & Phone on Windows

### A. WS-858 Bluetooth Microphone
1. Open **Windows Settings → Bluetooth & devices → Add device → Bluetooth** and pair **WS-858**.
2. In `/sonicpod`, click **Grant Mic Access & Scan** and allow browser microphone permission.
3. Choose **WS-858** in the Microphone selector (`audioinput`). *(Note: Some WS-858 units only appear as a mic input when connected in Bluetooth Hands-Free Profile rather than Media-Only mode.)*
4. **Physical button limitation:** On Windows/browsers, the `SCAN` button switches internal FM/BT/TF modes in firmware and does not trigger browser events. If you enable the opt-in **WS-858 Play/Pause → Push-to-Talk** switch while `/sonicpod` is active, AVRCP `MediaPlayPause` toggles debounced Push-to-Talk instead of toggling music playback. Always keep Push-to-Talk on-screen button as primary fallback.

### B. MZ WS-857 Speaker Output (`setSinkId`)
1. Connect **MZ WS-857** via USB (or audio cable) to your laptop.
2. In Chrome or Edge on Windows (`localhost` or `https://`), click **Refresh Audio Devices** in `/sonicpod` and choose **MZ WS-857** in **Speaker Output (`setSinkId`)**.
3. SonicForge routes track previews and spoken replies to that speaker without changing Windows global sound settings. Browsers without `setSinkId()` fall back cleanly to the system default speaker.

### C. Phone Companion Display Over Wi-Fi
1. Ensure your laptop and smartphone are on the **same Wi-Fi network** (or both accessing your HTTPS Vercel deployment).
2. On Windows running local Next.js (`npm run dev` or `npm run start`), ensure Windows Defender Firewall allows Node.js / port `3000` on Private networks.
3. Click **Pair Phone Companion Display** on `/sonicpod`, then scan the QR code or open the `http://<LAN_IP>:3000/sonicpod/display?code=XXXXXX` link on your phone.
4. Click **Disconnect** on either device when finished.

---

## 3. External Providers & Lyrics Policy

| Provider | Credentials Needed | Usage & Honest Limits |
| --- | --- | --- |
| **Apple iTunes Search** | None | Official 30s AAC previews & store links; metadata-checked before display. |
| **MusicBrainz WS/2** | None (`User-Agent` set) | CC0 core metadata, release dates (`1990s`), artist tags; 1 req/sec rate respected. |
| **Spotify Web API** *(Optional)* | `SPOTIFY_CLIENT_ID` & `SECRET` | Metadata & `open.spotify.com` links only; never altered or used for training. |
| **LRCLIB Open Lyrics** | None (`User-Agent` set) | Plain & LRC lyrics; 30s preview clips mark `synchronized: false` honestly. |
| **Groq / OpenAI / Deepgram** *(Optional)* | Respective server env key | Optional server Whisper fallback; browser voice & text always work without keys. |

---

## 4. ESP32-S3 Proposed Hardware Roadmap & INR BOM

Total prototype estimate remains **₹1,580 – ₹2,640** (ESP32-S3-DevKitC-1, INMP441, MAX98357A + 3W 4Ω speaker, tactile button + LED, optional SSD1306 OLED, breadboard/wires). `POST /api/sonicpod/command` supports Stage 2 `Bearer SONICPOD_DEVICE_TOKEN` requests cleanly.
