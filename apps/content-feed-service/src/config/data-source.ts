import "reflect-metadata";
import * as path from "path";
import { DataSource } from "typeorm";

try {
  require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });
} catch {
  // Rely on environment variables already loaded in shell/container
}

export default new DataSource({
  type: "postgres",
  url: process.env.POSTGRES_URL,
  entities: [path.resolve(__dirname, "..") + "/**/*.entity{.ts,.js}"],
  migrations: [path.resolve(__dirname, "..") + "/migrations/*{.ts,.js}"],
});
