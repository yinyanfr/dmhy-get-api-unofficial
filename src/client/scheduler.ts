import { abortError, DMHYError } from '../errors.js';

interface Task {
  execute: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
  signal: AbortSignal;
  abort: () => void;
}

/** Only has a timer while there is queued work. All limits are instance-local. */
export class Scheduler {
  private queue: Task[] = [];
  private active = 0;
  private nextStart = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private closed = false;

  constructor(
    private concurrency: number,
    private interval: number,
    private capacity: number,
    private now: () => number,
  ) {}

  run<T>(execute: () => Promise<T>, signal: AbortSignal): Promise<T> {
    if (this.closed) return Promise.reject(new DMHYError('CLOSED', '客户端已关闭'));
    if (signal.aborted) return Promise.reject(abortError());
    const canStart = this.active < this.concurrency && this.now() >= this.nextStart;
    if (!canStart && this.queue.length >= this.capacity) {
      return Promise.reject(new DMHYError('OVERLOADED', '上游请求队列已满', 2000));
    }
    return new Promise<T>((resolve, reject) => {
      const task: Task = {
        execute,
        resolve: (value) => resolve(value as T),
        reject,
        signal,
        abort: () => {
          const index = this.queue.indexOf(task);
          if (index >= 0) {
            this.queue.splice(index, 1);
            signal.removeEventListener('abort', task.abort);
            reject(abortError());
            this.pump();
          }
        },
      };
      signal.addEventListener('abort', task.abort, { once: true });
      this.queue.push(task);
      this.pump();
    });
  }

  private pump(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (this.closed || !this.queue.length || this.active >= this.concurrency) return;
    const delay = this.nextStart - this.now();
    if (delay > 0) {
      this.timer = setTimeout(() => this.pump(), delay);
      return;
    }
    const task = this.queue.shift()!;
    task.signal.removeEventListener('abort', task.abort);
    if (task.signal.aborted) {
      task.reject(abortError());
      this.pump();
      return;
    }
    this.active++;
    this.nextStart = this.now() + this.interval;
    void task
      .execute()
      .then(task.resolve, task.reject)
      .finally(() => {
        this.active--;
        this.pump();
      });
    this.pump();
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    for (const task of this.queue.splice(0)) {
      task.signal.removeEventListener('abort', task.abort);
      task.reject(new DMHYError('CLOSED', '客户端已关闭'));
    }
  }
}
