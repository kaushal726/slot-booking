/* The one link for customers: pick a venue, then see its slots. No sign-in. */
import { useState } from "react";
import { Link } from "react-router";
import { PiCaretRightBold, PiStorefrontDuotone } from "react-icons/pi";
import { Card, EmptyState, ErrorCard, Field, LoadingCard } from "../../../packages/ui/src/index.tsx";
import { useApi } from "../../../packages/core/web/api.ts";
import { useBrand } from "../../../packages/core/web/context.tsx";
import type { VenueListing } from "../../../packages/core/shared/types.ts";

const SEARCH_FROM = 6;

export function VenueListPage() {
  const brand = useBrand();
  const venues = useApi<VenueListing[]>("/public/booking/venues");
  const [search, setSearch] = useState("");
  const words = search.trim().toLowerCase();
  const shown = venues.data?.filter((venue) => `${venue.name} ${venue.address}`.toLowerCase().includes(words)) ?? [];
  return (
    <div className="venue">
      <main className="page">
        <header className="card card__body stack">
          <div className="row"><span className="brandmark" aria-hidden><brand.icon /></span><div className="grow"><h1 className="wrap-text">Book a {brand.sport} slot</h1><p className="muted small">Pick a venue to see its free slots.</p></div></div>
          {(venues.data?.length ?? 0) >= SEARCH_FROM && <Field label="Search by name or area"><input className="input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></Field>}
        </header>
        {venues.error && !venues.data ? <ErrorCard message={venues.error} onRetry={venues.reload} /> : !venues.data ? <LoadingCard /> : shown.length === 0 ? (
          <Card><EmptyState icon={<PiStorefrontDuotone />} title={words ? "No venue matches" : "No venues yet"} text={words ? "Try another name or area." : "Please check back soon."} /></Card>
        ) : (
          <Card flush title={`${shown.length} ${shown.length === 1 ? "venue" : "venues"}`}>
            <ul className="list">{shown.map((venue) => (
              <li key={venue.slug}><Link className="list__item" to={`/v/${venue.slug}`}><span className="grow wrap-text"><span className="strong">{venue.name}</span>{venue.address && <><br /><span className="muted small">{venue.address}</span></>}</span><PiCaretRightBold aria-hidden /></Link></li>
            ))}</ul>
          </Card>
        )}
      </main>
    </div>
  );
}
