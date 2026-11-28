# ZapShare

Share files directly between devices on the same Wi-Fi network or hotspot. Open ZapShare on both, click the device you want, and once it accepts, either side can send. File contents travel from browser to browser and are never uploaded to a server.

![Two connected devices, with an incoming offer of three files and two of them selected](docs/images/connected-desktop.jpg)

## What it does

- **One screen to connect.** Nearby devices appear around you. Click one, or enter its six-digit code. The other device has to accept.
- **Two-way sharing.** The connection stays open until someone disconnects, and both devices can send at the same time.
- **Choose what to receive.** Each offer lists names and sizes. Take all, some or none.
- **Direct transfer.** Files move over WebRTC data channels, with progress, speed, time left and cancel. Supported browsers can save straight to a folder.
- **No account needed.** Guests can share right away and leave no history.
- **Optional accounts.** Profile photo, editable name and username, password change, and searchable sent and received history.

<img src="docs/images/connected-mobile.jpg" alt="The same incoming offer on a narrow phone screen" width="340">

## Architecture

```mermaid
flowchart LR
    a["Browser A"] <-->|"WebRTC data channels · file bytes"| b["Browser B"]
    a <-->|"HTTP and Socket.IO"| host["Express host"]
    b <-->|"HTTP and Socket.IO"| host
    host <-->|"Accounts, sessions, history"| db[("PostgreSQL")]
```

| Part | Technology | Port |
| --- | --- | --- |
| Website | Next.js, React, TypeScript, Tailwind CSS | 3005 |
| Server | Node.js, Express, Socket.IO, TypeORM | 3001 |
| Database | PostgreSQL | 5432 |

### How a transfer works

1. Each open device registers over Socket.IO and gets a six-digit code.
2. One device asks to connect and the other accepts. The server passes the WebRTC offer, answer and ICE candidates between them.
3. The sender offers file names and sizes. The receiver picks which files it wants.
4. The files travel directly between the browsers. The server only hears when a batch starts and ends.
5. If either device is signed in, the server records who, what, how big and when.

### Transfer protocol

- Files are cut into **1 MB blocks**, sent as **64 KB chunks**.
- A batch uses several peer connections, chosen by its total size. Each takes the next block as soon as it is free.

  | Total size | Connections |
  | --- | --- |
  | Under 10 MB | 1 |
  | 10 to under 20 MB | 4 |
  | 20 to under 50 MB | 3 |
  | 50 MB and above | 4 |

- The receiver acknowledges each block after storing it, and the sender limits how much is unacknowledged. This is the backpressure that stops a fast sender from flooding a slow receiver.
- Add `?lanes=1` (up to `4`) to the address on the sending device to compare connection counts.

## Security

- Passwords are hashed with salted **scrypt**.
- Sessions use an **HttpOnly, SameSite** cookie. The database stores only a hash of the session token.
- Account routes check the request's origin, and signup, login and password changes are rate limited.
- Profile photos are accepted by their actual file signature, not the claimed type.
- Nothing is sent until the other person accepts the connection and then the files. ZapShare does not scan files, so accept only from people you trust.

## Run locally

Install **Node.js 22 LTS** and have a **PostgreSQL** database available. For a disposable local database with Docker:

```bash
docker run -d --name zapshare-db -p 127.0.0.1:5432:5432 -e POSTGRES_DB=zapshare -e POSTGRES_USER=zapshare -e POSTGRES_PASSWORD=zapshare_local_dev postgres:18
```

Copy [the backend environment template](zapshare-backend/.env.example) to `zapshare-backend/.env` and set `DATABASE_URL`. For the Docker example that is `postgresql://zapshare:zapshare_local_dev@127.0.0.1:5432/zapshare`. The backend applies its migrations on startup.

If your Windows checkout already has a `.postgresql/data` directory, start that database instead, from the project root:

```powershell
$pg = Join-Path (Get-Location) '.postgresql'
& "$pg\bin\pg_ctl.exe" -D "$pg\data" -l "$pg\postgres.log" -w start
```

Start the backend and the website in separate terminals. In Windows PowerShell, use `npm.cmd`.

```bash
npm --prefix zapshare-backend ci
npm --prefix zapshare-backend run start:dev
```

```bash
npm --prefix zapshare-frontend ci
npm --prefix zapshare-frontend run dev
```

On two devices, open `http://HOST_IP:3005` on both. The host must be reachable on TCP ports **3005** and **3001**. To try it on one computer, open `http://localhost:3005` in a normal window and a private window.

## Limitations

- Both devices need to be on the same network. There is no STUN or TURN server.
- An interrupted transfer starts again from the beginning.
- Without a chosen folder, received files are held in browser memory until downloaded, which limits their size.
- Saving to a folder needs a supporting browser on `localhost` or HTTPS.
- Who is online is kept in the server's memory, so only one server instance can run.

## Checks

```bash
npm --prefix zapshare-backend run lint
npm --prefix zapshare-backend run build
npm --prefix zapshare-backend test -- --runInBand
npm --prefix zapshare-frontend run build
```

Set `TEST_DATABASE_URL` to a PostgreSQL test database and run `npm --prefix zapshare-backend run test:e2e -- --runInBand`. These tests create and remove a temporary schema, and cover accounts, passwords, photos, history search and migrations. The unit tests cover connection and file-offer signaling. GitHub Actions runs these on every push.
