'use strict';

/**
 * EdgeWeights — W(i,j) = α·distNorm + β·(1 − linkQuality) + γ·loadRatio
 * α = β = γ = 1/3
 *
 * Distances are normalised by the grid diagonal (1000×1000 → √2 × 1000 ≈ 1414).
 */

const ALPHA = 1 / 3;
const BETA = 1 / 3;
const GAMMA = 1 / 3;
const MAX_DIST = Math.sqrt(2) * 1000; // ≈ 1414.2 units

/**
 * Compute weight for a single edge object.
 * @param {EdgeDef} edge
 * @returns {number} weight in [0, 1] (approximately)
 */
function compute(edge) {
  const distNorm = edge.distance / MAX_DIST;
  const qualityTerm = 1 - edge.linkQuality;
  const loadRatio = edge.capacity_kVA > 0
    ? Math.min(edge.load_kVA / edge.capacity_kVA, 1)
    : 1;

  return ALPHA * distNorm + BETA * qualityTerm + GAMMA * loadRatio;
}

/**
 * Recompute weights for all edges in state.
 * @param {import('../state/MeshState')} state
 */
function updateAll(state) {
  for (const edge of state.edges.values()) {
    edge.weight = compute(edge);
  }
}

module.exports = { compute, updateAll, MAX_DIST };
