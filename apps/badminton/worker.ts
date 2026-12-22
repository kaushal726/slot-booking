import { bookingModule } from "../../modules/booking/server/index.ts";
import { createWorker } from "../../packages/core/server/app.ts";

export default createWorker({ product: "badminton", modules: [bookingModule] });
