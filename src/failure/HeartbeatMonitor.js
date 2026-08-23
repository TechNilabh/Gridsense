'use strict';

/**
 * HeartbeatMonitor — 1 s heartbeat loop, fail a node after 3 missed beats.
 *
 * Each tick (1000 ms):
 *  • For every online node, roll a Bernoulli(p=0.005) to simulate dropout.
 *  • A missed beat increments missedBeats; a received beat resets it.
 *  • missedBeats >= 3  →  failNode().
 *
 * Manual triggers (REST /api/fail-node/:id) also call failNode().
 *
 * On Sub-parent failure: RecoveryManager reassigns orphaned Normal nodes.
 * On any failure: RoutingTable is rebuilt asynchronously.
 */

const state = require('../state/MeshState');
const { handleSubparentFailure } = require('./RecoveryManager');
const RoutingTable = require('../routing/RoutingTable');

const FAILURE_PROB = 0.005; // 0.5 % per tick per online node

function tick() {
  const now = Date.now();

  for (const node of state.nodes.values()) {
    if (node.status !== 'online') continue;

    const dropout = Math.random() < FAILURE_PROB;
    if (dropout) {
      node.missedBeats++;
    } else {
      node.lastBeat = now;
      node.missedBeats = 0;
    }

    if (node.missedBeats >= 3) {
      failNode(node.id, 'heartbeat_timeout');
    }
  }
}

/**
 * Fail a node by ID (used both by tick() and REST endpoint).
 * Idempotent — safe to call on already-failed nodes (returns early).
 *
 * @param {string} nodeId
 * @param {string} [reason]
 */
function failNode(nodeId, reason = 'manual') {
  const node = state.nodes.get(nodeId);
  if (!node) {
    console.warn(`[Heartbeat] failNode: unknown node '${nodeId}'`);
    return;
  }
  if (node.status === 'failed') return; // already failed

  node.status = 'failed';
  node.missedBeats = 0;

  console.log(`[Heartbeat] ★ Node ${nodeId} (tier ${node.tier}) FAILED — reason: ${reason}`);
  state.emit('node_failed', { nodeId, tier: node.tier, reason });

  // Tier-specific recovery actions
  if (node.tier === 3) {
    // Sub-parent failure → greedy reassignment of Normal children
    handleSubparentFailure(nodeId);
    RoutingTable.rebuildAsync(state);
  } else if (node.tier <= 2) {
    // Station / Master failure → isolate direct children
    for (const child of state.nodes.values()) {
      if (child.parent === nodeId && child.status === 'online') {
        child.status = 'isolated';
        console.log(`[Heartbeat] Node ${child.id} isolated (parent ${nodeId} failed)`);
        state.emit('node_failed', { nodeId: child.id, tier: child.tier, reason: 'parent_failed' });
      }
    }
    RoutingTable.rebuildAsync(state);
  } else if (node.tier === 4) {
    // Normal node failure — just routing table refresh
    RoutingTable.rebuildAsync(state);
  }
}

function startHeartbeatMonitor() {
  setInterval(tick, 1000);
  console.log('[HeartbeatMonitor] Started (1 s interval, p_dropout=0.5 % per node)');
}

module.exports = { startHeartbeatMonitor, failNode };
