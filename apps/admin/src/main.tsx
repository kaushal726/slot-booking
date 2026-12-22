import { PiShieldCheckBold } from "react-icons/pi";
import "../../../packages/ui/src/styles.css";
import { startAdminApp } from "../../../packages/core/web/admin/AdminApp.tsx";
import "./theme.css";

startAdminApp({ name: "Slots Admin", tagline: "Every venue, plan and team member in one place.", signInHint: "Only for people who run this service.", icon: PiShieldCheckBold });
