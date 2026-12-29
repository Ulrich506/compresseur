import { randomUUID } from 'node:crypto';
import type { ArchiveInfo, SourceAnalysis } from '../../../shared/contracts';
import { CHANNELS } from '../../preload/api.types';
import { ArchiveProcessManager, type WorkerRun } from '../archive-process-manager';
import type { Services } from '../services';
import { asId, asPassword, asPath, asPathList, parseCompressionRequest, parseExtractionRequest } from '../validation';
import type { Handle } from './register';

export function registerArchiveHandlers(handle: Handle, { processes, settings, jobs }: Services): void {
  let inspection: WorkerRun | null = null;

  handle(CHANNELS.analyzeSources, async (paths) => {
    const event = await ArchiveProcessManager.unwrap(
      processes.run({
        jobId: randomUUID(),
        operation: 'analyze_sources',
        request: { sourcePaths: asPathList(paths, 'paths') },
        tempDirectory: settings.get().tempDirectoryPath,
      })
    );
    return event.analysis as SourceAnalysis;
  });

  handle(CHANNELS.inspectArchive, async (target, password) => {
    const request = {
      archivePath: asPath(target, 'path'),
      password: asPassword(password),
      limits: settings.get().securityLimits,
    };
    inspection?.cancel();
    const run = processes.run({
      jobId: randomUUID(),
      operation: 'inspect',
      request,
      tempDirectory: settings.get().tempDirectoryPath,
    });
    inspection = run;
    try {
      return (await ArchiveProcessManager.unwrap(run)).archive as ArchiveInfo;
    } finally {
      if (inspection === run) inspection = null;
    }
  });

  handle(CHANNELS.cancelInspection, () => inspection?.cancel());
  handle(CHANNELS.startCompression, (request) => jobs.startCompression(parseCompressionRequest(request)));
  handle(CHANNELS.startExtraction, (request) => jobs.startExtraction(parseExtractionRequest(request)));
  handle(CHANNELS.cancelJob, (id) => jobs.cancel(asId(id)));
  handle(CHANNELS.retryJob, (id, password) => jobs.retry(asId(id), asPassword(password)));
  handle(CHANNELS.getJob, (id) => jobs.get(asId(id)));
  handle(CHANNELS.getJobs, () => jobs.list());
  handle(CHANNELS.clearFinishedJobs, () => jobs.clearFinished());
}
