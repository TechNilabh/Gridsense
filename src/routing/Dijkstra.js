'use strict';

/**
 * Dijkstra.js — single-source shortest path + Yen's K-Shortest Loopless Paths.
 *
 * Dijkstra uses a simple sorted-array priority queue (adequate for ≤28 nodes).
 * Yen's algorithm finds k loopless paths by iteratively blocking edges/nodes
 * from prior shortest paths and finding spur paths.
 */

/**
 * Run Dijkstra from source to target on the live graph state.
 * Blocked edges and nodes are excluded (used by Yen's spur search).
 *
 * @param {import('../state/MeshState')} state
 * @param {string} source
 * @param {string} target
 * @param {Set<string>} [blockedEdges]  — canonical edge keys to exclude
 * @param {Set<string>} [blockedNodes]  — node ids to exclude (except target)
 * @returns {{ path: string[], cost: number } | null}
 */
function dijkstra(state, source, target, blockedEdges = new Set(), blockedNodes = new Set()) {
  const { adjacency, nodes, edges } = state;

  const dist = new Map();
  const prev = new Map();
  const visited = new Set();

  for (const id of nodes.keys()) dist.set(id, Infinity);
  dist.set(source, 0);

  // Simple array-backed min-heap (fine for 28 nodes)
  const pq = [{ node: source, cost: 0 }];

  while (pq.length > 0) {
    // O(V) per extraction — acceptable for V=28
    pq.sort((a, b) => a.cost - b.cost);
    const { node: u, cost } = pq.shift();

    if (visited.has(u)) continue;
    visited.add(u);

    if (u === target) break;

    for (const v of (adjacency.get(u) || [])) {
      if (visited.has(v)) continue;
      if (blockedNodes.has(v) && v !== target) continue;

      const key = state.getEdgeKey(u, v);
      if (blockedEdges.has(key)) continue;

      const edge = edges.get(key);
      if (!edge) continue;

      const vNode = nodes.get(v);
      // Skip failed/isolated nodes (treat as absent)
      if (!vNode || vNode.status !== 'online') continue;

      const newDist = dist.get(u) + edge.weight;
      if (newDist < dist.get(v)) {
        dist.set(v, newDist);
        prev.set(v, u);
        pq.push({ node: v, cost: newDist });
      }
    }
  }

  if (!isFinite(dist.get(target))) return null;

  // Reconstruct path by back-tracing prev pointers
  const path = [];
  let cur = target;
  while (cur !== undefined) {
    path.unshift(cur);
    cur = prev.get(cur);
  }

  if (path[0] !== source) return null; // disconnected
  return { path, cost: dist.get(target) };
}

/**
 * Yen's K-Shortest Loopless Paths.
 * Returns up to K path objects: [{ path: string[], cost: number }, ...]
 *
 * @param {import('../state/MeshState')} state
 * @param {string} source
 * @param {string} target
 * @param {number} [K=3]
 * @returns {Array<{ path: string[], cost: number }>}
 */
function yensKShortest(state, source, target, K = 3) {
  const srcNode = state.nodes.get(source);
  const tgtNode = state.nodes.get(target);
  if (!srcNode || !tgtNode || srcNode.status !== 'online' || tgtNode.status !== 'online') {
    return [];
  }

  const first = dijkstra(state, source, target);
  if (!first) return [];

  const A = [first];          // confirmed k-shortest paths (ascending cost)
  const candidates = [];      // potential paths not yet confirmed

  for (let k = 1; k < K; k++) {
    const prevPath = A[k - 1].path;

    for (let i = 0; i < prevPath.length - 1; i++) {
      const spurNode = prevPath[i];
      const rootPath = prevPath.slice(0, i + 1);

      const blockedEdges = new Set();
      const blockedNodes = new Set();

      // Block edges shared with any confirmed path that shares this root prefix
      for (const confirmedPath of A) {
        const cp = confirmedPath.path;
        if (cp.length > i) {
          const sameRoot = cp.slice(0, i + 1).every((n, idx) => n === rootPath[idx]);
          if (sameRoot) {
            blockedEdges.add(state.getEdgeKey(cp[i], cp[i + 1]));
          }
        }
      }

      // Block all root-path nodes except spurNode (prevents loops back into root)
      for (const n of rootPath.slice(0, -1)) blockedNodes.add(n);

      const spurResult = dijkstra(state, spurNode, target, blockedEdges, blockedNodes);
      if (!spurResult) continue;

      // Recompute root cost from live edge weights
      let rootCost = 0;
      for (let j = 0; j < rootPath.length - 1; j++) {
        const edge = state.edges.get(state.getEdgeKey(rootPath[j], rootPath[j + 1]));
        if (edge) rootCost += edge.weight;
      }

      const fullPath = [...rootPath, ...spurResult.path.slice(1)];
      const fullCost = rootCost + spurResult.cost;
      const pathStr = fullPath.join('\x00');

      const alreadyKnown =
        A.some(p => p.path.join('\x00') === pathStr) ||
        candidates.some(p => p.path.join('\x00') === pathStr);

      if (!alreadyKnown) {
        candidates.push({ path: fullPath, cost: fullCost });
      }
    }

    if (candidates.length === 0) break;

    // Promote cheapest candidate to A
    candidates.sort((a, b) => a.cost - b.cost);
    A.push(candidates.shift());
  }

  return A;
}

module.exports = { dijkstra, yensKShortest };
