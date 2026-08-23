'use strict';

/**
 * ZScoreDetector — rolling z-score anomaly detection + spatial cluster gating.
 *
 * Every 1 s:
 *  1. For each online node, compute z = (latest_voltage − μ) / σ over a rolling
 *     window of up to 30 readings.  Flag if |z| > 3.0.
 *  2. Maintain a time-windowed set of flagged nodes (τ = 5 s expiry).
 *  3. Spatial cluster check: if ≥ k_min=3 flagged nodes lie within radius R=200
 *     of any single flagged node → emit `anomaly_detected` + trigger BFS flood.
 *  4. 10 s cooldown prevents repeated events from the same cluster.
 */

const state = require('../state/MeshState');
const { getBuffer } = require('./SensorSimulator');
const { flood } = require('./BroadcastFlood');

const Z_THRESHOLD = 4.5;   // P(|z|>4.5) ≈ 3.4e-6 per node/check → ~0/60s from pure N(230,5)
const WINDOW_MIN = 20;     // do NOT score any node until it has ≥20 readings (warm-up guard)
const STD_MIN = 3.0;       // clamp empirical std to voltage noise floor; activates only when
                           // a short run of identical readings collapses std toward 0
const K_MIN = 3;           // minimum flagged nodes to form a cluster event
const RADIUS = 200;        // spatial cluster radius (same units as node x,y in GraphBuilder)
const TAU_MS = 8_000;      // flagged-node expiry window
const COOLDOWN_MS = 15_000; // global cooldown between anomaly_detected emissions

/** nodeId → timestamp when flagged */
const flagged = new Map();

/** Last anomaly event time (for cooldown) */
let lastAnomalyAt = 0;

// ─── Stats helpers ────────────────────────────────────────────────────────────

function mean(arr) {
  return arr.reduce((s, x) => s + x, 0) / arr.length;
}

function stddev(arr, m) {
  const variance = arr.reduce((s, x) => s + (x - m) ** 2, 0) / arr.length;
  return Math.sqrt(variance);
}

/**
 * Rolling z-score with warm-up guard and noise-floor clamping.
 *
 * Returns 0 (no flag) in two cases:
 *   a) buf.length < WINDOW_MIN + 1  → node is still warming up; skip entirely.
 *   b) After computing empirical std, if std < STD_MIN (collapsed due to a run
 *      of near-identical readings) the raw std is replaced with STD_MIN before
 *      dividing, preventing z = (small delta) / (near-zero std) = spurious huge z.
 *
 * Formula: baseline = buf[0..N-2] (excludes latest reading)
 *          z = (buf[N-1].voltage − mean(baseline)) / max(std(baseline), STD_MIN)
 */
function rollingZScore(buf) {
  // WARM-UP GUARD: do not score until we have WINDOW_MIN baseline points + 1 latest
  if (buf.length < WINDOW_MIN + 1) return 0;

  const baseline = buf.slice(0, -1).map(r => r.voltage); // all except last
  const m = mean(baseline);
  // NOISE-FLOOR CLAMP: prevents near-zero empirical std from inflating z
  const s = Math.max(stddev(baseline, m), STD_MIN);
  const latest = buf[buf.length - 1].voltage;
  return (latest - m) / s;
}

// ─── Main check (called every second) ────────────────────────────────────────

function check() {
  const now = Date.now();

  // Step 1: Update flags — only nodes whose buffer has fully warmed up
  for (const node of state.nodes.values()) {
    if (node.status !== 'online') { flagged.delete(node.id); continue; }
    const buf = getBuffer(node.id);
    // WARM-UP GUARD: skip entirely if not enough samples yet (no log, no flag)
    if (buf.length < WINDOW_MIN + 1) continue;
    const z = rollingZScore(buf);
    if (Math.abs(z) > Z_THRESHOLD) {
      if (!flagged.has(node.id)) {
        console.log(`[ZScore] Node ${node.id} flagged  z=${z.toFixed(2)}`);
      }
      flagged.set(node.id, now);
    }
  }

  // Step 2: Expire old flags
  for (const [id, ts] of flagged.entries()) {
    if (now - ts > TAU_MS) flagged.delete(id);
  }

  // Step 3: Cooldown gate
  if (now - lastAnomalyAt < COOLDOWN_MS) return;

  // Step 4: Spatial cluster search
  // Only include nodes whose buffer has fully warmed up (prevents under-sampled
  // nodes with unreliable z-scores from padding a cluster to meet k_min)
  const recent = [...flagged.keys()]
    .map(id => state.nodes.get(id))
    .filter(n => {
      if (!n) return false;
      const buf = getBuffer(n.id);
      return buf.length >= WINDOW_MIN + 1; // must have a valid baseline
    });

  if (recent.length < K_MIN) return;

  for (const center of recent) {
    const nearby = recent.filter(n => Math.hypot(n.x - center.x, n.y - center.y) <= RADIUS);

    if (nearby.length >= K_MIN) {
      lastAnomalyAt = now;
      const affectedIds = nearby.map(n => n.id);
      const severity = Math.min(1.0, nearby.length / 8);

      // z-score diagnostics
      const zScores = affectedIds.map(id => {
        const z = rollingZScore(getBuffer(id));
        return { nodeId: id, z: parseFloat(z.toFixed(2)) };
      });

      console.log(
        `[ZScore] ⚡ ANOMALY DETECTED  center=${center.id}  ` +
        `affected=[${affectedIds.join(', ')}]  severity=${severity.toFixed(2)}`
      );

      state.emit('anomaly_detected', {
        centerNode: center.id,
        affectedNodes: affectedIds,
        severity,
        zScores,
        timestamp: now,
      });

      // Trigger BFS flood from the centre node
      flood(center.id);

      // Clear flags for detected nodes to prevent immediate re-trigger
      for (const n of nearby) flagged.delete(n.id);

      break; // emit at most one event per check cycle
    }
  }
}

function startZScoreDetector() {
  setInterval(check, 1000);
  console.log(
    `[ZScoreDetector] Started (1s check | WINDOW_MIN=${WINDOW_MIN} | ` +
    `|z|>${Z_THRESHOLD} | STD_MIN=${STD_MIN}V | k_min=${K_MIN} | R=${RADIUS} | τ=${TAU_MS/1000}s | cooldown=${COOLDOWN_MS/1000}s)`
  );
}

/** Trigger an immediate check (called by API after spike injection) */
function checkNow() { check(); }

module.exports = { startZScoreDetector, flagged, checkNow };
