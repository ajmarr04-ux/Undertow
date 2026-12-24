import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';

const runOne = <T>(file: string, data: unknown): Promise<T> =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL(file, import.meta.url), {
      workerData: data,
      execArgv: ['--import', 'tsx'],
    });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) =>
      reject(new Error(`${file} on ${JSON.stringify(data)} stopped with code ${code}`)),
    );
  });

/**
 * Runs `file`, next to this one, once for each of `jobs`, in a thread of its own, and returns what
 * each posts, in the order of `jobs`. There are never more threads at once than the machine has
 * cores. That only holds if nothing runs beside them, so list a test that uses this under
 * `WHOLE_MACHINE` in vitest.config.ts.
 */
export async function inThreads<T>(file: string, jobs: readonly unknown[]): Promise<T[]> {
  const results: T[] = [];
  let next = 0;
  const takeJobs = async (): Promise<void> => {
    while (next < jobs.length) {
      const k = next++;
      results[k] = await runOne<T>(file, jobs[k]);
    }
  };
  await Promise.all(Array.from({ length: availableParallelism() }, takeJobs));
  return results;
}
