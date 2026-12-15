// Starts an isolated backend (fresh data dir) serving the built SPA for E2E tests.
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, ".data");
rmSync(dataDir, { recursive: true, force: true });
const backend = join(here, "..", "..", "backend");
const py = join(backend, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const child = spawn(py, ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8765"], {
  cwd: backend,
  stdio: "inherit",
  env: { ...process.env, TOEIC_LAB_DATA_DIR: dataDir, TOEIC_LAB_PORT: "8765" },
});
const stop = () => child.kill();
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("exit", stop);
child.on("exit", (code) => process.exit(code ?? 0));
