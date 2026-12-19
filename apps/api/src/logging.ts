import { createReporter } from '@triflarejs/libconsole';

// Server mode emits one timestamped, plain-text line per event to stdout (or
// stderr for warnings and errors). The process-wide reporter is shared so logs
// stay in a single format across the API and its jobs.
export const reporter = createReporter({ mode: 'server', color: false, columns: 1_000_000 });
export const log = reporter.log;
