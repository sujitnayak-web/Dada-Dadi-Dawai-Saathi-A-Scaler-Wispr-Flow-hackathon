import { getApiBaseUrl } from '../services/api';
import { createVoice } from './speak';

/** Shared app voice client backed by backend /api/audio clips with browser TTS and chime fallback. */
export const appVoice = createVoice({
  apiBase: `${getApiBaseUrl()}/api`
});
