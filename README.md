# gtfs-sqlite

[![Build Status](https://github.com/k-yle/gtfs-sqlite/workflows/Build%20and%20Test/badge.svg)](https://github.com/k-yle/gtfs-sqlite/actions)
[![npm version](https://badge.fury.io/js/gtfs-sqlite.svg)](https://badge.fury.io/js/gtfs-sqlite)
[![npm](https://img.shields.io/npm/dt/gtfs-sqlite.svg)](https://www.npmjs.com/package/gtfs-sqlite)
![npm bundle size](https://img.shields.io/bundlephobia/minzip/gtfs-sqlite)

🚌🚇 A TS/JS library to import a GTFS file into a sqlite database, completely in the browser.

Try [the demo here](https://kyle.kiwi/gtfs-sqlite).

# How it works

The sqlite database is stored in the [Origin Private File System](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system), and accessed via [sqlite-wasm](https://github.com/sqlite/sqlite-wasm) running in a [WebWorker](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API) thread.

There means there is a slight overhead for each sql command, but it allows you to execute complex and expensive queries without blocking the main thread.

![](https://github.com/user-attachments/assets/bd5e53fa-0e15-4b22-b999-e4878a64f9ea)

<!--
github can't natively render this some mermaid diagrams 🥲
source code:

```mermaid
zenuml
    title gtfs-sqlite
    @Actor User
    MainThread #fee
    WebWorker #fee
    @Database <<DB>> InMemory #aee
    @Database <<DB>> OPFS #aee

    @Starter(User)
    // Case 1
    MainThread.importDBFromZip(zipFile) {
        WebWorker.importDBFromZip(zipFile) {
            csvFiles = unzip(zipFile);
            forEach(csvFile) {
                rows = parseCsv(csvFile);
                InMemory.insert(rows);
                WebWorker->MainThread: onProgress
            }
            sqliteDump = InMemory.export();
            OPFS.importDb(sqliteDump);
        }
    }

    // Case 2
    result = MainThread.queryDatabase(query) {
        result = WebWorker.exec(query) {
            result = OPFS.exec(query);
        }
    }
```
--->

# Install

```sh
npm install gtfs-sqlite
```

You will need to use a bundler like vite that supports WebWorkers.

You'll also need to add this logic to your `vite.config.js` file (or equivilant file for other bundlers):

```ts
import { defineConfig } from 'vite';

export default defineConfig({
  optimizeDeps: {
    exclude: ['@sqlite.org/sqlite-wasm', 'gtfs-sqlite'],
    include: ['gtfs-sqlite > papaparse'],
  },
});
```

# Usage

```ts
import {
  getAllDatabaseNames,
  importDBFromZip,
  CommsChannel,
} from 'gtfs-sqlite';

// returns a list of gtfs databases that are already stored in the browser's OPFS
await getAllDatabaseNames();

// imports a new database into the browser's OPFS storage
await importDBFromZip({
  zipFile: file, // a File or Blob object that a user uploaded
  databaseName: 'exampleDatabaseForMyCity',
  onProgress: console.log,
  exclude: ['shapes.txt'], // any files to be ignored (to save time & space)
});

// this is the main API for querying the database, it
// forwards all requests to a WebWorker.
const db = CommsChannel('exampleDatabaseForMyCity');

// for example:
await db.exec('SELECT * FROM routes');
await db.getColumns('routes'); // to check if some optional columns exist for this city
await db.dump(); // if you want to export the db to a .sqlite3 file
```

# TypeScript

This library is type-safe thanks to [gtfs-types](https://npm.im/gtfs-types). That package also defines whether columns should be imported as a `string`, `float`, or `int`, and provides enums to make queries more readable.

Example usage with TypeScript:

```ts
import { Route, Agency, VehicleType } from 'gtfs-types';

const rows = await db.exec<Route & Agency>(
  `
    SELECT * FROM routes r
    WHERE r.route_type='${VehicleType.BUS}'
    INNER JOIN agency a ON r.agency_id = a.agency_id
  `,
);
```

# Unit Tests

Unit Test environments rarely support WebWorkers. To workaround this, you can mock the import from `gtfs-sqlite` and replace it with `gtfs-sqlite/e2e`.

After this swap, your existing code will run normally in unit tests.

```ts
import { vi } from 'vitest';
import { promises as fs } from 'node:fs';
import { importDBFromZip } from 'gtfs-sqlite/e2e';

vi.mock('gtfs-sqlite', () => vi.importActual('gtfs-sqlite/e2e'));

// that's it.

// separately, if it's more convenient, an object can be provided instead of a zip file:
await importDBFromZip({
  databaseName: 'test',
  zipFile: {
    'stops.txt': new Blob(['stop_id,stop_name\n1,Main St\n']),
    'routes.txt': new Blob([await fs.readFile('./mock/routes.txt')]),
  },
});
```

# Trusted Types

If you use [Trusted Types](https://developer.mozilla.org/en-US/docs/Web/API/Trusted_Types_API), you need to register the worker URL and allow it in your trusted-types policy.

You could either update your existing policy to allow `workerUrl`, or create a dedicated policy for this package which only allows `workerUrl` and nothing else.
For example:

```ts
import { setTrustedTypesPolicy, setWorkerUrl } from 'gtfs-sqlite';
import workerUrl from 'gtfs-sqlite/sql.worker?worker&url'; // vite-specific syntax

setWorkerUrl(workerUrl);
setTrustedTypesPolicy(
  trustedTypes.createPolicy('gtfs-sqlite', {
    createScriptURL: (url) => {
      if (url !== workerUrl) throw new Error('Not Allowed');
      return url;
    },
  }),
);
```
