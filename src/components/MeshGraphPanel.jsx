import React, { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Layers } from 'lucide-react';

export function MeshGraphPanel({ nodes, edges, activePackets, activeFloods }) {
  const containerRef = useRef(null);
  const svgRef = useRef(null);
  const simulationRef = useRef(null);
  // FIX: store D3-computed pixel positions separately so animations read them correctly
  const nodePositionsRef = useRef(new Map()); // nodeId -> { x, y }

  const [selectedNode, setSelectedNode] = useState(null);

  // Map tier to fixed Y height ratio
  const getTierY = (tier, height) => {
    switch (tier) {
      case 1: return height * 0.12;
      case 2: return height * 0.33;
      case 3: return height * 0.58;
      case 4: return height * 0.85;
      default: return height * 0.5;
    }
  };

  // ─── Main D3 graph build effect ─────────────────────────────────────────────
  useEffect(() => {
    if (!svgRef.current || !containerRef.current || nodes.length === 0) return;

    const width = containerRef.current.clientWidth || 900;
    const height = containerRef.current.clientHeight || 550;

    // Stop any previous simulation and clear stale pixel-position cache.
    // This must happen BEFORE svg.selectAll('*').remove() so that any
    // in-flight animation effects that read nodePositionsRef between the
    // DOM clear and the first new tick find an empty map, not stale coords.
    if (simulationRef.current) {
      simulationRef.current.stop();
      simulationRef.current = null;
    }
    nodePositionsRef.current.clear(); // ← BUG 3 FIX: purge stale positions

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();

    // ── Defs: glow filters & grid pattern ─────────────────────────────────────
    const defs = svg.append('defs');

    const glowTeal = defs.append('filter').attr('id', 'glow-teal')
      .attr('x', '-50%').attr('y', '-50%').attr('width', '200%').attr('height', '200%');
    glowTeal.append('feGaussianBlur').attr('stdDeviation', '4').attr('result', 'coloredBlur');
    const mt = glowTeal.append('feMerge');
    mt.append('feMergeNode').attr('in', 'coloredBlur');
    mt.append('feMergeNode').attr('in', 'SourceGraphic');

    const glowAmber = defs.append('filter').attr('id', 'glow-amber')
      .attr('x', '-50%').attr('y', '-50%').attr('width', '200%').attr('height', '200%');
    glowAmber.append('feGaussianBlur').attr('stdDeviation', '6').attr('result', 'coloredBlur');
    const ma = glowAmber.append('feMerge');
    ma.append('feMergeNode').attr('in', 'coloredBlur');
    ma.append('feMergeNode').attr('in', 'SourceGraphic');

    const pat = defs.append('pattern').attr('id', 'scada-grid')
      .attr('width', 30).attr('height', 30).attr('patternUnits', 'userSpaceOnUse');
    pat.append('path').attr('d', 'M 30 0 L 0 0 0 30').attr('fill', 'none')
      .attr('stroke', '#16243b').attr('stroke-width', '1');

    svg.append('rect').attr('width', '100%').attr('height', '100%').attr('fill', 'url(#scada-grid)');

    // ── Zoom/pan group ─────────────────────────────────────────────────────────
    const g = svg.append('g').attr('class', 'main-g');
    const zoom = d3.zoom().scaleExtent([0.5, 3]).on('zoom', (e) => g.attr('transform', e.transform));
    svg.call(zoom);

    // ── Tier guide lines ────────────────────────────────────────────────────────
    [
      { name: 'TIER 1 — MASTER GATEWAY', tier: 1 },
      { name: 'TIER 2 — SUB-STATIONS', tier: 2 },
      { name: 'TIER 3 — SUB-PARENTS', tier: 3 },
      { name: 'TIER 4 — NORMAL SENSORS', tier: 4 },
    ].forEach(({ name, tier }) => {
      const y = getTierY(tier, height);
      g.append('line').attr('x1', 20).attr('x2', width - 20).attr('y1', y).attr('y2', y)
        .attr('stroke', '#1e2d4a').attr('stroke-width', 1).attr('stroke-dasharray', '4,6');
      g.append('text').attr('x', 30).attr('y', y - 8).attr('fill', '#374f6e')
        .attr('font-size', '10px').attr('font-family', 'JetBrains Mono, monospace')
        .attr('font-weight', '600').text(name);
    });

    // ── Clone nodes for D3 (fix Y per tier) ────────────────────────────────────
    const graphNodes = nodes.map((n) => ({
      ...n,
      fy: getTierY(n.tier, height), // hard-lock Y to tier band
    }));

    const nodeById = new Map(graphNodes.map((n) => [n.id, n]));

    // ── Clone edges ─────────────────────────────────────────────────────────────
    const graphEdges = edges.map((e) => ({
      id: `${e.from}:${e.to}`,
      source: nodeById.get(e.from),
      target: nodeById.get(e.to),
      weight: e.weight || 0.3,
    })).filter((e) => e.source && e.target);

    // ── Force simulation ────────────────────────────────────────────────────────
    const simulation = d3.forceSimulation(graphNodes)
      .force('x', d3.forceX(width / 2).strength(0.1))
      .force('collide', d3.forceCollide((d) => (d.tier === 1 ? 44 : d.tier === 2 ? 34 : d.tier === 3 ? 26 : 18)))
      .force('charge', d3.forceManyBody().strength(-150))
      .force('link', d3.forceLink(graphEdges).id((d) => d.id).distance(70).strength(0.25))
      .alphaDecay(0.04);
    simulationRef.current = simulation;

    // ── Draw edges ──────────────────────────────────────────────────────────────
    const links = g.append('g').attr('class', 'links')
      .selectAll('line').data(graphEdges).enter().append('line')
      .attr('stroke', '#1e3252')
      .attr('stroke-width', (d) => Math.max(1, (1 - d.weight) * 2.5))
      .attr('stroke-opacity', 0.7);

    // ── Animation group (above links, below nodes) ──────────────────────────────
    g.append('g').attr('class', 'animations');

    // ── Draw nodes ──────────────────────────────────────────────────────────────
    const nodeElems = g.append('g').attr('class', 'nodes')
      .selectAll('g').data(graphNodes).enter().append('g')
      .attr('class', 'node-g').style('cursor', 'pointer')
      .on('click', (_, d) => setSelectedNode(d));

    // Outer ring (Master & Stations)
    nodeElems.filter((d) => d.tier <= 2).append('circle')
      .attr('r', (d) => (d.tier === 1 ? 26 : 20)).attr('fill', 'none')
      .attr('stroke', (d) => d.status === 'failed' ? '#374151' : d.tier === 1 ? '#2dd4bf' : '#38bdf8')
      .attr('stroke-width', 1.5)
      .attr('stroke-dasharray', (d) => d.tier === 1 ? 'none' : '4,3')
      .attr('opacity', 0.55);

    // Main circle
    nodeElems.append('circle')
      .attr('r', (d) => d.tier === 1 ? 18 : d.tier === 2 ? 13 : d.tier === 3 ? 9 : 6)
      .attr('fill', (d) => {
        if (d.status === 'failed') return '#374151';
        if (d.status === 'isolated') return '#d97706';
        return { 1: '#2dd4bf', 2: '#38bdf8', 3: '#a855f7', 4: '#2dd4bf' }[d.tier] || '#94a3b8';
      })
      .attr('stroke', '#0a1628').attr('stroke-width', 2)
      .attr('filter', (d) => d.status === 'online' && d.tier <= 2 ? 'url(#glow-teal)' : null);

    // X marks for failed nodes
    nodeElems.filter((d) => d.status === 'failed').each(function (d) {
      const r = d.tier === 1 ? 11 : d.tier === 2 ? 8 : 5;
      d3.select(this)
        .append('line').attr('x1', -r).attr('y1', -r).attr('x2', r).attr('y2', r)
        .attr('stroke', '#ef4444').attr('stroke-width', 2.5).attr('stroke-linecap', 'round');
      d3.select(this)
        .append('line').attr('x1', r).attr('y1', -r).attr('x2', -r).attr('y2', r)
        .attr('stroke', '#ef4444').attr('stroke-width', 2.5).attr('stroke-linecap', 'round');
    });

    // Node ID labels
    nodeElems.append('text')
      .attr('dy', (d) => d.tier === 1 ? 33 : d.tier === 2 ? 26 : d.tier === 3 ? 20 : 15)
      .attr('text-anchor', 'middle')
      .attr('fill', (d) => d.status === 'failed' ? '#6b7280' : '#cbd5e1')
      .attr('font-size', (d) => d.tier <= 2 ? '11px' : '9px')
      .attr('font-family', 'JetBrains Mono, monospace')
      .attr('font-weight', (d) => d.tier <= 2 ? '700' : '500')
      .text((d) => d.id);

    // ── Simulation tick: update positions AND write to nodePositionsRef ─────────
    simulation.on('tick', () => {
      links
        .attr('x1', (d) => d.source.x).attr('y1', (d) => d.source.y)
        .attr('x2', (d) => d.target.x).attr('y2', (d) => d.target.y);
      nodeElems.attr('transform', (d) => `translate(${d.x},${d.y})`);

      // FIX: keep a live nodeId→{x,y} map so animation effects can read real pixel positions
      graphNodes.forEach((n) => nodePositionsRef.current.set(n.id, { x: n.x, y: n.y }));
    });

    return () => {
      simulation.stop();
      simulationRef.current = null; // prevent double-stop on concurrent re-renders
    };
  }, [nodes, edges]);

  // ─── Packet animation: glowing dots moving hop-by-hop along routed path ──────
  useEffect(() => {
    if (!svgRef.current || activePackets.length === 0) return;
    const animGroup = d3.select(svgRef.current).select('.animations');
    if (animGroup.empty()) return;
    const h = containerRef.current?.clientHeight || 550;

    activePackets.forEach((pkt) => {
      if (!pkt.path || pkt.path.length < 2) return;
      const durationPerHop = 450 / (pkt.path.length - 1);

      pkt.path.forEach((nodeId, i) => {
        if (i >= pkt.path.length - 1) return;
        const nextId = pkt.path[i + 1];

        // FIX: read from nodePositionsRef (D3 pixel coords), fallback to tier-Y if not yet set
        const uPos = nodePositionsRef.current.get(nodeId);
        const vPos = nodePositionsRef.current.get(nextId);
        const uNode = nodes.find((n) => n.id === nodeId);
        const vNode = nodes.find((n) => n.id === nextId);
        if (!uPos || !vPos || !uNode || !vNode) return;

        animGroup.append('circle')
          .attr('r', 4).attr('fill', '#38bdf8')
          .attr('filter', 'url(#glow-teal)')
          .attr('cx', uPos.x).attr('cy', uPos.y)
          .transition().delay(i * durationPerHop)
          .duration(durationPerHop).ease(d3.easeLinear)
          .attr('cx', vPos.x).attr('cy', vPos.y)
          .remove();
      });
    });
  }, [activePackets, nodes]);

  // ─── Flood animation: expanding amber ripple rings at each BFS hop node ───────
  useEffect(() => {
    if (!svgRef.current || activeFloods.length === 0) return;
    const animGroup = d3.select(svgRef.current).select('.animations');
    if (animGroup.empty()) return;

    activeFloods.forEach((flood) => {
      // FIX: read from nodePositionsRef for accurate pixel position
      const pos = nodePositionsRef.current.get(flood.currentNode);
      if (!pos) return;

      animGroup.append('circle')
        .attr('cx', pos.x).attr('cy', pos.y)
        .attr('r', 8).attr('fill', 'none')
        .attr('stroke', '#f59e0b').attr('stroke-width', 3)
        .attr('filter', 'url(#glow-amber)').attr('opacity', 1)
        .transition().duration(800).ease(d3.easeCubicOut)
        .attr('r', 50).attr('stroke-width', 1).attr('opacity', 0)
        .remove();
    });
  }, [activeFloods, nodes]);

  return (
    <div className="relative w-full h-full flex flex-col bg-[#0a1628] rounded-lg overflow-hidden border border-[#1e2d4a]">
      {/* Header */}
      <div className="scada-panel-header px-4 py-2 flex items-center justify-between shrink-0">
        <div className="flex items-center space-x-2">
          <Layers className="w-4 h-4 text-teal-400" />
          <span className="text-xs font-bold font-mono tracking-wider text-slate-200 uppercase">
            MESH TOPOLOGY MATRIX — HIERARCHICAL TIER VIEW
          </span>
        </div>
        <div className="flex items-center space-x-4 text-[10px] font-mono text-slate-400">
          {[
            { color: 'bg-teal-400 shadow-[0_0_6px_#2dd4bf]', label: 'Master / Normal' },
            { color: 'bg-sky-400', label: 'Station' },
            { color: 'bg-purple-400', label: 'Sub-parent' },
            { color: 'bg-amber-500', label: 'Isolated' },
          ].map(({ color, label }) => (
            <div key={label} className="flex items-center space-x-1.5">
              <span className={`w-2.5 h-2.5 rounded-full ${color}`} />
              <span>{label}</span>
            </div>
          ))}
          <div className="flex items-center space-x-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-600 ring-1 ring-red-500" />
            <span>Failed</span>
          </div>
        </div>
      </div>

      {/* D3 Canvas */}
      <div ref={containerRef} className="relative flex-1 w-full min-h-[380px]">
        <svg ref={svgRef} className="w-full h-full" />

        {/* Node detail overlay */}
        {selectedNode && (
          <div className="absolute top-4 right-4 bg-[#101d33]/95 backdrop-blur border border-[#1e2d4a] p-3 rounded-lg text-xs font-mono text-slate-200 shadow-xl w-56 z-20">
            <div className="flex items-center justify-between border-b border-[#1e2d4a] pb-1.5 mb-2">
              <span className="font-bold text-teal-400">{selectedNode.id}</span>
              <button onClick={() => setSelectedNode(null)} className="text-slate-500 hover:text-white">✕</button>
            </div>
            <div className="space-y-1 text-[11px]">
              {[
                ['Tier', ['Master', 'Station', 'Sub-parent', 'Normal'][selectedNode.tier - 1]],
                ['Status', selectedNode.status.toUpperCase()],
                ['Capacity', `${selectedNode.capacity_kVA} kVA`],
                ['Load', `${(selectedNode.load_kVA || 0).toFixed(2)} kVA`],
                ['Parent', selectedNode.parent || 'ROOT'],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between">
                  <span className="text-slate-500">{k}:</span>
                  <span className={
                    k === 'Status'
                      ? selectedNode.status === 'online' ? 'text-teal-400 font-bold' : 'text-red-400 font-bold'
                      : 'text-slate-200'
                  }>{v}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
