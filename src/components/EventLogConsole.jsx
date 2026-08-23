import React, { useState, useEffect, useRef } from 'react';
import { Terminal, Pause, Play, Trash2, Filter } from 'lucide-react';

export function EventLogConsole({ logs = [] }) {
  const [filter, setFilter] = useState('ALL');
  const [isPaused, setIsPaused] = useState(false);
  const logContainerRef = useRef(null);

  // Auto scroll to latest log unless paused
  useEffect(() => {
    if (!isPaused && logContainerRef.current) {
      logContainerRef.current.scrollTop = 0; // newest at top in reverse array or scroll to top
    }
  }, [logs, isPaused]);

  const filteredLogs = logs.filter((log) => filter === 'ALL' || log.type === filter);

  const getTypeStyle = (type) => {
    switch (type) {
      case 'ROUTE':
        return 'text-sky-400 bg-sky-500/10 border-sky-500/30';
      case 'FAIL':
        return 'text-red-400 bg-red-500/10 border-red-500/30 font-bold';
      case 'REASSIGN':
        return 'text-purple-400 bg-purple-500/10 border-purple-500/30 font-semibold';
      case 'ANOMALY':
        return 'text-amber-400 bg-amber-500/10 border-amber-500/30 font-bold';
      case 'FLOOD':
        return 'text-orange-400 bg-orange-500/10 border-orange-500/30';
      case 'SYS':
        return 'text-teal-400 bg-teal-500/10 border-teal-500/30';
      default:
        return 'text-slate-400 bg-slate-500/10 border-slate-500/30';
    }
  };

  return (
    <div className="scada-panel flex flex-col h-full overflow-hidden border border-[#1e2d4a]">
      {/* Header Bar */}
      <div className="scada-panel-header px-3 py-2 flex items-center justify-between border-b border-[#1e2d4a]">
        <div className="flex items-center space-x-2">
          <Terminal className="w-4 h-4 text-teal-400" />
          <span className="text-xs font-bold font-mono text-slate-200 tracking-wider uppercase">
            LIVE MESH TELEMETRY LOG
          </span>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={() => setIsPaused(!isPaused)}
            className={`p-1 rounded text-xs font-mono flex items-center space-x-1 border transition-colors ${
              isPaused
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                : 'bg-[#1b2a47] text-slate-300 border-[#2d4a77] hover:text-white'
            }`}
            title={isPaused ? 'Resume auto-scroll' : 'Pause log stream'}
          >
            {isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
            <span className="text-[10px] hidden sm:inline">{isPaused ? 'PAUSED' : 'LIVE'}</span>
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="px-2 py-1.5 bg-[#0b1320] border-b border-[#1e2d4a] flex items-center space-x-1 overflow-x-auto text-[10px] font-mono">
        <Filter className="w-3 h-3 text-slate-500 ml-1 mr-1 shrink-0" />
        {['ALL', 'ROUTE', 'FAIL', 'REASSIGN', 'ANOMALY', 'FLOOD'].map((cat) => (
          <button
            key={cat}
            onClick={() => setFilter(cat)}
            className={`px-2 py-0.5 rounded border transition-colors shrink-0 ${
              filter === cat
                ? 'bg-teal-500/20 text-teal-300 border-teal-500/50 font-bold'
                : 'bg-[#101d33] text-slate-400 border-[#1e2d4a] hover:text-slate-200'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Log Terminal Window */}
      <div
        ref={logContainerRef}
        className="flex-1 p-3 overflow-y-auto font-mono text-xs space-y-2 bg-[#070e17] selection:bg-teal-500/30"
      >
        {filteredLogs.length === 0 ? (
          <div className="text-slate-500 text-center py-8 text-[11px] italic">
            Waiting for mesh events stream...
          </div>
        ) : (
          filteredLogs.map((log) => (
            <div
              key={log.id}
              className="flex items-start space-x-2 py-1 px-1.5 rounded hover:bg-[#0f1d33] transition-colors border-b border-[#142138]/40"
            >
              <span className="text-slate-500 text-[10px] shrink-0 select-none">
                [{log.timestamp}]
              </span>
              <span
                className={`px-1.5 py-0.2 rounded text-[9px] font-bold border shrink-0 uppercase tracking-wide ${getTypeStyle(
                  log.type
                )}`}
              >
                {log.type}
              </span>
              <span className="text-slate-200 text-[11px] leading-relaxed break-words font-mono">
                {log.text}
              </span>
            </div>
          ))
        )}
      </div>

      {/* Terminal Footer */}
      <div className="px-3 py-1.5 bg-[#0b1320] border-t border-[#1e2d4a] flex items-center justify-between text-[10px] font-mono text-slate-400">
        <span>Channel: mesh_events</span>
        <span>Events: {logs.length} logged</span>
      </div>
    </div>
  );
}
