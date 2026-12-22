import { Link, useParams } from "react-router";
import { PiCheckCircleDuotone, PiClockCountdownDuotone, PiWhatsappLogoBold, PiXCircleDuotone } from "react-icons/pi";
import { EmptyState, ErrorCard, LoadingCard } from "../../../packages/ui/src/index.tsx";
import { useApi } from "../../../packages/core/web/api.ts";
import { useBrand } from "../../../packages/core/web/context.tsx";
import { rupees, whatsappLink } from "../../../packages/core/shared/format.ts";
import { formatDate, formatMinute } from "../../../packages/core/shared/time.ts";
import type { PublicRequest } from "../shared/types.ts";

const STATUS_REFRESH_MS = 15_000;
const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

export function RequestStatusPage() {
  const { token = "" } = useParams();
  const brand = useBrand();
  const request = useApi<PublicRequest>(`/public/booking/requests/${encodeURIComponent(token)}`, STATUS_REFRESH_MS);
  if (!request.data) return <main className="center">{request.error ? <ErrorCard message={request.error} onRetry={request.reload} /> : <LoadingCard />}</main>;
  const { venue, resourceName, name, date, start, end, pricePaise, status, holdExpiresAt } = request.data;
  const time = `${formatMinute(start)} – ${formatMinute(end)}`;
  const waiting = status === "held";
  const confirmed = status === "confirmed" || status === "no_show";
  const message = `Hi ${venue.name}, I'd like to book this ${brand.sport} slot:\n${resourceName}\n${formatDate(date)}, ${time}\n${rupees(pricePaise)}\nName: ${name}\nPlease confirm.`;
  const head = waiting
    ? { icon: <PiClockCountdownDuotone />, title: "One last step", text: `Send this on WhatsApp so the venue can confirm. The slot is held for you until ${clock(holdExpiresAt ?? 0)}.` }
    : confirmed ? { icon: <PiCheckCircleDuotone />, title: "Your slot is confirmed", text: "See you there. Please reach a few minutes early." }
      : status === "expired" ? { icon: <PiClockCountdownDuotone />, title: "The hold has ended", text: "The slot may still be free. Message the venue, or pick a slot again." }
        : { icon: <PiXCircleDuotone />, title: "This request was cancelled", text: "Please pick another slot or message the venue." };
  return (
    <main className="center">
      <div className="card">
        <EmptyState icon={head.icon} title={head.title} text={head.text} />
        <div className="card__body stack" style={{ paddingTop: 0 }}>
          <dl className="facts"><dt>Venue</dt><dd>{venue.name}</dd><dt>Place</dt><dd>{resourceName}</dd><dt>Date</dt><dd>{formatDate(date, { weekday: "long", day: "numeric", month: "long" })}</dd><dt>Time</dt><dd>{time}</dd><dt>Price</dt><dd>{rupees(pricePaise)}</dd></dl>
          <a className="btn btn--whatsapp btn--block" href={whatsappLink(venue.phone, confirmed ? `Hi ${venue.name}, about my booking on ${formatDate(date)}, ${time}:` : message)} target="_blank" rel="noopener noreferrer"><PiWhatsappLogoBold /> {waiting ? "Send on WhatsApp" : "Message the venue"}</a>
          <Link className="btn btn--block" to={`/v/${venue.slug}`}>See all slots</Link>
          <p className="hint">Keep this page open or save its link. It updates when the venue confirms.</p>
        </div>
      </div>
    </main>
  );
}
