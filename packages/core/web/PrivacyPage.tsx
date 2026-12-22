/* Public. Google asks for this page before it lets everyone sign in. Keep it true when what we store changes. */
import { Card, PageTitle } from "../../ui/src/index.tsx";
import { useBrand } from "./context.tsx";

const UPDATED = "22 December 2026";

export function PrivacyPage() {
  const { name } = useBrand();
  const sections: { title: string; points: string[] }[] = [
    { title: "If you book a slot", points: [
      "We store the name and mobile number you enter, and the slot you asked for.",
      "The venue you contact sees these, so it can confirm your booking and keep a record of bookings and payments. Other venues can't see them.",
      "Your message on WhatsApp is sent by you, from your own WhatsApp. WhatsApp's own privacy policy covers it.",
    ] },
    { title: "If you run or work at a venue", points: [
      "When you sign in with Google, we receive your name, email address and Google account ID. We use them only to sign you in and to show who did what in your venue. We never see your Google password, and we don't ask for your contacts, email or files.",
      "We store what you add about your venue: its details, prices, team, customers, bookings and payment records.",
    ] },
    { title: "Cookies and security checks", points: [
      "Signing in sets one cookie that keeps you signed in for up to 30 days. We use no advertising or tracking cookies.",
      "To stop abuse, we count requests using a scrambled form of your internet address and delete old counts regularly. Cloudflare Turnstile may check that a booking request comes from a person.",
    ] },
    { title: "Who else handles this data", points: [
      "The site and its database run on Cloudflare. Google handles sign-in.",
      "We don't sell your data or use it for advertising.",
    ] },
    { title: "Your choices", points: [
      "To see, correct or delete your booking details, ask the venue you booked with.",
      "Venue owners can download their data at any time from Plan and data. To close an account, contact the person who set it up for you.",
      "You can remove this app's access from your Google Account settings whenever you like.",
    ] },
  ];
  return (
    <main style={{ height: "100%", overflowY: "auto" }}>
      <div className="page">
        <PageTitle title="Privacy" />
        <Card><p>This page explains what {name} stores about you and why. Last updated {UPDATED}.</p></Card>
        {sections.map((section) => (
          <Card key={section.title} title={section.title}><div className="stack">{section.points.map((point) => <p key={point}>{point}</p>)}</div></Card>
        ))}
      </div>
    </main>
  );
}
