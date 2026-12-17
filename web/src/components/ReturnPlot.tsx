import { useEffect, useMemo, useRef, useState } from "react";
import { percent, type Performance } from "../performance";

function scale(min: number, max: number, top: number, bottom: number, count: number) {
  const step = Math.max(max - min, .01) / count;
  const power = 10 ** Math.floor(Math.log10(step));
  const unit = ([1, 2, 2.5, 5, 10].find(n => n * power >= step) ?? 10) * power;
  const lo = Math.floor(min / unit);
  const hi = Math.max(lo + 1, Math.ceil(max / unit));
  const ticks = Array.from({ length: hi - lo + 1 }, (_, i) => (lo + i) * unit);
  const y = (v: number) => bottom - (v / unit - lo) / (hi - lo) * (bottom - top);
  return { ticks, y };
}

function geometry(data: Performance, width: number, height: number, money: boolean) {
  const { first, last, series, fund } = data;
  const values = series.flatMap(s => s.path.map(p => p.value));
  const start = Date.parse(first), span = Date.parse(last) - start;
  const left = width < 400 ? 48 : 58;
  const right = width - (width < 560 ? 10 : 78);
  const x = (date: string) => left + (Date.parse(date) - start) / span * (right - left);
  const bottom = height - 28;
  const split = money ? bottom : Math.round(bottom * .62);
  const main = scale(Math.min(0, ...values), Math.max(0, ...values), 12, split, money ? 6 : 4);
  const dd = scale(Math.min(-.01, fund.maxDrawdown ?? 0), 0, split + 36, bottom, 2);
  const line = (path: typeof fund.path, draw = false) => path.map((p, i) => {
    const y = draw ? dd.y(p.drawdown) : main.y(p.value);
    return `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y.toFixed(2)}`;
  }).join("");
  const n = Math.max(1, Math.min(7, Math.floor((right - left) / 82), fund.path.length - 1));
  const dates = Array.from({ length: n + 1 }, (_, i) => {
    const date = new Date(start + span * i / n).toISOString().slice(0, 10);
    return { date, label: span >= 31536000000 ? date.slice(0, 7) : date.slice(5) };
  });
  return { left, right, x, bottom, split, main, dd, dates,
    lines: [...series].reverse().map(s => ({ role: s.role, name: s.name, d: line(s.path) })),
    draw: line(fund.path, true) };
}

export function ReturnPlot({ data, money }: { data: Performance; money: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 800, height: 264 });
  const [date, setDate] = useState("");
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setSize({ width, height });
    });
    observer.observe(container.current!);
    return () => observer.disconnect();
  }, []);
  const { width, height } = size;
  const plot = useMemo(() => geometry(data, width, height, money), [data, width, height, money]);
  const { x, main, dd, left, right } = plot;
  const index = date ? data.fund.path.findIndex(p => p.date === date) : -1;
  const cursor = data.fund.path[index];
  const hovered = !cursor ? [] : data.series.flatMap(s => {
    const point = s.path.find(p => p.date === date);
    return point ? [{ ...point, name: s.name, role: s.role }] : [];
  });
  const axis = (scale: typeof main) => scale.ticks.map(tick => <g key={tick}>
    <line className={tick === 0 ? "baseline" : ""} x1={left} x2={width - 4} y1={scale.y(tick)} y2={scale.y(tick)}/>
    <text x={left - 8} y={scale.y(tick) + 4} textAnchor="end">{Number(tick.toFixed(3))}%</text>
  </g>);
  return <div className="returnPlot" ref={container} onPointerLeave={() => setDate("")}>
    <svg className="performanceSvg" viewBox={`0 0 ${width} ${height}`} role="img"
      aria-label={money ? "区间累计收益" : "区间累计收益与回撤走势"} tabIndex={0}
      onBlur={() => setDate("")} onKeyDown={e => {
        if (e.key === "Escape") setDate("");
        if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
        e.preventDefault();
        const last = data.fund.path.length - 1;
        const next = index < 0 ? last : index + (e.key === "ArrowLeft" ? -1 : 1);
        setDate(data.fund.path[Math.max(0, Math.min(last, next))].date);
      }}
      onPointerMove={e => {
        const pos = e.clientX - e.currentTarget.getBoundingClientRect().left;
        const nearest = data.fund.path.reduce((a, b) => Math.abs(x(a.date) - pos) < Math.abs(x(b.date) - pos) ? a : b);
        setDate(nearest.date);
      }}>
      <g className="plotAxis">
        {axis(main)}
        {!money && <><text x="1" y={plot.split + 21} className="ddLabel">动态回撤</text>{axis(dd)}</>}
        {plot.dates.map(({ date, label }, i) => <text key={date} x={x(date)} y={height - 6}
          textAnchor={!i ? "start" : date === data.last ? "end" : "middle"}>{label}</text>)}
      </g>
      {plot.lines.map(line => <path key={line.role + line.name} className={`plotLine ${line.role}`} d={line.d}/>)}
      <circle className="plotEnd" r="4" cx={right} cy={main.y(data.fund.gain)}/>
      {width >= 560 && <text x={right + 9} y={main.y(data.fund.gain) + 4}>{percent(data.fund.gain)}</text>}
      {!money && <><path fill="#55884a26" d={`${plot.draw} L${right} ${dd.y(0)} H${left} Z`}/>
        <path className="plotLine draw" d={plot.draw}/></>}
      {cursor && <g>
        <line className="plotCross" x1={x(date)} x2={x(date)} y1="6" y2={plot.bottom}/>
        {hovered.map(p => <circle key={p.name} className={`plotEnd ${p.role}`} cx={x(date)} cy={main.y(p.value)} r="3"/>)}
        {!money && <circle className="plotEnd draw" cx={x(date)} cy={dd.y(cursor.drawdown)} r="3"/>}
      </g>}
    </svg>
    {cursor && <div role="tooltip" className="plotHint" style={x(date) > width / 2 ? { left: 6 } : { right: 6 }}>
      <time>{date}</time>
      {hovered.map(p => <div key={p.name}><span>{p.name}</span>{percent(p.value)}</div>)}
      {!money && <div>动态回撤 <span>{percent(cursor.drawdown)}</span></div>}
    </div>}
  </div>;
}
