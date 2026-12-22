import { bookingModule } from "../../modules/booking/server/index.ts";
import { createAdminApi, createWorker } from "../../packages/core/server/app.ts";
import { PRODUCTS } from "./products.ts";

export default createWorker(createAdminApi({ products: PRODUCTS, modules: [bookingModule] }));
