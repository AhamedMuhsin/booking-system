import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

// Same relative path works from src/ in development and dist/ in the Docker image
const specPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "../openapi.yaml");

export const openApiSpec = parse(fs.readFileSync(specPath, "utf8"));