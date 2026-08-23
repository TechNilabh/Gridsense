import React, { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Layers, RefreshCw, ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';

export function MeshGraphPanel({ nodes, edges, activePackets, activeFloods }) {
  const containerRef = useRef(null);
  const svgRef = useRef(null);
  const simulationRef = useRef(null);

  const [selectedNode, setSelectedNode] = useState(null);

  // Map tier to fixed Y height ratio
  const getTierY = (tier, height) => {
    switch (tier) {
      case 1:
        return height * 0.12; // Master (Top)
      case 2:
        return height * 0.33; // Station
      case 3:
        return height * 0.58; // Sub-parent
      case 4:
        return height * 0.85; // Normal Node (Bottom)
      default:
        return height * 0.5;
    }
  };

  useEffect(() => {
    if (!svgRef.current || !containerRef.current || nodes.length === 0) return;

    const width = containerRef.current.clientWidth || 900;
    const height = containerRef.current.clientHeight || 550;

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove(); // clear canvas

    // Define Grid Pattern Background & Glow Filters
    const defs = svg.append('defs');

    // Glow filter for teal nodes
    const glowFilter = defs.append('filter').attr('id', 'glow-teal').attr('x', '-50%').attr('y', '-50%').attr('width', '200%').attr('height', '200%');
    glowFilter.append('feGaussianBlur').attr('stdDeviation', '4').attr('result', 'coloredBlur');
    const feMerge = glowFilter.append('feMerge');
    feMerge.append('feMergeNode').attr('in', 'coloredBlur');
    feMerge.append('feMergeNode').attr('in', 'SourceGraphic');

    // Glow filter for amber alerts
    const glowAmber = defs.append('filter').attr('id', 'glow-amber').attr('x', '-50%').attr('y', '-50%').attr('width', '200%').attr('height', '200%');
    glowAmber.append('feGaussianBlur').attr('stdDeviation', '6').attr('result', 'coloredBlur');
    const feMergeAmber = glowAmber.append('feMerge');
    feMergeAmber.append('feMergeNode').attr('in', 'coloredBlur');
    feMergeAmber.append('feMergeNode').attr('in', 'SourceGraphic');

    // Grid pattern
    const pattern = defs
      .append('pattern')
      .attr('id', 'scada-grid')
      .attr('width', 30)
      .attr('height', 30)
      .attr('patternUnits', 'userSpaceOnUse');

    pattern
      .append('path')
      .attr('d', 'M 30 0 L 0 0 0 30')
      .attr('fill', 'none')
      .attr('stroke', '#16243b')
      .attr('stroke-width', '1');

    // Draw background grid
    svg.append('rect').attr('width', '100%').attr('height', '100%').attr('fill', 'url(#scada-grid)');

    // Main Zoom/Pan Group
    const g = svg.append('g').attr('class', 'main-g');

    const zoom = d3.zoom().scaleExtent([0.6, 3]).on('zoom', (event) => {
      g.attr('transform', event.transform);
    });
    svg.call(zoom);

    // Draw Tier Horizontal Guide Lines & Labels
    const tierLabels = [
      { name: 'TIER 1 — MASTER GATEWAY', tier: 1, y: getTierY(1, height) },
      { name: 'TIER 2 — SUB-STATIONS', tier: 2, y: getTierY(2, height) },
      { name: 'TIER 3 — SUB-PARENTS (DISTRIBUTION)', tier: 3, y: getTierY(3, height) },
      { name: 'TIER 4 — NORMAL GRID SENSORS', tier: 4, y: getTierY(4, height) },
    ];

    tierLabels.forEach((tl) => {
      g.append('line')
        .attr('x1', 20)
        .attr('x2', width - 20)
        .attr('y1', tl.y)
        .attr('y2', tl.y)
        .attr('stroke', '#1e2d4a')
        .attr('stroke-width', '1')
        .attr('stroke-dasharray', '4,6');

      g.append('text')
        .attr('x', 30)
        .attr('y', tl.y - 8)
        .attr('fill', '#475569')
        .attr('font-size', '10px')
        .attr('font-family', 'JetBrains Mono, monospace')
        .attr('font-weight', '600')
        .text(tl.name);
    });

    // Deep clone nodes and set fixed Y values per tier
    const graphNodes = nodes.map((n) => ({
      ...n,
      fy: getTierY(n.tier, height), // LOCK Y TO TIER BAND!
    }));

    // Clone edges with source/target references
    const graphEdges = edges
      .map((e) => {
        const sourceNode = graphNodes.find((n) => n.id === e.from);
        const targetNode = graphNodes.find((n) => n.id === e.to);
        if (!sourceNode || !targetNode) return null;
        return {
          id: `${e.from}-${e.to}`,
          source: sourceNode,
          target: targetNode,
          weight: e.weight,
        };
      })
      .filter(Boolean);

    // D3 Force Simulation (X-axis positioning only, Y is locked)
    const simulation = d3
      .forceSimulation(graphNodes)
      .force('x', d3.forceX(width / 2).strength(0.1))
      .force('collide', d3.forceCollide((d) => (d.tier === 1 ? 40 : d.tier === 2 ? 32 : d.tier === 3 ? 24 : 16)))
      .force('charge', d3.forceManyBody().strength(-120))
      .force('link', d3.forceLink(graphEdges).id((d) => d.id).distance(60).strength(0.2))
      .alphaDecay(0.05);

    simulationRef.current = simulation;

    // Draw Edges Group
    const linkGroup = g.append('g').attr('class', 'links');
    const links = linkGroup
      .selectAll('line')
      .data(graphEdges)
      .enter()
      .append('line')
      .attr('stroke', '#1e3252')
      .attr('stroke-width', (d) => (d.weight ? Math.max(1, (1 - d.weight) * 2.5) : 1))
      .attr('stroke-opacity', 0.75);

    // Dynamic Edge Animations Group (Packets & Floods)
    const animGroup = g.append('g').attr('class', 'animations');

    // Draw Nodes Group
    const nodeGroup = g.append('g').attr('class', 'nodes');
    const nodeElems = nodeGroup
      .selectAll('g')
      .data(graphNodes)
      .enter()
      .append('g')
      .attr('class', 'node')
      .style('cursor', 'pointer')
      .on('click', (event, d) => setSelectedNode(d));

    // Outer Ring for Master & Stations
    nodeElems
      .filter((d) => d.tier <= 2)
      .append('circle')
      .attr('r', (d) => (d.tier === 1 ? 26 : 20))
      .attr('fill', 'none')
      .attr('stroke', (d) => (d.status === 'failed' ? '#4b5563' : d.tier === 1 ? '#2dd4bf' : '#38bdf8'))
      .attr('stroke-width', '1.5')
      .attr('stroke-dasharray', (d) => (d.tier === 1 ? 'none' : '3,3'))
      .attr('opacity', 0.6);

    // Main Circle Node Fill
    nodeElems
      .append('circle')
      .attr('r', (d) => (d.tier === 1 ? 18 : d.tier === 2 ? 14 : d.tier === 3 ? 10 : 6))
      .attr('fill', (d) => {
        if (d.status === 'failed') return '#374151';
        if (d.status === 'isolated') return '#f59e0b';
        switch (d.tier) {
          case 1: return '#2dd4bf'; // Master Teal
          case 2: return '#38bdf8'; // Station Sky Blue
          case 3: return '#a855f7'; // Sub-parent Purple
          case 4: return '#2dd4bf'; // Normal Green/Teal
          default: return '#94a3b8';
        }
      })
      .attr('stroke', '#0a1628')
      .attr('stroke-width', '2')
      .attr('filter', (d) => (d.status === 'online' && d.tier <= 2 ? 'url(#glow-teal)' : null));

    // Render "X" for Failed Nodes
    nodeElems
      .filter((d) => d.status === 'failed')
      .each(function (d) {
        const r = d.tier === 1 ? 12 : d.tier === 2 ? 9 : 6;
        const gNode = d3.select(this);
        gNode
          .append('line')
          .attr('x1', -r)
          .attr('y1', -r)
          .attr('x2', r)
          .attr('y2', r)
          .attr('stroke', '#ef4444')
          .attr('stroke-width', '2.5');
        gNode
          .append('line')
          .attr('x1', r)
          .attr('y1', -r)
          .attr('x2', -r)
          .attr('y2', r)
          .attr('stroke', '#ef4444')
          .attr('stroke-width', '2.5');
      });

    // Node Labels
    nodeElems
      .append('text')
      .attr('dy', (d) => (d.tier === 1 ? 32 : d.tier === 2 ? 26 : d.tier === 3 ? 20 : 16))
      .attr('text-anchor', 'middle')
      .attr('fill', (d) => (d.status === 'failed' ? '#94a3b8' : '#e2e8f0'))
      .attr('font-size', (d) => (d.tier <= 2 ? '11px' : '9px'))
      .attr('font-family', 'JetBrains Mono, monospace')
      .attr('font-weight', (d) => (d.tier <= 2 ? '700' : '500'))
      .text((d) => d.id);

    // Simulation Tick Listener
    simulation.on('tick', () => {
      links
        .attr('x1', (d) => d.source.x)
        .attr('y1', (d) => d.source.y)
        .attr('x2', (d) => d.target.x)
        .attr('y2', (d) => d.target.y);

      nodeElems.attr('transform', (d) => `translate(${d.x}, ${d.y})`);
    });

    return () => {
      simulation.stop();
    };
  }, [nodes, edges]);

  // Handle Active Packet Animations (Glowing Teal Pulsing Dots along Path)
  useEffect(() => {
    if (!svgRef.current || activePackets.length === 0) return;

    const svg = d3.select(svgRef.current);
    const animGroup = svg.select('.animations');
    if (animGroup.empty()) return;

    activePackets.forEach((pkt) => {
      if (!pkt.path || pkt.path.length < 2) return;

      for (let i = 0; i < pkt.path.length - 1; i++) {
        const uId = pkt.path[i];
        const vId = pkt.path[i + 1];

        // Find node positions
        const uNode = nodes.find((n) => n.id === uId);
        const vNode = nodes.find((n) => n.id === vId);

        if (!uNode || !vNode) continue;

        // Animate glowing packet dot along edge segment
        const circle = animGroup
          .append('circle')
          .attr('r', 4)
          .attr('fill', '#38bdf8')
          .attr('filter', 'url(#glow-teal)')
          .attr('cx', uNode.x)
          .attr('cy', getTierY(uNode.tier, containerRef.current?.clientHeight || 550));

        circle
          .transition()
          .duration(500)
          .ease(d3.easeLinear)
          .attr('cx', vNode.x)
          .attr('cy', getTierY(vNode.tier, containerRef.current?.clientHeight || 550))
          .remove();
      }
    });
  }, [activePackets, nodes]);

  // Handle Wavefront Hop Flood Animations (Expanding Amber Ripple Rings)
  useEffect(() => {
    if (!svgRef.current || activeFloods.length === 0) return;

    const svg = d3.select(svgRef.current);
    const animGroup = svg.select('.animations');
    if (animGroup.empty()) return;

    activeFloods.forEach((flood) => {
      const node = nodes.find((n) => n.id === flood.currentNode);
      if (!node) return;

      const nodeY = getTierY(node.tier, containerRef.current?.clientHeight || 550);

      // Expanding wave ripple ring
      animGroup
        .append('circle')
        .attr('cx', node.x)
        .attr('cy', nodeY)
        .attr('r', 8)
        .attr('fill', 'none')
        .attr('stroke', '#f59e0b')
        .attr('stroke-width', 3)
        .attr('filter', 'url(#glow-amber)')
        .attr('opacity', 1)
        .transition()
        .duration(800)
        .ease(d3.easeCubicOut)
        .attr('r', 50)
        .attr('stroke-width', 1)
        .attr('opacity', 0)
        .remove();
    });
  }, [activeFloods, nodes]);

  return (
    <div className="relative w-full h-full flex flex-col bg-[#0a1628] rounded-lg overflow-hidden border border-[#1e2d4a]">
      {/* Header Panel Controls */}
      <div className="scada-panel-header px-4 py-2 flex items-center justify-between z-10">
        <div className="flex items-center space-x-2">
          <Layers className="w-4 h-4 text-teal-400" />
          <span className="text-xs font-bold font-mono tracking-wider text-slate-200 uppercase">
            MESH TOPOLOGY MATRIX — HIERARCHICAL TIER VIEW
          </span>
        </div>

        {/* Legend */}
        <div className="flex items-center space-x-4 text-[10px] font-mono text-slate-400">
          <div className="flex items-center space-x-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-teal-400 shadow-[0_0_6px_#2dd4bf]"></span>
            <span>Master / Normal</span>
          </div>
          <div className="flex items-center space-x-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-sky-400"></span>
            <span>Sub-station</span>
          </div>
          <div className="flex items-center space-x-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-purple-400"></span>
            <span>Sub-parent</span>
          </div>
          <div className="flex items-center space-x-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
            <span>Isolated</span>
          </div>
          <div className="flex items-center space-x-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-600 border border-red-500 text-red-500 flex items-center justify-center font-bold text-[8px]">
              ×
            </span>
            <span>Failed</span>
          </div>
        </div>
      </div>

      {/* Main D3 SVG Canvas Container */}
      <div ref={containerRef} className="relative flex-1 w-full h-full min-h-[420px]">
        <svg ref={svgRef} className="w-full h-full" />

        {/* Selected Node Details Floating Overlay */}
        {selectedNode && (
          <div className="absolute top-4 right-4 bg-[#101d33]/90 backdrop-blur-md border border-[#1e2d4a] p-3 rounded-lg text-xs font-mono text-slate-200 shadow-xl max-w-xs z-20">
            <div className="flex items-center justify-between border-b border-[#1e2d4a] pb-1.5 mb-2">
              <span className="font-bold text-teal-400 text-sm">{selectedNode.id}</span>
              <button
                onClick={() => setSelectedNode(null)}
                className="text-slate-400 hover:text-slate-100 font-bold"
              >
                ✕
              </button>
            </div>
            <div className="space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Tier:</span>
                <span>
                  {selectedNode.tier === 1
                    ? '1 (Master)'
                    : selectedNode.tier === 2
                    ? '2 (Station)'
                    : selectedNode.tier === 3
                    ? '3 (Sub-parent)'
                    : '4 (Normal Node)'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Status:</span>
                <span
                  className={
                    selectedNode.status === 'online'
                      ? 'text-teal-400 font-bold'
                      : 'text-red-400 font-bold'
                  }
                >
                  {selectedNode.status.toUpperCase()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Capacity:</span>
                <span>{selectedNode.capacity_kVA} kVA</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Parent:</span>
                <span className="text-amber-400">{selectedNode.parent || 'ROOT'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Position:</span>
                <span>
                  ({selectedNode.x}, {selectedNode.y})
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
