# curl-delay-server

An Express.js server for `curl` testing with **configurable interval slowdowns** and **per-phase delay simulation**.

---

## How It Works

The interval is part of the URL — just change the number:

```bash
# Slow on every 100th request → 100, 200, 300 ...
curl https://your-app.onrender.com/100/ping

# Slow on every 250th request → 250, 500, 750 ...
curl https://your-app.onrender.com/250/ping

# Slow on every 50th request → 50, 100, 150 ...
curl https://your-app.onrender.com/50/ping
```

Each interval has its own **independent counter** — `/100/ping` and `/250/ping` don't affect each other.

On every Nth request, a **2–5 second random delay** is applied to that request **and the next 2** (3 total).

---

## All Routes

### Global
| Method | Route | Description |
|--------|-------|-------------|
| GET | `/` | Status + usage guide |
| GET | `/stats` | Overview of all active intervals |
| POST | `/echo` | Echo body + headers back |

### Per-Interval  (replace `:interval` with any number e.g. 100, 250, 500)
| Method | Route | Description |
|--------|-------|-------------|
| GET | `/:interval/ping` | Main test — counts requests, triggers delay |
| GET | `/:interval/stats` | Counter, next trigger, triggers so far |
| DELETE | `/:interval/reset` | Reset that interval's counter to 0 |
| GET | `/:interval/delay/ttfb?ms=N` | TTFB delay + interval slowdown |
| GET | `/:interval/delay/body?ms=N&chunks=N` | Slow chunked body + interval slowdown |

---

## curl Examples

```bash
# Ping with interval=100
curl https://your-app.onrender.com/100/ping

# Check stats for interval=250
curl https://your-app.onrender.com/250/stats

# See all active intervals
curl https://your-app.onrender.com/stats

# Reset interval=100 counter
curl -X DELETE https://your-app.onrender.com/100/reset

# Measure TTFB with interval=100
curl -o /dev/null -s -w "TTFB: %{time_starttransfer}s\n" \
  "https://your-app.onrender.com/100/delay/ttfb?ms=3000"

# Slow body drip with interval=250
curl -o /dev/null -s -w "TTFB: %{time_starttransfer}s | Total: %{time_total}s\n" \
  "https://your-app.onrender.com/250/delay/body?ms=300&chunks=10"

# Watch the 100th-request slowdown — run 105 requests
for i in $(seq 1 105); do
  printf "req %3d — " $i
  curl -o /dev/null -s -w "%{time_total}s\n" https://your-app.onrender.com/100/ping
done

# Run 260 requests and watch 250th trigger
for i in $(seq 1 260); do
  printf "req %3d — " $i
  curl -o /dev/null -s -w "%{time_total}s\n" https://your-app.onrender.com/250/ping
done
```

---

## Response Example

```bash
curl https://your-app.onrender.com/100/ping
```
```json
{
  "pong": true,
  "interval": 100,
  "request_number": 100,
  "delayed": true,
  "delay_ms": 3421,
  "next_slowdown_in": 100,
  "timestamp": "2026-04-19T12:00:00.000Z"
}
```

---

## Phase Delay Notes

| Phase | Server-controllable? | Notes |
|-------|----------------------|-------|
| DNS | ❌ client-side | `/delay/dns` adds equivalent total-time delay |
| TLS Handshake | ❌ pre-Express | `/delay/handshake` adds equivalent TTFB delay |
| TTFB | ✅ | Delay before `res.write()` |
| Body transfer | ✅ | Chunked streaming with sleep between chunks |

---

## Deploy Free on Render.com

1. Push this repo to GitHub
2. Go to [render.com](https://render.com) → **New Web Service** → connect repo
3. `render.yaml` is auto-detected → click **Deploy**
4. Your URL: `https://curl-delay-server.onrender.com`

**Keep alive:** Use [cron-job.org](https://cron-job.org) — ping `/:interval/ping` every 5 minutes (free tier sleeps after 15 min of inactivity).

---

## Local Run

```bash
npm install
npm start
# Server running at http://localhost:3000
```
