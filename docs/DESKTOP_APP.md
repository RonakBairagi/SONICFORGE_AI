# SonicForge AI — Cross-Platform Desktop Application Guide

SonicForge AI runs both as a **deployed web application (Vercel)** and as an **installable desktop application** for **Windows, macOS, and Linux** powered by **Electron**.

---

## 1. Architecture Overview (Why Electron Was Chosen Over Tauri 2)

After auditing the repository and host toolchain:

1. **Full Next.js Route Preservation:** SonicForge AI uses Next.js App Router with 21+ dynamic API route handlers (`/api/music/*`, `/api/stems/*`, `/api/companion/*`, `/api/learning/*`, `/api/places/*`). Tauri 2 expects a static HTML export (`output: 'export'`), which cannot host Next.js dynamic server API routes directly without a separate Node sidecar. Electron includes a Node.js runtime natively and launches Next.js `standalone` locally on `http://localhost:<ephemeralPort>`.
2. **Firebase Authentication & Web Audio Compatibility:** Serving the packaged local build over `http://localhost:<port>` preserves Firebase Email/Password and Google Sign-In popups (in a controlled session-sharing OAuth popup window) plus Secure Context support for microphone pitch detection, Web Audio DSP Mastering, Loop Lab, Harmonium, and Webcam Gesture Synth.
3. **Managed Local Demucs Engine:** Electron main process (`desktop/stem-manager.cjs`) supervises `local-stem-server/server.py` (FastAPI + PyTorch + Meta AI Demucs v4) directly from user-writable AppData folders, passing UTF-8 flags (`PYTHONUTF8=1`) for file paths containing spaces or non-English characters.
4. **Zero Build-Chain Bloat on Windows:** Packaging with Electron + `electron-builder` requires Node.js only (no Rust or 6 GB MSVC C++ Build Tools installation).

### Security & API Key Protection
- `.env*` files and private server keys (`ELEVENLABS_API_KEY`, `GEMINI_API_KEY`, `RIME_TTS_API_KEY`, `YOUTUBE_DATA_API_KEY`, `GOOGLE_MAPS_BROWSER_KEY`) are **never bundled** into distributed installers (`scripts/prepare-desktop-build.mjs` strips `.env*` and fails the build if any `.env` file is staged).
- Local tools (Web Audio Mastering, Sonic Loop Lab, Harmonium, SonicTune, Rhythm Practice, Vocal Coach, Music Learning Chords/Scales, and Local Neural Stem Lab) run completely on your computer.
- Cloud AI generation features can relay over HTTPS to your deployed SonicForge Vercel URL configured inside **Desktop Engine Manager (`Ctrl/Cmd + Shift + D`)**.

---

## 2. Prerequisites

- **Node.js 20+** and **npm**
- **For Neural Stem Lab (Local Demucs Separation, optional unless separating stems locally):**
  - Python **3.10+** installed and on `PATH`
  - Dependencies installed via:
    ```powershell
    cd local-stem-server
    python -m pip install -r requirements.txt
    ```

---

## 3. Running Locally (Windows / macOS / Linux)

### Run as Web App (Standard Next.js)
```powershell
npm install
npm run dev
```
Open `http://localhost:3000`.

### Run as Desktop App (Development Mode)
Starts or attaches to the Next.js dev server and launches Electron with DevTools and hot reload:
```powershell
npm run desktop:dev
```

> **Windows Integrated Terminal Note:** If you launch a built `.exe` directly from inside an Electron-based IDE terminal (VS Code, Cursor, or Antigravity), clear `ELECTRON_RUN_AS_NODE` first so Windows does not treat the executable as a plain Node CLI:
> ```powershell
> Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
> .\release-builds\win-unpacked\"SonicForge AI.exe"
> ```
> Normal launches from the Windows Start Menu, Desktop shortcut, or Explorer are unaffected.

---

## 4. Building Installers

### Windows Installer (NSIS Setup `.exe` + Portable `.exe`)
Run from the project root:
```powershell
npm run desktop:dist:win
```
Generated Windows build outputs appear inside `release-builds/`:
- `SonicForge AI Setup 0.1.0.exe` (Windows installer with desktop & Start Menu shortcuts)
- `SonicForge AI 0.1.0.exe` (Portable standalone executable)
- `win-unpacked/` (Unpacked desktop application directory)

### macOS & Linux Installers
- Build macOS (`.dmg`, `.zip` for Intel & Apple Silicon) on a macOS runner:
  ```bash
  npm run desktop:dist:mac
  ```
- Build Linux (`.AppImage`, `.deb`) on Ubuntu/Linux:
  ```bash
  npm run desktop:dist:linux
  ```

> **Cross-Platform CI Builds:** `.github/workflows/desktop-build.yml` builds Windows, macOS, and Linux installers automatically via **GitHub Actions** (`Actions → Build SonicForge AI Desktop Installers → Run workflow`), or publishes a GitHub Release only when you push an explicit release tag such as `git tag desktop-v0.1.0 && git push origin desktop-v0.1.0`. Ordinary pushes to `main` only deploy the web app to Vercel and never publish desktop releases.

---

## 5. Neural Stem Lab Local Service Management in Desktop Mode

- Open **Desktop Engine Manager** via the top **Desktop** button or **`Ctrl + Shift + D`** (`Cmd + Shift + D` on macOS).
- Click **Probe Env** to verify Python and required packages (`fastapi`, `uvicorn`, `torch`, `demucs`, `soundfile`, `scipy`).
- Click **Start Local Demucs** (or **Start Engine** directly inside `/stems`).
- Electron automatically:
  - Reuses an existing healthy SonicForge Demucs server on port `8765` rather than starting duplicate processes.
  - Stores stem jobs in your user-writable AppData folder (`%APPDATA%\SonicForge AI\stem-jobs`) instead of read-only `Program Files`.
  - Terminates the managed Python process cleanly when you quit SonicForge AI.

### Packaging Note on PyTorch & Demucs Weights
Python, PyTorch (~2 GB+ with CUDA/CPU wheels), and Demucs `htdemucs` model weights are intentionally **not** bundled directly inside the base desktop installer to keep download sizes practical, preserve clean upstream licensing, and support platform-specific hardware acceleration. Users run `pip install -r local-stem-server/requirements.txt` once locally, and Demucs downloads `htdemucs` on first separation into writable `TORCH_HOME` cache (`%APPDATA%\SonicForge AI\torch-cache`).

---

## 6. Known Limitations
- macOS and Linux installers must be compiled on macOS/Linux GitHub Actions runners (or native machines) due to Apple/Linux code-packaging constraints.
- Windows and macOS code-signing certificates are not configured; OS SmartScreen/Gatekeeper warnings may appear on unsigned test builds until a signing certificate is supplied.
- Offline mode disables cloud APIs (ElevenLabs, RimeTTS, Gemini, YouTube, Firebase sync) while preserving browser Web Audio tools and local Demucs stem separation.
