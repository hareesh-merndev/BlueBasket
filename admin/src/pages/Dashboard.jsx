import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Area, AreaChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useFetch, useMoney } from '../hooks/index.js';
import { Badge, date, Empty, Img, Loaded } from '../components/ui.jsx';
import { Page } from '../components/kit.jsx';

const BLUE = '#1455d9';
const axis = { tickLine: false, axisLine: false, tick: { fill: '#56657f', fontSize: 12 } };
const day = (d, o = { day: 'numeric', month: 'short' }) => new Date(`${d}T12:00:00`).toLocaleDateString('en-IN', o);

function Tip({ active, payload, label, name, money }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return <div className="tip"><small>{label ? name(label) : p.name}</small><b>{money(p.revenue ?? p.value)}</b>{(p.orders ?? p.count) !== undefined && <span>{p.orders ?? p.count} orders</span>}</div>;
}
/** A chart with the same numbers available as a table. */
function Chart({ title, rows, label, children, note }) {
  const [table, setTable] = useState(false);
  const money = useMoney();
  return (
    <section className="panel"><header className="row between"><div><h2>{title}</h2>{note && <small>{note}</small>}</div>{rows.length > 0 && <button type="button" className="link" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</button>}</header>
      {!rows.length ? <Empty title="No sales in this period" /> : table ? <div className="table-wrap chart-table"><table><thead><tr><th>{label}</th><th>Sales</th><th>Orders</th></tr></thead><tbody>{rows.map((r) => <tr key={r.date || r.name}><td>{r.date ? day(r.date, { day: 'numeric', month: 'short', year: 'numeric' }) : r.name}</td><td>{money(r.revenue ?? r.value)}</td><td>{r.orders ?? r.count ?? '–'}</td></tr>)}</tbody></table></div> : children}</section>
  );
}
/** Days without sales matter, so the line runs through zero instead of skipping them. */
function fill(rows, days) {
  const map = new Map(rows.map((r) => [r.date, r]));
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return Array.from({ length: days + 1 }, (_, i) => { const k = key(new Date(Date.now() - (days - i) * 864e5)); return map.get(k) || { date: k, revenue: 0, orders: 0 }; });
}
const Columns = ({ rows, name, money }) => <ResponsiveContainer width="100%" height={230}><BarChart data={rows} margin={{ left: 0, right: 8, top: 8 }}><CartesianGrid vertical={false} stroke="#e4ebf6" /><XAxis dataKey="date" tickFormatter={name} {...axis} minTickGap={12} /><YAxis {...axis} width={62} tickFormatter={(v) => money(v, true)} /><Tooltip cursor={{ fill: '#eef4ff' }} content={<Tip name={name} money={money} />} /><Bar isAnimationActive={false} dataKey="revenue" fill={BLUE} radius={[4, 4, 0, 0]} maxBarSize={36} /></BarChart></ResponsiveContainer>;
const Ranked = ({ rows, money }) => <ResponsiveContainer width="100%" height={Math.max(90, rows.length * 44)}><BarChart data={rows} layout="vertical" margin={{ right: 76 }}><XAxis type="number" hide /><YAxis type="category" dataKey="name" width={128} {...axis} /><Tooltip cursor={{ fill: '#eef4ff' }} content={<Tip money={money} />} /><Bar isAnimationActive={false} dataKey="value" fill={BLUE} radius={[0, 4, 4, 0]} maxBarSize={20}><LabelList dataKey="value" position="right" formatter={(v) => money(v, true)} fill="#13213c" fontSize={12} /></Bar></BarChart></ResponsiveContainer>;

export default function Dashboard() {
  const [days, setDays] = useState(30);
  const state = useFetch(`/dashboard?days=${days}`);
  const money = useMoney();
  return (
    <Page title="Dashboard" actions={<label className="row">Period <select value={days} onChange={(e) => setDays(Number(e.target.value))}>{[[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last 12 months']].map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>}>
      <Loaded state={state}>{(d) => { const t = d.totals; const methods = d.byMethod.map((m) => ({ ...m, name: m.name === 'COD' ? 'Cash on Delivery' : 'Paytm' })); const month = (x) => day(x, { month: 'short', year: '2-digit' }); return <>
        <div className="stats">{[['Total revenue', money(t.revenue), '/payments'], ['Total orders', t.orders, '/orders'], ['Customers', t.customers, '/customers'], ['Products', t.products, '/products'], ['Open orders', t.pending, '/orders'], ['Delivered', t.delivered, '/orders?status=Delivered'], ['Cancelled', t.cancelled, '/orders?status=Cancelled'], ['Low on stock', t.lowStock, '/inventory']].map(([k, v, to]) => <Link to={to} key={k}><span>{k}</span><b>{v}</b></Link>)}</div>
        <Chart title="Revenue" rows={d.trend} label="Date" note="Paid orders, less refunds"><ResponsiveContainer width="100%" height={270}><AreaChart data={fill(d.trend, days)} margin={{ left: 0, right: 8, top: 8 }}><CartesianGrid vertical={false} stroke="#e4ebf6" /><XAxis dataKey="date" tickFormatter={(x) => day(x)} {...axis} minTickGap={36} /><YAxis {...axis} width={62} tickFormatter={(v) => money(v, true)} /><Tooltip content={<Tip name={(x) => day(x)} money={money} />} /><Area isAnimationActive={false} dataKey="revenue" stroke={BLUE} strokeWidth={2} fill={BLUE} fillOpacity={0.1} type="linear" activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} /></AreaChart></ResponsiveContainer></Chart>
        <div className="cols"><Chart title="Weekly sales" rows={d.weekly} label="Week from" note="Last 12 weeks, by week start"><Columns rows={d.weekly} name={(x) => day(x)} money={money} /></Chart><Chart title="Monthly sales" rows={d.monthly} label="Month" note="Last 12 months"><Columns rows={d.monthly} name={month} money={money} /></Chart>
          <Chart title="Sales by category" rows={d.byCategory} label="Category"><Ranked rows={d.byCategory} money={money} /></Chart><Chart title="Payment methods" rows={methods} label="Method"><Ranked rows={methods} money={money} /></Chart></div>
        <div className="cols"><section className="panel"><h2>Best sellers</h2>{d.bestSellers.length ? <ul className="mini">{d.bestSellers.map((p) => <li key={p._id}><Img src={p.image} /><span>{p.name}</span><b>{p.units} sold</b></li>)}</ul> : <Empty title="No sales in this period" />}</section>
          <section className="panel"><h2>Low on stock</h2>{d.lowStock.length ? <ul className="mini">{d.lowStock.map((p) => <li key={p._id}><Img src={p.images[0]?.url} /><span>{p.name}<small className="block">{p.sku}</small></span><b className={p.stock ? 'warn' : 'bad'}>{p.stock ? `${p.stock} left` : 'Out of stock'}</b></li>)}</ul> : <Empty title="Everything is well stocked" />}</section></div>
        <section className="panel"><h2>Latest orders</h2>{d.recent.length ? <div className="table-wrap"><table><tbody>{d.recent.map((o) => <tr key={o._id}><td><Link to={`/orders/${o.orderNumber}`}>{o.orderNumber}</Link></td><td>{o.address.fullName}</td><td>{date(o.createdAt, true)}</td><td>{money(o.amounts.total)}</td><td><Badge>{o.status}</Badge></td></tr>)}</tbody></table></div> : <Empty title="No orders yet" />}</section>
      </>; }}</Loaded>
    </Page>
  );
}
