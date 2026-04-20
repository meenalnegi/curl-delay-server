const express = require("express");
const app = express();
const PORT = process.env.PORT || 3000;

// ─── State ────────────────────────────────────────────────────────────────────
let totalRequests = 0;       // ever-incrementing counter
let slowdownRemaining = 0;   // how many MORE requests still need a delay

// ─── Helpers ──────────────────────────────────────────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const randDelay = () => Math.floor(Math.random() * 3000) + 2000; // 2000–5000 ms

// ─── Middleware: count + maybe slow down ─────────────────────────────────────
app.use(async (req, res, next) => {
  totalRequests++;
  const reqNum = totalRequests;

  // Trigger: every 100th request kicks off a 3-request slowdown window
  if (reqNum % 100 === 0) {
    slowdownRemaining = 3; // this request + next 2
  }

  let delayed = false;
  let delayMs = 0;

  if (slowdownRemaining > 0) {
    delayMs = randDelay();
    delayed = true;
    slowdownRemaining--;
    await sleep(delayMs);
  }

  // Attach debug info for responses to read
  req._meta = { reqNum, delayed, delayMs };
  next();
});

// ─── Routes ───────────────────────────────────────────────────────────────────

// GET /          — health + basic info
app.get("/", (req, res) => {
  const { reqNum, delayed, delayMs } = req._meta;
  res.json({
    status: "ok",
    message: "curl-delay-server is running",
    request_number: reqNum,
    delayed,
    delay_ms: delayMs,
    hint: "Try: curl <host>/ping  |  curl -X POST <host>/echo -d 'hello'  |  curl <host>/stats",
  });
});

// GET /ping      — minimal liveness check
app.get("/ping", (req, res) => {
  const { reqNum, delayed, delayMs } = req._meta;
  res.json({
    pong: true,
    request_number: reqNum,
    delayed,
    delay_ms: delayMs,
    timestamp: new Date().toISOString(),
  });
});

// GET /stats     — current server counters (NOT counted toward total)
app.get("/stats", (req, res) => {
  // stats endpoint still goes through middleware, so reqNum is counted
  const { reqNum } = req._meta;
  const nextSlowAt = 100 - ((totalRequests) % 100);
  res.json({
    total_requests: totalRequests,
    slowdown_remaining: slowdownRemaining,
    next_slowdown_in: nextSlowAt === 100 ? 0 : nextSlowAt,
    current_request: reqNum,
  });
});

// POST /echo     — echo back body + headers
app.use(express.text({ type: "*/*" }));
app.post("/echo", (req, res) => {
  const { reqNum, delayed, delayMs } = req._meta;
  res.json({
    echo: req.body || "(empty body)",
    headers: req.headers,
    method: req.method,
    request_number: reqNum,
    delayed,
    delay_ms: delayMs,
  });
});

// GET /delay-test — force an artificial delay (query: ?ms=1000)
app.get("/delay-test", async (req, res) => {
  const { reqNum, delayed, delayMs } = req._meta;
  const extra = Math.min(parseInt(req.query.ms) || 0, 10000);
  if (extra > 0) await sleep(extra);
  res.json({
    message: "delay-test endpoint",
    request_number: reqNum,
    middleware_delayed: delayed,
    middleware_delay_ms: delayMs,
    extra_delay_ms: extra,
    total_delay_ms: delayMs + extra,
  });
});

// 404 catch-all
app.use((req, res) => {
  res.status(404).json({
    error: "not found",
    available_routes: ["GET /", "GET /ping", "GET /stats", "POST /echo", "GET /delay-test?ms=N"],
  });
});

// ─── Start ────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`curl-delay-server listening on port ${PORT}`);
  console.log("Every 100th request triggers a 2–5 s delay on 3 consecutive requests.");
});
