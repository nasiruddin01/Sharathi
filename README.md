<div align="center">

<img src="./docs/banner.svg" alt="Dhoni — AI Social Messaging Agent by Riverborn" width="100%" />

<br/>

![Node.js](https://img.shields.io/badge/Node.js-18%2B-0D2B22?style=for-the-badge&logo=node.js&logoColor=D4F53C)
![Express](https://img.shields.io/badge/Express-5-0D2B22?style=for-the-badge&logo=express&logoColor=D4F53C)
![React](https://img.shields.io/badge/React-18-0D2B22?style=for-the-badge&logo=react&logoColor=D4F53C)
![Vite](https://img.shields.io/badge/Vite-5-0D2B22?style=for-the-badge&logo=vite&logoColor=D4F53C)
![Socket.IO](https://img.shields.io/badge/Socket.IO-4-0D2B22?style=for-the-badge&logo=socketdotio&logoColor=D4F53C)
![OpenAI](https://img.shields.io/badge/OpenAI-GPT--4o-0D2B22?style=for-the-badge&logo=openai&logoColor=D4F53C)
![Status](https://img.shields.io/badge/status-internal-D4F53C?style=for-the-badge&labelColor=0D2B22)

</div>

<br/>

## What this is

*Dhoni (ধ্বনি) was called Sharathi until December 2026; internal names such as the `sharathi` service, `/etc/sharathi/` and `/var/lib/sharathi/` are unchanged.*

**Dhoni** is a multi-tenant omnichannel AI inbox built by Riverborn. Any business signs up, creates an organization, connects its own **Facebook, Instagram, WhatsApp, X and LinkedIn** accounts through each platform's login, and adds its company and product details. Its agent answers customers from those details only, and the organization's admin watches every conversation live.

| Role | Can do | Cannot do |
|---|---|---|
| Super admin (platform owner) | Create, suspend, activate and delete organizations; add an organization's admin or reset their password | Read any organization's conversations, accounts or agent |
| Organization admin (one per organization) | Connect and disconnect the organization's accounts, edit its company details and agent behaviour, read its conversations | See or touch any other organization |

One social account belongs to one organization: an account another organization already connected is skipped and reported. Accounts set in `.env` (the WhatsApp number) belong to the default organization, Riverborn, which existing data was moved into.

| Channel | What the agent answers | How it connects |
|---|---|---|
| Facebook | Page Messenger DMs | "Connect" in the dashboard (Facebook Login) |
| Instagram | DMs to the professional account | "Connect" (Facebook Login, linked Page) |
| WhatsApp | Messages to the business number | Cloud API System User token in `.env` |
| X | Encrypted X Chat DMs | "Connect" (OAuth 2.0), then `setup:x-keys` |
| LinkedIn | Comments on the Page's posts | "Connect" (Community Management API) |

LinkedIn has no public API for Page or member inboxes, so Dhoni answers public comments there, and only when a comment asks something. X retires its plain-text DM API on 31 December 2026, so Dhoni uses the encrypted X Chat API.

<br/>

## Features

- **One inbox for five platforms**, updated live over an authenticated Socket.IO connection.
- **Grounded answers.** Each organization enters its company and product details in the dashboard; the agent answers only from them. Its tone is editable too, and both apply to the next reply.
- **Replies in the customer's language**: Bangla, Banglish or English.
- **Organizations are isolated.** Every query, live update and OAuth login is scoped to the signed-in admin's organization.
- **Safe by default.** Per-user scrypt passwords and signed sessions, signature checks on every webhook, platform tokens encrypted at rest (AES-256-GCM), one-time OAuth state with PKCE, deduplicated webhook deliveries.
- **Failed deliveries stay visible** in the thread with the platform's error.
- **Test without side effects.** The dashboard simulator runs the agent for any channel and never contacts the platform.
- **One-command deploy** to a Google Cloud VM with automatic HTTPS and rollback.

<br/>

## Architecture

```mermaid
%%{init: {"theme": "base", "themeVariables": {
  "primaryColor": "#0D2B22",
  "primaryTextColor": "#F2FFEE",
  "primaryBorderColor": "#D4F53C",
  "lineColor": "#9FCEBE",
  "secondaryColor": "#132F25",
  "secondaryTextColor": "#F2FFEE",
  "tertiaryColor": "#060F0C",
  "tertiaryTextColor": "#F2FFEE",
  "fontFamily": "Sora, Inter, Arial, sans-serif",
  "clusterBkg": "#0D2B22",
  "clusterBorder": "#9FCEBE"
}}}%%
flowchart LR
    subgraph CLIENT["Dashboard — React + Vite + Tailwind"]
        UI[Dashboard shell]
        PS[Platform Status<br/>connect / disconnect Pages]
        MS[Message Simulator]
        PE[Prompt Editor]
    end

    subgraph SERVER["Backend — Express + Socket.IO"]
        REST["/api/* REST routes"]
        HOOK["/webhook/* routes"]
        SOCK[Socket.IO server]
        AGENT[AI Agent service]
        MSTORE[(SQLite<br/>conversations)]
        PSTORE[(SQLite<br/>encrypted tokens)]
    end

    subgraph EXTERNAL["External services"]
        META[Facebook · Instagram · WhatsApp<br/>X · LinkedIn]
        OPENAI[OpenAI · gpt-4o]
    end

    UI --> PS & MS & PE
    PS -- OAuth connect / list / delete --> REST
    MS -- simulate inbound message --> HOOK
    PE -- update system prompt --> REST
    REST <-- live status --> PSTORE

    META -- verify + deliver message --> HOOK
    HOOK --> AGENT
    AGENT -- chat.completions.create --> OPENAI
    OPENAI -- reply text --> AGENT
    AGENT --> MSTORE
    AGENT -- send reply --> META
    HOOK -- emit new_message --> SOCK
    SOCK -- live updates --> UI

    classDef ext fill:#060F0C,stroke:#9FCEBE,color:#F2FFEE;
    class META,OPENAI ext;
```

**How the pieces fit together:** every platform posts to its own `/webhook/*` route. The route checks the signature, answers `200` at once, and hands the event to the inbox service, which stores it, asks the AI agent for a reply, delivers it through that platform's adapter, and streams both messages to signed-in dashboards. In production the backend also serves the built dashboard.

<br/>

## Message flow (sequence)

```mermaid
%%{init: {"theme": "base", "themeVariables": {
  "primaryColor": "#0D2B22",
  "primaryTextColor": "#F2FFEE",
  "primaryBorderColor": "#D4F53C",
  "lineColor": "#9FCEBE",
  "secondaryColor": "#132F25",
  "secondaryTextColor": "#F2FFEE",
  "tertiaryColor": "#060F0C",
  "actorBkg": "#0D2B22",
  "actorBorder": "#D4F53C",
  "actorTextColor": "#F2FFEE",
  "signalColor": "#9FCEBE",
  "signalTextColor": "#F2FFEE",
  "noteBkgColor": "#132F25",
  "noteTextColor": "#F2FFEE",
  "noteBorderColor": "#D4F53C",
  "fontFamily": "Sora, Inter, Arial, sans-serif"
}}}%%
sequenceDiagram
    autonumber
    participant U as Customer (Facebook)
    participant M as Meta Platform
    participant W as Backend · /webhook/meta
    participant A as AI Agent service
    participant O as OpenAI · gpt-4o
    participant D as Dashboard (Socket.IO)

    U->>M: Sends a message on the Page
    M->>W: POST /webhook/meta
    W-->>M: 200 EVENT_RECEIVED
    W->>D: emit "new_message" (role: user)
    W->>A: generateResponse(senderId, text)
    A->>O: chat.completions.create()
    O-->>A: AI reply
    A-->>W: reply text
    W->>D: emit "new_message" (role: assistant)
    W->>M: POST /me/messages (reply)
    M->>U: Delivers the AI's reply
```

<br/>

## Project structure

```
backend/
  src/
    index.js            server bootstrap, Socket.IO, graceful shutdown
    app.js              Express app: security headers, routes, static dashboard
    config/             environment configuration and production checks
    channels/           one adapter per platform (parseEvents + send)
      meta/             shared Graph API client, webhook signature, Facebook Login
      x/                X API client, token refresh, X Chat encryption session
    services/           inbox pipeline, AI agent, prompt assembly, OAuth state
    repositories/       SQLite access: connections, conversations, settings
    db/                 SQLite connection and schema
    routes/             REST API, webhooks, OAuth callbacks, login
    middleware/auth.js  signed session cookie and login rate limit
    knowledge/          Riverborn facts the agent answers from
  scripts/              setup-env, setup-meta-webhooks, setup-x-chat-keys
  test/                 node:test suite (npm test)
frontend/               React dashboard (Vite + Tailwind)
deploy/                 systemd unit and VM setup script
deploy_gcp.sh           build, test and deploy to Google Cloud
```

## Getting started

Needs Node.js 20+.

```bash
npm install
cp backend/.env.example backend/.env   # then fill in the keys you have
npm run setup:env -w backend          # generates ADMIN_PASSWORD, TOKEN_ENCRYPTION_KEY, META_VERIFY_TOKEN
npm run dev                           # backend on :3001, dashboard on :5173
npm test -w backend
```

On first boot the super admin `admin` (or `SUPER_ADMIN_EMAIL`) is created with `ADMIN_PASSWORD`. Sign in with it to create organizations, or use "Create an organization" on the sign-in page. An existing single-tenant database is upgraded in place: its accounts and chats move into a "Riverborn" organization, which then needs an admin (super admin > Add admin).

## Connecting each platform

Every channel's webhook and redirect URL is listed under **Dashboard > Channels > Setup details**.

**Facebook and Instagram.** In the Meta app add the Messenger and Instagram use cases, add `https://<host>/facebook-callback` under Facebook Login > Valid OAuth Redirect URIs, then run `npm run setup:meta -w backend -- https://<host> --apply` to point the webhooks at the server. Each organization's admin clicks Connect and picks Pages in Meta's dialog; they are saved to that organization. Meta returns every Page the person ever allowed this app, so disconnect any that do not belong. Disconnect also unsubscribes the Page at Meta. Until the Riverborn business is verified and Meta approves `pages_messaging`, `pages_show_list`, `pages_manage_metadata`, `instagram_manage_messages` and `business_management` for Advanced Access in App Review, only people with a role on the app get replies, so other businesses can connect but their customers are not answered yet. Approval needs no code change: switch the app to Live.

**WhatsApp.** Each organization's admin clicks Connect and finishes Meta's Embedded Signup dialog, which redirects back to `/facebook-callback`: they pick or create a WhatsApp Business account and verify a number (or choose "Number already on WhatsApp Business app" to keep using the app on the phone). Dhoni subscribes the account to the webhook and registers the number. This needs a Facebook Login for Business configuration of the WhatsApp Embedded Signup kind, its ID in `META_WHATSAPP_CONFIG_ID`. Until the app is an approved Tech Provider, only businesses where you have a role can finish the popup. The template configuration's tokens last 60 days, and the dashboard shows when to reconnect.

For the default organization you can also add the WhatsApp use case, create a permanent System User token, and set `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_BUSINESS_ACCOUNT_ID`. Rerun `setup:meta` to subscribe the business account. WhatsApp only allows free-form replies within 24 hours of the customer's last message, which is always true for an auto-reply.

**X.** Create an app in the X Developer Console with OAuth 2.0 (Web App), the callback `https://<host>/oauth/x/callback`, and credits for pay-per-use. Set `X_CLIENT_ID`, `X_CLIENT_SECRET` and `X_BEARER_TOKEN`, deploy, and click Connect. Then run `sudo bash -c 'set -a; . /etc/sharathi/app.env; ENV_FILE=/etc/sharathi/x-chat.env node /opt/sharathi/current/backend/scripts/setup-x-chat-keys.js'` on the server and restart with `sudo systemctl restart sharathi`. It asks for the account's X Chat PIN if the account already uses X Chat.

**LinkedIn.** Request the Community Management API for a LinkedIn app, register `https://<host>/webhook/linkedin` in its Webhooks tab, add the redirect URL, set `LINKEDIN_APP_ID`, `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET`, and click Connect as a Page administrator.

## Deployment

```bash
gcloud config set project YOUR_PROJECT_ID
./deploy_gcp.sh                            # https://<ip>.sslip.io
DOMAIN=inbox.example.com ./deploy_gcp.sh   # after pointing the domain at the static IP
```

The script runs the tests, builds the dashboard, creates a static IP and an `e2-micro` Debian 12 VM on first run, and ships a release. On the VM, Caddy terminates HTTPS, the app runs under systemd as an unprivileged user on `127.0.0.1:3000`, settings live in `/etc/sharathi/` (root only) and data in `/var/lib/sharathi/`. A release that fails its health check is rolled back automatically. Logs: `sudo journalctl -u sharathi -f`.

## Tech stack

| Layer | Stack |
|---|---|
| Frontend | React 18, Vite 5, Tailwind CSS 3, Socket.IO client |
| Backend | Node.js, Express 5, Socket.IO, better-sqlite3 |
| AI | OpenAI (`gpt-4o`, configurable with `OPENAI_MODEL`) |
| Messaging | Meta Graph API v27, WhatsApp Cloud API, X API v2 with X Chat XDK, LinkedIn Community Management API |
| Deployment | Google Compute Engine, Caddy, systemd |

<br/>

<div align="center">

Built by <strong style="color:#D4F53C">Riverborn</strong>

</div>
