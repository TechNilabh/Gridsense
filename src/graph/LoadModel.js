'use strict';

/**
 * LoadModel — Exponential smoothing for edge and node loads.
 *
 * Edge load update (called per-packet):
 *   L(t) = 0.8·L(t-1) + 0.2·(bytesForwarded / capacity)
 *
 * Tick decay (called every stats tick for all edges):
 *   Applies the smoothing formula with bytesForwarded=0, effectively:
 *   L(t) = 0.8·L(t-1)
 *
 * "bytesForwarded" here is modelled as kVA-equivalent units so it stays
 * consistent with the edge capacity_kVA field. Capacities are demo-scaled.
 */

const SMOOTH_ALPHA = 0.8; // weight on previous load
const SMOOTH_BETA = 0.2;  // weight on new observation

/**
 * Update an edge's load after forwarding a packet.
 * @param {EdgeDef} edge
 * @param {number} kvaForwarded  — load increment this packet imposed (kVA-equiv)
 */
function updateEdgeLoad(edge, kvaForwarded) {
  const utilRatio = edge.capacity_kVA > 0 ? kvaForwarded / edge.capacity_kVA : 0;
  edge.load_kVA = SMOOTH_ALPHA * edge.load_kVA + SMOOTH_BETA * utilRatio * edge.capacity_kVA;
  if (edge.load_kVA < 0) edge.load_kVA = 0;
}

/**
 * Decay all edge loads by one smoothing step with zero new traffic.
 * Called every second from the stats tick in server.js.
 * @param {import('../state/MeshState')} state
 */
function decayAll(state) {
  for (const edge of state.edges.values()) {
    edge.load_kVA = SMOOTH_ALPHA * edge.load_kVA;
    if (edge.load_kVA < 0.001) edge.load_kVA = 0;
  }
}

module.exports = { updateEdgeLoad, decayAll };
