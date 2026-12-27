<h1 align="center">EB Music Studio</h1>

<p align="center">
  Web platform for centralizing audio sequences, lyrics, and music repertoire.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white" alt="TypeScript 6" />
  <img src="https://img.shields.io/badge/FastAPI-0.136-009688?logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/PostgreSQL-Database-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL" />
</p>

## About the project

EB Music Studio was created to solve a specific problem: keeping the resources that make up a music repertoire organized, accessible, and connected.

The application provides a visual interface for managing songs, artists, sequence files, and lyrics in one place. The project is built as a full-stack solution, with a React client consuming a REST API developed with FastAPI and PostgreSQL for persistence.

> Status: under active development. Sequence and lyrics management are already implemented; new views, such as charts, are part of the roadmap.

## Features

- Create, view, edit, and delete songs.
- Associate artists with songs through a many-to-many relationship.
- Upload sequences in `.mid`, `.midi`, `.mp3`, and `.wav` formats.
- Validate file types and sizes on both the client and server.
- Import lyrics from `.txt` and `.lrc` files or edit them directly.
- Preserve lyrics when a sequence is deleted, and vice versa.
- Download stored files from the library.
- Camera system: anyone on the local network can send their phone or computer camera from the browser (video only, 720p at 30 fps), and the camera panel shows every camera live. The server itself needs no camera.
- Explore and test the API through FastAPI's interactive documentation.
- Navigate a responsive interface with animations and loading, error, and empty states.

## Architecture

```text
Browser
   |
   v
React + TypeScript + Vite
   |
   | HTTP / JSON / multipart-form-data
   v
FastAPI + Pydantic
   |                    |
   v                    v
PostgreSQL         Local sequence
SQLAlchemy         storage
```

The frontend separates pages, reusable components, hooks, types, and HTTP services. The backend organizes its logic into routers, validation schemas, and persistence models. Alembic provides database schema versioning.

## Technologies

| Area | Technologies |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, React Router |
| UI | CSS, Framer Motion, Lucide React |
| Backend | Python, FastAPI, Pydantic, Uvicorn |
| Data | PostgreSQL, SQLAlchemy, Alembic, Psycopg |
| Video | WebRTC (WHIP/WHEP), MediaMTX |
| Tooling | pnpm, Docker Compose, nginx |
| Quality | ESLint, typed validation, and OpenAPI documentation |

## Quick start with Docker

Requires Docker with Docker Compose. Everything (database, API, and web app) starts with one command:

```bash
cp .env.example .env   # then set POSTGRES_PASSWORD
docker compose up -d --build
```

Open `http://localhost:8090`. Sending a camera (`/transmit`) always switches to `https://...:8443`, because browsers only allow the camera over HTTPS; the certificate is self-signed, so each device shows a warning the first time: accept it to continue. Migrations are applied automatically when the API starts. Data and uploaded files are kept in the `db-data` and `storage` volumes.

Useful commands:

```bash
docker compose logs -f backend   # follow the API logs
docker compose down              # stop everything (data is kept)
docker compose down -v           # stop and delete the data
```

Set `HOST_IP` in `.env` to this machine's LAN IP (`ip route get 1.1.1.1` shows it): phones send their video to that address.

On Linux, `update-ip.sh` does this for you:

```bash
./update-ip.sh              # update HOST_IP and restart what uses it, only if the IP changed
./update-ip.sh --install    # also check every minute and at boot (systemd)
./update-ip.sh --uninstall  # stop checking automatically
```

When the IP changes, live cameras are cut for a moment and each phone must open the new address and accept the certificate again.

## Local development

### Requirements

- Node.js 20.19 or later and pnpm.
- Python 3.12 or later.
- PostgreSQL.

### 1. Clone the repository

```bash
git clone git@github.com:JuanMaCE/servidor_EB.git
cd servidor_EB
```

### 2. Set up the backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Create `backend/.env` with the PostgreSQL connection string:

```env
DATABASE_URL=postgresql+psycopg://user:password@localhost:5432/eb_music
```

Apply the migrations and start the API:

```bash
alembic upgrade head
uvicorn app.main:app --reload
```

The API will be available at `http://127.0.0.1:8000`, with its interactive documentation at `http://127.0.0.1:8000/docs`.

### 3. Set up the frontend

In another terminal:

```bash
cd frontend
pnpm install
pnpm dev
```

The application will be available at `http://localhost:5173`. During development, Vite automatically proxies `/api` requests to the local backend.

To consume an API hosted at a different address, create `frontend/.env.local`:

