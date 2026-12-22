import { useDeferredValue, useState } from "react";
import { Link, useParams } from "react-router";
import { PiCaretRightBold, PiUsersDuotone } from "react-icons/pi";
import { Badge, Card, EmptyState, ErrorCard, Field, LoadingCard, PageTitle } from "../../../packages/ui/src/index.tsx";
import { useApi } from "../../../packages/core/web/api.ts";
import { useShop } from "../../../packages/core/web/context.tsx";
import { displayPhone, rupees } from "../../../packages/core/shared/format.ts";
import type { Customer } from "../../../packages/core/shared/types.ts";
import type { CustomerDetail } from "../shared/types.ts";
import { BookingSheet } from "./BookingSheet.tsx";
import { BookingList } from "./RequestsPage.tsx";
import { ContactButtons, useSetup } from "./shared.tsx";

export function CustomersPage() {
  const { api: shopApi, base } = useShop();
  const [search, setSearch] = useState("");
  const query = useDeferredValue(search);
  const customers = useApi<Customer[]>(`${shopApi}/customers?q=${encodeURIComponent(query)}`);
  return (
    <div className="page">
      <PageTitle title="Customers" />
      <Card><Field label="Search by name or number"><input className="input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></Field></Card>
      {customers.error ? <ErrorCard message={customers.error} onRetry={customers.reload} /> : !customers.data ? <LoadingCard /> : customers.data.length === 0 ? (
        <Card><EmptyState icon={<PiUsersDuotone />} title={search ? "No match" : "No customers yet"} text={search ? "Try another name or number." : "Everyone you book is saved here with their history."} /></Card>
      ) : (
        <Card flush title={search ? "Matches" : "Newest first"}>
          <ul className="list">{customers.data.map((customer) => (
            <li key={customer.id}><Link className="list__item" to={`${base}/customers/${customer.id}`}><span className="grow"><span className="strong wrap-text">{customer.name}</span><br /><span className="muted small nums">{displayPhone(customer.phone)}</span></span><PiCaretRightBold aria-hidden /></Link></li>
          ))}</ul>
        </Card>
      )}
    </div>
  );
}

export function CustomerPage() {
  const { customerId } = useParams();
  const { api: shopApi, account } = useShop();
  const customer = useApi<CustomerDetail>(`${shopApi}/booking/customers/${customerId}`);
  const setup = useSetup();
  const [openId, setOpenId] = useState<string | null>(null);
  if (!customer.data) return <div className="page">{customer.error ? <ErrorCard message={customer.error} onRetry={customer.reload} /> : <LoadingCard />}</div>;
  const { name, phone, duePaise, bookings } = customer.data;
  return (
    <div className="page">
      <PageTitle title={name}>{duePaise > 0 ? <Badge tone="accent">{rupees(duePaise)} due now</Badge> : <Badge tone="good">Nothing due</Badge>}</PageTitle>
      <Card><div className="stack"><p className="strong nums">{displayPhone(phone)}</p><ContactButtons phone={phone} message={duePaise > 0 ? `Hi ${name}, ${rupees(duePaise)} is pending at ${account.shop.name}. Please pay when you can. Thank you!` : `Hi ${name}, this is ${account.shop.name}.`} /></div></Card>
      <Card flush title="Bookings"><BookingList bookings={bookings} timezone={account.shop.timezone} onOpen={setOpenId} /></Card>
      {openId && setup.data && <BookingSheet key={openId} id={openId} setup={setup.data} onClose={() => setOpenId(null)} onChanged={() => void customer.reload()} />}
    </div>
  );
}
