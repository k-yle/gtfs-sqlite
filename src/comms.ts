import type { importDBFromZip } from './import';
import type { PoolMethods, SqlWorker } from './sql.worker';

// same approach as @types/react. We declare empty global interfaces so
// this package is compatible with both @types/trusted-types and a future
// official implementation.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- decl merging
  interface TrustedScriptURL {}
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- decl merging
  interface TrustedTypePolicy {}
}

let broadcast: Worker | undefined;

let workerUrl: string | undefined;
/** overrides the URL used to load the webworker */
export function setWorkerUrl(url: string | undefined) {
  if (broadcast) {
    throw new Error(
      'setWorkerUrl called too late, webworker already registered',
    );
  }
  workerUrl = url;
}

let trustedTypesPolicy: Partial<TrustedTypePolicy> | undefined;
/**
 * Optional, if you enforce trusted-types, then use this to register the policy.
 * It only needs to allow the value passed to {@link setWorkerUrl}, everything
 * else can be blocked.
 */
export function setTrustedTypesPolicy(
  policy: Partial<TrustedTypePolicy> | undefined,
) {
  if (broadcast) {
    throw new Error(
      'setTrustedTypesPolicy called too late, webworker already registered',
    );
  }
  trustedTypesPolicy = policy;
}

export namespace CommsChannel {
  export interface Outbound {
    /** set `databaseName` to `undefined` for {@link PoolMethods} */
    dbName?: string;
    msgId: string;
    method: keyof SqlWorker | keyof PoolMethods;
    args: unknown[];
  }

  export type Inbound =
    | { msgId: string; success: boolean; result: unknown }
    | { msgId: string; progress: importDBFromZip.Progress };
}

const callbacks: {
  [msgId: string]: {
    resolve(data: unknown): void;
    reject(error: unknown): void;
    onProgress?(progress: importDBFromZip.Progress): void;
  };
} = {};

let nextId = 0;

const onMessage =
  //
  (event: MessageEvent<CommsChannel.Inbound>) => {
    const { msgId } = event.data;

    if (!callbacks[msgId]) {
      console.warn(`Discarding event with unknown msgId '${msgId}'`);
      return;
    }

    if ('progress' in event.data) {
      callbacks[msgId].onProgress?.(event.data.progress);
      // don't delete the callback, since it's re-used
      return;
    }

    // else: it's a normal message
    const { success, result } = event.data;
    callbacks[msgId][success ? 'resolve' : 'reject'](result);
    delete callbacks[msgId];
  };

function getWorker() {
  if (!broadcast) {
    broadcast = workerUrl
      ? new Worker(
          trustedTypesPolicy
            ? // TODO: @types/trusted-types can't patch this one, remove once natively supported
              <never>trustedTypesPolicy.createScriptURL!(workerUrl)
            : workerUrl,
          { type: 'module' },
        )
      : new Worker(new URL('sql.worker.js', import.meta.url), {
          type: 'module',
        });
    broadcast.addEventListener('message', onMessage);
  }
  return broadcast;
}

/** @internal */
export function send(
  payload: Omit<CommsChannel.Outbound, 'msgId'>,
  onProgress?: (progress: importDBFromZip.Progress) => void,
) {
  return new Promise((resolve, reject) => {
    const messageId = `${++nextId}`;

    callbacks[messageId] = { resolve, reject, onProgress };

    getWorker().postMessage({
      ...payload,
      msgId: messageId,
    } satisfies CommsChannel.Outbound);
  });
}

/** set `databaseName` to `undefined` for {@link PoolMethods} */
export function CommsChannel(databaseName: string): SqlWorker;
/** set `databaseName` to `undefined` for {@link PoolMethods} */
export function CommsChannel(databaseName: undefined): PoolMethods;
/** set `databaseName` to `undefined` for {@link PoolMethods} */
export function CommsChannel(databaseName: string | undefined) {
  return new Proxy(<SqlWorker & PoolMethods>{}, {
    get(_, method) {
      return (...argss: unknown[]) =>
        send({
          dbName: databaseName,
          method: <never>method,
          args: argss,
        });
    },
  });
}
