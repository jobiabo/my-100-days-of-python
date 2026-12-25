/** Errors thrown by the local data layer. The UI maps these to user-facing messages. */

export class LocalDbError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class ValidationError extends LocalDbError {
  readonly field: string;
  constructor(field: string, message: string) {
    super(message);
    this.field = field;
  }
}

export class NotFoundError extends LocalDbError {}

/** The record changed (e.g. in another tab) since the caller read it. Nothing was written. */
export class VersionConflictError extends LocalDbError {
  readonly expectedVersion: number;
  readonly actualVersion: number;
  constructor(expectedVersion: number, actualVersion: number) {
    super(`Record changed elsewhere (expected version ${expectedVersion}, found ${actualVersion}).`);
    this.expectedVersion = expectedVersion;
    this.actualVersion = actualVersion;
  }
}

export class StorageUnavailableError extends LocalDbError {}
