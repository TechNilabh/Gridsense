import { useEffect, useState, useRef, useCallback } from 'react';
import { io } from 'socket.io-client';

const BACKEND_URL = 'http://localhost:3000';

export function useMeshSocket() {
  const [connected, setConnected] = useState(false);
  const [nodes, setNodes] = useState([]);
  const [edges, setEdges] = useState([]);
  const [stats, setStats] = useState({
    nodesOnline: 28,
    nodesTotal: 28,
    meshHealthPct: 100.0,
    packetsPerSec: 0,
  });
  const [logs, setLogs] = useState([]);
  const [activeAlerts, setActiveAlerts] = useState(0);
  const [activePackets, setActivePackets] = useState([]); // [{ id, path, progress, timestamp }]
  const [activeFloods, setActiveFloods] = useState([]);   // [{ originId, currentNode, hop, ttl, seqNum }]
  const [sparklines, setSparklines] = useState({
    online: [28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
    health: [100, 100, 100, 100, 100, 100, 100, 100, 100, 100],
    traffic: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  });

  const socketRef = useRef(null);

  // Helper to format log entries
  const addLog = useCallback((type, text, details = {}) => {
    const timestamp = new Date().toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    setLogs((prev) => [
      { id: Math.random().toString(36).substr(2, 9), timestamp, type, text, details },
      ...prev.slice(0, 199), // keep last 200 logs
    ]);
  }, []);

  useEffect(() => {
    const socket = io(BACKEND_URL, {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      addLog('SYS', 'Connected to GridSense Mesh Engine (ws://localhost:3000)');
    });

    socket.on('disconnect', () => {
      setConnected(false);
      addLog('WARN', 'Disconnected from GridSense Mesh Engine');
    });

    socket.on('mesh_events', ({ event, data }) => {
      switch (event) {
        case 'graph_snapshot': {
          setNodes(data.nodes || []);
          setEdges(data.edges || []);
          const onlineCount = (data.nodes || []).filter((n) => n.status === 'online').length;
          setStats((prev) => ({
            ...prev,
            nodesOnline: onlineCount,
            nodesTotal: data.nodes ? data.nodes.length : 28,
            meshHealthPct: parseFloat(((onlineCount / (data.nodes?.length || 28)) * 100).toFixed(1)),
          }));
          addLog('SYS', `Received graph snapshot: ${data.nodes?.length || 0} nodes, ${data.edges?.length || 0} edges`);
          break;
        }

        case 'stats_tick': {
          setStats({
            nodesOnline: data.nodesOnline,
            nodesTotal: data.nodesTotal,
            meshHealthPct: data.meshHealthPct,
            packetsPerSec: data.packetsPerSec,
          });

          // Update sparklines
          setSparklines((prev) => ({
            online: [...prev.online.slice(1), data.nodesOnline],
            health: [...prev.health.slice(1), data.meshHealthPct],
            traffic: [...prev.traffic.slice(1), data.packetsPerSec],
          }));
          break;
        }

        case 'packet_routed': {
          addLog(
            'ROUTE',
            `Packet ${data.from} → ${data.to} via [${data.path.join(' → ')}] (W: ${data.weight}${
              data.altPath ? ' | Alternate Path' : ''
            })`,
            data
          );

          // Add animated packet
          const packetId = `${Date.now()}-${Math.random()}`;
          setActivePackets((prev) => [...prev, { id: packetId, path: data.path, ts: Date.now() }]);

          // Cleanup packet after 600ms
          setTimeout(() => {
            setActivePackets((prev) => prev.filter((p) => p.id !== packetId));
          }, 700);

          break;
        }

        case 'node_failed': {
          setNodes((prevNodes) =>
            prevNodes.map((n) => (n.id === data.nodeId ? { ...n, status: 'failed' } : n))
          );
          addLog('FAIL', `Node ${data.nodeId} (Tier ${data.tier}) FAILED — Missed 3 heartbeats`, data);
          setActiveAlerts((prev) => prev + 1);
          break;
        }

        case 'node_reassigned': {
          setNodes((prevNodes) =>
            prevNodes.map((n) =>
              n.id === data.nodeId
                ? { ...n, parent: data.newParent, status: data.status || 'online' }
                : n
            )
          );
          addLog(
            'REASSIGN',
            `Node ${data.nodeId} reassigned: ${data.oldParent} → ${
              data.newParent || 'ISOLATED'
            } (Greedy Max-Heap, O(m log k))`,
            data
          );
          break;
        }

        case 'anomaly_detected': {
          addLog(
            'ANOMALY',
            `⚡ ANOMALY DETECTED at cluster center ${data.centerNode} — ${data.affectedNodes.length} nodes affected (Severity: ${(
              data.severity * 100
            ).toFixed(0)}%)`,
            data
          );
          setActiveAlerts((prev) => prev + 1);
          break;
        }

        case 'broadcast_flood': {
          addLog(
            'FLOOD',
            `Wavefront Hop ${data.hop}/${data.ttl} reached ${data.currentNode} (Origin: ${data.originId}, Seq #${data.seqNum})`,
            data
          );
          setActiveFloods((prev) => [
            ...prev.filter((f) => Date.now() - f.ts < 1200),
            { ...data, ts: Date.now() },
          ]);
          break;
        }

        default:
          break;
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [addLog]);

  return {
    connected,
    nodes,
    edges,
    stats,
    logs,
    activeAlerts,
    activePackets,
    activeFloods,
    sparklines,
  };
}
