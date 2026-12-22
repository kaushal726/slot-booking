/* Every address the business uses, in one place: where owners sign in, and the page each venue's players open. */
import { PiArrowSquareOutBold, PiCopyBold } from "react-icons/pi";
import { Card, ErrorCard, IconButton, LoadingCard, PageTitle, useToast } from "../../../ui/src/index.tsx";
import type { PlatformShop, ProductInfo } from "../../shared/types.ts";
import { useApi } from "../api.ts";

export const customerUrl = (product: ProductInfo, shop: PlatformShop) => `${product.url}/v/${shop.slug}`;

export function LinkRow({ label, url }: { label: string; url: string }) {
  const toast = useToast();
  const copy = () => navigator.clipboard.writeText(url).then(() => toast("Link copied"), () => toast("Couldn't copy. Press and hold the link to copy it.", "bad"));
  return (
    <div className="row">
      <p className="grow wrap-text"><span className="strong">{label}</span><br /><span className="muted small">{url.replace("https://", "")}</span></p>
      <IconButton label={`Copy link: ${label}`} onClick={() => void copy()}><PiCopyBold /></IconButton>
      <a className="btn btn--icon" href={url} target="_blank" rel="noreferrer" aria-label={`Open: ${label}`} title="Open"><PiArrowSquareOutBold /></a>
    </div>
  );
}

export function LinksPage() {
  const shops = useApi<PlatformShop[]>("/platform/shops");
  const products = useApi<ProductInfo[]>("/platform/products");
  const error = shops.error ?? products.error;
  return (
    <div className="page">
      <PageTitle title="Links" />
      {error ? <ErrorCard message={error} onRetry={() => { void shops.reload(); void products.reload(); }} />
        : !shops.data || !products.data ? <LoadingCard />
        : products.data.map((product) => {
          const venues = shops.data?.filter((shop) => shop.product === product.id) ?? [];
          return (
            <Card key={product.id} title={product.name}>
              <div className="stack">
                <LinkRow label="Owner and staff sign-in" url={product.url} />
                {venues.map((shop) => <LinkRow key={shop.id} label={`${shop.name}: customer booking page`} url={customerUrl(product, shop)} />)}
                {venues.length === 0 && <p className="hint">Each venue you add gets its own customer booking page, listed here.</p>}
              </div>
            </Card>
          );
        })}
    </div>
  );
}
