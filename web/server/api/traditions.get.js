import { TRADITIONS } from '../utils/conjurer.js';

export default defineEventHandler(event => ({ traditions: TRADITIONS, ready: !!useRuntimeConfig(event).anthropicApiKey }));
