import { bookingModule } from "../../modules/booking/server/index.ts";
import { createApi, createWorker } from "../../packages/core/server/app.ts";

export default createWorker(createApi({ product: "badminton", modules: [bookingModule] }));
