import React from 'react';
import { Activity, ShieldAlert, Cpu, Zap, Radio, CheckCircle2, AlertTriangle } from 'lucide-react';

function MiniSparkline({ data, color = '#2dd4bf' }) {
  if (!data || data.length < 2) return null;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  const width = 64;
  const height = 20;

  const points = data
    .map((val, i) => {
      const x = (i / (data.length - 1)) * width;
      const y = height - ((val - min) / range) * (height - 4) - 2;
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <svg width={width} height={height} class="overflow-visible">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

export function HeaderKpiStrip({ stats, activeAlerts, sparklines, connected }) {
  const { nodesOnline, nodesTotal, meshHealthPct, packetsPerSec } = stats;

  return (
    <div className="bg-[#0f1b2e] border-b border-[#1e2d4a] px-4 py-2.5 shadow-md">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        {/* Brand & System Status Header */}
        <div className="flex items-center space-x-3 shrink-0">
          <div className="w-9 h-9 rounded-lg bg-teal-500/10 border border-teal-500/30 flex items-center justify-center text-teal-400">
            <Zap className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-bold text-slate-100 tracking-wide text-base">GRIDSENSE</span>
              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono tracking-wider font-semibold bg-teal-500/10 text-teal-400 border border-teal-500/30">
                SCADA HMI
              </span>
            </div>
            <div className="flex items-center space-x-2 text-[11px] font-mono text-slate-400">
              <span className="flex items-center">
                <span
                  className={`w-2 h-2 rounded-full inline-block mr-1.5 ${
                    connected ? 'bg-teal-400 shadow-[0_0_6px_#2dd4bf]' : 'bg-red-500'
                  }`}
                ></span>
                {connected ? 'ONLINE' : 'DISCONNECTED'}
              </span>
              <span>•</span>
              <span>28-NODE MESH</span>
            </div>
          </div>
        </div>

        {/* 4 SCADA KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 flex-1 max-w-4xl">
          {/* Card 1: Nodes Online */}
          <div className="scada-panel p-2.5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
              <span>NODES ONLINE</span>
              <Cpu className="w-3.5 h-3.5 text-teal-400" />
            </div>
            <div className="flex items-baseline justify-between mt-1">
              <div className="flex items-baseline space-x-1 font-mono">
                <span className="text-xl font-bold text-slate-100 glow-teal">{nodesOnline}</span>
                <span className="text-xs text-slate-400">/ {nodesTotal}</span>
              </div>
              <MiniSparkline data={sparklines.online} color="#2dd4bf" />
            </div>
          </div>

          {/* Card 2: Mesh Health */}
          <div className="scada-panel p-2.5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
              <span>MESH HEALTH</span>
              <CheckCircle2
                className={`w-3.5 h-3.5 ${meshHealthPct > 90 ? 'text-teal-400' : 'text-amber-400'}`}
              />
            </div>
            <div className="flex items-baseline justify-between mt-1">
              <div className="font-mono">
                <span
                  className={`text-xl font-bold ${
                    meshHealthPct > 90
                      ? 'text-teal-400 glow-teal'
                      : meshHealthPct > 75
                      ? 'text-amber-400 glow-amber'
                      : 'text-red-400 glow-red'
                  }`}
                >
                  {meshHealthPct}%
                </span>
              </div>
              <MiniSparkline
                data={sparklines.health}
                color={meshHealthPct > 90 ? '#2dd4bf' : '#f59e0b'}
              />
            </div>
          </div>

          {/* Card 3: Traffic Rate */}
          <div className="scada-panel p-2.5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
              <span>TRAFFIC RATE</span>
              <Activity className="w-3.5 h-3.5 text-teal-400" />
            </div>
            <div className="flex items-baseline justify-between mt-1">
              <div className="font-mono">
                <span className="text-xl font-bold text-slate-100">{packetsPerSec}</span>
                <span className="text-[10px] text-slate-400 ml-1">pkts/s</span>
              </div>
              <MiniSparkline data={sparklines.traffic} color="#38bdf8" />
            </div>
          </div>

          {/* Card 4: Active Alerts */}
          <div className="scada-panel p-2.5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
              <span>ACTIVE ALERTS</span>
              <ShieldAlert
                className={`w-3.5 h-3.5 ${activeAlerts > 0 ? 'text-amber-400' : 'text-slate-500'}`}
              />
            </div>
            <div className="flex items-baseline justify-between mt-1">
              <div className="font-mono flex items-baseline space-x-1.5">
                <span
                  className={`text-xl font-bold ${
                    activeAlerts > 0 ? 'text-amber-400 glow-amber' : 'text-slate-300'
                  }`}
                >
                  {activeAlerts}
                </span>
                <span className="text-[10px] text-slate-400">events</span>
              </div>
              <div className="flex items-center">
                {activeAlerts > 0 ? (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono bg-amber-500/20 text-amber-300 border border-amber-500/30 animate-pulse">
                    ACTIVE
                  </span>
                ) : (
                  <span className="text-[10px] font-mono text-emerald-400">NORMAL</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Dense Utility Monospace Telemetry Strip */}
        <div className="hidden xl:flex items-center space-x-3 text-[11px] font-mono bg-[#0b1320] px-3 py-2 rounded border border-[#1b2a47] text-slate-300 shrink-0">
          <div className="flex flex-col">
            <span className="text-[9px] text-slate-500 font-semibold tracking-wider uppercase">SYS FREQ</span>
            <span className="text-teal-300 font-bold">50.02 Hz</span>
          </div>
          <div className="w-[1px] h-6 bg-[#1e2d4a]"></div>
          <div className="flex flex-col">
            <span className="text-[9px] text-slate-500 font-semibold tracking-wider uppercase">VOLTAGE</span>
            <span className="text-slate-200">230.4 V</span>
          </div>
          <div className="w-[1px] h-6 bg-[#1e2d4a]"></div>
          <div className="flex flex-col">
            <span className="text-[9px] text-slate-500 font-semibold tracking-wider uppercase">P (ACTIVE)</span>
            <span className="text-amber-400">412 kW</span>
          </div>
          <div className="w-[1px] h-6 bg-[#1e2d4a]"></div>
          <div className="flex flex-col">
            <span className="text-[9px] text-slate-500 font-semibold tracking-wider uppercase">Q (REACTIVE)</span>
            <span className="text-slate-400">88 kVAR</span>
          </div>
          <div className="w-[1px] h-6 bg-[#1e2d4a]"></div>
          <div className="flex flex-col">
            <span className="text-[9px] text-slate-500 font-semibold tracking-wider uppercase">S (APPARENT)</span>
            <span className="text-slate-200">421 kVA</span>
          </div>
        </div>
      </div>
    </div>
  );
}
