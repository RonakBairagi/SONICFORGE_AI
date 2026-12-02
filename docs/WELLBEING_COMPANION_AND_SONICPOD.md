# SonicForge AI — Wellbeing Companion & SonicPod AI Ecosystem Guide

> **Scope Note:** SonicForge AI keeps all existing creative labs (AI Music Studio, Custom Songwriter, Sound Effects Studio, Neural Stem Lab, Sonic Loop Lab, and Music Learning Tools) unchanged. The Wellbeing Companion (`/companion`) and SonicPod AI Simulator (`/sonicpod`) are additive features inside SonicForge AI.

---

## 1. Architecture Overview

1. **Frontend Workspace (`/companion` & `/sonicpod`)**
   - `/companion`: Calm preference-driven music discovery, optional voice dictation (user-activated only with explicit permission), opt-in privacy storage controls, crisis/supportive safety banners, authorized audio previews (`30s` iTunes previews via `AudioPlayerProvider`), external destination links, feedback loop (`This helped`, `Not quite right`, `Try something different`), and optional original music composition.
   - `/sonicpod`: Stage 1 browser simulator for testing push-to-talk commands against Stage 2 `POST /api/sonicpod/command`. Physical hardware is **not connected or built yet**.

2. **Server-Side API Routes**
   - `POST /api/companion/recommend`:
     1. Evaluates explicit distress/crisis language (`assessSafetyAndSupport`). If `crisis`, prioritises verified human support (**Tele-MANAS `14416` / `1800-891-4416`** and **Emergency `112`**) and suppresses primary music results.
     2. Extracts musical preferences (`language`, `genre`, `tempo`, `listeningContext`, `instrumentalOnly`, `preferredArtist`) via deterministic rules (`extractMusicPreferences`).
     3. Searches permitted real catalogues (`searchGlobalCatalog`): Apple iTunes Search, MusicBrainz WS/2, and optional Spotify Web API.
     4. Deduplicates by ISRC and normalized `title::artist`, then ranks transparently (`rankCatalogTracks`).
   - `POST /api/companion/generate`:
     - Dedicated mood-music adapter reusing server-side `ELEVENLABS_API_KEY`.
     - Requires Music API tier for full sung lyrics, or uses ElevenLabs Sound Generation (`<= 15s`) for free-tier instrumental textures when credits exist. Never fabricates audio.
   - `POST /api/sonicpod/command`:
     - Interprets push-to-talk commands (`web_simulator` or authenticated `hardware_device` using `Authorization: Bearer <SONICPOD_DEVICE_TOKEN>`).

---

## 2. External Catalogue Providers & Terms

| Provider | Credentials Needed | Audio Preview | Rate Limit & Terms |
| --- | --- | --- | --- |
| **MusicBrainz WS/2** | None (Free, CC0 core metadata) | Metadata only (links to `musicbrainz.org`) | Max **1 req/sec**, descriptive `User-Agent` required. |
| **Apple iTunes Search API** | None (Free public search) | Official 30s AAC `previewUrl` + `trackViewUrl` | ~20 req/min; promotional preview & store link attribution required; no bulk scraping. |
| **Spotify Web API** *(Optional)* | `SPOTIFY_CLIENT_ID` & `SPOTIFY_CLIENT_SECRET` | Usually metadata + `open.spotify.com` link (`preview_url` often `null`) | Strictly **never** use Spotify data to train AI models. |

---

## 3. Privacy, Mood Ethics & Safety Protocol

- **Non-Diagnostic Design:** Mood is strictly treated as a user-selected musical preference, never a clinical assessment. The app never infers depression from typing, voice, or sad music preferences.
- **No Sensitive Default Storage:** `savePreferencesOptIn` defaults to `false`. Users can opt in to save non-clinical music preferences/feedback (`companion_preferences` & `companion_feedback` Firestore collections + `localStorage`) and delete all stored data in one click.
- **Crisis Support (India):** Triggered on explicit severe distress or self-harm language, displaying verified **Tele-MANAS (`14416` / `1800-891-4416`, 24/7 Toll-Free, MoHFW)** and **Emergency (`112`)** with an explicit disclaimer that SonicForge AI cannot contact emergency services automatically.

---

## 4. SonicPod AI Hardware Roadmap & Protocol (ESP32-S3)

### Proposed Components & Approximate Cost (India / INR)
- **ESP32-S3-DevKitC-1 / N16R8 (with PSRAM + Wi-Fi):** ₹650 – ₹1,100
- **INMP441 I2S MEMS Microphone:** ₹180 – ₹300
- **MAX98357A I2S Amplifier + 3W 4Ω Speaker:** ₹280 – ₹480
- **Tactile Push-to-Talk Button + Status LED + 220Ω Resistor:** ₹40 – ₹80
- **0.96" I2C OLED Display (Optional):** ₹180 – ₹280
- **Breadboard, Jumpers, USB-C Data Cable:** ₹250 – ₹400
- **Estimated Total:** ~₹1,580 – ₹2,640

### Development Stages
1. **Stage 1 (Implemented):** Interactive web simulator at `/sonicpod`.
2. **Stage 2 (Implemented):** Authenticated JSON protocol at `POST /api/sonicpod/command`:
   ```json
   POST /api/sonicpod/command
   Authorization: Bearer <SONICPOD_DEVICE_TOKEN>
   Content-Type: application/json

   {
     "command": "Recommend peaceful music.",
     "source": "hardware_device",
     "userConsentRecorded": true
   }
   ```
3. **Stage 3:** Connect ESP32-S3 + Push-to-Talk button + Recording LED on a breadboard.
4. **Stage 4:** Verify INMP441 microphone capture & MAX98357A speaker playback independently.
5. **Stage 5:** Send transcribed command (or audio via a laptop local bridge service) over Wi-Fi/HTTPS to `/api/sonicpod/command`.
6. **Stage 6:** Build enclosure, verify battery/USB power stability, and test latency.
