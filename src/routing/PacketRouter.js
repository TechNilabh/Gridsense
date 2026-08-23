'use strict';

/**
 * PacketRouter — per-packet routing with real residual-capacity checking and softmax sampling.
 *
 * Flow per packet (every 300–800 ms):
 *  1. Pick a random online Normal node as source.
 *  2. Retrieve top-k precomputed paths from RoutingTable.
 *  3. Filter paths by residual capacity (Ford-Fulkerson style: any saturated edge
 *     on a path drops that path candidate entirely).
 *  4. Score viable paths: score(p) = W(p) + λ/flow(p)  [λ=0.5]
 *     where W(p) = sum of live edge weights along path,
 *           flow(p) = minimum residual capacity along path.
 *  5. Softmax over negated scores (β=2.0) → sample path probabilistically,
 *     achieving ~20–30 % alternate routing naturally.
 *  6. Increment each edge's load_kVA (triggers real saturation over time).
 *  7. Emit `packet_routed`.
 */

const state = require('../state/MeshState');
const RoutingTable = require('./RoutingTable');
const { updateEdgeLoad } = require('../graph/LoadModel');
const { compute: computeWeight } = require('../graph/EdgeWeights');

const LAMBDA = 0.5;
const SOFTMAX_BETA = 2.0;

// kVA added to each edge per forwarded packet (demo-scaled)
// Sized so that ~6-10 consecutive packets saturate a Normal→SubParent edge (cap=30).
const PACKET_KVA = 3.5;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function softmaxSample(scores) {
  // Lower score = more desirable → negate before softmax
  const neg = scores.map(s => -s * SOFTMAX_BETA);
  const maxNeg = Math.max(...neg);
  const exps = neg.map(x => Math.exp(x - maxNeg)); // numerically stable
  const sum = exps.reduce((a, b) => a + b, 0);
  const probs = exps.map(e => e / sum);

  let r = Math.random();
  for (let i = 0; i < probs.length; i++) {
    r -= probs[i];
    if (r <= 0) return i;
  }
  return probs.length - 1;
}

/**
 * Returns false if any node along the path is non-online
 * OR if any edge's load_kVA >= capacity_kVA (saturated).
 */
function checkResidualCapacity(path) {
  for (let i = 0; i < path.length - 1; i++) {
    const nodeA = state.nodes.get(path[i]);
    if (nodeA && nodeA.status !== 'online') return false;

    const key = state.getEdgeKey(path[i], path[i + 1]);
    const edge = state.edges.get(key);
    if (!edge) return false;
    if (edge.load_kVA >= edge.capacity_kVA) return false; // saturated
  }
  // Check final node too
  const last = state.nodes.get(path[path.length - 1]);
  if (last && last.status !== 'online') return false;
  return true;
}

/**
 * Sum of live edge weights along a path.
 */
function pathWeight(path) {
  let w = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const edge = state.edges.get(state.getEdgeKey(path[i], path[i + 1]));
    if (edge) w += edge.weight;
  }
  return w;
}

/**
 * Minimum residual capacity (bottleneck) along a path — the "flow" term.
 */
function pathFlow(path) {
  let minResidual = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const edge = state.edges.get(state.getEdgeKey(path[i], path[i + 1]));
    if (!edge) return 0;
    const residual = edge.capacity_kVA - edge.load_kVA;
    if (residual < minResidual) minResidual = residual;
  }
  return minResidual === Infinity ? 1 : Math.max(0.1, minResidual);
}

// ─── Main routing function ────────────────────────────────────────────────────

function routePacket() {
  const normals = [...state.nodes.values()].filter(n => n.tier === 4 && n.status === 'online');
  const masters = [...state.nodes.values()].filter(n => n.tier === 1 && n.status === 'online');

  if (normals.length === 0 || masters.length === 0) return;

  const src = normals[Math.floor(Math.random() * normals.length)];
  const dst = masters[Math.floor(Math.random() * masters.length)];

  const topK = RoutingTable.get(src.id, dst.id);
  if (topK.length === 0) return; // no precomputed paths (topology changed)

  // ── Step 3: Filter by residual capacity ──
  const viable = topK.filter(p => checkResidualCapacity(p.path));
  if (viable.length === 0) {
    // All paths saturated — packet dropped (Ford-Fulkerson style)
    return;
  }

  // ── Step 4: Score = W(p) + λ/flow(p) ──
  const scored = viable.map(p => ({
    ...p,
    liveWeight: pathWeight(p.path),
    flow: pathFlow(p.path),
    get score() { return this.liveWeight + LAMBDA / this.flow; },
  }));
  // Materialise scores before softmax
  const scores = scored.map(p => p.liveWeight + LAMBDA / p.flow);

  // ── Step 5: Softmax sampling ──
  const chosenIdx = softmaxSample(scores);
  const chosen = scored[chosenIdx];

  // ── Step 6: Update edge loads (causes real saturation over time) ──
  for (let i = 0; i < chosen.path.length - 1; i++) {
    const key = state.getEdgeKey(chosen.path[i], chosen.path[i + 1]);
    const edge = state.edges.get(key);
    if (edge) {
      updateEdgeLoad(edge, PACKET_KVA);
      edge.weight = computeWeight(edge); // recompute live weight after load change
    }
  }

  src.load_kVA = Math.min(src.load_kVA + 0.05, src.capacity_kVA);
  state.packetsThisSec++;

  // ── Step 7: Emit ──
  state.emit('packet_routed', {
    from: src.id,
    to: dst.id,
    path: chosen.path,
    weight: parseFloat(scores[chosenIdx].toFixed(4)),
    altPath: chosenIdx > 0,   // true when softmax chose an alternate path
    timestamp: Date.now(),
  });
}

// ─── Scheduler (300–800 ms random interval) ───────────────────────────────────

function startPacketRouting() {
  function scheduleNext() {
    const delay = 300 + Math.random() * 500;
    setTimeout(() => {
      try { routePacket(); } catch (err) {
        console.error('[PacketRouter] Error:', err.message);
      }
      scheduleNext();
    }, delay);
  }
  scheduleNext();
  console.log('[PacketRouter] Started (300–800 ms random interval)');
}

module.exports = { startPacketRouting, routePacket };
