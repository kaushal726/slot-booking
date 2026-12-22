import { PiRacquetBold } from "react-icons/pi";
import "../../../packages/ui/src/styles.css";
import { bookingWeb } from "../../../modules/booking/web/index.tsx";
import { startApp } from "../../../packages/core/web/App.tsx";

startApp({
  name: "Badminton Slots",
  tagline: "Your courts, bookings and payments in one place.",
  sport: "badminton",
  place: { one: "Court", many: "Courts", example: "Court 1" },
  canSplit: false,
  icon: PiRacquetBold,
}, bookingWeb);
