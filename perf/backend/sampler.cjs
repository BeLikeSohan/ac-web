// Preloaded into the backend (`node -r ./sampler.cjs dist/main`). Every 250 ms it appends one
// JSON line with CPU %, memory and event-loop delay of THIS process to $PERF_SAMPLE_FILE.
const fs = require('node:fs');
const { monitorEventLoopDelay } = require('node:perf_hooks');

const file = process.env.PERF_SAMPLE_FILE;
if (file) {
  const INTERVAL = 250;
  const eld = monitorEventLoopDelay({ resolution: 10 });
  eld.enable();
  let lastCpu = process.cpuUsage();
  let lastT = process.hrtime.bigint();
  const fd = fs.openSync(file, 'a');

  const timer = setInterval(() => {
    const now = process.hrtime.bigint();
    const cpu = process.cpuUsage(lastCpu);
    const wallUs = Number(now - lastT) / 1000;
    lastCpu = process.cpuUsage();
    lastT = now;
    const m = process.memoryUsage();
    const line = {
      t: Date.now(),
      // % of one core (can exceed 100 when libuv threads, e.g. bcrypt, are busy)
      cpu: ((cpu.user + cpu.system) / wallUs) * 100,
      cpuUser: (cpu.user / wallUs) * 100,
      rss: m.rss,
      heapUsed: m.heapUsed,
      heapTotal: m.heapTotal,
      external: m.external,
      eldP50: eld.percentile(50) / 1e6,
      eldP99: eld.percentile(99) / 1e6,
      eldMax: eld.max / 1e6,
    };
    eld.reset();
    fs.writeSync(fd, JSON.stringify(line) + '\n');
  }, INTERVAL);
  timer.unref();
}
