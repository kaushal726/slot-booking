import type { Booking } from "../shared/types.ts";
import type { BookingRow } from "./bookings.ts";

/** A request whose hold has run out is shown as expired even before the row is updated. */
export function toBooking(row: BookingRow, now: number): Booking {
  const { customerId: _customerId, priceLines: _priceLines, ...booking } = row;
  return booking.status === "held" && (booking.holdExpiresAt ?? 0) <= now ? { ...booking, status: "expired" } : booking;
}
