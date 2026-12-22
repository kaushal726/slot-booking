import type { CsvRow } from "../../../packages/core/server/csv.ts";
import type { ServerModule } from "../../../packages/core/server/module.ts";
import { formatMinute, toBusinessMinute } from "../../../packages/core/shared/time.ts";
import { BOOKING_COLUMNS, BOOKING_FROM, type BookingRow } from "./bookings.ts";
import { publicBookingRoutes } from "./publicRoutes.ts";
import { bookingRoutes } from "./routes.ts";
import { createSettings } from "./setup.ts";

export const bookingModule: ServerModule = {
  name: "booking",
  routes: bookingRoutes,
  publicRoutes: publicBookingRoutes,
  setUpShop: createSettings,
  exports: {
    bookings: async (tenant, timezone) => {
      const rows = await tenant.all<BookingRow>(`SELECT ${BOOKING_COLUMNS} ${BOOKING_FROM} WHERE b.shop_id = ?1 ORDER BY b.start_at`);
      const time = (ms: number, date: string) => formatMinute(toBusinessMinute(ms, date, timezone));
      return rows.map((row): CsvRow => ({
        Date: row.businessDate, From: time(row.startAt, row.businessDate), To: time(row.endAt, row.businessDate), Place: row.resourceName, Type: row.kind, Status: row.status,
        Name: row.name, Phone: row.phone, Price: row.pricePaise / 100, Received: row.paidPaise / 100, Note: row.note, Reference: row.id,
      }));
    },
  },
};
