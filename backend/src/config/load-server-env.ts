// Imported first by the server and the workers, before ./env reads process.env: fills unset values from backend/.env.
// The notice goes to stderr so a worker's printed result (stdout) stays clean; it names the keys, never the values.
import { applyEnvFile, findServerEnvFile } from './server-env-file';

const file = findServerEnvFile();
const filled = applyEnvFile(process.env, file);
if (filled.length) console.error(`[env] ${filled.length} values from ${file} (set variables win): ${filled.join(', ')}`);
