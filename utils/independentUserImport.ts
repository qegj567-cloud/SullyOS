import { createLocalId } from './localId';

export const newImportedSpaceId = () => `u_${createLocalId()}`;
export { newImportedBlobId, canMigrateLocalKey } from './independentUserRemap';
