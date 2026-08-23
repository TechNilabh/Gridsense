'use strict';

/**
 * REST API routes for the GridSense Mesh Layer.
 *
 *  POST /api/fail-node/:id      — force a node to failed status immediately
 *  POST /api/trigger-anomaly    — inject voltage spikes into a random cluster
 *  POST /api/restart            — hard-reset the entire mesh to initial state
 */

const express = require('express');
const router = express.Router();

const state = require('../state/MeshState');
const { failNode } = require('../failure/HeartbeatMonitor');
const { injectSpike } = require('../anomaly/SensorSimulator');
const { checkNow: zScoreCheckNow } = require('../anomaly/ZScoreDetector');

// ─── POST /api/fail-node/:id ──────────────────────────────────────────────────

router.post('/fail-node/:id', (req, res) => {
  const { id } = req.params;
  const node = state.nodes.get(id);

  if (!node) {
    return res.status(404).json({ error: `Node '${id}' not found.` });
  }
  if (node.status === 'failed') {
    return res.status(400).json({ error: `Node '${id}' is already failed.` });
  }

  failNode(id, 'manual_api');
  console.log(`[API] /fail-node/${id} → forced failure`);
  res.json({ success: true, nodeId: id, newStatus: 'failed' });
});

// ─── POST /api/trigger-anomaly ────────────────────────────────────────────────

router.post('/trigger-anomaly', (req, res) => {
  // Strategy: pick a random online Sub-parent cluster; inject spikes into all
  // its Normal children (guaranteed ≥3 for a full cluster, satisfying k_min).
  const subparents = [...state.nodes.values()].filter(n => n.tier === 3 && n.status === 'online');

  if (subparents.length === 0) {
    return res.status(400).json({ error: 'No online Sub-parents available.' });
  }

  // Shuffle and pick the first one whose Normal children form a viable cluster
  const shuffled = [...subparents].sort(() => Math.random() - 0.5);
  let target = null;
  let clusterNodes = [];

  for (const sp of shuffled) {
    const children = [...state.nodes.values()].filter(
      n => n.tier === 4 && n.parent === sp.id && n.status === 'online'
    );
    if (children.length >= 3) {
      target = sp;
      clusterNodes = children;
      break;
    }
  }

  // Fallback: grab any 3+ random online Normal nodes
  if (!target) {
    const normals = [...state.nodes.values()].filter(n => n.tier === 4 && n.status === 'online');
    if (normals.length < 3) {
      return res.status(400).json({ error: 'Not enough online Normal nodes to form a cluster.' });
    }
    clusterNodes = normals.sort(() => Math.random() - 0.5).slice(0, 4);
  }

  injectSpike(clusterNodes.map(n => n.id));

  // Call checkNow() synchronously here — before returning from the HTTP handler —
  // so it runs before the Node.js event loop's timers phase can fire the 500ms
  // sensor tick and overwrite the spike reading.
  // setImmediate would run AFTER timers, which could displace the spike to the baseline.
  zScoreCheckNow();

  console.log(`[API] /trigger-anomaly → spiked [${clusterNodes.map(n => n.id).join(', ')}]`);

  res.json({
    success: true,
    spikedNodes: clusterNodes.map(n => n.id),
    clusterParent: target ? target.id : 'mixed',
    note: 'ZScoreDetector will emit anomaly_detected within ~1-2 s',
  });
});

// ─── POST /api/restart ────────────────────────────────────────────────────────

router.post('/restart', (req, res) => {
  // Lazy-require to avoid circular deps at module load time
  const { buildGraph } = require('../graph/GraphBuilder');
  const RoutingTable = require('../routing/RoutingTable');
  const { initBuffers } = require('../anomaly/SensorSimulator');
  const { resetFlood } = require('../anomaly/BroadcastFlood');
  const { flagged } = require('../anomaly/ZScoreDetector');

  console.log('[API] /restart → rebuilding mesh…');

  buildGraph();
  RoutingTable.build(state);
  initBuffers();
  resetFlood();
  flagged.clear();

  const snap = state.snapshot();

  // Broadcast fresh snapshot to all connected clients
  state.emit('graph_snapshot', snap);

  console.log(`[API] /restart complete: ${snap.nodes.length} nodes, ${snap.edges.length} edges`);
  res.json({
    success: true,
    nodeCount: snap.nodes.length,
    edgeCount: snap.edges.length,
  });
});

module.exports = router;
