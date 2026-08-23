'use strict';

/**
 * RoutingTable — precomputed Yen's K-Shortest paths for every (Normal→Master) pair.
 *
 * The table is rebuilt at startup and after any topology change (node failure/recovery).
 * Each entry stores up to k=3 loopless paths ordered by ascending cost.
 *
 * Key format: "normal-X->master-Y"
 */

const { yensKShortest } = require('./Dijkstra');

class RoutingTable {
  constructor() {
    /** @type {Map<string, Array<{path: string[], cost: number}>>} */
    this.table = new Map();
    this._building = false;
  }

  /**
   * Rebuild for all online (Normal, Master) pairs.
   * @param {import('../state/MeshState')} state
   */
  build(state) {
    if (this._building) return; // prevent concurrent rebuilds
    this._building = true;

    this.table.clear();

    const normals = [...state.nodes.values()].filter(n => n.tier === 4 && n.status === 'online');
    const masters = [...state.nodes.values()].filter(n => n.tier === 1 && n.status === 'online');

    let total = 0;
    let withPaths = 0;

    for (const normal of normals) {
      for (const master of masters) {
        const paths = yensKShortest(state, normal.id, master.id, 3);
        const key = `${normal.id}->${master.id}`;
        this.table.set(key, paths);
        total++;
        if (paths.length > 0) withPaths++;
      }
    }

    console.log(
      `[RoutingTable] Built: ${withPaths}/${total} pairs have at least 1 path ` +
      `(${this.table.size} entries total)`
    );

    this._building = false;
  }

  /**
   * Rebuild asynchronously so it doesn't block the failure-detection tick.
   * @param {import('../state/MeshState')} state
   */
  rebuildAsync(state) {
    setImmediate(() => {
      console.log('[RoutingTable] Rebuilding after topology change…');
      this.build(state);
    });
  }

  /**
   * Look up paths for a (Normal, Master) pair.
   * @param {string} normalId
   * @param {string} masterId
   * @returns {Array<{path: string[], cost: number}>}
   */
  get(normalId, masterId) {
    return this.table.get(`${normalId}->${masterId}`) || [];
  }
}

module.exports = new RoutingTable();
