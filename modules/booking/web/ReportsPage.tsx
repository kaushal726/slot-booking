import { useState } from "react";
import { Card, Chips, ErrorCard, LoadingCard, PageTitle } from "../../../packages/ui/src/index.tsx";
import { useApi } from "../../../packages/core/web/api.ts";
import { useShop } from "../../../packages/core/web/context.tsx";
import { rupees } from "../../../packages/core/shared/format.ts";
import { addDays, formatDate, formatMinute, localDate } from "../../../packages/core/shared/time.ts";
import type { Report } from "../shared/types.ts";
import { BookingSheet } from "./BookingSheet.tsx";
import { BookingList } from "./RequestsPage.tsx";
import { useSetup } from "./shared.tsx";

const RANGES = [{ value: 1, label: "Today" }, { value: 7, label: "7 days" }, { value: 30, label: "30 days" }, { value: 90, label: "90 days" }];
const MAX_DAY_BARS = 31;

function Bars({ rows, format }: { rows: { key: string; label: string; value: number }[]; format: (value: number) => string }) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return <div className="bars">{rows.map((row) => <div key={row.key} className="bar nums"><span>{row.label}</span><div className="bar__track"><div className="bar__fill" style={{ width: `${Math.max(0, (row.value / max) * 100)}%` }} /></div><span>{format(row.value)}</span></div>)}</div>;
}

export function ReportsPage() {
  const { api: shopApi, account } = useShop();
  const [days, setDays] = useState(7);
  const [openId, setOpenId] = useState<string | null>(null);
  const setup = useSetup();
  const today = localDate(Date.now(), account.shop.timezone);
  const report = useApi<Report>(`${shopApi}/booking/reports?from=${addDays(today, 1 - days)}&to=${today}`);
  const data = report.data;
  return (
    <div className="page">
      <PageTitle title="Reports" />
      <Card><Chips label="Period" options={RANGES} value={days} onChange={setDays} /></Card>
      {report.error ? <ErrorCard message={report.error} onRetry={report.reload} /> : !data ? <LoadingCard lines={6} /> : (
        <>
          <div className="stats">
            <div className="card stat"><span className="muted small">Collected</span><strong className="nums">{rupees(data.collected.total)}</strong></div>
            <div className="card stat"><span className="muted small">Bookings</span><strong className="nums">{data.bookings}</strong></div>
            <div className="card stat"><span className="muted small">Time booked</span><strong className="nums">{data.openMinutes ? Math.round((data.bookedMinutes / data.openMinutes) * 100) : 0}%</strong></div>
            <div className="card stat"><span className="muted small">No-shows</span><strong className="nums">{data.noShows}</strong></div>
          </div>
          <Card title="How people paid"><Bars rows={[{ key: "upi", label: "UPI", value: data.collected.upi }, { key: "cash", label: "Cash", value: data.collected.cash }, { key: "card", label: "Card", value: data.collected.card }]} format={rupees} /></Card>
          {days > 1 && days <= MAX_DAY_BARS && <Card title="Collected each day"><Bars rows={data.byDay.toReversed().map((day) => ({ key: day.date, label: formatDate(day.date, { day: "numeric", month: "short" }), value: day.paise }))} format={rupees} /></Card>}
          <Card title="Busiest hours">{data.byHour.length ? <Bars rows={data.byHour.map((row) => ({ key: String(row.hour), label: formatMinute(row.hour * 60), value: row.minutes }))} format={(minutes) => `${Math.round(minutes / 6) / 10} hr`} /> : <p className="muted">No bookings in this period.</p>}</Card>
          <Card flush={data.dues.length > 0} title="Money still to collect">{data.dues.length ? <BookingList bookings={data.dues} timezone={account.shop.timezone} onOpen={setOpenId} /> : <p className="muted">Everyone who has played has paid.</p>}</Card>
        </>
      )}
      {openId && setup.data && <BookingSheet key={openId} id={openId} setup={setup.data} onClose={() => setOpenId(null)} onChanged={() => void report.reload()} />}
    </div>
  );
}
