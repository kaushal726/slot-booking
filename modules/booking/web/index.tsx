import { PiCalendarDotsBold, PiChartBarBold, PiChatCircleDotsBold, PiGearSixBold, PiShareNetworkBold, PiUsersBold } from "react-icons/pi";
import type { WebModule } from "../../../packages/core/web/context.tsx";
import "./booking.css";
import { CalendarPage } from "./CalendarPage.tsx";
import { CustomerPage, CustomersPage } from "./CustomersPage.tsx";
import { ReportsPage } from "./ReportsPage.tsx";
import { RequestCount, RequestsPage } from "./RequestsPage.tsx";
import { RequestStatusPage } from "./RequestStatusPage.tsx";
import { SetupPage } from "./SetupPage.tsx";
import { SharePage } from "./SharePage.tsx";
import { VenueListPage } from "./VenueListPage.tsx";
import { VenuePage } from "./VenuePage.tsx";

export const bookingWeb: WebModule = {
  tabs: [
    { path: "calendar", label: "Calendar", icon: PiCalendarDotsBold, permission: "bookings.view" },
    { path: "requests", label: "Requests", icon: PiChatCircleDotsBold, permission: "bookings.view", Count: RequestCount },
    { path: "customers", label: "Customers", icon: PiUsersBold, permission: "customers.view" },
  ],
  more: [
    { path: "share", label: "Booking link", icon: PiShareNetworkBold, permission: "bookings.view" },
    { path: "reports", label: "Reports", icon: PiChartBarBold, permission: "reports.view" },
    { path: "setup", label: "Venue setup", icon: PiGearSixBold, permission: "setup.manage" },
  ],
  setUpPath: "setup",
  routes: [
    { path: "calendar", permission: "bookings.view", element: <CalendarPage /> },
    { path: "requests", permission: "bookings.view", element: <RequestsPage /> },
    { path: "customers", permission: "customers.view", element: <CustomersPage /> },
    { path: "customers/:customerId", permission: "customers.view", element: <CustomerPage /> },
    { path: "share", permission: "bookings.view", element: <SharePage /> },
    { path: "reports", permission: "reports.view", element: <ReportsPage /> },
    { path: "setup", permission: "setup.manage", element: <SetupPage /> },
  ],
  publicRoutes: [
    { path: "book", element: <VenueListPage /> },
    { path: "v/:slug", element: <VenuePage /> },
    { path: "r/:token", element: <RequestStatusPage /> },
  ],
};
