const express = require("express");
const app = express();
const PORT = process.env.PORT || 3000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const randBetween = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

// ─── Per-interval state ───────────────────────────────────────────────────────
// Each interval (e.g. 100, 250) gets its own counter + slowdown state
// so multiple intervals can be tested independently and concurrently.
const intervals = {}; // { "100": { requests: 0, slowdownRemaining: 0 }, ... }

function getInterval(n) {
  if (!intervals[n]) intervals[n] = { requests: 0, slowdownRemaining: 0 };
  return intervals[n];
}

// ─── Global counter (for /stats overview) ────────────────────────────────────
let globalRequests = 0;

app.use(express.text({ type: "*/*" }));

// ─── Routes ───────────────────────────────────────────────────────────────────

// GET /
app.get("/", (req, res) => {
  res.json({
    status: "ok",
    message: "curl-delay-server — configurable interval slowdowns",
    global_requests: globalRequests,
    usage: {
      trigger_every_Nth: "GET /:interval/ping  — e.g. /100/ping, /250/ping, /500/ping",
      stats_for_interval: "GET /:interval/stats",
      reset_interval:     "DELETE /:interval/reset",
      all_stats:          "GET /stats",
      echo:               "POST /echo",
    },
    examples: [
      "curl https://HOST/100/ping    — slows on req 100, 200, 300 ...",
      "curl https://HOST/250/ping    — slows on req 250, 500, 750 ...",
      "curl https://HOST/50/ping     — slows on req 50, 100, 150 ...",
      "curl https://HOST/100/stats   — see counter for interval=100",
    ],
  });
});

// GET /stats — overview of all active intervals
app.get("/stats", (req, res) => {
  const summary = {};
  for (const [n, state] of Object.entries(intervals)) {
    const nextIn = parseInt(n) - (state.requests % parseInt(n));
    summary[`every_${n}`] = {
      total_requests:    state.requests,
      slowdown_remaining: state.slowdownRemaining,
      next_slowdown_in:  nextIn === parseInt(n) ? 0 : nextIn,
    };
  }
  res.json({ global_requests: globalRequests, intervals: summary });
});

// POST /echo
app.post("/echo", (req, res) => {
  res.json({ echo: req.body || "(empty body)", headers: req.headers });
});

// ─── Interval-scoped middleware ───────────────────────────────────────────────
// Validates :interval param — must be a positive integer
function validateInterval(req, res, next) {
  const n = parseInt(req.params.interval);
  if (!n || n < 1 || n > 100000) {
    return res.status(400).json({
      error: "Invalid interval",
      message: "interval must be a positive integer between 1 and 100000",
      examples: ["/100/ping", "/250/ping", "/500/ping"],
    });
  }
  req._interval = n;
  next();
}

// Counts the request and applies delay if we hit the Nth multiple
async function applyIntervalDelay(req, res, next) {
  const n = req._interval;
  const state = getInterval(n);

  globalRequests++;
  state.requests++;
  const reqNum = state.requests;

  // Arm slowdown window on every Nth request
  if (reqNum % n === 0) state.slowdownRemaining = 3;

  let delayed = false;
  let delayMs = 0;

  if (state.slowdownRemaining > 0) {
    delayMs = randBetween(2000, 5000);
    delayed = true;
    state.slowdownRemaining--;
    await sleep(delayMs);
  }

  req._meta = {
    interval:  n,
    reqNum,
    delayed,
    delayMs,
    nextSlowdownIn: (() => {
      const r = n - (state.requests % n);
      return r === n ? 0 : r;
    })(),
  };
  next();
}

// ─── Interval routes ──────────────────────────────────────────────────────────

// GET /:interval/ping
app.get("/:interval/ping",
  validateInterval,
  applyIntervalDelay,
  (req, res) => {
    const { interval, reqNum, delayed, delayMs, nextSlowdownIn } = req._meta;
    res.json({
      pong: true,
      interval,
      request_number:   reqNum,
      delayed,
      delay_ms:         delayMs,
      next_slowdown_in: nextSlowdownIn,
      timestamp:        new Date().toISOString(),
    });
  }
);

// GET /:interval/stats
app.get("/:interval/stats",
  validateInterval,
  (req, res) => {
    const n = req._interval;
    const state = getInterval(n);
    const nextIn = n - (state.requests % n);
    res.json({
      interval:          n,
      total_requests:    state.requests,
      slowdown_remaining: state.slowdownRemaining,
      next_slowdown_in:  nextIn === n ? 0 : nextIn,
      triggers_so_far:   Math.floor(state.requests / n),
      description:       `Slows on every ${n}th request (${n}, ${n*2}, ${n*3} ...)`,
    });
  }
);

// DELETE /:interval/reset — reset a specific interval counter
app.delete("/:interval/reset",
  validateInterval,
  (req, res) => {
    const n = req._interval;
    intervals[n] = { requests: 0, slowdownRemaining: 0 };
    res.json({ message: `Interval ${n} reset`, interval: n });
  }
);

// GET /:interval/delay/ttfb?ms=2000
app.get("/:interval/delay/ttfb",
  validateInterval,
  applyIntervalDelay,
  async (req, res) => {
    const { interval, reqNum, delayed, delayMs } = req._meta;
    const ms = Math.min(parseInt(req.query.ms) || 1000, 30000);
    const start = Date.now();
    await sleep(ms);
    res.json({ phase: "ttfb", interval, requested_ms: ms, actual_ms: Date.now() - start,
      request_number: reqNum, middleware_delayed: delayed, middleware_delay_ms: delayMs,
      curl_tip: "curl -o /dev/null -s -w 'TTFB: %{time_starttransfer}s\\n' '<url>'" });
  }
);

// GET /:interval/delay/body?ms=200&chunks=5
app.get("/:interval/delay/body",
  validateInterval,
  applyIntervalDelay,
  async (req, res) => {
    const { interval, reqNum, delayed, delayMs } = req._meta;
    const chunkMs = Math.min(parseInt(req.query.ms) || 200, 5000);
    const chunks  = Math.min(parseInt(req.query.chunks) || 5, 20);
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Transfer-Encoding", "chunked");
    res.write(`{\n  "phase": "body", "interval": ${interval},\n  "chunk_delay_ms": ${chunkMs},\n  "chunks": [\n`);
    for (let i = 1; i <= chunks; i++) {
      await sleep(chunkMs);
      res.write(`    { "chunk": ${i}, "time": "${new Date().toISOString()}" }${i < chunks ? "," : ""}\n`);
    }
    res.write(`  ],\n  "request_number": ${reqNum},\n  "middleware_delayed": ${delayed},\n  "middleware_delay_ms": ${delayMs}\n}`);
    res.end();
  }
);

// 404
app.use((req, res) => {
  res.status(404).json({
    error: "not found",
    hint: "Try GET /100/ping or GET /250/ping",
    available_routes: ["GET /", "GET /stats", "POST /echo",
      "GET /:interval/ping", "GET /:interval/stats", "DELETE /:interval/reset",
      "GET /:interval/delay/ttfb?ms=N", "GET /:interval/delay/body?ms=N&chunks=N"],
  });
});

app.listen(PORT, () => console.log(`curl-delay-server on port ${PORT}`));
