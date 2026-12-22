import type { PaymentEntry } from "../../../packages/core/shared/types.ts";
import type { BookingStatus, DayHours, PriceLine, PriceRule } from "./rules.ts";

export interface Resource { id: string; name: string; ratePaise: number; active: boolean; spaceIds: string[] }
export interface Setup {
  slotMinutes: number; holdMinutes: number; daysAhead: number; publicEnabled: boolean;
  hours: DayHours[]; priceRules: PriceRule[]; resources: Resource[];
}
export interface Booking {
  id: string; resourceId: string; resourceName: string; kind: "booking" | "block"; status: BookingStatus; source: "staff" | "public"; seriesId: string | null;
  name: string; phone: string; note: string; businessDate: string; startAt: number; endAt: number;
  pricePaise: number; paidPaise: number; holdExpiresAt: number | null; version: number; createdAt: number;
}
export interface BookingDetail extends Booking { priceLines: PriceLine[]; payments: PaymentEntry[] }
export interface DayView { date: string; bookings: Booking[] }
export interface SeriesPreview { dates: { date: string; free: boolean }[]; pricePaise: number }
export interface CustomerDetail { id: string; name: string; phone: string; duePaise: number; bookings: Booking[] }
export interface Report {
  collected: { cash: number; upi: number; card: number; total: number };
  byDay: { date: string; paise: number }[];
  bookings: number; noShows: number; bookedMinutes: number; openMinutes: number;
  byHour: { hour: number; minutes: number }[];
  dues: Booking[];
}
export interface PublicVenue {
  name: string; phone: string; address: string; about: string; timezone: string; today: string; daysAhead: number; slotMinutes: number; accepting: boolean;
  resources: { id: string; name: string }[];
}
export interface PublicSlot { start: number; free: boolean; pricePaise: number }
export interface PublicDay { date: string; resources: { id: string; slots: PublicSlot[] }[] }
export interface PublicRequest {
  venue: { name: string; slug: string; phone: string; address: string }; resourceName: string; name: string; date: string; start: number; end: number;
  pricePaise: number; status: BookingStatus; holdExpiresAt: number | null;
}