```env
VITE_API_URL=https://api.example.com
```

## Cameras

```text
Phone / laptop  --WebRTC (WHIP)-->  MediaMTX  --WebRTC (WHEP)-->  Camera panel
  /transmit                            |                              /cameras
                                       +--> RTSP :8554 (VLC, recording)
```

The server only receives and shows the cameras people send; it does not use a camera of its own. The API lists the cameras being sent at `/cameras/`.

**Sending a camera.** On a phone or computer connected to the same WiFi, open `https://HOST_IP:8443/transmit`, accept the certificate warning, type a name, and press *Empezar a transmitir*. Only video is sent, never audio, at 30 fps in the chosen quality:

| Quality | Resolution | Network per camera (max) |
| --- | --- | --- |
| 480p | 854×480 | 1.2 Mbps |
| 720p (default) | 1280×720 | 2.5 Mbps |
| 1080p | 1920×1080 | 5 Mbps |

If the device camera cannot reach the chosen quality, it sends the most it can and the page says so. If the WiFi or the device cannot keep up, the browser lowers the resolution to keep 30 fps smooth, and the page shows a warning. The page keeps the screen on and reconnects by itself if the WiFi drops; keep it open while transmitting.

**OBS.** Each camera has its own link, shown on `/transmit` once it starts and on every card of the panel (link button): `http://HOST_IP:8090/view/cam/<name>`. In OBS add a *Browser* source, paste the link, and set the width and height (for example 1280×720). The page shows only that camera, with a transparent background while there is no signal, and connects by itself when the person starts sending, so OBS can be set up before anyone transmits. The link stays the same every time that device transmits with the same name. Add `?fit=cover` to fill the frame by cropping the edges.

**Watching.** `https://HOST_IP:8443/cameras` lists every camera and adds new ones automatically. Each one shows its real frame rate and can be opened full screen. MediaMTX forwards the video as it arrives, without re-encoding it, so the server uses very little CPU.

**Open access.** Anyone on the network can send and watch cameras. Do not expose these ports to the internet.

**VLC or recording.** Every camera sent from a browser is also available as RTSP: `rtsp://HOST_IP:8554/cam/<name>` (the path appears in the panel).

**Ports** used on this machine: `8090` (app and OBS links, HTTP), `8443` (app, HTTPS, needed to send a camera), `8189` UDP/TCP (WebRTC video), `8554` (RTSP). If the firewall is on, open them, for example on Fedora:

```bash
sudo firewall-cmd --add-port={8443,8090,8554}/tcp --add-port=8189/udp --add-port=8189/tcp --permanent
sudo firewall-cmd --reload
```

## API REST

| Resource | Responsibility |
| --- | --- |
| `/songs/` | CRUD operations for songs, sequences, and lyrics |
| `/artists/` | CRUD operations for artists |
| `/song-artists/` | Management of song-artist relationships |
| `/files/sequences/` | Upload and download of sequence files |
| `/cameras/` | Cameras being sent right now (read from MediaMTX) |

List endpoints support pagination through the `skip` and `limit` parameters. FastAPI exposes the complete OpenAPI contract at `/docs` and `/redoc`.

## Project structure

```text
servidor_EB/
├── compose.yaml
├── mediamtx/mediamtx.yml  # Video server configuration
├── .env.example
├── backend/
│   ├── alembic/             # Database migrations
│   ├── app/
│   │   ├── models/          # SQLAlchemy models
│   │   ├── routers/         # API endpoints
│   │   ├── schemas/         # Pydantic schemas
│   │   ├── database.py      # Connection and sessions
│   │   └── main.py          # FastAPI entry point
│   ├── storage/sequences/   # Stored music files
│   ├── Dockerfile
│   └── requirements.txt
└── frontend/
    ├── src/
    │   ├── components/      # Reusable components
    │   ├── hooks/           # State and library access
    │   ├── pages/           # Home, sequences, and lyrics
    │   ├── services/        # API client
    │   ├── styles/          # Global and page styles
    │   └── types/           # TypeScript contracts
    ├── Dockerfile           # pnpm build served by nginx
    ├── docker/              # nginx config and HTTPS certificate
    └── package.json
```

## Verification

From `frontend/`:

```bash
pnpm lint
pnpm build
```

## Roadmap

- Add the charts view.
- Add authentication and per-user libraries.
- Expand automated test coverage.
- Prepare file storage for a production environment.
- Record cameras and protect them with access codes.

## Author

Developed by [JuanMaCE](https://github.com/JuanMaCE) as a full-stack portfolio project.
