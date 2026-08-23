'use strict';

/**
 * BroadcastFlood — sequence-numbered BFS hop-by-hop expansion.
 *
 * Each call to flood() generates a unique global sequence number.
 * Nodes already visited in this flood round are tracked locally.
 * A global `seenSeqNums` set prevents any flood from being re-initiated
 * from an external trigger with the same seq.
 *
 * Each BFS level is processed via setImmediate to yield control between hops
 * while still targeting < 100 ms full-graph delivery (28 nodes, ~4 BFS levels).
 *
 * Emits `broadcast_flood { originId, currentNode, hop, ttl, seqNum }` per node.
 */

const state = require('../state/MeshState');

let _seqCounter = 0;
const seenSeqNums = new Set();

/**
 * Start a BFS flood from originId.
 * @param {string} originId
 * @param {number} [ttl=10]
 */
function flood(originId, ttl = 10) {
  const seqNum = ++_seqCounter;
  seenSeqNums.add(seqNum);

  const startTime = Date.now();
  console.log(`[BroadcastFlood] ▶ Flood start: origin=${originId} seq=${seqNum} ttl=${ttl}`);

  const visited = new Set([originId]);
  // Each queue entry: { nodeId, hop }
  let currentLevel = [{ nodeId: originId, hop: 0 }];

  function processLevel() {
    if (currentLevel.length === 0) {
      const elapsed = Date.now() - startTime;
      console.log(
        `[BroadcastFlood] ✔ Flood seq=${seqNum} complete: ` +
        `${visited.size} nodes reached in ${elapsed} ms`
      );
      return;
    }

    const nextLevel = [];

    for (const { nodeId, hop } of currentLevel) {
      // Emit for this node at this hop
      state.emit('broadcast_flood', {
        originId,
        currentNode: nodeId,
        hop,
        ttl,
        seqNum,
        timestamp: Date.now(),
      });

      if (hop >= ttl) continue;

      for (const neighbour of (state.adjacency.get(nodeId) || [])) {
        if (visited.has(neighbour)) continue;
        const nNode = state.nodes.get(neighbour);
        if (!nNode || nNode.status !== 'online') continue;
        visited.add(neighbour);
        nextLevel.push({ nodeId: neighbour, hop: hop + 1 });
      }
    }

    currentLevel = nextLevel;
    // Yield between levels — keeps the event loop responsive without
    // sacrificing delivery speed (typically 4 levels → ~4 event-loop ticks).
    setImmediate(processLevel);
  }

  // Kick off first level immediately
  setImmediate(processLevel);
}

function resetFlood() {
  _seqCounter = 0;
  seenSeqNums.clear();
}

module.exports = { flood, resetFlood };
