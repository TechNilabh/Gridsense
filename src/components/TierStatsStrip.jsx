import React from 'react';
import { BarChart3, PieChart, HardDrive } from 'lucide-react';

export function TierStatsStrip({ nodes = [] }) {
  // Aggregate capacity and estimated load per tier
  const tierData = [1, 2, 3, 4].map((tier) => {
    const tierNodes = nodes.filter((n) => n.tier === tier);
    const totalCap = tierNodes.reduce((sum, n) => sum + (n.capacity_kVA || 0), 0);
    const totalLoad = tierNodes.reduce((sum, n) => sum + (n.load_kVA || 0), 0);
    const name =
      tier === 1 ? 'Master' : tier === 2 ? 'Station' : tier === 3 ? 'Sub-parent' : 'Normal';
    return { tier, name, totalCap, totalLoad, count: tierNodes.length };
  });

  // Capacity distribution across the 5 Sub-parents
  const subparents = nodes.filter((n) => n.tier === 3);
  const subparentTotalCap = subparents.reduce((sum, n) => sum + (n.capacity_kVA || 0), 0) || 1;

  const colors = ['#2dd4bf', '#38bdf8', '#a855f7', '#f59e0b', '#ec4899'];

  return (
    <div className="scada-panel p-3 grid grid-cols-1 lg:grid-cols-3 gap-4 border-t border-[#1e2d4a]">
      {/* Horizontal Bar Chart: Total Load vs Available Capacity per Tier */}
      <div className="lg:col-span-2 flex flex-col justify-between">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center space-x-2">
            <BarChart3 className="w-3.5 h-3.5 text-teal-400" />
            <span className="text-xs font-bold font-mono text-slate-200 tracking-wide uppercase">
              TIER CAPACITY & LOAD DISTRIBUTION (kVA)
            </span>
          </div>
          <div className="flex items-center space-x-3 text-[10px] font-mono">
            <span className="flex items-center">
              <span className="w-2 h-2 rounded bg-teal-400 mr-1.5"></span>
              Current Load
            </span>
            <span className="flex items-center">
              <span className="w-2 h-2 rounded bg-[#1e3252] border border-[#2d4a77] mr-1.5"></span>
              Total Capacity
            </span>
          </div>
        </div>

        <div className="space-y-2.5">
          {tierData.map((t) => {
            const loadPct = t.totalCap > 0 ? Math.min(100, (t.totalLoad / t.totalCap) * 100) : 0;
            return (
              <div key={t.tier} className="text-[11px] font-mono">
                <div className="flex justify-between text-slate-300 mb-1">
                  <span>
                    Tier {t.tier} ({t.name})
                  </span>
                  <span className="text-slate-400">
                    <span className="text-teal-300 font-bold">{t.totalLoad.toFixed(1)}</span> /{' '}
                    {t.totalCap} kVA ({loadPct.toFixed(1)}%)
                  </span>
                </div>
                <div className="w-full h-2.5 bg-[#0b1424] rounded border border-[#1e2d4a] overflow-hidden flex">
                  <div
                    className="h-full bg-teal-400 transition-all duration-500 rounded-left"
                    style={{ width: `${loadPct}%` }}
                  ></div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Sub-parent Generator Capability Donut Chart */}
      <div className="flex flex-col justify-between border-l lg:border-l border-[#1e2d4a] lg:pl-4">
        <div className="flex items-center space-x-2 mb-2">
          <PieChart className="w-3.5 h-3.5 text-purple-400" />
          <span className="text-xs font-bold font-mono text-slate-200 tracking-wide uppercase">
            SUB-PARENT CAPABILITY ALLOCATION
          </span>
        </div>

        <div className="flex items-center justify-around h-full py-1">
          {/* SVG Donut */}
          <div className="relative w-24 h-24 flex items-center justify-center shrink-0">
            <svg width="96" height="96" viewBox="0 0 100 100" className="transform -rotate-90">
              {subparents.map((sp, idx) => {
                const strokeDasharray = `${(sp.capacity_kVA / subparentTotalCap) * 251.2} 251.2`;
                const strokeDashoffset = -subparents
                  .slice(0, idx)
                  .reduce((acc, curr) => acc + (curr.capacity_kVA / subparentTotalCap) * 251.2, 0);

                return (
                  <circle
                    key={sp.id}
                    cx="50"
                    cy="50"
                    r="40"
                    fill="transparent"
                    stroke={sp.status === 'failed' ? '#4b5563' : colors[idx % colors.length]}
                    strokeWidth="14"
                    strokeDasharray={strokeDasharray}
                    strokeDashoffset={strokeDashoffset}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center font-mono">
              <span className="text-[10px] text-slate-400">TOTAL</span>
              <span className="text-xs font-bold text-slate-100">{subparentTotalCap} kVA</span>
            </div>
          </div>

          {/* Sub-parent Legend Items */}
          <div className="space-y-1 text-[10px] font-mono">
            {subparents.slice(0, 5).map((sp, idx) => (
              <div key={sp.id} className="flex items-center space-x-2">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{
                    backgroundColor:
                      sp.status === 'failed' ? '#4b5563' : colors[idx % colors.length],
                  }}
                ></span>
                <span className="text-slate-300">{sp.id}:</span>
                <span className="text-slate-400 font-semibold">{sp.capacity_kVA} kVA</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
