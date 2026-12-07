import { Router } from "express";
// Single router shared by the products-*.ts route modules. Each module
// registers its routes on it when imported; products.ts fixes the order.
export const productsRouter = Router();
