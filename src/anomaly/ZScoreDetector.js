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

const Z_THRESHOLD = 3.0;
const WINDOW_MIN = 2;      // baseline needs at least 2 prior readings
const K_MIN = 3;           // minimum flagged nodes for a cluster event
const RADIUS = 200;        // spatial radius (same grid units as node x,y)
const TAU_MS = 8_000;      // flagged-node expiry window
const COOLDOWN_MS = 5_000;  // minimum time between anomaly events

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
 * Rolling z-score — proper streaming anomaly scoring:
 * Computes baseline mean/stddev from all readings EXCEPT the last one,
 * then returns z = (latest − baselineMean) / baselineStd.
 * This ensures injected spikes are correctly detected as outliers
 * against the historical baseline, not absorbed into the window mean.
 *
 * Returns 0 if the window is too small or baseline stddev is zero.
 */
function rollingZScore(buf) {
  if (buf.length < WINDOW_MIN + 1) return 0;
  // Baseline = all readings except the most recent
  const baseline = buf.slice(0, -1).map(r => r.voltage);
  const m = mean(baseline);
  const s = stddev(baseline, m);
  if (s < 1e-9) return 0;
  const latest = buf[buf.length - 1].voltage;
  return (latest - m) / s;
}

// ─── Main check (called every second) ────────────────────────────────────────

function check() {
  const now = Date.now();

  // Step 1: Update flags
  for (const node of state.nodes.values()) {
    if (node.status !== 'online') { flagged.delete(node.id); continue; }
    const buf = getBuffer(node.id);
    const z = rollingZScore(buf);
    if (Math.abs(z) > Z_THRESHOLD) {
      if (!flagged.has(node.id)) {
        console.log(`[ZScore] Node ${node.id} flagged  z=${z.toFixed(2)}`);
      }
      flagged.set(node.id, now); // refresh timestamp
    }
  }

  // Step 2: Expire old flags
  for (const [id, ts] of flagged.entries()) {
    if (now - ts > TAU_MS) flagged.delete(id);
  }

  // Step 3: Cooldown gate
  if (now - lastAnomalyAt < COOLDOWN_MS) return;

  // Step 4: Spatial cluster search
  const recent = [...flagged.keys()]
    .map(id => state.nodes.get(id))
    .filter(Boolean);

  if (recent.length < K_MIN) return;

  for (const center of recent) {
    const nearby = recent.filter(n => {
      const d = Math.hypot(n.x - center.x, n.y - center.y);
      return d <= RADIUS;
    });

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
    `[ZScoreDetector] Started (1 s check, window=30, |z|>${Z_THRESHOLD}, ` +
    `k_min=${K_MIN}, R=${RADIUS}, τ=${TAU_MS / 1000}s)`
  );
}

/** Trigger an immediate check (called by API after spike injection) */
function checkNow() { check(); }

module.exports = { startZScoreDetector, flagged, checkNow };
