import { useMemo } from "react";
import { bitsToBarRuns, encodeBarcodeBits } from "@/lib/barcode-svg";

interface BarcodeLabelSvgProps {
  code: string;
  height?: number;
  className?: string;
}

export function BarcodeLabelSvg({ code, height = 34, className }: BarcodeLabelSvgProps) {
  const { runs, totalWidth, cleanCode } = useMemo(() => {
    const clean = code.trim();
    if (!clean) return { runs: [], totalWidth: 1, cleanCode: "" };
    const encoded = encodeBarcodeBits(clean);
    const barRuns = bitsToBarRuns(encoded.bits).map((r) => ({
      x: r.x + encoded.quietZone,
      w: r.w,
    }));
    return {
      runs: barRuns,
      totalWidth: encoded.bits.length + encoded.quietZone * 2,
      cleanCode: clean,
    };
  }, [code]);

  if (!cleanCode) return null;

  return (
    <div className={className}>
      <svg
        viewBox={`0 0 ${totalWidth} ${height}`}
        style={{ height: `${height}px` }}
        className="block w-full"
        preserveAspectRatio="none"
        shapeRendering="crispEdges"
        aria-label={cleanCode}
      >
        <rect x={0} y={0} width={totalWidth} height={height} fill="#ffffff" />
        {runs.map((r, i) => (
          <rect key={i} x={r.x} y={0} width={r.w} height={height} fill="#000000" />
        ))}
      </svg>
      <p className="mt-0.5 text-center font-mono text-[9px] leading-none tracking-[0.08em] text-black">
        {cleanCode}
      </p>
    </div>
  );
}
