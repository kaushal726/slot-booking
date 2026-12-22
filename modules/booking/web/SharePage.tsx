import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { PiArrowSquareOutBold, PiCopyBold, PiDownloadSimpleBold, PiWhatsappLogoBold } from "react-icons/pi";
import { Button, Card, PageTitle, useToast } from "../../../packages/ui/src/index.tsx";
import { useBrand, useShop } from "../../../packages/core/web/context.tsx";
import { whatsappLink } from "../../../packages/core/shared/format.ts";

const QR_SIZE = 720;

export function SharePage() {
  const { account } = useShop();
  const brand = useBrand();
  const toast = useToast();
  const [qr, setQr] = useState<string | null>(null);
  const link = `${location.origin}/v/${account.shop.slug}`;
  useEffect(() => { void QRCode.toDataURL(link, { width: QR_SIZE, margin: 2 }).then(setQr); }, [link]);
  const copy = () => navigator.clipboard.writeText(link).then(() => toast("Link copied"), () => toast("Couldn't copy. Press and hold the link to copy it.", "bad"));
  return (
    <div className="page">
      <PageTitle title="Your booking link" />
      <Card>
        <div className="stack">
          <p className="muted">Players open this link, see which slots are free, and send you a request on WhatsApp. They don't need an app or a login.</p>
          <p className="total strong wrap-text">{link}</p>
          <a className="btn btn--whatsapp btn--block" target="_blank" rel="noopener noreferrer" href={whatsappLink(null, `Book your ${brand.sport} slot at ${account.shop.name}. See free slots here: ${link}`)}><PiWhatsappLogoBold /> Share on WhatsApp</a>
          <div className="row"><Button className="grow" onClick={() => void copy()}><PiCopyBold /> Copy</Button><a className="btn grow" href={link} target="_blank" rel="noopener"><PiArrowSquareOutBold /> Open</a></div>
        </div>
      </Card>
      <Card title="QR for your venue">
        <div className="stack">
          {qr ? <img className="qr" src={qr} alt="QR code that opens your booking page" /> : <div className="skeleton" style={{ height: 240 }} />}
          <p className="muted small">Print it and put it at the gate or desk. Players scan it to see free slots.</p>
          {qr && <a className="btn" href={qr} download={`${account.shop.slug}-qr.png`}><PiDownloadSimpleBold /> Download QR</a>}
        </div>
      </Card>
    </div>
  );
}
