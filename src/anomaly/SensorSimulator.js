'use strict';

/**
 * SensorSimulator — generates synthetic voltage/current readings per node.
 *
 * Every 500 ms: for each online node produce { voltage: N(230,5), current: N(10,2) }.
 * Values use Box-Muller transform for true Gaussian sampling.
 *
 * `injectSpike(nodeIds)` adds anomalous readings (voltage N(285,8), current N(28,4))
 * to the specified nodes' buffers — directly exploitable by ZScoreDetector.
 */

const state = require('../state/MeshState');

/** @type {Map<string, Array<{voltage: number, current: number, timestamp: number}>>} */
const buffers = new Map();

// ─── Gaussian RNG (Box-Muller) ────────────────────────────────────────────────

function gaussian(mean, std) {
  // Use two independent uniforms; avoid log(0) by clamping u to (0, 1)
  const u = Math.max(Number.EPSILON, Math.random());
  const v = Math.random();
  return mean + std * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// ─── Buffer helpers ───────────────────────────────────────────────────────────

const WINDOW = 30; // keep last 30 readings per node

function pushReading(nodeId, reading) {
  if (!buffers.has(nodeId)) buffers.set(nodeId, []);
  const buf = buffers.get(nodeId);
  buf.push(reading);
  if (buf.length > WINDOW) buf.shift();
}

function getBuffer(nodeId) {
  return buffers.get(nodeId) || [];
}

// ─── Normal reading generation ────────────────────────────────────────────────

function generateReadings() {
  const now = Date.now();
  for (const node of state.nodes.values()) {
    if (node.status === 'failed') continue;
    pushReading(node.id, {
      voltage: gaussian(230, 5),
      current: gaussian(10, 2),
      timestamp: now,
    });
  }
}

// ─── Spike injection ──────────────────────────────────────────────────────────

/**
 * Inject anomalous voltage/current readings into the given nodes.
 * Called by POST /api/trigger-anomaly.
 * @param {string[]} nodeIds
 */
function injectSpike(nodeIds) {
  const now = Date.now();
  for (const nodeId of nodeIds) {
    // Inject exactly ONE spike per node.
    // With WINDOW=30 full of normal readings, this means:
    //   baseline = buf.slice(0,-1) = 29 clean normals → mean≈230V, std≈5V
    //   latest   = this spike      → voltage≈285V
    //   z = (285 - 230) / max(5, STD_MIN) = 11  →  well above Z_THRESHOLD=4.5
    // Injecting more than 1 spike contaminates the baseline itself,
    // inflating baseline_std and collapsing z to ~3 (below threshold).
    pushReading(nodeId, {
      voltage: gaussian(285, 8),
      current: gaussian(28, 4),
      timestamp: now,
      spiked: true,
    });
    console.log(`[SensorSimulator] Spike injected → ${nodeId}`);
  }
}

// ─── Lifecycle ────────────────────────────────────────────────────────────────

function initBuffers() {
  buffers.clear();
  for (const node of state.nodes.values()) {
    buffers.set(node.id, []);
  }
}

function startSensorSimulation() {
  initBuffers();
  setInterval(generateReadings, 500);
  console.log('[SensorSimulator] Started (500 ms interval, N(230,5) V, N(10,2) A)');
}

module.exports = { startSensorSimulation, generateReadings, getBuffer, injectSpike, initBuffers };
