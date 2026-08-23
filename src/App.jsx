import React from 'react';
import { useMeshSocket } from './hooks/useMeshSocket';
import { HeaderKpiStrip } from './components/HeaderKpiStrip';
import { ControlBar } from './components/ControlBar';
import { MeshGraphPanel } from './components/MeshGraphPanel';
import { TierStatsStrip } from './components/TierStatsStrip';
import { EventLogConsole } from './components/EventLogConsole';

export default function App() {
  const {
    connected,
    nodes,
    edges,
    stats,
    logs,
    activeAlerts,
    activePackets,
    activeFloods,
    sparklines,
  } = useMeshSocket();

  return (
    <div className="flex flex-col h-screen w-screen bg-[#0a1628] text-slate-100 overflow-hidden select-none">
      {/* Top SCADA KPI Header */}
      <HeaderKpiStrip
        stats={stats}
        activeAlerts={activeAlerts}
        sparklines={sparklines}
        connected={connected}
      />

      {/* Control Action Bar */}
      <ControlBar nodes={nodes} />

      {/* Main SCADA Workspace Grid */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-3 p-3 min-h-0 overflow-hidden">
        {/* Center/Left Section: Hierarchical D3 Mesh Graph & Stats Strip (8 Cols) */}
        <div className="lg:col-span-8 flex flex-col gap-3 min-h-0 h-full">
          {/* Top: D3 Hierarchical Graph Panel */}
          <div className="flex-1 min-h-[380px] h-full">
            <MeshGraphPanel
              nodes={nodes}
              edges={edges}
              activePackets={activePackets}
              activeFloods={activeFloods}
            />
          </div>

          {/* Bottom: Tier Load & Sub-parent Capability Stats Strip */}
          <div className="shrink-0">
            <TierStatsStrip nodes={nodes} />
          </div>
        </div>

        {/* Right Section: Monospace Live Event Log Console (4 Cols) */}
        <div className="lg:col-span-4 min-h-[300px] h-full">
          <EventLogConsole logs={logs} />
        </div>
      </div>
    </div>
  );
}
