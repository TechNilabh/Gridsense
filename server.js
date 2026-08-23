'use strict';

/**
 * server.js — GridSense Mesh Layer Backend
 *
 * Starts Express + Socket.IO, wires all simulation subsystems, and
 * streams all mesh events through a single `mesh_events` Socket.IO channel.
 *
 * NOTE: All kVA capacities in this simulation are demo-scaled values,
 * not real power-grid kVA figures.
 */

const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const cors = require('cors');

// ─── Core state (must be first to avoid circular-dep ordering issues) ─────────
const state = require('./src/state/MeshState');

// ─── Graph ────────────────────────────────────────────────────────────────────
const { buildGraph } = require('./src/graph/GraphBuilder');
const { updateAll: updateWeights } = require('./src/graph/EdgeWeights');
const { decayAll } = require('./src/graph/LoadModel');

// ─── Routing ──────────────────────────────────────────────────────────────────
const RoutingTable = require('./src/routing/RoutingTable');
const { startPacketRouting } = require('./src/routing/PacketRouter');

// ─── Failure ──────────────────────────────────────────────────────────────────
const { startHeartbeatMonitor } = require('./src/failure/HeartbeatMonitor');

// ─── Anomaly ──────────────────────────────────────────────────────────────────
const { startSensorSimulation } = require('./src/anomaly/SensorSimulator');
const { startZScoreDetector } = require('./src/anomaly/ZScoreDetector');

// ─── REST API ─────────────────────────────────────────────────────────────────
const apiRoutes = require('./src/api/routes');

// ─────────────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingTimeout: 60_000,
});

app.use(cors());
app.use(express.json());

// Serve static React dashboard dist files
app.use(express.static(path.join(__dirname, 'dist')));

app.use('/api', apiRoutes);

// Health-check
app.get('/health', (_req, res) => res.json({ status: 'ok', uptime: process.uptime() }));

// Wire Socket.IO into shared state so every module can call state.emit()
state.setIO(io);

// ─────────────────────────────────────────────────────────────────────────────
// Initialise graph + routing table (synchronous startup)
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n══════════════════════════════════════════════════');
console.log('  GridSense Mesh Layer — starting up');
console.log('══════════════════════════════════════════════════');

buildGraph();

console.log('[Server] Precomputing routing table (Yen\'s K=3)…');
RoutingTable.build(state);

// ─────────────────────────────────────────────────────────────────────────────
// Start all simulation loops
// ─────────────────────────────────────────────────────────────────────────────

startHeartbeatMonitor();
startPacketRouting();
startSensorSimulation();
startZScoreDetector();

// ─────────────────────────────────────────────────────────────────────────────
// Stats tick — every 1 s
//   • Decay edge loads (exponential smoothing step with zero new traffic)
//   • Recompute edge weights
//   • Emit stats_tick
// ─────────────────────────────────────────────────────────────────────────────

setInterval(() => {
  decayAll(state);
  updateWeights(state);

  const allNodes = [...state.nodes.values()];
  const online = allNodes.filter(n => n.status === 'online').length;
  const total = allNodes.length;
  const healthPct = parseFloat(((online / total) * 100).toFixed(1));
  const pps = state.packetsThisSec;
  state.packetsThisSec = 0;

  state.emit('stats_tick', {
    nodesOnline: online,
    nodesTotal: total,
    meshHealthPct: healthPct,
    packetsPerSec: pps,
    timestamp: Date.now(),
  });
}, 1000);

// ─────────────────────────────────────────────────────────────────────────────
// Socket.IO — send graph_snapshot on each new connection
// ─────────────────────────────────────────────────────────────────────────────

io.on('connection', (socket) => {
  console.log(`[Socket.IO] Client connected:  ${socket.id}`);

  socket.emit('mesh_events', {
    event: 'graph_snapshot',
    data: state.snapshot(),
    ts: Date.now(),
  });

  socket.on('disconnect', (reason) => {
    console.log(`[Socket.IO] Client disconnected: ${socket.id} (${reason})`);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Start HTTP server
// ─────────────────────────────────────────────────────────────────────────────

httpServer.listen(PORT, () => {
  console.log(`\n[GridSense] ✔ Backend running on http://localhost:${PORT}`);
  console.log(`[GridSense]   Socket.IO  → ws://localhost:${PORT}  (channel: mesh_events)`);
  console.log(`[GridSense]   REST API   → POST /api/fail-node/:id`);
  console.log(`[GridSense]              → POST /api/trigger-anomaly`);
  console.log(`[GridSense]              → POST /api/restart\n`);
});
