import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');

const { getDefineInstructions } = require(path.join(root, 'lib', 'instructions.js'));
const { getDefaultMode, getProjectRoot, readMode, setMode } = require(path.join(root, 'lib', 'config.js'));
const { getPersistentMap } = require(path.join(root, 'lib', 'repomap.js'));

export default async function definePlugin({ directory }) {
  const projectRoot = getProjectRoot({ cwd: directory });
  return {
    'experimental.chat.system.transform': async (_input, output) => {
      const mode = readMode('opencode', projectRoot) || getDefaultMode();
      if (mode === 'off') return;
      setMode(mode, 'opencode', projectRoot);
      const map = getPersistentMap(projectRoot, { budget: 1500 });
      output.system.push(map ? `${getDefineInstructions(mode)}\n\n${map}` : getDefineInstructions(mode));
    },
  };
}
