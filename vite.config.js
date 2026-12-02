
import { defineConfig } from "vite";
import { resolve } from "node:path";
import { readdirSync } from "node:fs";

const paginasDir = resolve(__dirname, "src/pages");

const paginas = Object.fromEntries(
  readdirSync(paginasDir)
    .filter((ficheiro) => ficheiro.endsWith(".html"))
    .map((ficheiro) => [
      ficheiro.replace(".html", ""),
      resolve(paginasDir, ficheiro)
    ])
);

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        ...paginas
      }
    }
  }
});
