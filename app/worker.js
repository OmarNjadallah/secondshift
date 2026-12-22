// Runs the command line tool in a process of its own. Watching and reporting both block while they
// work, and must not freeze the window. The app sends "stop" as a message, because Windows cannot
// ask a process to end politely.

import { main } from '../src/cli.js';

const port = process.parentPort ?? process;
port.on('message', (event) => {
  if ((event.data ?? event) !== 'stop') return;
  // watch() saves what it is holding and exits when it sees this.
  if (process.listenerCount('SIGTERM')) process.emit('SIGTERM');
  else process.exit(0);
});

main(process.argv.slice(2)).then(
  (code) => process.exit(code ?? 0),
  (error) => {
    process.stderr.write(`${error.message}\n`, () => process.exit(1));
  },
);
