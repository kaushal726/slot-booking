/* Two links per product: customers book on one, merchants sign in on the other. */
import { PiArrowSquareOutBold, PiCopyBold } from "react-icons/pi";
import { Card, ErrorCard, IconButton, LoadingCard, PageTitle, useToast } from "../../../ui/src/index.tsx";
import type { ProductInfo } from "../../shared/types.ts";
import { useApi } from "../api.ts";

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
  const products = useApi<ProductInfo[]>("/platform/products");
  return (
    <div className="page">
      <PageTitle title="Links" />
      {products.error ? <ErrorCard message={products.error} onRetry={products.reload} /> : !products.data ? <LoadingCard /> : products.data.map((product) => (
        <Card key={product.id} title={product.name}>
          <div className="stack">
            <LinkRow label="Customer" url={`${product.url}/book`} />
            <LinkRow label="Merchant" url={product.url} />
          </div>
        </Card>
      ))}
    </div>
  );
}
