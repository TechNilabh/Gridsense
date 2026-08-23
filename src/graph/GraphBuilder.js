'use strict';

/**
 * GraphBuilder — constructs the 28-node mesh topology.
 *
 * Tier layout:
 *   Tier 1 — Master    ×1   (centre, 500,500)
 *   Tier 2 — Station   ×2   (quadrant centres)
 *   Tier 3 — Sub-parent×5   (scattered, each anchoring a Normal cluster)
 *   Tier 4 — Normal    ×20  (4 per Sub-parent, tight cluster around it)
 *
 * Edge capacity is set per-pair according to tier mix so that
 * Normal→SubParent edges saturate realistically under traffic.
 *
 * NOTE: All kVA values are demo-scaled for visible simulation, not real grid values.
 */

const state = require('../state/MeshState');
const { compute: computeWeight } = require('./EdgeWeights');

// ─── Tier capacities (demo-scaled) ──────────────────────────────────────────
const CAP = { master: 1000, station: 500, subparent: 200, normal: 8 };

// Edge capacity table indexed by sorted tier pair
function edgeCap(tierA, tierB) {
  const pair = [tierA, tierB].sort().join('-');
  const table = {
    '1-1': 900, '1-2': 700, '1-3': 400, '1-4': 200,
    '2-2': 600, '2-3': 300, '2-4': 150,
    '3-3': 150, '3-4': 30,
    '4-4': 15,
  };
  return table[pair] || 50;
}

function buildGraph() {
  state.nodes.clear();
  state.edges.clear();
  state.adjacency.clear();

  const nodeList = [];

  // ── Tier 1: Master ──
  nodeList.push(mkNode('master-0', 1, 500, 500, CAP.master, 50));

  // ── Tier 2: Stations ──
  const stationCoords = [{ x: 230, y: 230 }, { x: 770, y: 770 }];
  for (let i = 0; i < 2; i++) {
    const { x, y } = stationCoords[i];
    nodeList.push(mkNode(`station-${i}`, 2, x, y, CAP.station, 20, 'master-0'));
  }

  // ── Tier 3: Sub-parents ──
  const spConfig = [
    { x: 150, y: 130, parent: 'station-0' },
    { x: 330, y: 160, parent: 'station-0' },
    { x: 490, y: 310, parent: 'master-0' },
    { x: 650, y: 640, parent: 'station-1' },
    { x: 800, y: 450, parent: 'station-1' },
  ];
  for (let i = 0; i < 5; i++) {
    const { x, y, parent } = spConfig[i];
    nodeList.push(mkNode(`subparent-${i}`, 3, x, y, CAP.subparent, 8, parent));
  }

  // ── Tier 4: Normal (4 per sub-parent) ──
  const normalGroups = [
    [{ x: 75, y: 90 }, { x: 125, y: 190 }, { x: 200, y: 75 }, { x: 185, y: 185 }],
    [{ x: 265, y: 85 }, { x: 310, y: 195 }, { x: 395, y: 100 }, { x: 410, y: 200 }],
    [{ x: 415, y: 275 }, { x: 465, y: 385 }, { x: 555, y: 265 }, { x: 545, y: 365 }],
    [{ x: 575, y: 590 }, { x: 615, y: 715 }, { x: 700, y: 580 }, { x: 715, y: 695 }],
    [{ x: 740, y: 375 }, { x: 775, y: 515 }, { x: 860, y: 390 }, { x: 870, y: 505 }],
  ];

  let normalIdx = 0;
  for (let sp = 0; sp < 5; sp++) {
    for (let n = 0; n < 4; n++) {
      const { x, y } = normalGroups[sp][n];
      nodeList.push(mkNode(`normal-${normalIdx}`, 4, x, y, CAP.normal, 0.4, `subparent-${sp}`));
      normalIdx++;
    }
  }

  // Register all nodes + adjacency lists
  for (const node of nodeList) {
    state.nodes.set(node.id, node);
    state.adjacency.set(node.id, []);
  }

  // ── Build edges ──────────────────────────────────────────────────────────

  const addEdge = (idA, idB) => {
    const key = state.getEdgeKey(idA, idB);
    if (state.edges.has(key)) return;
    const a = state.nodes.get(idA);
    const b = state.nodes.get(idB);
    if (!a || !b) return;

    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    const linkQuality = 0.65 + Math.random() * 0.35; // [0.65, 1.0]
    const cap = edgeCap(a.tier, b.tier);

    const edge = {
      from: idA, to: idB,
      distance, linkQuality,
      load_kVA: 0,
      capacity_kVA: cap,
      weight: 0,
    };
    edge.weight = computeWeight(edge);

    state.edges.set(key, edge);
    state.adjacency.get(idA).push(idB);
    state.adjacency.get(idB).push(idA);
  };

  // Master ↔ Stations & all Sub-parents
  for (let i = 0; i < 2; i++) addEdge('master-0', `station-${i}`);
  for (let i = 0; i < 5; i++) addEdge('master-0', `subparent-${i}`);

  // Station ↔ Station (backup link)
  addEdge('station-0', 'station-1');

  // Stations ↔ Sub-parents (within 480 units for topology diversity)
  for (let si = 0; si < 2; si++) {
    const st = state.nodes.get(`station-${si}`);
    for (let sp = 0; sp < 5; sp++) {
      const sub = state.nodes.get(`subparent-${sp}`);
      if (Math.hypot(st.x - sub.x, st.y - sub.y) < 480) addEdge(st.id, sub.id);
    }
  }

  // Sub-parent ↔ Sub-parent (within 360 units)
  for (let a = 0; a < 5; a++) {
    for (let b = a + 1; b < 5; b++) {
      const sa = state.nodes.get(`subparent-${a}`);
      const sb = state.nodes.get(`subparent-${b}`);
      if (Math.hypot(sa.x - sb.x, sa.y - sb.y) < 360) addEdge(sa.id, sb.id);
    }
  }

  // Sub-parent ↔ its Normal children
  for (let sp = 0; sp < 5; sp++) {
    for (let n = sp * 4; n < (sp + 1) * 4; n++) {
      addEdge(`subparent-${sp}`, `normal-${n}`);
    }
  }

  // Normal ↔ Normal (within 160 units, for intra-cluster + adjacent cluster links)
  for (let i = 0; i < 20; i++) {
    for (let j = i + 1; j < 20; j++) {
      const a = state.nodes.get(`normal-${i}`);
      const b = state.nodes.get(`normal-${j}`);
      if (Math.hypot(a.x - b.x, a.y - b.y) < 160) addEdge(a.id, b.id);
    }
  }

  console.log(
    `[GraphBuilder] Built: ${state.nodes.size} nodes, ${state.edges.size} edges`
  );
  logTierSummary();
}

function logTierSummary() {
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const n of state.nodes.values()) counts[n.tier]++;
  console.log(
    `[GraphBuilder] Tiers → Master:${counts[1]}  Station:${counts[2]}  Sub-parent:${counts[3]}  Normal:${counts[4]}`
  );
}

function mkNode(id, tier, x, y, capacity_kVA, load_kVA, parent = null) {
  return {
    id, tier, x, y,
    capacity_kVA, load_kVA,
    status: 'online',
    parent,
    missedBeats: 0,
    lastBeat: Date.now(),
  };
}

module.exports = { buildGraph };
