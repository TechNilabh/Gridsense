import React, { useState } from 'react';
import { AlertOctagon, Flame, RotateCcw, Power } from 'lucide-react';

export function ControlBar({ nodes = [], onActionSuccess }) {
  const [loadingAction, setLoadingAction] = useState(null);
  const [lastMessage, setLastMessage] = useState(null);

  const showMsg = (msg, isError = false) => {
    setLastMessage({ text: msg, isError });
    setTimeout(() => setLastMessage(null), 4000);
  };

  const handleFailRandomNode = async () => {
    const onlineNodes = nodes.filter((n) => n.status === 'online');
    if (onlineNodes.length === 0) {
      showMsg('No online nodes available to fail!', true);
      return;
    }

    // Prefer failing a Sub-parent to demonstrate O(m log k) greedy heap recovery
    const onlineSubparents = onlineNodes.filter((n) => n.tier === 3);
    const target =
      onlineSubparents.length > 0
        ? onlineSubparents[Math.floor(Math.random() * onlineSubparents.length)]
        : onlineNodes[Math.floor(Math.random() * onlineNodes.length)];

    setLoadingAction('fail');
    try {
      const res = await fetch(`/api/fail-node/${target.id}`, { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        showMsg(`★ Forced failure on node ${target.id} (Tier ${target.tier})`);
        if (onActionSuccess) onActionSuccess();
      } else {
        showMsg(`Error: ${data.error || 'Failed to trigger node failure'}`, true);
      }
    } catch (err) {
      showMsg(`API error: ${err.message}`, true);
    } finally {
      setLoadingAction(null);
    }
  };

  const handleTriggerAnomaly = async () => {
    setLoadingAction('anomaly');
    try {
      const res = await fetch('/api/trigger-anomaly', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        showMsg(`⚡ Anomaly injected into cluster [${data.spikedNodes.join(', ')}]`);
        if (onActionSuccess) onActionSuccess();
      } else {
        showMsg(`Error: ${data.error || 'Failed to trigger anomaly'}`, true);
      }
    } catch (err) {
      showMsg(`API error: ${err.message}`, true);
    } finally {
      setLoadingAction(null);
    }
  };

  const handleRestartMesh = async () => {
    setLoadingAction('restart');
    try {
      const res = await fetch('/api/restart', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        showMsg(`✔ Mesh hard-reset: ${data.nodeCount} nodes online`);
        if (onActionSuccess) onActionSuccess();
      } else {
        showMsg(`Error: ${data.error || 'Failed to restart mesh'}`, true);
      }
    } catch (err) {
      showMsg(`API error: ${err.message}`, true);
    } finally {
      setLoadingAction(null);
    }
  };

  return (
    <div className="bg-[#0b1320] border-b border-[#1e2d4a] px-4 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
      <div className="flex items-center space-x-2">
        <span className="text-[11px] font-bold font-mono text-slate-400 tracking-wider uppercase">
          OPERATIONAL CONTROLS:
        </span>
        {lastMessage && (
          <span
            className={`text-xs font-mono px-2 py-0.5 rounded border transition-all animate-pulse ${
              lastMessage.isError
                ? 'bg-red-500/20 text-red-300 border-red-500/40'
                : 'bg-teal-500/20 text-teal-300 border-teal-500/40'
            }`}
          >
            {lastMessage.text}
          </span>
        )}
      </div>

      <div className="flex items-center space-x-2">
        {/* Fail Random Node Button */}
        <button
          onClick={handleFailRandomNode}
          disabled={loadingAction !== null}
          className="px-3 py-1.5 rounded bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30 text-xs font-mono font-semibold flex items-center space-x-1.5 transition-all disabled:opacity-50"
        >
          <AlertOctagon className="w-3.5 h-3.5" />
          <span>{loadingAction === 'fail' ? 'FAILING...' : 'FAIL SUB-PARENT NODE'}</span>
        </button>

        {/* Trigger Anomaly Button */}
        <button
          onClick={handleTriggerAnomaly}
          disabled={loadingAction !== null}
          className="px-3 py-1.5 rounded bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 text-xs font-mono font-semibold flex items-center space-x-1.5 transition-all disabled:opacity-50"
        >
          <Flame className="w-3.5 h-3.5" />
          <span>{loadingAction === 'anomaly' ? 'INJECTING...' : 'TRIGGER ANOMALY'}</span>
        </button>

        {/* Restart Mesh Button */}
        <button
          onClick={handleRestartMesh}
          disabled={loadingAction !== null}
          className="px-3 py-1.5 rounded bg-teal-500/10 hover:bg-teal-500/20 text-teal-400 border border-teal-500/30 text-xs font-mono font-semibold flex items-center space-x-1.5 transition-all disabled:opacity-50"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{loadingAction === 'restart' ? 'RESETTING...' : 'RESTART MESH'}</span>
        </button>
      </div>
    </div>
  );
}
