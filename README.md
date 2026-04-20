# curl-delay-server

A minimal Express.js server built for `curl` testing.

**Key behaviour:** Every **100th request** triggers a **2–5 second random delay**.  
That delay applies to the 100th request **and the next 2 subsequent requests** (3 total).

---

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/` | Health check + hint text |
| `GET` | `/ping` | Minimal liveness check |
| `GET` | `/stats` | View counters (total reqs, slowdown window, next slowdown) |
| `POST` | `/echo` | Echo back body + headers |
| `GET` | `/delay-test?ms=N` | Add an extra N-ms delay on top of middleware |

Every response includes:
```json
{
  "request_number": 42,
  "delayed": false,
  "delay_ms": 0
}
```

---

## curl Examples

```bash
# Basic ping
curl https://your-app.onrender.com/ping

# Check server stats
curl https://your-app.onrender.com/stats

# Echo a POST body
curl -X POST https://your-app.onrender.com/echo \
  -H "Content-Type: text/plain" \
  -d "hello world"

# Measure response time (add -w flag)
curl -o /dev/null -s -w "Total: %{time_total}s\n" https://your-app.onrender.com/ping

# Simulate 105 requests to trigger + observe the delay window
for i in $(seq 1 105); do
  curl -s -o /dev/null -w "req $i — %{time_total}s\n" https://your-app.onrender.com/ping
done
```

---

## Deploy (Free Platforms)

### Option 1 — Render.com (Recommended, zero config)

1. Push this folder to a GitHub repo
2. Go to [render.com](https://render.com) → **New Web Service**
3. Connect your repo — Render auto-detects `render.yaml`
4. Click **Deploy** — free tier, sleeps after inactivity

### Option 2 — Railway.app

1. Push to GitHub
2. Go to [railway.app](https://railway.app) → **New Project → Deploy from GitHub**
3. Select repo — Railway detects `package.json` automatically
4. Free $5/month credit included

### Option 3 — Fly.io

```bash
# Install flyctl, then:
fly launch          # auto-detects Dockerfile
fly deploy
```

### Option 4 — Local

```bash
npm install
npm start
# Server on http://localhost:3000
```

---

## Delay Logic (how it works)

```
totalRequests++

if (totalRequests % 100 === 0):
    slowdownRemaining = 3          ← arm the window

if (slowdownRemaining > 0):
    sleep(random 2000–5000 ms)
    slowdownRemaining--            ← counts down: 3 → 2 → 1 → 0
```

Requests **100, 101, 102** are slow. Request **103** is normal again.  
Then requests **200, 201, 202** are slow. And so on.

The counter is **in-memory** — it resets on server restart.

---

## Local Test Script

```bash
#!/bin/bash
BASE="http://localhost:3000"
for i in $(seq 98 103); do
  echo -n "Simulating to req $i... "
  # warm up to req 98 silently
done

# Just watch requests 98–103 closely:
for i in $(seq 1 6); do
  TIME=$(curl -o /dev/null -s -w "%{time_total}" $BASE/ping)
  echo "Request: $(curl -s $BASE/stats | grep -o '"current_request":[0-9]*') — ${TIME}s"
done
```
