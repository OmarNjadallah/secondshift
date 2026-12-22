import fs from 'node:fs';
import path from 'node:path';

/** On Windows a virus scanner can hold a file for a moment, and then it cannot be replaced. */
export function replace(from, to) {
  for (let attempt = 0; ; attempt++) {
    try { fs.renameSync(from, to); return; } catch (e) {
      if (process.platform !== 'win32' || attempt === 9 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

export class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'state.json');
    this.state = { period: null, automations: {}, lastMined: 0 };
    try { Object.assign(this.state, JSON.parse(fs.readFileSync(this.file, 'utf8'))); } catch (e) {
      if (e.code !== 'ENOENT') throw new Error(`cannot read ${this.file}: ${e.message}`);
    }
  }

  path(...parts) { return path.join(this.dir, ...parts); }

  write(relative, content, mode = 0o600) {
    const file = this.path(relative);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, content, { mode });
    replace(temp, file);
    return file;
  }

  save() { this.write('state.json', `${JSON.stringify(this.state, null, 2)}\n`); }

  list() { return Object.values(this.state.automations); }

  find(name) {
    const found = this.list().find((a) => a.name === name);
    if (!found) throw new Error(`no automation called "${name}". See them with: secondshift list`);
    return found;
  }

  /** Only one process may change state at a time. Returns false when another holds the lock. */
  lock() {
    const file = this.path('lock');
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    for (let attempt = 0; attempt < 2; attempt++) {
      try { fs.writeFileSync(file, String(process.pid), { flag: 'wx' }); return true; } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        const pid = Number(fs.readFileSync(file, 'utf8'));
        try { process.kill(pid, 0); return false; } catch (err) {
          if (err.code === 'EPERM') return false;
          fs.rmSync(file, { force: true });
        }
      }
    }
    return false;
  }

  unlock() { fs.rmSync(this.path('lock'), { force: true }); }
}
