import { PiSoccerBallBold } from "react-icons/pi";
import "../../../packages/ui/src/styles.css";
import { bookingWeb } from "../../../modules/booking/web/index.tsx";
import { startApp } from "../../../packages/core/web/App.tsx";
import "./theme.css";

startApp({
  name: "Turf Slots",
  tagline: "Your grounds, bookings and payments in one place.",
  sport: "turf",
  place: { one: "Turf", many: "Turfs", example: "Main turf" },
  canSplit: true,
  icon: PiSoccerBallBold,
}, bookingWeb);
