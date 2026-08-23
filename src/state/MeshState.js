'use strict';

/**
 * MeshState — singleton holding all live in-memory graph state.
 * Shared by every subsystem via require() caching.
 */
class MeshState {
  constructor() {
    /** @type {Map<string, NodeDef>} */
    this.nodes = new Map();

    /** @type {Map<string, EdgeDef>} keyed by canonical "a:b" (a < b lexically) */
    this.edges = new Map();

    /** @type {Map<string, string[]>} nodeId -> neighbour ids */
    this.adjacency = new Map();

    /** @type {import('socket.io').Server|null} */
    this.io = null;

    /** Packets routed since last stats tick */
    this.packetsThisSec = 0;
  }

  setIO(io) {
    this.io = io;
  }

  /**
   * Broadcast an event on the `mesh_events` channel to all connected clients.
   * @param {string} event
   * @param {object} data
   */
  emit(event, data) {
    if (this.io) {
      this.io.emit('mesh_events', { event, data, ts: Date.now() });
    }
  }

  /**
   * Canonical edge key — always "smaller:larger" so both directions map to same edge.
   */
  getEdgeKey(a, b) {
    return a < b ? `${a}:${b}` : `${b}:${a}`;
  }

  /** Convenience lookup for an undirected edge */
  getEdge(a, b) {
    return this.edges.get(this.getEdgeKey(a, b));
  }

  /** Snapshot suitable for graph_snapshot events */
  snapshot() {
    return {
      nodes: [...this.nodes.values()],
      edges: [...this.edges.values()],
    };
  }
}

module.exports = new MeshState();
