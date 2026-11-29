import { useOS } from '../context/OSContext';
import type { APIConfig } from '../types';
import { syncAmsgLlmCredentials } from '../utils/amsgStateSync';

/** Keep existing scheduled conversations on the same credentials as the foreground. */
export function useCommitApiConfig() {
  const { apiConfig, updateApiConfig } = useOS();
  return (patch: Partial<APIConfig>) => {
    updateApiConfig(patch);
    syncAmsgLlmCredentials({ ...apiConfig, ...patch });
  };
}
