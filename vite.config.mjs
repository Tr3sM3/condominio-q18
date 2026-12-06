
import { defineConfig } from "vite";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readdirSync } from "node:fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const paginasDir = resolve(__dirname, "src/pages");

const paginas = Object.fromEntries(
    readdirSync(paginasDir)
        .filter((ficheiro) => ficheiro.endsWith(".html"))
        .map((ficheiro) => [
            ficheiro.replace(/\.html$/, ""),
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
