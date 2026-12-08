import React, { useRef, useState } from 'react';
import { EXIT_HATCH_COLOR, ZONE_META } from '../../engine/rulesEngine';
import { useHabiForgeStore } from '../../store/useHabiForgeStore';
import type { Vec3 } from '../../types/habitat';
import { getZoneSeverityMap } from './habitatThreeBuilder';

const PX_PER_METER = 34;

export const Habitat2DPlan: React.FC = () => {
  const svgRef = useRef<SVGSVGElement>(null);
  const layout = useHabiForgeStore((s) => s.layout);
  const validation = useHabiForgeStore((s) => s.validation);
  const selectedId = useHabiForgeStore((s) => s.selectedId);
  const hiddenZoneTypes = useHabiForgeStore((s) => s.hiddenZoneTypes);
  const showGrid = useHabiForgeStore((s) => s.showGrid);
  const showLabels = useHabiForgeStore((s) => s.showLabels);
  const emergencyMode = useHabiForgeStore((s) => s.emergencyMode);
  const selectItem = useHabiForgeStore((s) => s.selectItem);
  const moveZone = useHabiForgeStore((s) => s.moveZone);
  const pushHistorySnapshot = useHabiForgeStore((s) => s.pushHistorySnapshot);

  const [dragState, setDragState] = useState<{
    zoneId: string;
    offsetX: number;
    offsetZ: number;
  } | null>(null);

  const sevMap = getZoneSeverityMap(validation);

  const clientToWorld = (clientX: number, clientY: number): [number, number] => {
    const svg = svgRef.current;
    if (!svg) return [0, 0];
    const rect = svg.getBoundingClientRect();
    const vbWidth = 960;
    const vbHeight = 540;
    const sx = ((clientX - rect.left) / rect.width) * vbWidth;
    const sy = ((clientY - rect.top) / rect.height) * vbHeight;
    return [
      (sx - vbWidth / 2) / PX_PER_METER,
      (sy - vbHeight / 2) / PX_PER_METER,
    ];
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragState) return;
    const [wx, wz] = clientToWorld(e.clientX, e.clientY);
    const zone = layout.zones.find((z) => z.id === dragState.zoneId);
    if (!zone) return;
    const nextPos: Vec3 = [wx + dragState.offsetX, zone.position[1], wz + dragState.offsetZ];
    moveZone(dragState.zoneId, nextPos, undefined, false);
  };

  const handlePointerUp = () => {
    setDragState(null);
  };

  return (
    <div className="relative w-full h-full bg-[var(--bg)] select-none overflow-hidden flex items-center justify-center">
      <svg
        ref={svgRef}
        viewBox="0 0 960 540"
        className="w-full h-full max-w-full max-h-full"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onClick={() => selectItem(null, null)}
      >
        <defs>
          <pattern id="grid2d" width={PX_PER_METER} height={PX_PER_METER} patternUnits="userSpaceOnUse">
            <path
              d={`M ${PX_PER_METER} 0 L 0 0 0 ${PX_PER_METER}`}
              fill="none"
              stroke="rgba(152, 149, 140, 0.1)"
              strokeWidth="1"
            />
          </pattern>
        </defs>

        {showGrid && <rect width="960" height="540" fill="url(#grid2d)" />}

        {/* Center origin coordinate crosshair */}
        <g transform="translate(480, 270)">
          <line x1="-460" y1="0" x2="460" y2="0" stroke="rgba(152,149,140,0.14)" strokeDasharray="4 4" />
          <line x1="0" y1="-250" x2="0" y2="250" stroke="rgba(152,149,140,0.14)" strokeDasharray="4 4" />

          {/* Modules (Cylinders, Nodes, Docking Ports, Life-Support) */}
          {layout.modules.map((mod) => {
            const mx = mod.position[0] * PX_PER_METER;
            const mz = mod.position[2] * PX_PER_METER;
            const rotDeg = ((mod.rotation[1] || 0) * 180) / Math.PI;
            const w = mod.length * PX_PER_METER;
            const h =
              (mod.shape === 'node' ? mod.length : mod.radius * 2) * PX_PER_METER;
            const isSel = selectedId === mod.id;

            return (
              <g
                key={mod.id}
                transform={`translate(${mx}, ${mz}) rotate(${-rotDeg})`}
                onClick={(e) => {
                  e.stopPropagation();
                  selectItem(mod.id, 'module');
                }}
                className="cursor-pointer"
              >
                <rect
                  x={-w / 2}
                  y={-h / 2}
                  width={w}
                  height={h}
                  rx={3}
                  fill="#1C1C1A"
                  fillOpacity={0.94}
                  stroke={isSel ? '#C8B88A' : '#2E2E2B'}
                  strokeWidth={isSel ? 2 : 1}
                />
                {/* Central Translation Corridor */}
                {mod.shape === 'cylinder' && (
                  <rect
                    x={-w / 2 + 4}
                    y={(-0.85 * PX_PER_METER) / 2}
                    width={w - 8}
                    height={0.85 * PX_PER_METER}
                    fill="rgba(152, 149, 140, 0.06)"
                    stroke="rgba(152, 149, 140, 0.22)"
                    strokeDasharray="3 3"
                  />
                )}
                {showLabels && isSel && (
                  <text
                    x={0}
                    y={-h / 2 - 6}
                    textAnchor="middle"
                    fill="#ECEAE4"
                    fontSize="12"
                  >
                    {mod.name} ({mod.length.toFixed(1)}m)
                  </text>
                )}
              </g>
            );
          })}

          {/* Emergency BFS Exit Path Lines */}
          {emergencyMode &&
            validation.exitPaths.map(
              (ep) =>
                ep.reachable &&
                ep.pathPoints.length >= 2 && (
                  <polyline
                    key={`bfs-${ep.zoneId}`}
                    fill="none"
                    stroke={EXIT_HATCH_COLOR}
                    strokeWidth="2"
                    strokeDasharray="5 4"
                    points={ep.pathPoints
                      .map((p) => `${p[0] * PX_PER_METER},${p[2] * PX_PER_METER}`)
                      .join(' ')}
                  />
                )
            )}

          {/* Zones */}
          {layout.zones.map((z) => {
            if (hiddenZoneTypes[z.type]) return null;
            const meta = ZONE_META[z.type];
            const sev = sevMap.get(z.id);
            const isSel = selectedId === z.id;
            const zx = z.position[0] * PX_PER_METER;
            const zz = z.position[2] * PX_PER_METER;
            const rotDeg = ((z.rotation[1] || 0) * 180) / Math.PI;
            const w = z.dimensions[0] * PX_PER_METER;
            const h = z.dimensions[2] * PX_PER_METER;

            const strokeColor =
              sev === 'critical'
                ? '#D0675A'
                : sev === 'warning'
                ? '#C99A4B'
                : isSel
                ? '#C8B88A'
                : meta.color;

            return (
              <g
                key={z.id}
                transform={`translate(${zx}, ${zz}) rotate(${-rotDeg})`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  selectItem(z.id, 'zone');
                  pushHistorySnapshot();
                  const [wx, wz] = clientToWorld(e.clientX, e.clientY);
                  setDragState({
                    zoneId: z.id,
                    offsetX: z.position[0] - wx,
                    offsetZ: z.position[2] - wz,
                  });
                }}
                onClick={(e) => e.stopPropagation()}
                className="cursor-grab active:cursor-grabbing"
              >
                <rect
                  x={-w / 2}
                  y={-h / 2}
                  width={w}
                  height={h}
                  rx={3}
                  fill={isSel ? meta.color : '#262624'}
                  fillOpacity={isSel ? 0.3 : 0.78}
                  stroke={strokeColor}
                  strokeWidth={isSel || sev ? 2 : 1}
                />
                {showLabels && (
                  <>
                    <text
                      x={0}
                      y={-2}
                      textAnchor="middle"
                      fill="#ECEAE4"
                      fontSize="12"
                      fontWeight="500"
                      className="pointer-events-none"
                    >
                      {meta.shortLabel}
                    </text>
                    <text
                      x={0}
                      y={12}
                      textAnchor="middle"
                      fill="#98958C"
                      fontSize="12"
                      className="font-mono pointer-events-none"
                    >
                      {meta.ncLabel}
                    </text>
                  </>
                )}
              </g>
            );
          })}

          {/* Hatches & Exits */}
          {layout.hatches.map((h) => {
            const hx = h.position[0] * PX_PER_METER;
            const hz = h.position[2] * PX_PER_METER;
            const fill = h.blocked
              ? '#D0675A'
              : h.isExit
              ? EXIT_HATCH_COLOR
              : '#7C7A74';
            return (
              <g
                key={h.id}
                transform={`translate(${hx}, ${hz})`}
                onClick={(e) => {
                  e.stopPropagation();
                  selectItem(h.id, 'hatch');
                }}
                className="cursor-pointer"
              >
                <rect x={-4} y={-4} width={8} height={8} rx={2} fill={fill} stroke="#141413" strokeWidth={1} />
                {h.isExit && (
                  <text
                    x={0}
                    y={-10}
                    textAnchor="middle"
                    fill={EXIT_HATCH_COLOR}
                    fontSize="12"
                    fontWeight="500"
                  >
                    EXIT
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>

      <div className="pointer-events-none absolute bottom-2 left-2 px-2 py-2 rounded-[3px] bg-[var(--panel)] border border-[var(--line)] text-[12px] text-[var(--muted)]">
        2D Plan (X–Z, 1 sq = 1.0 m)
      </div>
    </div>
  );
};
