'use strict';

/**
 * RecoveryManager — greedy max-heap reassignment of orphaned Normal nodes.
 *
 * Triggered when a Sub-parent (tier 3) node fails.
 * Uses an array-backed max-heap keyed by availCap = capacity_kVA*1.1 - load_kVA
 * (10 % overload tolerance).  Assignment complexity: O(m log k) where m = orphaned
 * Normal nodes, k = surviving online Sub-parents.
 *
 * NOTE: An array-backed binary heap is used here deliberately.  At k ≤ 5 sub-parents
 * a segment tree would be equivalent complexity with more code; the binary heap is
 * the idiomatic O(log k) structure at this scale.
 */

const state = require('../state/MeshState');

// ─── Binary Max-Heap (keyed by `availCap`) ───────────────────────────────────

class MaxHeap {
  constructor() {
    this.data = [];
  }

  get size() { return this.data.length; }

  push(item) {
    this.data.push(item);
    this._bubbleUp(this.data.length - 1);
  }

  pop() {
    if (this.data.length === 0) return null;
    if (this.data.length === 1) return this.data.pop();
    const top = this.data[0];
    this.data[0] = this.data.pop();
    this._sinkDown(0);
    return top;
  }

  _bubbleUp(i) {
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.data[parent].availCap >= this.data[i].availCap) break;
      [this.data[parent], this.data[i]] = [this.data[i], this.data[parent]];
      i = parent;
    }
  }

  _sinkDown(i) {
    const n = this.data.length;
    while (true) {
      let best = i;
      const l = 2 * i + 1, r = 2 * i + 2;
      if (l < n && this.data[l].availCap > this.data[best].availCap) best = l;
      if (r < n && this.data[r].availCap > this.data[best].availCap) best = r;
      if (best === i) break;
      [this.data[best], this.data[i]] = [this.data[i], this.data[best]];
      i = best;
    }
  }
}

// ─── Main reassignment logic ──────────────────────────────────────────────────

function handleSubparentFailure(failedId) {
  const orphans = [...state.nodes.values()].filter(
    n => n.tier === 4 && n.parent === failedId
  );

  if (orphans.length === 0) {
    console.log(`[Recovery] ${failedId} had no Normal-node children; nothing to reassign.`);
    return;
  }

  console.log(`[Recovery] ${failedId} failed — reassigning ${orphans.length} orphan(s).`);

  // Build max-heap of surviving online Sub-parents
  const heap = new MaxHeap();
  for (const node of state.nodes.values()) {
    if (node.tier === 3 && node.status === 'online' && node.id !== failedId) {
      const availCap = node.capacity_kVA * 1.1 - node.load_kVA;
      if (availCap > 0) {
        heap.push({ id: node.id, node, availCap });
      }
    }
  }

  if (heap.size === 0) {
    console.warn('[Recovery] No surviving sub-parents with capacity — orphans isolated.');
    for (const orphan of orphans) {
      orphan.status = 'isolated';
      state.emit('node_reassigned', { nodeId: orphan.id, oldParent: failedId, newParent: null, status: 'isolated' });
    }
    return;
  }

  // Greedy O(m log k) assignment
  for (const orphan of orphans) {
    const best = heap.pop();
    if (!best || best.availCap <= 0) {
      orphan.status = 'isolated';
      state.emit('node_reassigned', { nodeId: orphan.id, oldParent: failedId, newParent: null, status: 'isolated' });
      continue;
    }

    const oldParent = orphan.parent;
    orphan.parent = best.id;
    best.node.load_kVA += orphan.load_kVA;
    best.availCap -= orphan.load_kVA;

    console.log(
      `[Recovery] Reassigned ${orphan.id}: ${oldParent} → ${best.id}` +
      ` (remainingAvail=${best.availCap.toFixed(2)} kVA)`
    );
    state.emit('node_reassigned', {
      nodeId: orphan.id,
      oldParent,
      newParent: best.id,
    });

    if (best.availCap > 0) heap.push(best); // re-insert with updated capacity
  }
}

module.exports = { handleSubparentFailure };
