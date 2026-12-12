/**
 * The server does not know where the learner lives. Days come from the client (`x-local-day`); where only a
 * timestamp exists (the hour of a run, a lesson completed before its day was stored) it is read in this zone.
 */
export const APP_TIME_ZONE = process.env.APP_TIMEZONE || 'Europe/Berlin';
