import crypto from 'node:crypto';

/** 内存级导出任务与 SSE 订阅中心 */
class JobManager {
  constructor() {
    this.jobs = new Map();
    this.listeners = new Map();
  }

  createJob(type, meta = {}) {
    const id = crypto.randomBytes(6).toString('hex');
    const job = {
      id,
      type,
      status: 'running', // running | done | error
      progress: 0,
      message: '任务已创建，准备就绪...',
      meta,
      result: null,
      error: null,
      createdAt: Date.now(),
    };
    this.jobs.set(id, job);
    return job;
  }

  updateJob(id, patch) {
    const job = this.jobs.get(id);
    if (!job) return null;
    Object.assign(job, patch);
    this.emit(id, job);
    return job;
  }

  getJob(id) {
    return this.jobs.get(id) || null;
  }

  subscribe(id, res) {
    if (!this.listeners.has(id)) {
      this.listeners.set(id, new Set());
    }
    this.listeners.get(id).add(res);
    const existing = this.jobs.get(id);
    if (existing) {
      res.write(`data: ${JSON.stringify(existing)}\n\n`);
    }
  }

  unsubscribe(id, res) {
    const set = this.listeners.get(id);
    if (set) {
      set.delete(res);
      if (set.size === 0) this.listeners.delete(id);
    }
  }

  emit(id, payload) {
    const set = this.listeners.get(id);
    if (!set) return;
    const msg = `data: ${JSON.stringify(payload)}\n\n`;
    for (const res of set) {
      try {
        res.write(msg);
      } catch {
        // 忽略已断开的连接
      }
    }
  }
}

export const jobManager = new JobManager();
