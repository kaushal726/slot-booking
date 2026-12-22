import { useState } from "react";
import { Link } from "react-router";
import { PiChatCircleDotsDuotone } from "react-icons/pi";
import { Card, EmptyState, ErrorCard, LoadingCard, PageTitle } from "../../../packages/ui/src/index.tsx";
import { useApi } from "../../../packages/core/web/api.ts";
import { useShop } from "../../../packages/core/web/context.tsx";
import { formatDate } from "../../../packages/core/shared/time.ts";
import type { Booking } from "../shared/types.ts";
import { BookingSheet } from "./BookingSheet.tsx";
import { BookingBadge, REFRESH_MS, timeRange, useSetup } from "./shared.tsx";

export function RequestCount() {
  const requests = useApi<Booking[]>(`${useShop().api}/booking/requests`, REFRESH_MS);
  const waiting = requests.data?.filter((item) => item.status === "held").length ?? 0;
  return waiting ? <span className="tab__count" aria-label={`${waiting} waiting`}>{waiting}</span> : null;
}

export function BookingList({ bookings, timezone, onOpen }: { bookings: Booking[]; timezone: string; onOpen: (id: string) => void }) {
  return (
    <ul className="list">
      {bookings.map((booking) => (
        <li key={booking.id}>
          <button type="button" className="list__item" onClick={() => onOpen(booking.id)}>
            <span className="grow"><span className="strong wrap-text">{booking.name}</span><br /><span className="small">{formatDate(booking.businessDate)}, {timeRange(booking, timezone)}</span><br /><span className="muted small">{booking.resourceName}</span></span>
            <BookingBadge booking={booking} />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function RequestsPage() {
  const { api: shopApi, account, allowed, base } = useShop();
  const requests = useApi<Booking[]>(`${shopApi}/booking/requests`, REFRESH_MS);
  const setup = useSetup();
  const [openId, setOpenId] = useState<string | null>(null);
  const waiting = requests.data?.filter((item) => item.status === "held") ?? [];
  const ended = requests.data?.filter((item) => item.status === "expired") ?? [];
  const list = (bookings: Booking[]) => <BookingList bookings={bookings} timezone={account.shop.timezone} onOpen={setOpenId} />;
  return (
    <div className="page">
      <PageTitle title="Requests" />
      {requests.error && !requests.data ? <ErrorCard message={requests.error} onRetry={requests.reload} /> : !requests.data ? <LoadingCard /> : requests.data.length === 0 ? (
        <Card><EmptyState icon={<PiChatCircleDotsDuotone />} title="No requests right now" text="When a player asks for a slot from your booking link, it shows up here.">{allowed("setup.manage") && <Link className="btn btn--primary" to={`${base}/share`}>Share your link</Link>}</EmptyState></Card>
      ) : (
        <>
          {waiting.length > 0 && <Card flush title="Waiting for you">{list(waiting)}</Card>}
          {ended.length > 0 && <Card flush title="Hold ended, not confirmed">{list(ended)}</Card>}
        </>
      )}
      {openId && setup.data && <BookingSheet key={openId} id={openId} setup={setup.data} onClose={() => setOpenId(null)} onChanged={() => void requests.reload()} />}
    </div>
  );
}
