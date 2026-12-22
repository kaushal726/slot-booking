import { PiSoccerBallBold } from "react-icons/pi";
import "../../../packages/ui/src/styles.css";
import { bookingWeb } from "../../../modules/booking/web/index.tsx";
import { startApp } from "../../../packages/core/web/App.tsx";
import "./theme.css";

startApp({
  name: "Turf Slots",
  tagline: "Your grounds, bookings and payments in one place.",
  signInHint: "For venue owners and staff. To book a slot, open the link your venue shared with you.",
  sport: "turf",
  place: { one: "Turf", many: "Turfs", example: "Main turf" },
  canSplit: true,
  icon: PiSoccerBallBold,
}, bookingWeb);
